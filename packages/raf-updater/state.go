package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"time"
)

const (
	StateFileName      = "updater-state.bin"
	stateMagic         = "RAFU"
	stateFormatVersion = uint16(1)
	maxStateFileBytes  = 16 * 1024 * 1024 // 16 MB safety cap
)

// FileEntry records metadata and SHA-256 hash of a managed file relative to rootDir.
type FileEntry struct {
	RelPath         string
	Size            int64
	ModTimeUnixNano int64
	SHA256          [32]byte
}

// UpdaterState is the compact binary cache stored in updater-state.bin next to raf-launcher.exe.
type UpdaterState struct {
	UpdatedAt        int64
	InstalledVersion string
	UpdaterSHA256    [32]byte
	Files            []FileEntry
}

func HashFileSHA256(path string) ([32]byte, error) {
	var sum [32]byte
	f, err := os.Open(path)
	if err != nil {
		return sum, err
	}
	defer f.Close()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return sum, err
	}
	copy(sum[:], h.Sum(nil))
	return sum, nil
}

func EncodeState(state *UpdaterState) ([]byte, error) {
	if state == nil {
		return nil, errors.New("state is nil")
	}
	if len(state.InstalledVersion) > 0xFFFF {
		return nil, errors.New("installed version string too long")
	}

	var buf bytes.Buffer
	buf.WriteString(stateMagic)
	_ = binary.Write(&buf, binary.LittleEndian, stateFormatVersion)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(0)) // reserved
	_ = binary.Write(&buf, binary.LittleEndian, state.UpdatedAt)
	_ = binary.Write(&buf, binary.LittleEndian, uint16(len(state.InstalledVersion)))
	buf.WriteString(state.InstalledVersion)
	buf.Write(state.UpdaterSHA256[:])
	_ = binary.Write(&buf, binary.LittleEndian, uint32(len(state.Files)))

	for _, entry := range state.Files {
		if len(entry.RelPath) > 0xFFFF {
			return nil, fmt.Errorf("relative path too long: %s", entry.RelPath)
		}
		_ = binary.Write(&buf, binary.LittleEndian, uint16(len(entry.RelPath)))
		buf.WriteString(entry.RelPath)
		_ = binary.Write(&buf, binary.LittleEndian, entry.Size)
		_ = binary.Write(&buf, binary.LittleEndian, entry.ModTimeUnixNano)
		buf.Write(entry.SHA256[:])
	}

	checksum := crc32.ChecksumIEEE(buf.Bytes())
	_ = binary.Write(&buf, binary.LittleEndian, checksum)
	return buf.Bytes(), nil
}

func DecodeState(data []byte) (*UpdaterState, error) {
	if len(data) < 4+2+2+8+2+32+4+4 {
		return nil, errors.New("state data too short")
	}
	if len(data) > maxStateFileBytes {
		return nil, errors.New("state data exceeds maximum size")
	}

	payload := data[:len(data)-4]
	expectedCRC := binary.LittleEndian.Uint32(data[len(data)-4:])
	actualCRC := crc32.ChecksumIEEE(payload)
	if actualCRC != expectedCRC {
		return nil, fmt.Errorf("state CRC mismatch: got 0x%08x want 0x%08x", actualCRC, expectedCRC)
	}

	r := bytes.NewReader(payload)

	var magic [4]byte
	if _, err := io.ReadFull(r, magic[:]); err != nil {
		return nil, err
	}
	if string(magic[:]) != stateMagic {
		return nil, fmt.Errorf("invalid state magic: %q", string(magic[:]))
	}

	var formatVer, reserved uint16
	if err := binary.Read(r, binary.LittleEndian, &formatVer); err != nil {
		return nil, err
	}
	if formatVer != stateFormatVersion {
		return nil, fmt.Errorf("unsupported state format version: %d", formatVer)
	}
	if err := binary.Read(r, binary.LittleEndian, &reserved); err != nil {
		return nil, err
	}

	state := &UpdaterState{}
	if err := binary.Read(r, binary.LittleEndian, &state.UpdatedAt); err != nil {
		return nil, err
	}

	var verLen uint16
	if err := binary.Read(r, binary.LittleEndian, &verLen); err != nil {
		return nil, err
	}
	if int(verLen) > r.Len() {
		return nil, errors.New("corrupt installed version length")
	}
	verBytes := make([]byte, verLen)
	if _, err := io.ReadFull(r, verBytes); err != nil {
		return nil, err
	}
	state.InstalledVersion = string(verBytes)

	if _, err := io.ReadFull(r, state.UpdaterSHA256[:]); err != nil {
		return nil, err
	}

	var fileCount uint32
	if err := binary.Read(r, binary.LittleEndian, &fileCount); err != nil {
		return nil, err
	}
	if fileCount > 100000 {
		return nil, fmt.Errorf("unreasonable file count: %d", fileCount)
	}

	state.Files = make([]FileEntry, 0, fileCount)
	for i := uint32(0); i < fileCount; i++ {
		var pathLen uint16
		if err := binary.Read(r, binary.LittleEndian, &pathLen); err != nil {
			return nil, err
		}
		if int(pathLen) > r.Len() {
			return nil, errors.New("corrupt entry path length")
		}
		pathBytes := make([]byte, pathLen)
		if _, err := io.ReadFull(r, pathBytes); err != nil {
			return nil, err
		}

		var entry FileEntry
		entry.RelPath = string(pathBytes)
		if err := binary.Read(r, binary.LittleEndian, &entry.Size); err != nil {
			return nil, err
		}
		if err := binary.Read(r, binary.LittleEndian, &entry.ModTimeUnixNano); err != nil {
			return nil, err
		}
		if _, err := io.ReadFull(r, entry.SHA256[:]); err != nil {
			return nil, err
		}
		state.Files = append(state.Files, entry)
	}

	if r.Len() != 0 {
		return nil, fmt.Errorf("unexpected trailing bytes in state payload: %d", r.Len())
	}

	return state, nil
}

func ReadState(path string) (*UpdaterState, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if info.Size() > maxStateFileBytes {
		return nil, errors.New("state file exceeds maximum allowed size")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return DecodeState(data)
}

func WriteState(path string, state *UpdaterState) error {
	data, err := EncodeState(state)
	if err != nil {
		return err
	}

	tmpPath := path + ".tmp"
	f, err := os.OpenFile(tmpPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		_ = f.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := f.Sync(); err != nil {
		_ = f.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return os.Rename(tmpPath, path)
}

// BuildState hashes raf-launcher.exe (if present) and all files inside rootDir/app.
func BuildState(rootDir, version string) (*UpdaterState, error) {
	state := &UpdaterState{
		UpdatedAt:        time.Now().UTC().Unix(),
		InstalledVersion: CleanVersion(version),
	}

	updaterPath := filepath.Join(rootDir, "raf-launcher.exe")
	if _, err := os.Stat(updaterPath); err == nil {
		sum, err := HashFileSHA256(updaterPath)
		if err != nil {
			return nil, fmt.Errorf("hash updater: %w", err)
		}
		state.UpdaterSHA256 = sum
	}

	appDir := filepath.Join(rootDir, "app")
	if _, err := os.Stat(appDir); err != nil {
		return nil, fmt.Errorf("stat app dir: %w", err)
	}

	err := filepath.WalkDir(appDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(rootDir, path)
		if err != nil {
			return err
		}
		sum, err := HashFileSHA256(path)
		if err != nil {
			return fmt.Errorf("hash %s: %w", rel, err)
		}
		state.Files = append(state.Files, FileEntry{
			RelPath:         filepath.ToSlash(rel),
			Size:            info.Size(),
			ModTimeUnixNano: info.ModTime().UnixNano(),
			SHA256:          sum,
		})
		return nil
	})
	if err != nil {
		return nil, err
	}

	sort.Slice(state.Files, func(i, j int) bool {
		return state.Files[i].RelPath < state.Files[j].RelPath
	})

	return state, nil
}

// VerifyInstalledFiles checks core required files exist and match the binary cache when present.
func VerifyInstalledFiles(rootDir string, state *UpdaterState) bool {
	required := []string{
		filepath.Join(rootDir, "app", "raf-core.exe"),
		filepath.Join(rootDir, "app", "gpuix-native.win32-x64-msvc.node"),
	}
	for _, req := range required {
		info, err := os.Stat(req)
		if err != nil || info.IsDir() || info.Size() == 0 {
			return false
		}
	}

	if state == nil {
		return true
	}

	for _, entry := range state.Files {
		fullPath := filepath.Join(rootDir, filepath.FromSlash(entry.RelPath))
		info, err := os.Stat(fullPath)
		if err != nil || info.IsDir() {
			return false
		}
		if info.Size() != entry.Size {
			return false
		}
		if info.ModTime().UnixNano() != entry.ModTimeUnixNano {
			sum, err := HashFileSHA256(fullPath)
			if err != nil || sum != entry.SHA256 {
				return false
			}
		}
	}

	return true
}
