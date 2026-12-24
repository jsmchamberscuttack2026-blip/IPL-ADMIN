"""Dedicated 2nd server for the IPL Auction Admin Panel (no login required)."""
import base64
import json
import mimetypes
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from db_turso import TursoClient

ROOT = Path(__file__).resolve().parent


def load_env():
    env_path = ROOT / ".env"
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip())


load_env()

ADMIN_PORT = int(os.environ.get("ADMIN_PORT", "5556"))
MAIN_PORT = int(os.environ.get("PORT", "5555"))
MAIN_GAME_URL = os.environ.get("MAIN_GAME_URL", f"http://127.0.0.1:{MAIN_PORT}/")
TURSO_URL = os.environ.get("TURSO_DATABASE_URL", "")
TURSO_TOKEN = os.environ.get("TURSO_AUTH_TOKEN", "")

db = TursoClient(TURSO_URL, TURSO_TOKEN)
try:
    if TURSO_URL and TURSO_TOKEN:
        db.init_schema()
        print("[AdminDB] Connected to Turso & verified schema.")
except Exception as exc:
    print(f"[AdminDB] Warning: Turso init_schema failed ({exc})")


class AdminHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        print(f"[AdminHTTP] {self.address_string()} - {fmt % args}")

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 10_000_000:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def _resolve_path(self):
        parsed = urlparse(self.path)
        qs = parse_qs(parsed.query)
        if "img" in qs and qs["img"]:
            return "/api/img/" + qs["img"][0].lstrip("/")
        if "route" in qs and qs["route"]:
            return "/api/admin/" + qs["route"][0].lstrip("/")
        return parsed.path

    def _serve_db_image(self, img_id: str):
        try:
            img_id = img_id.split("?", 1)[0].strip("/")
            data_url = db.get_image(img_id)
            if not data_url or "," not in data_url:
                self.send_error(404, "Image not found")
                return
            header, b64 = data_url.split(",", 1)
            ctype = header[5:].split(";", 1)[0] if (header.startswith("data:") and ";" in header) else "image/webp"
            b64_clean = b64.strip()
            b64_clean += "=" * (-len(b64_clean) % 4)
            raw = base64.b64decode(b64_clean)
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "public, max-age=31536000")
            self.end_headers()
            self.wfile.write(raw)
        except Exception as exc:
            self.send_error(500, f"Image error: {exc}")

    def do_GET(self):
        path = self._resolve_path()

        if path.startswith("/api/img/"):
            return self._serve_db_image(path[len("/api/img/"):])

        if path == "/api/admin/users":
            return self._send_json(200, {"users": db.list_users()})

        if path == "/api/admin/data":
            players = db.get_admin_config("players")
            baskets_cfg = db.get_admin_config("baskets") or {"baskets": {}, "sequence": []}
            logos = db.get_admin_config("logos") or {}
            policy = db.get_admin_config("policy") or ""
            return self._send_json(200, {
                "players": players,
                "baskets": baskets_cfg.get("baskets", {}),
                "sequence": baskets_cfg.get("sequence", []),
                "logos": logos,
                "policy": policy,
                "mainGameUrl": MAIN_GAME_URL,
            })

        if path in ("/", "", "/admin", "/admin/"):
            rel = "admin/index.html"
        else:
            rel = path.lstrip("/")

        # Allow only admin/* and assets/*; block .env, *.py, etc.
        if not (rel.startswith("admin/") or rel.startswith("assets/")) or ".." in rel:
            self.send_error(403, "Forbidden")
            return

        target = (ROOT / rel).resolve()
        if not str(target).startswith(str(ROOT)) or not target.is_file():
            self.send_error(404, "Not Found")
            return

        ctype, _ = mimetypes.guess_type(str(target))
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = self._resolve_path()
        try:
            body = self._read_json()
        except Exception:
            return self._send_json(400, {"error": "Invalid JSON body"})

        if path == "/api/admin/players":
            players = body.get("players")
            if not isinstance(players, list):
                return self._send_json(400, {"error": "players must be a list"})
            db.set_admin_config("players", players)
            return self._send_json(200, {"ok": True, "count": len(players)})

        if path == "/api/admin/baskets":
            baskets = body.get("baskets") or {}
            sequence = body.get("sequence") or []
            # Enforce rule: a player in one basket cannot appear in another basket
            seen = set()
            clean_baskets = {}
            ordered_keys = list(sequence) + [k for k in baskets.keys() if k not in sequence]
            for b_name in ordered_keys:
                unique_ids = []
                for pid in (baskets.get(b_name) or []):
                    if pid not in seen and len(unique_ids) < 15:
                        seen.add(pid)
                        unique_ids.append(pid)
                clean_baskets[b_name] = unique_ids
            db.set_admin_config("baskets", {"baskets": clean_baskets, "sequence": sequence})
            return self._send_json(200, {"ok": True, "baskets": clean_baskets})

        if path == "/api/admin/logos":
            logos = body.get("logos") or {}
            db.set_admin_config("logos", logos)
            return self._send_json(200, {"ok": True})

        if path == "/api/admin/policy":
            policy = str(body.get("policy", "")).strip()
            db.set_admin_config("policy", policy)
            return self._send_json(200, {"ok": True})

        if path == "/api/admin/users/delete":
            uid = str(body.get("userId", "")).strip()
            if not uid:
                return self._send_json(400, {"error": "Missing userId"})
            db.delete_user(uid)
            return self._send_json(200, {"ok": True})

        if path == "/api/admin/upload":
            data_url = str(body.get("dataUrl", ""))
            filename = str(body.get("filename", "player.webp"))
            if not data_url.startswith("data:image/") or "," not in data_url:
                return self._send_json(400, {"error": "Invalid image data"})
            safe_stem = re.sub(r"[^a-zA-Z0-9_-]", "_", Path(filename).stem)[:24] or "img"
            img_id = f"{safe_stem}_{int(time.time() * 1000)}"
            db.save_image(img_id, data_url)
            return self._send_json(200, {"url": f"/api/img/{img_id}"})

        return self._send_json(404, {"error": "Unknown API route"})


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", ADMIN_PORT), AdminHandler)
    print(f"[AdminServer] IPL Auction Admin Panel running at http://127.0.0.1:{ADMIN_PORT}/")
    srv.serve_forever()
