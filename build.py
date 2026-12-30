import os
import shutil
import subprocess
import sys
import json
import time
from datetime import datetime
import urllib.request
import tarfile

RESET = "\x1b[0m"
DIM = "\x1b[2m"

BADGES = {
    "INFO": "\x1b[44;30;1m INFO \x1b[0m",
    "WARN": "\x1b[43;30;1m WARN \x1b[0m",
    "ERROR": "\x1b[41;97;1m ERROR \x1b[0m",
    "SUCCESS": "\x1b[42;30;1m SUCCESS \x1b[0m",
}

def format_time():
    now = datetime.now()
    return f"{now.hour:02d}:{now.minute:02d}:{now.second:02d}"

def format_message(level, meta, message=None):
    t = format_time()
    lvl_key = level.upper()
    badge = BADGES.get(lvl_key, f"[{lvl_key}]")

    if isinstance(meta, str):
        return f"{DIM}[{t}]{RESET} {badge} {meta}"

    extra = f" {DIM}{json.dumps(meta)}{RESET}" if meta and len(meta) > 0 else ""
    msg = f"{message}" if message else ""
    return f"{DIM}[{t}]{RESET} {badge} {msg}{extra}".rstrip()

def log_info(meta, message=None):
    print(format_message("INFO", meta, message))

def log_warn(meta, message=None):
    print(format_message("WARN", meta, message), file=sys.stderr)

def log_error(meta, message=None):
    print(format_message("ERROR", meta, message), file=sys.stderr)

def log_success(meta, message=None):
    print(format_message("SUCCESS", meta, message))

def run_command(cmd, check=True):
    if isinstance(cmd, list):
        res = subprocess.run(cmd)
    else:
        res = subprocess.run(cmd, shell=True)
    if check and res.returncode != 0:
        sys.exit(res.returncode)
    return res.returncode

def ensure_docker():
    if shutil.which("docker") is None:
        log_error("Docker is not installed or not found in PATH.")
        sys.exit(1)
    code = subprocess.run(["docker", "info"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode
    if code != 0:
        log_error("Docker daemon is not running.")
        sys.exit(1)

def ensure_native_addon(app_dir):
    os.makedirs(app_dir, exist_ok=True)
    target_node = os.path.join(app_dir, "gpuix-native.win32-x64-msvc.node")

    npm_pkg_node = os.path.join("node_modules", "@gpuix", "native-win32-x64-msvc", "gpuix-native.win32-x64-msvc.node")
    if os.path.exists(npm_pkg_node):
        shutil.copyfile(npm_pkg_node, target_node)
        log_info("Copied gpuix-native.win32-x64-msvc.node to dist/app/.")
        return

    if os.path.exists(target_node) and os.path.getsize(target_node) > 1024 * 1024:
        return

    version = "0.11.0"
    try:
        with open("package.json", "r", encoding="utf-8") as f:
            pkg = json.load(f)
        raw_ver = pkg.get("devDependencies", {}).get("@gpuix/native-win32-x64-msvc", "")
        if isinstance(raw_ver, str) and raw_ver.strip():
            version = raw_ver.strip().lstrip("^~")
    except Exception as exc:
        log_warn(f"Failed reading package.json for native addon version, using {version}: {exc}")

    tarball_url = f"https://registry.npmjs.org/@gpuix/native-win32-x64-msvc/-/native-win32-x64-msvc-{version}.tgz"
    log_info(f"Downloading Windows native addon from {tarball_url}...")
    tmp_tar = os.path.join(app_dir, "addon.tgz")
    urllib.request.urlretrieve(tarball_url, tmp_tar)

    with tarfile.open(tmp_tar, "r:gz") as tar:
        for member in tar.getmembers():
            if member.name.endswith(".node"):
                member.name = os.path.basename(member.name)
                tar.extract(member, path=app_dir)
                break

    if os.path.exists(tmp_tar):
        os.remove(tmp_tar)
    log_info("Windows native addon prepared successfully.")

def build_go_binaries(root_dir, dist_dir, app_dir, version):
    if shutil.which("go") is None:
        log_warn("Go is not installed; skipping raf-launcher.exe (bootstrapper) and raf-settings.exe builds.")
        return

    api_url = (
        os.environ.get("PROD_API_URL", "").strip()
        or os.environ.get("API_URL", "").strip()
        or "https://raf-game.com"
    ).rstrip("/")

    updater_dir = os.path.join(root_dir, "packages", "raf-updater")
    if os.path.isdir(updater_dir):
        log_info("Building Go bootstrapper/updater (dist/raf-launcher.exe)...")
        env = os.environ.copy()
        syso_path = os.path.join(updater_dir, "rsrc_windows_amd64.syso")
        ico_path = os.path.join(root_dir, "assets", "icon.ico")
        subprocess.run(
            ["go", "run", "./cmd/genicon", "-ico", ico_path, "-out", syso_path],
            cwd=updater_dir,
            check=True,
        )
        env["CGO_ENABLED"] = "0"
        env["GOOS"] = "windows"
        env["GOARCH"] = "amd64"
        ldflags = f"-s -w -H=windowsgui -X main.builtVersion={version} -X main.defaultAPIURL={api_url}"
        subprocess.run(
            ["go", "build", f"-ldflags={ldflags}", "-o", os.path.join(dist_dir, "raf-launcher.exe"), "."],
            cwd=updater_dir,
            env=env,
            check=True,
        )

    settings_dir = os.path.join(root_dir, "packages", "raf-settings")
    if os.path.isdir(settings_dir):
        log_info("Building Go settings CLI (dist/app/bin/raf-settings.exe)...")
        bin_dir = os.path.join(app_dir, "bin")
        os.makedirs(bin_dir, exist_ok=True)
        env = os.environ.copy()
        env["CGO_ENABLED"] = "0"
        env["GOOS"] = "windows"
        env["GOARCH"] = "amd64"
        subprocess.run(
            ["go", "build", "-ldflags=-s -w", "-o", os.path.join(bin_dir, "raf-settings.exe"), "."],
            cwd=settings_dir,
            env=env,
            check=True,
        )

def main():
    ensure_docker()
    root_dir = os.path.abspath(os.path.dirname(__file__))
    dist_dir = os.path.join(root_dir, "dist")
    app_dir = os.path.join(dist_dir, "app")
    build_dir = os.path.join(dist_dir, "build")
    os.makedirs(dist_dir, exist_ok=True)
    os.makedirs(app_dir, exist_ok=True)
    os.makedirs(build_dir, exist_ok=True)

    ensure_native_addon(app_dir)

    version = "0.0.0"
    try:
        with open(os.path.join(root_dir, "package.json"), "r", encoding="utf-8") as f:
            version = json.load(f).get("version", "0.0.0")
    except Exception:
        pass

    build_go_binaries(root_dir, dist_dir, app_dir, version)

    is_release = os.environ.get("RELEASE", "0") in ("1", "true", "TRUE")
    deno_extra_flags = "--no-terminal" if is_release else ""
    build_mode = "prod" if is_release else "dev"
    log_info(f"Build target mode: {'RELEASE (no-terminal)' if is_release else 'DEV (console enabled)'}")

    log_info("Generating version...")
    run_command(["bun", "run", "scripts/generate-version.js"])

    log_info(f"Bundling JS via scripts/build-bundle.js (--mode={build_mode})...")
    run_command(["bun", "run", "scripts/build-bundle.js", f"--mode={build_mode}"])

    cache_bust = str(int(time.time()))
    image_name = "bungpuix-raf-builder"
    log_info("Building Docker image...")
    run_command([
        "docker", "build",
        "--build-arg", f"CACHE_BUST={cache_bust}",
        "--build-arg", f"DENO_FLAGS={deno_extra_flags}",
        "-t", image_name,
        "-f", "Dockerfile",
        "."
    ])

    log_info("Compiling Windows binary inside container...")
    run_command(["docker", "run", "--rm", "-v", f"{dist_dir}:/dist", image_name])

    if os.path.exists(build_dir):
        shutil.rmtree(build_dir)

    log_success("Build complete: dist/raf-launcher.exe + dist/app/raf-core.exe + dist/app/gpuix-native.win32-x64-msvc.node")

if __name__ == "__main__":
    main()
