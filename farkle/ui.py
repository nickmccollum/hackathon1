"""Pywebview-hosted Farkle UI. The full game runs inside the window."""

from __future__ import annotations

import contextlib
import functools
import http.server
import os
import sys
import tempfile
import threading
from importlib.resources import files
from pathlib import Path

from farkle.api import GameApi

_STATIC_FILES = ("app.html", "app.css", "app.js")


def _copy_static_to(dest: Path) -> None:
    package = files("farkle.static")
    for name in _STATIC_FILES:
        content = package.joinpath(name).read_bytes()
        (dest / name).write_bytes(content)


def _make_handler(directory: str):
    class _Handler(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args, **kwargs):  # noqa: D401 - silence request log
            return

        def end_headers(self):  # noqa: D401 - disable caching so code changes show
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

    return functools.partial(_Handler, directory=directory)


def _start_server(directory: str) -> tuple[http.server.ThreadingHTTPServer, int]:
    handler = _make_handler(directory)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def start_ui(opponents: int = 1, seed: int | None = None) -> int:
    try:
        import webview
    except ImportError:
        print(
            "pywebview is required to run Farkle. Install with: pip install -r requirements.txt",
            file=sys.stderr,
        )
        return 1

    api = GameApi(seed=seed)
    api.new_game(opponents=opponents)

    tmpdir = Path(tempfile.mkdtemp(prefix="farkle_ui_"))
    httpd: http.server.ThreadingHTTPServer | None = None
    try:
        _copy_static_to(tmpdir)
        httpd, port = _start_server(str(tmpdir))

        debug = os.environ.get("FARKLE_DEBUG") == "1"
        webview.create_window(
            "Farkle",
            url=f"http://127.0.0.1:{port}/app.html",
            width=1180,
            height=760,
            resizable=True,
            min_size=(960, 640),
            background_color="#14161d",
            js_api=api,
        )
        webview.start(debug=debug)
        return 0
    except Exception as e:
        print(f"UI failed to start: {e}", file=sys.stderr)
        return 1
    finally:
        if httpd is not None:
            with contextlib.suppress(Exception):
                httpd.shutdown()
                httpd.server_close()
        with contextlib.suppress(Exception):
            for p in tmpdir.iterdir():
                p.unlink(missing_ok=True)
            tmpdir.rmdir()
