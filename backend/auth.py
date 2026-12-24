import hashlib
import secrets
import sqlite3
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler


def utc_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def hash_password(password: str) -> str:
    return hashlib.sha256(f"secureexam_westbridge::{password}".encode("utf-8")).hexdigest()


def sanitize_user(row: sqlite3.Row | None) -> dict | None:
    if not row:
        return None
    d = dict(row)
    d.pop("password_hash", None)
    return d


def get_current_user(handler: SimpleHTTPRequestHandler, conn: sqlite3.Connection) -> sqlite3.Row | None:
    auth = handler.headers.get("Authorization", "")
    token = ""
    if auth.startswith("Bearer "):
        token = auth[7:].strip()
    if token:
        row = conn.execute(
            """
            SELECT u.* FROM auth_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = ?
            """,
            (token,),
        ).fetchone()
        if row:
            return row
    demo_header = handler.headers.get("X-Demo-User", "").strip()
    if demo_header:
        return conn.execute("SELECT * FROM users WHERE id = ?", (demo_header,)).fetchone()
    return None


def authenticate_user(conn: sqlite3.Connection, body: dict) -> tuple[int, dict]:
    demo_id = body.get("userId")
    if demo_id:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (demo_id,)).fetchone()
        if not user:
            return 404, {"error": "Demo account not found"}
    else:
        email = str(body.get("email", "")).strip().lower()
        password = str(body.get("password", ""))
        role = str(body.get("role", "")).upper()
        user = conn.execute("SELECT * FROM users WHERE lower(email) = ?", (email,)).fetchone()
        if not user or user["password_hash"] != hash_password(password):
            return 401, {"error": "Invalid email or password"}
        if role and user["role"] != role:
            return 403, {"error": f"This account belongs to the {user['role'].title()} portal."}

    token = secrets.token_urlsafe(24)
    conn.execute(
        "INSERT INTO auth_sessions (token, user_id, created_at) VALUES (?, ?, ?)",
        (token, user["id"], utc_iso()),
    )
    conn.commit()
    return 200, {"token": token, "user": sanitize_user(user)}
