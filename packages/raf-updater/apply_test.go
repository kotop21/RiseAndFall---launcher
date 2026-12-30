package main

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func createTestZip(t *testing.T, zipPath string, files map[string]string) {
	t.Helper()
	f, err := os.Create(zipPath)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestApplyUpdateAndLegacyCleanup(t *testing.T) {
	root := t.TempDir()

	// Seed legacy v2.2.0 layout
	if err := os.MkdirAll(filepath.Join(root, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(root, "raf-launcher.exe"), []byte("OLD_UPDATER"), 0o755)
	_ = os.WriteFile(filepath.Join(root, "gpuix-native.win32-x64-msvc.node"), []byte("OLD_NODE"), 0o644)
	_ = os.WriteFile(filepath.Join(root, "bin", "raf-settings.exe"), []byte("OLD_SETTINGS"), 0o755)

	zipPath := filepath.Join(t.TempDir(), "release.zip")
	createTestZip(t, zipPath, map[string]string{
		"raf-launcher.exe":                       "NEW_UPDATER",
		"app/raf-core.exe":                       "NEW_CORE",
		"app/gpuix-native.win32-x64-msvc.node":   "NEW_NODE",
		"app/bin/raf-settings.exe":               "NEW_SETTINGS",
	})

	if err := ApplyUpdate(root, zipPath, "v2.3.0", nil); err != nil {
		t.Fatalf("ApplyUpdate failed: %v", err)
	}

	gotUpdater, _ := os.ReadFile(filepath.Join(root, "raf-launcher.exe"))
	if string(gotUpdater) != "NEW_UPDATER" {
		t.Fatalf("raf-launcher.exe = %q, want NEW_UPDATER", string(gotUpdater))
	}
	gotCore, _ := os.ReadFile(filepath.Join(root, "app", "raf-core.exe"))
	if string(gotCore) != "NEW_CORE" {
		t.Fatalf("app/raf-core.exe = %q, want NEW_CORE", string(gotCore))
	}

	// Legacy files removed
	if _, err := os.Stat(filepath.Join(root, "gpuix-native.win32-x64-msvc.node")); !os.IsNotExist(err) {
		t.Fatal("expected legacy root .node to be removed")
	}
	if _, err := os.Stat(filepath.Join(root, "bin")); !os.IsNotExist(err) {
		t.Fatal("expected empty legacy bin/ to be removed")
	}

	// State persisted
	state, err := ReadState(filepath.Join(root, StateFileName))
	if err != nil {
		t.Fatalf("ReadState failed: %v", err)
	}
	if state.InstalledVersion != "2.3.0" {
		t.Fatalf("state version = %q, want 2.3.0", state.InstalledVersion)
	}
	if !VerifyInstalledFiles(root, state) {
		t.Fatal("VerifyInstalledFiles returned false after ApplyUpdate")
	}
}

func TestExtractZipSafeRejectsZipSlip(t *testing.T) {
	zipPath := filepath.Join(t.TempDir(), "evil.zip")
	createTestZip(t, zipPath, map[string]string{
		"../escape.txt": "EVIL",
	})
	if err := extractZipSafe(zipPath, t.TempDir()); err == nil {
		t.Fatal("expected Zip Slip path to be rejected")
	}
}
