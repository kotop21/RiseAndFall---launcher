package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

type cliOptions struct {
	doUpdate        bool
	elevated        bool
	skipUpdate      bool
	waitPID         int
	overrideURL     string
	overrideVersion string
	apiBaseURL      string
	passthroughArgs []string
}

func parseArgs(args []string) cliOptions {
	opts := cliOptions{
		apiBaseURL: defaultAPIURL,
	}
	for i := 0; i < len(args); i++ {
		arg := args[i]
		switch arg {
		case "--update":
			opts.doUpdate = true
		case "--elevated":
			opts.elevated = true
		case "--skip-update":
			opts.skipUpdate = true
		case "--wait-pid":
			if i+1 < len(args) {
				i++
				if pid, err := strconv.Atoi(args[i]); err == nil && pid > 0 {
					opts.waitPID = pid
				}
			}
		case "--url":
			if i+1 < len(args) {
				i++
				opts.overrideURL = args[i]
			}
		case "--version":
			if i+1 < len(args) {
				i++
				opts.overrideVersion = args[i]
			}
		case "--api":
			if i+1 < len(args) {
				i++
				opts.apiBaseURL = args[i]
			}
		default:
			opts.passthroughArgs = append(opts.passthroughArgs, arg)
		}
	}
	return opts
}

func main() {
	opts := parseArgs(os.Args[1:])

	exePath, err := os.Executable()
	if err != nil {
		fmt.Fprintf(os.Stderr, "[updater] failed to resolve executable path: %v\n", err)
		os.Exit(1)
	}
	rootDir := filepath.Dir(exePath)
	coreExePath := filepath.Join(rootDir, "app", "raf-core.exe")
	statePath := filepath.Join(rootDir, StateFileName)

	canWrite := CanWriteDir(rootDir)
	if canWrite {
		RollbackAppIfNeeded(rootDir)
		CleanupLegacyAndOld(rootDir)
	}

	if opts.waitPID > 0 {
		_ = WaitForProcessExit(opts.waitPID, 15*time.Second)
	}

	state, _ := ReadState(statePath)
	currentVersion := builtVersion
	if state != nil && state.InstalledVersion != "" {
		currentVersion = state.InstalledVersion
	}

	filesOK := VerifyInstalledFiles(rootDir, state)
	if filesOK && state == nil && canWrite && builtVersion != "" && builtVersion != "0.0.0" {
		if initial, err := BuildState(rootDir, builtVersion); err == nil {
			_ = WriteState(statePath, initial)
		}
	}

	var targetRelease *ReleaseInfo
	needsUpdate := opts.doUpdate || !filesOK

	if opts.overrideURL != "" {
		ver := opts.overrideVersion
		if ver == "" {
			ver = currentVersion
		}
		targetRelease = &ReleaseInfo{
			Version: ver,
			URL:     opts.overrideURL,
			Type:    "portable",
		}
	}

	if !opts.skipUpdate && targetRelease == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		latest, checkErr := CheckLatestRelease(ctx, opts.apiBaseURL)
		cancel()
		if checkErr == nil && latest != nil && latest.URL != "" {
			if needsUpdate || IsNewerVersion(latest.Version, currentVersion) {
				targetRelease = latest
				needsUpdate = true
			}
		}
	}

	if needsUpdate && targetRelease != nil && targetRelease.URL != "" {
		if !canWrite {
			if opts.elevated {
				fmt.Fprintf(os.Stderr, "[updater] still cannot write to %s after elevation\n", rootDir)
			} else {
				elevateArgs := []string{
					"--update",
					"--elevated",
					"--url", targetRelease.URL,
					"--version", targetRelease.Version,
				}
				elevateArgs = append(elevateArgs, opts.passthroughArgs...)
				if err := RunElevatedSelf(elevateArgs); err == nil {
					os.Exit(0)
				}
				fmt.Fprintf(os.Stderr, "[updater] UAC elevation cancelled or failed\n")
			}
		} else {
			applyErr := performUpdate(rootDir, targetRelease)
			if applyErr != nil {
				fmt.Fprintf(os.Stderr, "[updater] update failed: %v\n", applyErr)
			}
		}
	}

	if _, err := os.Stat(coreExePath); err != nil {
		fmt.Fprintf(os.Stderr, "[updater] missing core executable at %s\n", coreExePath)
		os.Exit(1)
	}

	if err := LaunchCoreApp(coreExePath, rootDir, opts.passthroughArgs); err != nil {
		fmt.Fprintf(os.Stderr, "[updater] failed to launch core app: %v\n", err)
		os.Exit(1)
	}
}

func performUpdate(rootDir string, release *ReleaseInfo) error {
	win := NewProgressWindow("Rise & Fall Launcher")
	defer win.Close()

	win.SetStatus(fmt.Sprintf("Downloading update %s...", release.Version))
	win.SetProgress(-1)

	tmpDir, err := os.MkdirTemp("", "raf-updater-dl-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = os.RemoveAll(tmpDir)
	}()

	archivePath := filepath.Join(tmpDir, "update.zip")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()

	err = DownloadFile(ctx, release.URL, archivePath, func(downloaded, total int64, pct int) {
		if total > 0 && pct >= 0 {
			win.SetProgress(pct)
			win.SetStatus(fmt.Sprintf(
				"Downloading %s... %.1f / %.1f MB (%d%%)",
				release.Version,
				float64(downloaded)/1024/1024,
				float64(total)/1024/1024,
				pct,
			))
		} else {
			win.SetProgress(-1)
			win.SetStatus(fmt.Sprintf(
				"Downloading %s... %.1f MB",
				release.Version,
				float64(downloaded)/1024/1024,
			))
		}
	})
	if err != nil {
		return err
	}

	win.SetProgress(-1)
	return ApplyUpdate(rootDir, archivePath, release.Version, func(status string) {
		win.SetStatus(status)
	})
}
