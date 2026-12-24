"""Turso (libSQL) HTTP Pipeline database client for IPL Auction Game."""
import json
import os
import time
import urllib.error
import urllib.request


class TursoClient:
    """Lightweight client for Turso /v2/pipeline HTTP API."""

    def __init__(self, url: str, token: str):
        self.base_url = url.replace("libsql://", "https://").rstrip("/")
        self.endpoint = f"{self.base_url}/v2/pipeline"
        self.token = token
        self._mem_users = {}
        self._mem_games = {}
        self._mem_rooms = {}

    def _arg(self, val):
        if val is None:
            return {"type": "null"}
        if isinstance(val, int):
            return {"type": "integer", "value": str(val)}
        if isinstance(val, float):
            return {"type": "float", "value": val}
        return {"type": "text", "value": str(val)}

    def execute(self, sql: str, params=None):
        """Execute a single SQL statement against Turso and return rows as dicts."""
        stmt = {"sql": sql}
        if params:
            stmt["args"] = [self._arg(p) for p in params]
        payload = json.dumps({"requests": [{"type": "execute", "stmt": stmt}, {"type": "close"}]}).encode("utf-8")
        req = urllib.request.Request(
            self.endpoint,
            data=payload,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        res = data["results"][0]
        if res.get("type") == "error":
            raise RuntimeError(res["error"].get("message", "Turso query error"))

        result = res["response"]["result"]
        cols = [c["name"] for c in result.get("cols", [])]
        rows = []
        for raw_row in result.get("rows", []):
            row = {}
            for i, cell in enumerate(raw_row):
                t = cell.get("type")
                v = cell.get("value")
                if t == "null":
                    row[cols[i]] = None
                elif t == "integer":
                    row[cols[i]] = int(v)
                elif t == "float":
                    row[cols[i]] = float(v)
                else:
                    row[cols[i]] = v
            rows.append(row)
        return rows

    def init_schema(self):
        """Create required tables in Turso if they do not exist."""
        statements = [
            """CREATE TABLE IF NOT EXISTS ipl_users (
                user_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                password_hash TEXT NOT NULL,
                age INTEGER NOT NULL,
                privacy_accepted INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ipl_games (
                user_id TEXT PRIMARY KEY,
                state_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ipl_rooms (
                room_code TEXT PRIMARY KEY,
                host_id TEXT NOT NULL,
                state_json TEXT NOT NULL,
                msg TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ipl_admin_config (
                cfg_key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ipl_images (
                img_id TEXT PRIMARY KEY,
                data_url TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )""",
        ]
        for sql in statements:
            self.execute(sql)
        try:
            self.execute("ALTER TABLE ipl_users ADD COLUMN email TEXT NOT NULL DEFAULT ''")
        except Exception:
            pass

    # ---------- Users ----------
    def get_user(self, user_id: str):
        try:
            rows = self.execute(
                "SELECT user_id, name, email, password_hash, age, privacy_accepted, created_at FROM ipl_users WHERE user_id = ?",
                [user_id],
            )
            return rows[0] if rows else None
        except Exception:
            return self._mem_users.get(user_id)

    def create_user(self, user_id: str, name: str, email: str, password_hash: str, age: int):
        now = int(time.time())
        rec = {
            "user_id": user_id,
            "name": name,
            "email": email,
            "password_hash": password_hash,
            "age": age,
            "privacy_accepted": 1,
            "created_at": now,
        }
        self._mem_users[user_id] = rec
        try:
            self.execute(
                "INSERT INTO ipl_users (user_id, name, email, password_hash, age, privacy_accepted, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)",
                [user_id, name, email, password_hash, age, now],
            )
        except Exception as e:
            if "UNIQUE" in str(e).upper():
                raise ValueError("That User ID is already taken.")
            raise

    def list_users(self):
        try:
            return self.execute(
                "SELECT user_id, name, email, age, created_at FROM ipl_users ORDER BY created_at DESC"
            )
        except Exception:
            return list(self._mem_users.values())

    def delete_user(self, user_id: str):
        self._mem_users.pop(user_id, None)
        self._mem_games.pop(user_id, None)
        self.execute("DELETE FROM ipl_users WHERE user_id = ?", [user_id])
        try:
            self.execute("DELETE FROM ipl_games WHERE user_id = ?", [user_id])
        except Exception:
            pass

    # ---------- Games ----------
    def get_game(self, user_id: str):
        try:
            rows = self.execute("SELECT state_json FROM ipl_games WHERE user_id = ?", [user_id])
            if rows and rows[0]["state_json"]:
                return json.loads(rows[0]["state_json"])
            return None
        except Exception:
            return self._mem_games.get(user_id)

    def save_game(self, user_id: str, state):
        now = int(time.time())
        if state is None:
            self._mem_games.pop(user_id, None)
            try:
                self.execute("DELETE FROM ipl_games WHERE user_id = ?", [user_id])
            except Exception:
                pass
            return
        raw = json.dumps(state)
        self._mem_games[user_id] = state
        self.execute(
            """INSERT INTO ipl_games (user_id, state_json, updated_at) VALUES (?, ?, ?)
               ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at""",
            [user_id, raw, now],
        )

    # ---------- Friends Rooms ----------
    def save_room(self, room_code: str, host_id: str, state: dict, msg: str):
        now = int(time.time())
        raw = json.dumps(state)
        self._mem_rooms[room_code] = {"room_code": room_code, "host_id": host_id, "S": state, "msg": msg, "updated_at": now}
        self.execute(
            """INSERT INTO ipl_rooms (room_code, host_id, state_json, msg, updated_at) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(room_code) DO UPDATE SET state_json = excluded.state_json, msg = excluded.msg, updated_at = excluded.updated_at""",
            [room_code, host_id, raw, msg, now],
        )

    def get_room(self, room_code: str):
        try:
            rows = self.execute(
                "SELECT room_code, host_id, state_json, msg, updated_at FROM ipl_rooms WHERE room_code = ?",
                [room_code],
            )
            if not rows:
                return None
            r = rows[0]
            return {
                "room_code": r["room_code"],
                "host_id": r["host_id"],
                "S": json.loads(r["state_json"]),
                "msg": r["msg"],
                "updated_at": r["updated_at"],
            }
        except Exception:
            return self._mem_rooms.get(room_code)

    # ---------- Admin Config (Players, Baskets, Sequence) ----------
    def get_all_admin_config(self):
        try:
            rows = self.execute("SELECT cfg_key, value_json FROM ipl_admin_config")
            out = {}
            for r in rows:
                if r.get("value_json"):
                    out[r["cfg_key"]] = json.loads(r["value_json"])
            return out
        except Exception:
            return getattr(self, "_mem_admin", {})

    def get_admin_config(self, cfg_key: str):
        try:
            rows = self.execute("SELECT value_json FROM ipl_admin_config WHERE cfg_key = ?", [cfg_key])
            if rows and rows[0]["value_json"]:
                return json.loads(rows[0]["value_json"])
            return None
        except Exception:
            return getattr(self, "_mem_admin", {}).get(cfg_key)

    def set_admin_config(self, cfg_key: str, value):
        now = int(time.time())
        if not hasattr(self, "_mem_admin"):
            self._mem_admin = {}
        self._mem_admin[cfg_key] = value
        raw = json.dumps(value)
        self.execute(
            """INSERT INTO ipl_admin_config (cfg_key, value_json, updated_at) VALUES (?, ?, ?)
               ON CONFLICT(cfg_key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at""",
            [cfg_key, raw, now],
        )

    def save_image(self, img_id: str, data_url: str):
        now = int(time.time())
        if not hasattr(self, "_mem_images"):
            self._mem_images = {}
        self._mem_images[img_id] = data_url
        self.execute(
            """INSERT INTO ipl_images (img_id, data_url, updated_at) VALUES (?, ?, ?)
               ON CONFLICT(img_id) DO UPDATE SET data_url = excluded.data_url, updated_at = excluded.updated_at""",
            [img_id, data_url, now],
        )

    def get_image(self, img_id: str):
        if hasattr(self, "_mem_images") and img_id in self._mem_images:
            return self._mem_images[img_id]
        try:
            rows = self.execute("SELECT data_url FROM ipl_images WHERE img_id = ?", [img_id])
            if rows and rows[0].get("data_url"):
                if not hasattr(self, "_mem_images"):
                    self._mem_images = {}
                self._mem_images[img_id] = rows[0]["data_url"]
                return rows[0]["data_url"]
        except Exception:
            pass
        return None
