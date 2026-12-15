"""End-to-end checks. Run as python -m tests.restart from the project root."""

import os
import subprocess
import sys
import tempfile
import time

import httpx


def run(*args):
    subprocess.run([sys.executable, *args], check=True)


def rehearse():
    with tempfile.TemporaryDirectory() as path:
        os.environ["TUTOR_DATA"] = path
        run("memory.py", "seed")
        run("memory.py", "seed")
        run("memory.py", "verify")
        for stage in ("initial", "restart", "volume", "persistence", "disabled"):
            env = dict(os.environ, DISABLE_RECALL="1" if stage == "disabled" else "0")
            with httpx.Client(timeout=2) as client:
                try:
                    client.get("http://127.0.0.1:8001/health")
                except httpx.ConnectError:
                    pass
                else:
                    raise RuntimeError("Port 8001 is occupied")
                server = subprocess.Popen(
                    [sys.executable, "-m", "uvicorn", "main:app", "--port", "8001"],
                    env=env,
                )
                try:
                    for _ in range(90):
                        if server.poll() is not None:
                            raise RuntimeError("server exited")
                        try:
                            if client.get("http://127.0.0.1:8001/health").is_success:
                                break
                        except httpx.ConnectError:
                            time.sleep(1)
                    else:
                        raise TimeoutError("server startup")
                    run("-m", "tests.live", stage)
                finally:
                    server.terminate()
                    server.wait(timeout=120)


if __name__ == "__main__":
    rehearse()
