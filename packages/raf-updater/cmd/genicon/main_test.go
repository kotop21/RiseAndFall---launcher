package main

import (
	"debug/pe"
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

func TestGenerateSysoProducesValidCOFF(t *testing.T) {
	icoPath := filepath.Join("..", "..", "..", "..", "assets", "icon.ico")
	if _, err := os.Stat(icoPath); err != nil {
		t.Skipf("assets/icon.ico not found: %v", err)
	}

	outPath := filepath.Join(t.TempDir(), "rsrc_windows_amd64.syso")
	if err := generateSyso(icoPath, outPath); err != nil {
		t.Fatalf("generateSyso failed: %v", err)
	}

	raw, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) < 60 {
		t.Fatalf("syso too small: %d bytes", len(raw))
	}
	machine := binary.LittleEndian.Uint16(raw[0:2])
	if machine != pe.IMAGE_FILE_MACHINE_AMD64 {
		t.Fatalf("machine = 0x%x, want 0x%x", machine, pe.IMAGE_FILE_MACHINE_AMD64)
	}
	numSec := binary.LittleEndian.Uint16(raw[2:4])
	if numSec != 1 {
		t.Fatalf("numSections = %d, want 1", numSec)
	}
}
