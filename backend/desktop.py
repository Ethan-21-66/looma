"""
Continuum Standalone Desktop Window Launcher.

Starts the local FastAPI backend (serving the built `ui/dist` SPA) and opens
the workspace in a dedicated desktop window using:
  1. PyWebView (`pip install pywebview`) when available for a native OS window.
  2. Chromium/Chrome/Edge `--app=` standalone frameless window fallback.
  3. Default system browser as a final fallback.
"""

from __future__ import annotations

import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8000


def build_workspace_url(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> str:
    return f"http://{host}:{port}/"


def is_server_ready(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT, timeout: float = 0.6) -> bool:
    health_url = f"http://{host}:{port}/health"
    try:
        with urllib.request.urlopen(health_url, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


def wait_for_server(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT, max_wait: float = 12.0) -> bool:
    deadline = time.monotonic() + max_wait
    while time.monotonic() < deadline:
        if is_server_ready(host, port):
            return True
        time.sleep(0.25)
    return False


def _start_uvicorn_thread(host: str, port: int) -> threading.Thread:
    import uvicorn

    def _run() -> None:
        uvicorn.run("api.app:app", host=host, port=port, log_level="warning")

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()
    return thread


def _find_chromium_binary() -> str | None:
    system = platform.system()
    candidates: list[str] = []
    if system == "Darwin":
        candidates = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
    elif system == "Windows":
        program_files = [
            os.environ.get("PROGRAMFILES", r"C:\Program Files"),
            os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"),
            os.environ.get("LOCALAPPDATA", ""),
        ]
        for base in program_files:
            if not base:
                continue
            candidates.extend(
                [
                    str(Path(base) / "Google" / "Chrome" / "Application" / "chrome.exe"),
                    str(Path(base) / "Microsoft" / "Edge" / "Application" / "msedge.exe"),
                ]
            )
    else:
        for name in ("google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
            found = shutil.which(name)
            if found:
                return found

    for path in candidates:
        if Path(path).is_file():
            return path
    return None


def launch_desktop(host: str = DEFAULT_HOST, port: int = DEFAULT_PORT) -> int:
    url = build_workspace_url(host, port)
    started_locally = False

    if not is_server_ready(host, port):
        print(f"Starting Continuum backend on {host}:{port}...")
        _start_uvicorn_thread(host, port)
        started_locally = True
        if not wait_for_server(host, port):
            print("Error: Continuum backend did not become ready in time.", file=sys.stderr)
            return 1

    # 1. Native desktop window via PyWebView if installed
    try:
        import webview  # type: ignore[import-not-found]

        webview.create_window(
            "Continuum — Multi-AI Workspace",
            url,
            width=1280,
            height=820,
            min_size=(640, 520),
        )
        webview.start()
        return 0
    except ImportError:
        pass

    # 2. Standalone Chromium/Edge app window fallback with isolated profile (avoids SingletonLock)
    chromium = _find_chromium_binary()
    if chromium:
        import tempfile

        profile_dir = Path(os.environ.get("TMPDIR") or tempfile.gettempdir()) / "continuum-desktop-profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        print(f"Opening Continuum desktop app window via {Path(chromium).name}...")
        try:
            proc = subprocess.Popen(
                [
                    chromium,
                    f"--app={url}",
                    f"--user-data-dir={profile_dir}",
                    "--no-first-run",
                    "--no-default-browser-check",
                    "--window-size=1280,820",
                ]
            )
            time.sleep(0.8)
            if proc.poll() not in (None, 0):
                raise RuntimeError(f"Browser exited early with code {proc.returncode}")
            if started_locally:
                try:
                    proc.wait()
                except KeyboardInterrupt:
                    proc.terminate()
            return 0
        except Exception as exc:
            print(f"Standalone app window fallback failed ({exc}); opening default browser...")

    # 3. Standard browser fallback
    print(f"Opening Continuum in your default browser at {url}...")
    webbrowser.open(url)
    if started_locally:
        print("Backend is running in this terminal. Press Ctrl+C to stop.")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(launch_desktop())
