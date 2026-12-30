//go:build windows

package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	modShell32              = windows.NewLazySystemDLL("shell32.dll")
	procShellExecuteW       = modShell32.NewProc("ShellExecuteW")
	modUser32Plat           = windows.NewLazySystemDLL("user32.dll")
	procGetShellWindow      = modUser32Plat.NewProc("GetShellWindow")
	procGetWindowThreadPID  = modUser32Plat.NewProc("GetWindowThreadProcessId")
	modAdvapi32             = windows.NewLazySystemDLL("advapi32.dll")
	procCreateProcessWToken = modAdvapi32.NewProc("CreateProcessWithTokenW")
)

const (
	swShowNormal                = 1
	createUnicodeEnvironment    = 0x00000400
	processQueryLimitedInfo     = 0x1000
	securityImpersonationLevel  = 2
	tokenTypePrimary            = 1
	tokenAllAccessForDupl       = windows.TOKEN_DUPLICATE | windows.TOKEN_QUERY | windows.TOKEN_ASSIGN_PRIMARY | windows.TOKEN_ADJUST_DEFAULT | windows.TOKEN_ADJUST_SESSIONID
)

func CanWriteDir(dir string) bool {
	probe := filepath.Join(dir, fmt.Sprintf(".raf-write-probe-%d-%d", os.Getpid(), time.Now().UnixNano()))
	if err := os.WriteFile(probe, []byte("1"), 0o644); err != nil {
		return false
	}
	_ = os.Remove(probe)
	return true
}

func WaitForProcessExit(pid int, timeout time.Duration) error {
	if pid <= 0 {
		return nil
	}
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		// Process likely already exited.
		return nil
	}
	defer windows.CloseHandle(h)

	ms := uint32(timeout.Milliseconds())
	if ms == 0 {
		ms = 1000
	}
	event, err := windows.WaitForSingleObject(h, ms)
	if err != nil {
		return err
	}
	if event == uint32(windows.WAIT_TIMEOUT) {
		return errors.New("timed out waiting for process exit")
	}
	return nil
}

func RunElevatedSelf(args []string) error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	cwd := filepath.Dir(exePath)

	verbPtr, err := windows.UTF16PtrFromString("runas")
	if err != nil {
		return err
	}
	exePtr, err := windows.UTF16PtrFromString(exePath)
	if err != nil {
		return err
	}
	paramsStr := buildWindowsCommandLineArgs(args)
	paramsPtr, err := windows.UTF16PtrFromString(paramsStr)
	if err != nil {
		return err
	}
	cwdPtr, err := windows.UTF16PtrFromString(cwd)
	if err != nil {
		return err
	}

	ret, _, callErr := procShellExecuteW.Call(
		0,
		uintptr(unsafe.Pointer(verbPtr)),
		uintptr(unsafe.Pointer(exePtr)),
		uintptr(unsafe.Pointer(paramsPtr)),
		uintptr(unsafe.Pointer(cwdPtr)),
		swShowNormal,
	)
	if ret <= 32 {
		if callErr != nil && callErr != windows.ERROR_SUCCESS {
			return fmt.Errorf("ShellExecuteW(runas) failed (code %d): %w", ret, callErr)
		}
		return fmt.Errorf("ShellExecuteW(runas) failed (code %d)", ret)
	}
	return nil
}

func isCurrentProcessElevated() bool {
	var token windows.Token
	if err := windows.OpenProcessToken(windows.CurrentProcess(), windows.TOKEN_QUERY, &token); err != nil {
		return false
	}
	defer token.Close()
	return token.IsElevated()
}

func LaunchCoreApp(coreExePath, rootDir string, passthroughArgs []string) error {
	token, err := generateHandoffToken()
	if err != nil {
		return err
	}

	extraEnv := []string{
		"RAF_BOOTSTRAPPER_TOKEN=" + token,
		"RAF_BOOTSTRAPPER_PID=" + strconv.Itoa(os.Getpid()),
		"RAF_UPDATER_PATH=" + filepath.Join(rootDir, "raf-launcher.exe"),
		"RAF_UPDATER_VERSION=" + builtVersion,
	}
	env := append(os.Environ(), extraEnv...)
	workDir := filepath.Dir(coreExePath)

	// After a UAC-elevated update, drop back to the interactive desktop shell token
	// so Discord RPC and drag-and-drop keep working normally.
	if isCurrentProcessElevated() {
		if err := launchViaShellToken(coreExePath, workDir, passthroughArgs, env); err == nil {
			return nil
		}
	}

	cmd := exec.Command(coreExePath, passthroughArgs...)
	cmd.Dir = workDir
	cmd.Env = env
	return cmd.Start()
}

func launchViaShellToken(exePath, workDir string, args []string, env []string) error {
	shellWnd, _, _ := procGetShellWindow.Call()
	if shellWnd == 0 {
		return errors.New("shell window not found")
	}

	var shellPID uint32
	procGetWindowThreadPID.Call(shellWnd, uintptr(unsafe.Pointer(&shellPID)))
	if shellPID == 0 {
		return errors.New("shell PID not found")
	}

	shellProc, err := windows.OpenProcess(processQueryLimitedInfo, false, shellPID)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(shellProc)

	var shellToken windows.Token
	if err := windows.OpenProcessToken(shellProc, windows.TOKEN_DUPLICATE|windows.TOKEN_QUERY, &shellToken); err != nil {
		return err
	}
	defer shellToken.Close()

	var dupToken windows.Token
	if err := windows.DuplicateTokenEx(
		shellToken,
		tokenAllAccessForDupl,
		nil,
		securityImpersonationLevel,
		tokenTypePrimary,
		&dupToken,
	); err != nil {
		return err
	}
	defer dupToken.Close()

	cmdLine := syscall.EscapeArg(exePath)
	if extra := buildWindowsCommandLineArgs(args); extra != "" {
		cmdLine += " " + extra
	}
	cmdLinePtr, err := windows.UTF16PtrFromString(cmdLine)
	if err != nil {
		return err
	}
	workDirPtr, err := windows.UTF16PtrFromString(workDir)
	if err != nil {
		return err
	}
	envBlock := createUTF16EnvBlock(env)

	var si windows.StartupInfo
	si.Cb = uint32(unsafe.Sizeof(si))
	var pi windows.ProcessInformation

	ok, _, callErr := procCreateProcessWToken.Call(
		uintptr(dupToken),
		0,
		0,
		uintptr(unsafe.Pointer(cmdLinePtr)),
		createUnicodeEnvironment,
		uintptr(unsafe.Pointer(&envBlock[0])),
		uintptr(unsafe.Pointer(workDirPtr)),
		uintptr(unsafe.Pointer(&si)),
		uintptr(unsafe.Pointer(&pi)),
	)
	if ok == 0 {
		return fmt.Errorf("CreateProcessWithTokenW failed: %w", callErr)
	}
	_ = windows.CloseHandle(pi.Thread)
	_ = windows.CloseHandle(pi.Process)
	return nil
}

func buildWindowsCommandLineArgs(args []string) string {
	if len(args) == 0 {
		return ""
	}
	escaped := make([]string, len(args))
	for i, a := range args {
		escaped[i] = syscall.EscapeArg(a)
	}
	return strings.Join(escaped, " ")
}

func createUTF16EnvBlock(env []string) []uint16 {
	var block []uint16
	for _, entry := range env {
		if u, err := windows.UTF16FromString(entry); err == nil {
			block = append(block, u...)
		}
	}
	block = append(block, 0)
	return block
}

func generateHandoffToken() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}
