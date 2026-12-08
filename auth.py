"""Login, register, dan profil untuk SpeaCoach (SQLite lokal, kata sandi di-hash PBKDF2)."""

from __future__ import annotations

import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

DB_PATH = Path(__file__).resolve().parent / "speacoach.db"
COOKIE = "speacoach_session"
SESSION_DAYS = 30
ITERATIONS = 200_000
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute(
        "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL,"
        " email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, created REAL NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL,"
        " expires REAL NOT NULL)"
    )
    return conn


def _hash(password: str, salt: str) -> str:
    return hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()


def _start_session(conn: sqlite3.Connection, response: Response, request: Request, user_id: int) -> None:
    now = time.time()
    conn.execute("DELETE FROM sessions WHERE expires <= ?", (now,))  # bersihkan sesi kedaluwarsa
    token = secrets.token_urlsafe(32)
    expires = now + SESSION_DAYS * 86400
    conn.execute("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)", (token, user_id, expires))
    conn.commit()
    response.set_cookie(
        COOKIE,
        token,
        max_age=SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=request.url.scheme == "https",
    )


def _session_user_id(conn: sqlite3.Connection, request: Request) -> int | None:
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    row = conn.execute(
        "SELECT user_id FROM sessions WHERE token = ? AND expires > ?",
        (token, time.time()),
    ).fetchone()
    return row["user_id"] if row else None


class RegisterBody(BaseModel):
    name: str
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


class ProfileBody(BaseModel):
    name: str


@router.post("/register")
def register(body: RegisterBody, request: Request, response: Response) -> dict:
    name, email = body.name.strip(), body.email.strip().lower()
    if not 1 <= len(name) <= 60:
        raise HTTPException(422, "Nama wajib diisi (maks. 60 karakter).")
    if not EMAIL_RE.match(email) or len(email) > 120:
        raise HTTPException(422, "Format email tidak valid.")
    if not 6 <= len(body.password) <= 128:
        raise HTTPException(422, "Kata sandi 6-128 karakter.")
    salt = secrets.token_hex(16)
    with _db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO users (name, email, salt, hash, created) VALUES (?, ?, ?, ?, ?)",
                (name, email, salt, _hash(body.password, salt), time.time()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, "Email sudah terdaftar. Silakan masuk.") from None
        _start_session(conn, response, request, cur.lastrowid)
    return {"user": {"id": cur.lastrowid, "name": name, "email": email}}


@router.post("/login")
def login(body: LoginBody, request: Request, response: Response) -> dict:
    email = body.email.strip().lower()
    with _db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
        ok = row is not None and hmac.compare_digest(row["hash"], _hash(body.password, row["salt"]))
        if not ok:
            raise HTTPException(401, "Email atau kata sandi salah.")
        _start_session(conn, response, request, row["id"])
    return {"user": {"id": row["id"], "name": row["name"], "email": row["email"]}}


@router.get("/me")
def me(request: Request) -> dict:
    token = request.cookies.get(COOKIE)
    if not token:
        return {"user": None}
    with _db() as conn:
        row = conn.execute(
            "SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id"
            " WHERE s.token = ? AND s.expires > ?",
            (token, time.time()),
        ).fetchone()
    return {"user": dict(row) if row else None}


@router.post("/profile")
def update_profile(body: ProfileBody, request: Request) -> dict:
    name = body.name.strip()
    if not 1 <= len(name) <= 60:
        raise HTTPException(422, "Nama wajib diisi (maks. 60 karakter).")
    with _db() as conn:
        user_id = _session_user_id(conn, request)
        if user_id is None:
            raise HTTPException(401, "Sesi berakhir. Silakan masuk lagi.")
        conn.execute("UPDATE users SET name = ? WHERE id = ?", (name, user_id))
        conn.commit()
        row = conn.execute("SELECT id, name, email FROM users WHERE id = ?", (user_id,)).fetchone()
    return {"user": dict(row)}


@router.post("/logout")
def logout(request: Request, response: Response) -> dict:
    token = request.cookies.get(COOKIE)
    if token:
        with _db() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (token,))
    response.delete_cookie(COOKIE)
    return {"ok": True}
