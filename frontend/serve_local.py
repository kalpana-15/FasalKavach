"""
Lightweight SPA + /api proxy server for the compiled FasalKavach frontend (dist/).
Used when running locally on Windows without native Vite/Rollup bindings.
"""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
import os
from pathlib import Path
import sys
import threading
import urllib.error
import urllib.request

DIST_DIR = Path(__file__).resolve().parent / "dist"
API_TARGET = os.getenv("API_TARGET", "http://127.0.0.1:8000").rstrip("/")

MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
}


class SpaProxyHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        return

    def _is_api_path(self, path: str) -> bool:
        return path == "/api" or path.startswith("/api/") or path.startswith("/a/")

    def _proxy_to_backend(self, method: str):
        target_url = f"{API_TARGET}{self.path}"
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length > 0 else None

        forward_headers = {}
        for key in ("Content-Type", "Authorization", "Accept"):
            val = self.headers.get(key)
            if val:
                forward_headers[key] = val

        req = urllib.request.Request(
            target_url,
            data=body,
            headers=forward_headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                payload = resp.read()
                self.send_response(resp.status)
                for k, v in resp.headers.items():
                    if k.lower() in ("transfer-encoding", "connection", "content-length"):
                        continue
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)
        except urllib.error.HTTPError as err:
            payload = err.read()
            self.send_response(err.code)
            for k, v in err.headers.items():
                if k.lower() in ("transfer-encoding", "connection", "content-length"):
                    continue
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except Exception as exc:
            err_body = f'{{"error":"Backend unreachable: {exc}"}}'.encode("utf-8")
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(err_body)))
            self.end_headers()
            self.wfile.write(err_body)

    def _serve_static(self, head_only: bool = False):
        clean_path = self.path.split("?", 1)[0].split("#", 1)[0]
        rel = clean_path.lstrip("/")
        candidate = (DIST_DIR / rel).resolve() if rel else (DIST_DIR / "index.html")

        try:
            candidate.relative_to(DIST_DIR.resolve())
        except ValueError:
            candidate = DIST_DIR / "index.html"

        if not candidate.exists() or not candidate.is_file():
            # Keep asset/API missing requests as 404, fall back SPA routes to index.html
            if "." in Path(rel).name:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            candidate = DIST_DIR / "index.html"

        suffix = candidate.suffix.lower()
        content_type = (
            MIME_OVERRIDES.get(suffix)
            or mimetypes.guess_type(str(candidate))[0]
            or "application/octet-stream"
        )
        data = candidate.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        if candidate.name == "sw.js":
            self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if not head_only:
            self.wfile.write(data)

    def do_OPTIONS(self):
        if self._is_api_path(self.path):
            self._proxy_to_backend("OPTIONS")
            return
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        if self._is_api_path(self.path):
            self._proxy_to_backend("GET")
            return
        self._serve_static(head_only=False)

    def do_HEAD(self):
        self._serve_static(head_only=True)

    def do_POST(self):
        if self._is_api_path(self.path):
            self._proxy_to_backend("POST")
            return
        self.send_response(405)
        self.send_header("Content-Length", "0")
        self.end_headers()


def run_server(ports):
    if not DIST_DIR.exists():
        raise SystemExit(f"Missing dist directory at {DIST_DIR}. Run Vite build first.")

    servers = []
    for port in ports:
        srv = ThreadingHTTPServer(("0.0.0.0", port), SpaProxyHandler)
        servers.append((port, srv))
        print(f"FasalKavach frontend serving {DIST_DIR} on http://localhost:{port} (proxy {API_TARGET})")

    threads = []
    for _, srv in servers:
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        threads.append(t)

    try:
        for t in threads:
            t.join()
    except KeyboardInterrupt:
        for _, srv in servers:
            srv.shutdown()


if __name__ == "__main__":
    raw_ports = sys.argv[1:] or [os.getenv("PORT", "5173")]
    run_server([int(p) for p in raw_ports])
