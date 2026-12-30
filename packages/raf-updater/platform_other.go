//go:build !windows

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
	"syscall"
	"time"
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
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		err := syscall.Kill(pid, 0)
		if errors.Is(err, syscall.ESRCH) {
			return nil
		}
		time.Sleep(150 * time.Millisecond)
	}
	return errors.New("timed out waiting for process exit")
}

func RunElevatedSelf(_ []string) error {
	return errors.New("UAC elevation is only supported on Windows")
}

func LaunchCoreApp(coreExePath, rootDir string, passthroughArgs []string) error {
	token, err := generateHandoffToken()
	if err != nil {
		return err
	}
	cmd := exec.Command(coreExePath, passthroughArgs...)
	cmd.Dir = filepath.Dir(coreExePath)
	cmd.Env = append(
		os.Environ(),
		"RAF_BOOTSTRAPPER_TOKEN="+token,
		"RAF_BOOTSTRAPPER_PID="+strconv.Itoa(os.Getpid()),
		"RAF_UPDATER_PATH="+filepath.Join(rootDir, "raf-launcher.exe"),
		"RAF_UPDATER_VERSION="+builtVersion,
	)
	return cmd.Start()
}

func generateHandoffToken() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(b[:]), nil
}
