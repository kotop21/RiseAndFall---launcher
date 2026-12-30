package main

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// ApplyUpdate extracts archivePath into a staging folder, atomically swaps rootDir/app,
// self-updates raf-launcher.exe via rename-to-.old if changed, removes legacy v2.2.0 files,
// and writes updater-state.bin.
func ApplyUpdate(rootDir, archivePath, targetVersion string, onStatus func(string)) error {
	report := func(msg string) {
		if onStatus != nil {
			onStatus(msg)
		}
	}

	report("Extracting update...")

	stagingRoot, err := os.MkdirTemp("", "raf-updater-staging-*")
	if err != nil {
		return fmt.Errorf("create staging dir: %w", err)
	}
	defer func() {
		_ = os.RemoveAll(stagingRoot)
	}()

	if err := extractZipSafe(archivePath, stagingRoot); err != nil {
		return fmt.Errorf("extract archive: %w", err)
	}

	payloadDir := resolvePayloadRoot(stagingRoot)

	stagedAppDir := filepath.Join(payloadDir, "app")
	stagedCoreExe := filepath.Join(stagedAppDir, "raf-core.exe")
	if info, err := os.Stat(stagedCoreExe); err != nil || info.IsDir() {
		return errors.New("update payload missing app/raf-core.exe")
	}

	report("Installing update...")

	// 1. Atomic swap of rootDir/app
	appNewDir := filepath.Join(rootDir, "app_new")
	appOldDir := filepath.Join(rootDir, "app_old")
	appDir := filepath.Join(rootDir, "app")

	_ = os.RemoveAll(appNewDir)
	if err := copyDirRecursive(stagedAppDir, appNewDir); err != nil {
		_ = os.RemoveAll(appNewDir)
		return fmt.Errorf("stage app_new: %w", err)
	}

	_ = os.RemoveAll(appOldDir)
	hadOldApp := false
	if _, err := os.Stat(appDir); err == nil {
		if err := os.Rename(appDir, appOldDir); err != nil {
			_ = os.RemoveAll(appNewDir)
			return fmt.Errorf("backup existing app dir: %w", err)
		}
		hadOldApp = true
	}

	if err := os.Rename(appNewDir, appDir); err != nil {
		if hadOldApp {
			_ = os.Rename(appOldDir, appDir)
		}
		_ = os.RemoveAll(appNewDir)
		return fmt.Errorf("activate new app dir: %w", err)
	}

	// 2. Self-update raf-launcher.exe via rename-to-.old if changed
	stagedUpdater := filepath.Join(payloadDir, "raf-launcher.exe")
	if info, err := os.Stat(stagedUpdater); err == nil && !info.IsDir() {
		if err := updateSelfExecutable(rootDir, stagedUpdater); err != nil {
			// Roll back app/ if self-update fails
			_ = os.RemoveAll(appDir)
			if hadOldApp {
				_ = os.Rename(appOldDir, appDir)
			}
			return fmt.Errorf("self-update updater: %w", err)
		}
	}

	// 3. Remove legacy v2.2.0 files from root
	CleanupLegacyAndOld(rootDir)

	// 4. Persist binary cache (updater-state.bin)
	report("Finalizing...")
	state, err := BuildState(rootDir, targetVersion)
	if err != nil {
		return fmt.Errorf("build updater state: %w", err)
	}
	if err := WriteState(filepath.Join(rootDir, StateFileName), state); err != nil {
		return fmt.Errorf("write updater state: %w", err)
	}

	// Best-effort cleanup of app_old
	_ = os.RemoveAll(appOldDir)
	return nil
}

func updateSelfExecutable(rootDir, stagedUpdaterPath string) error {
	currentPath := filepath.Join(rootDir, "raf-launcher.exe")
	oldPath := currentPath + ".old"

	newHash, err := HashFileSHA256(stagedUpdaterPath)
	if err != nil {
		return err
	}

	if _, err := os.Stat(currentPath); err == nil {
		curHash, err := HashFileSHA256(currentPath)
		if err == nil && curHash == newHash {
			return nil
		}
		_ = os.Remove(oldPath)
		if err := os.Rename(currentPath, oldPath); err != nil {
			return fmt.Errorf("rename running updater to .old: %w", err)
		}
		if err := copyFile(stagedUpdaterPath, currentPath); err != nil {
			_ = os.Rename(oldPath, currentPath)
			return fmt.Errorf("copy new updater: %w", err)
		}
		return nil
	}

	return copyFile(stagedUpdaterPath, currentPath)
}

// RollbackAppIfNeeded restores app_old -> app if a previous update crashed mid-swap.
func RollbackAppIfNeeded(rootDir string) {
	appDir := filepath.Join(rootDir, "app")
	appOldDir := filepath.Join(rootDir, "app_old")
	if _, err := os.Stat(appDir); os.IsNotExist(err) {
		if _, oldErr := os.Stat(appOldDir); oldErr == nil {
			_ = os.Rename(appOldDir, appDir)
		}
	}
}

// CleanupLegacyAndOld removes leftover .old updater binaries, app_old, and v2.2.0 root artifacts.
func CleanupLegacyAndOld(rootDir string) {
	_ = os.Remove(filepath.Join(rootDir, "raf-launcher.exe.old"))
	_ = os.RemoveAll(filepath.Join(rootDir, "app_old"))
	_ = os.RemoveAll(filepath.Join(rootDir, "app_new"))
	_ = os.RemoveAll(filepath.Join(rootDir, "_internal"))
	_ = os.Remove(filepath.Join(rootDir, "gpuix-native.win32-x64-msvc.node"))

	legacySettings := filepath.Join(rootDir, "bin", "raf-settings.exe")
	_ = os.Remove(legacySettings)
	legacyBinDir := filepath.Join(rootDir, "bin")
	if entries, err := os.ReadDir(legacyBinDir); err == nil && len(entries) == 0 {
		_ = os.Remove(legacyBinDir)
	}
}

func resolvePayloadRoot(stagingDir string) string {
	entries, err := os.ReadDir(stagingDir)
	if err != nil || len(entries) != 1 || !entries[0].IsDir() {
		return stagingDir
	}
	return filepath.Join(stagingDir, entries[0].Name())
}

func extractZipSafe(zipPath, destDir string) error {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer r.Close()

	cleanDest := filepath.Clean(destDir) + string(os.PathSeparator)

	for _, f := range r.File {
		relName := strings.TrimPrefix(strings.ReplaceAll(f.Name, "\\", "/"), "/")
		targetPath := filepath.Clean(filepath.Join(destDir, filepath.FromSlash(relName)))

		if targetPath != filepath.Clean(destDir) && !strings.HasPrefix(targetPath, cleanDest) {
			return fmt.Errorf("illegal path in zip archive: %s", f.Name)
		}

		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(targetPath, 0o755); err != nil {
				return err
			}
			continue
		}

		if err := os.MkdirAll(filepath.Dir(targetPath), 0o755); err != nil {
			return err
		}

		rc, err := f.Open()
		if err != nil {
			return err
		}

		out, err := os.OpenFile(targetPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, f.Mode())
		if err != nil {
			_ = rc.Close()
			return err
		}

		if _, err := io.Copy(out, rc); err != nil {
			_ = out.Close()
			_ = rc.Close()
			return err
		}

		_ = rc.Close()
		if err := out.Close(); err != nil {
			return err
		}
	}

	return nil
}

func copyDirRecursive(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		if info.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFile(path, target)
	})
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	info, err := in.Stat()
	if err != nil {
		return err
	}

	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}

	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, info.Mode())
	if err != nil {
		return err
	}

	if _, err := io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	if err := out.Sync(); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}
