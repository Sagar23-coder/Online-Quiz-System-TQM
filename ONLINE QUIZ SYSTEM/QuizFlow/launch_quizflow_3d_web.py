"""Launch the redesigned QuizFlow web frontend locally, not the legacy desktop GUI.

The server binds to localhost, chooses an available port to avoid opening stale
servers from other folders, opens the new landing page, and stays alive until
closed. This makes double-clicking START_QUIZFLOW.bat match UI screenshots.
"""

import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path

HERE = Path(__file__).resolve().parent
BACKEND = HERE / "backend"


def find_available_port():
    for port in range(8765, 8795):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            return port
    raise RuntimeError("No available port in range 8765-8794")


def main():
    port = find_available_port()
    url = f"http://127.0.0.1:{port}/?quizflow_design=midnight-teal"
    cmd = [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port)]
    print("=" * 62, flush=True)
    print("QuizFlow - 3D BLUE / TEAL WEB EDITION", flush=True)
    print("Opening the browser UI, not the old CustomTkinter desktop app.", flush=True)
    print(f"Website: {url}", flush=True)
    print(f"Login:   http://127.0.0.1:{port}/login", flush=True)
    print("Stop: Ctrl+C or close this window.", flush=True)
    print("=" * 62, flush=True)
    try:
        process = subprocess.Popen(cmd, cwd=str(BACKEND))
    except OSError as exc:
        print(f"Could not start Python/FastAPI: {exc}", flush=True)
        return 1
    try:
        health_url = f"http://127.0.0.1:{port}/health"
        started = False
        for _ in range(50):
            if process.poll() is not None:
                print(f"Backend exited with code {process.returncode}.", flush=True)
                return process.returncode or 1
            try:
                with urllib.request.urlopen(health_url, timeout=1.0) as response:
                    if response.status == 200:
                        started = True
                        break
            except (OSError, urllib.error.URLError):
                pass
            time.sleep(0.3)
        if not started:
            print("Backend could not become ready; inspect the server log above.", flush=True)
            return 1
        print("The 3D WEB UI is ready. Opening your default browser...", flush=True)
        webbrowser.open(url)
        return process.wait()
    except KeyboardInterrupt:
        print("\nClosing QuizFlow local web server...", flush=True)
        return 0
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=4)
            except subprocess.TimeoutExpired:
                process.kill()


if __name__ == "__main__":
    raise SystemExit(main())
