"""Cross-platform E2E test runner starting FastAPI + Next.js, executing Playwright, and cleaning process trees."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
WEB_DIR = ROOT / "apps" / "web"
API_DIR = ROOT / "apps" / "api"


def _wait_http(url: str, proc: subprocess.Popen, log_path: Path, timeout: float = 30.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            tail = log_path.read_text(encoding="utf-8", errors="replace")[-1500:] if log_path.exists() else ""
            raise RuntimeError(f"Server exited early ({proc.returncode}) for {url}:\n{tail}")
        try:
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
            with opener.open(url, timeout=1.5) as resp:
                if resp.status < 500:
                    return
        except Exception:
            time.sleep(0.35)
    tail = log_path.read_text(encoding="utf-8", errors="replace")[-1500:] if log_path.exists() else ""
    raise TimeoutError(f"Timed out waiting for {url}. Log:\n{tail}")


def _kill_tree(proc: subprocess.Popen) -> None:
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    else:
        proc.terminate()
    try:
        proc.wait(timeout=3)
    except subprocess.TimeoutExpired:
        proc.kill()


def main() -> int:
    data_dir = ROOT / "data" / "e2e_data"
    data_dir.mkdir(parents=True, exist_ok=True)
    api_log = data_dir / "api.log"
    web_log = data_dir / "web.log"

    env = os.environ.copy()
    env.setdefault("VERILENS_COMPUTE_PROFILE", "mock")
    env.setdefault("VERILENS_DATA_DIR", str(data_dir))
    env["DATABASE_URL"] = f"sqlite+aiosqlite:///{(data_dir / 'e2e.db').as_posix()}"

    api_fh = api_log.open("w", encoding="utf-8")
    web_fh = web_log.open("w", encoding="utf-8")

    popen_flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    py_exe = sys.executable

    api_proc = subprocess.Popen(
        [py_exe, "-m", "uvicorn", "app.main:app", "--app-dir", str(API_DIR), "--host", "127.0.0.1", "--port", "8000"],
        cwd=str(ROOT),
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=api_fh,
        stderr=subprocess.STDOUT,
        creationflags=popen_flags,
    )
    web_proc = subprocess.Popen(
        ["node", str(WEB_DIR / "node_modules" / "next" / "dist" / "bin" / "next"), "start", "--port", "3000"],
        cwd=str(WEB_DIR),
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=web_fh,
        stderr=subprocess.STDOUT,
        creationflags=popen_flags,
    )

    try:
        _wait_http("http://127.0.0.1:8000/health", api_proc, api_log, timeout=30.0)
        _wait_http("http://127.0.0.1:3000", web_proc, web_log, timeout=30.0)
        pw_cli = WEB_DIR / "node_modules" / "@playwright" / "test" / "cli.js"
        res = subprocess.run(["node", str(pw_cli), "test"], cwd=str(WEB_DIR), env=env, check=False)
        return res.returncode
    finally:
        _kill_tree(web_proc)
        _kill_tree(api_proc)
        api_fh.close()
        web_fh.close()


if __name__ == "__main__":
    sys.exit(main())
