"""Standalone Python HTTP/Flask server entrypoint for NIRVĀHA."""

from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .bridge import BridgeRuntime

try:
    from flask import Flask, jsonify, request  # type: ignore
    HAS_FLASK = True
except ImportError:
    HAS_FLASK = False


def run_standalone(host: str = "127.0.0.1", port: int = 5050) -> None:
    runtime = BridgeRuntime()

    if HAS_FLASK:
        app = Flask(__name__)

        @app.get("/api/state")
        def get_state():
            return jsonify(runtime.handle({"cmd": "state"}))

        @app.post("/api/step")
        def post_step():
            body = request.get_json(silent=True) or {}
            return jsonify(runtime.handle({"cmd": "step", "args": body}))

        @app.post("/api/compare")
        def post_compare():
            body = request.get_json(silent=True) or {}
            return jsonify(runtime.handle({"cmd": "compare", "args": body}))

        app.run(host=host, port=port)
        return

    class Handler(BaseHTTPRequestHandler):
        def _send_json(self, code: int, obj: dict) -> None:
            raw = json.dumps(obj).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_GET(self) -> None:
            if self.path == "/api/state":
                self._send_json(200, runtime.handle({"cmd": "state"}))
            elif self.path == "/api/vision":
                self._send_json(200, runtime.handle({"cmd": "vision"}))
            else:
                self._send_json(404, {"error": "Not found"})

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            body = json.loads(raw.decode("utf-8"))
            cmd = self.path.replace("/api/", "")
            self._send_json(200, runtime.handle({"cmd": cmd, "args": body}))

    server = ThreadingHTTPServer((host, port), Handler)
    print(f"NIRVĀHA standalone Python API listening on http://{host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run_standalone()
