"""Desktop launcher: the API on a local port plus a native window showing the UI.

    python -m kalimba_flow.desktop            # desktop window
    python -m kalimba_flow.desktop --serve    # server only, open http://127.0.0.1:8765 in a browser
"""

from __future__ import annotations

import argparse
import socket
import threading
import time

import uvicorn

from .api import app

DEFAULT_PORT = 8765


class JsApi:
    """Functions the page can call as window.pywebview.api.*"""

    def __init__(self) -> None:
        self.window = None

    def save_file(self, name: str, content: str) -> str | None:
        import webview

        result = self.window.create_file_dialog(webview.FileDialog.SAVE, save_filename=name)
        if not result:
            return None
        path = result if isinstance(result, str) else result[0]
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        return path


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def wait_until_listening(port: int, timeout: float = 10) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) == 0:
                return
        time.sleep(0.05)
    raise RuntimeError("the local server did not start")


def main() -> None:
    parser = argparse.ArgumentParser(description="Kalimba Flow converter")
    parser.add_argument("--serve", action="store_true", help="run the server only, without a window")
    parser.add_argument("--port", type=int, default=None)
    args = parser.parse_args()

    if args.serve:
        uvicorn.run(app, host="127.0.0.1", port=args.port or DEFAULT_PORT)
        return

    import webview

    port = args.port or free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    threading.Thread(target=server.run, daemon=True).start()
    wait_until_listening(port)

    js_api = JsApi()
    js_api.window = webview.create_window(
        "Kalimba Flow", f"http://127.0.0.1:{port}/", js_api=js_api, width=1280, height=820, min_size=(900, 600)
    )
    webview.start()
    server.should_exit = True


if __name__ == "__main__":
    main()
