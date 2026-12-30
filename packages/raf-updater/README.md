# raf-updater (Go Bootstrapper & Auto-Updater)

Lightweight Windows bootstrapper compiled as `raf-launcher.exe`.

## Responsibilities
- Checks for updates against `<API_URL>/launcher/info?type=portable` (with fallback to GitHub Releases API).
- Maintains a compact binary integrity cache (`updater-state.bin`) with CRC32 and SHA-256 hashes next to `raf-launcher.exe`.
- Atomically swaps `app/` (`app_new` -> `app`, rollback via `app_old`) and self-updates `raf-launcher.exe` via `.old` rename.
- Cleans up legacy v2.2.0 root artifacts (`gpuix-native.win32-x64-msvc.node`, `bin/raf-settings.exe`, `_internal/`).
- Uses native Win32 progress UI and `ShellExecuteW("runas")` UAC elevation only when updating a protected directory (no `.bat` or PowerShell).
- Launches `app/raf-core.exe` with a bootstrapper handoff token (dropping back to the Explorer shell token after UAC elevation).

## Build
```bash
cd packages/raf-updater
go run ./cmd/genicon -ico ../../assets/icon.ico -out rsrc_windows_amd64.syso
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build \
  -ldflags="-s -w -H=windowsgui -X main.builtVersion=2.2.0 -X main.defaultAPIURL=https://raf-game.com" \
  -o ../../dist/raf-launcher.exe .
```
