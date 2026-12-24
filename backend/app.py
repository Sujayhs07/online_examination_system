import json
import os
import sys
import urllib.parse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from config import DB_LOCK, FRONTEND_DIR  # noqa: E402
from database import get_connection, init_db  # noqa: E402
from routes import handle_get, handle_mutation, json_response  # noqa: E402


class ExamRequestHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        parsed = urllib.parse.urlparse(path)
        clean = urllib.parse.unquote(parsed.path)
        if clean == "/" or not clean.startswith("/"):
            clean = "/index.html"
        rel = clean.lstrip("/")
        candidate = os.path.normpath(os.path.join(FRONTEND_DIR, rel))
        if not candidate.startswith(FRONTEND_DIR):
            return os.path.join(FRONTEND_DIR, "index.html")
        if not os.path.exists(candidate) or os.path.isdir(candidate):
            return os.path.join(FRONTEND_DIR, "index.html")
        return candidate

    def log_message(self, format: str, *args) -> None:
        return

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            return super().do_GET()

        query = urllib.parse.parse_qs(parsed.query)
        with DB_LOCK:
            conn = get_connection()
            try:
                handle_get(self, conn, parsed.path, query)
            finally:
                conn.close()

    def do_POST(self) -> None:
        self._dispatch_mutation("POST")

    def do_PUT(self) -> None:
        self._dispatch_mutation("PUT")

    def do_DELETE(self) -> None:
        self._dispatch_mutation("DELETE")

    def _dispatch_mutation(self, method: str) -> None:
        parsed = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
        except Exception:
            return json_response(self, HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})

        with DB_LOCK:
            conn = get_connection()
            try:
                handle_mutation(self, conn, method, parsed.path, body)
            finally:
                conn.close()


def run_server(port: int = 8080) -> None:
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", port), ExamRequestHandler)
    print(f"SecureExam server running at http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    run_server(port)
