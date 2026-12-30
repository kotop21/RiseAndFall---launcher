package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestStateRoundTripAndCorruptionDetection(t *testing.T) {
	root := t.TempDir()
	appDir := filepath.Join(root, "app")
	if err := os.MkdirAll(filepath.Join(appDir, "bin"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "raf-launcher.exe"), []byte("UPDATER"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(appDir, "raf-core.exe"), []byte("CORE"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(appDir, "gpuix-native.win32-x64-msvc.node"), []byte("NODE"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(appDir, "bin", "raf-settings.exe"), []byte("SETTINGS"), 0o755); err != nil {
		t.Fatal(err)
	}

	state, err := BuildState(root, "v2.3.0")
	if err != nil {
		t.Fatalf("BuildState failed: %v", err)
	}
	if state.InstalledVersion != "2.3.0" {
		t.Fatalf("InstalledVersion = %q, want 2.3.0", state.InstalledVersion)
	}
	if len(state.Files) != 3 {
		t.Fatalf("len(Files) = %d, want 3", len(state.Files))
	}

	statePath := filepath.Join(root, StateFileName)
	if err := WriteState(statePath, state); err != nil {
		t.Fatalf("WriteState failed: %v", err)
	}

	loaded, err := ReadState(statePath)
	if err != nil {
		t.Fatalf("ReadState failed: %v", err)
	}
	if loaded.InstalledVersion != state.InstalledVersion || loaded.UpdaterSHA256 != state.UpdaterSHA256 {
		t.Fatal("loaded state does not match saved state")
	}
	if !VerifyInstalledFiles(root, loaded) {
		t.Fatal("expected VerifyInstalledFiles to return true")
	}

	// Corrupt a managed file size
	if err := os.WriteFile(filepath.Join(appDir, "raf-core.exe"), []byte("CORRUPTED_CORE"), 0o755); err != nil {
		t.Fatal(err)
	}
	if VerifyInstalledFiles(root, loaded) {
		t.Fatal("expected VerifyInstalledFiles to detect modified file")
	}

	// Corrupt state CRC
	raw, err := os.ReadFile(statePath)
	if err != nil {
		t.Fatal(err)
	}
	raw[10] ^= 0xFF
	if err := os.WriteFile(statePath, raw, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadState(statePath); err == nil {
		t.Fatal("expected ReadState to reject corrupted CRC")
	}
}
