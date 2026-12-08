"""Riwayat latihan per akun untuk SpeaCoach (SQLite lokal, satu tabel per aplikasi)."""

from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from auth import _db, _session_user_id

router = APIRouter(prefix="/api/history", tags=["history"])
MAX_KEEP = 200
METRIC_KEYS = ("gaze", "posture", "gesture", "expression")


class Metrics(BaseModel):
    gaze: Optional[int] = Field(None, ge=0, le=100)
    posture: Optional[int] = Field(None, ge=0, le=100)
    gesture: Optional[int] = Field(None, ge=0, le=100)
    expression: Optional[int] = Field(None, ge=0, le=100)


class SessionBody(BaseModel):
    topic: str = Field(min_length=1, max_length=80)
    duration: int = Field(ge=0, le=7200)
    score: Optional[int] = Field(None, ge=0, le=100)
    metrics: Metrics = Field(default_factory=Metrics)
    createdAt: Optional[str] = None


class ImportBody(BaseModel):
    sessions: list[SessionBody] = Field(max_length=100)


def _conn():
    conn = _db()
    conn.execute(
        "CREATE TABLE IF NOT EXISTS practice (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,"
        " topic TEXT NOT NULL, duration INTEGER NOT NULL, score INTEGER, metrics TEXT NOT NULL,"
        " created REAL NOT NULL, UNIQUE (user_id, created))"
    )
    return conn


def _user_id(conn, request: Request) -> int:
    user_id = _session_user_id(conn, request)
    if user_id is None:
        raise HTTPException(401, "Sesi berakhir. Silakan masuk lagi.")
    return user_id


def _timestamp(value: str | None) -> float:
    if value:
        try:
            return round(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp(), 3)
        except ValueError:
            pass
    return round(time.time(), 3)


def _to_session(row) -> dict[str, Any]:
    created = datetime.fromtimestamp(row["created"], timezone.utc)
    metrics = json.loads(row["metrics"])
    return {
        "topic": row["topic"],
        "duration": row["duration"],
        "score": row["score"],
        "metrics": {key: metrics.get(key) for key in METRIC_KEYS},
        "createdAt": created.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    }


def _insert(conn, user_id: int, body: SessionBody) -> bool:
    cur = conn.execute(
        "INSERT OR IGNORE INTO practice (user_id, topic, duration, score, metrics, created)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (
            user_id,
            body.topic.strip(),
            body.duration,
            body.score,
            json.dumps(body.metrics.model_dump()),
            _timestamp(body.createdAt),
        ),
    )
    return cur.rowcount > 0


def _prune(conn, user_id: int) -> None:
    conn.execute(
        "DELETE FROM practice WHERE user_id = ? AND id NOT IN"
        " (SELECT id FROM practice WHERE user_id = ? ORDER BY created DESC LIMIT ?)",
        (user_id, user_id, MAX_KEEP),
    )


@router.get("")
def list_history(request: Request) -> dict:
    with _conn() as conn:
        user_id = _user_id(conn, request)
        rows = conn.execute(
            "SELECT * FROM practice WHERE user_id = ? ORDER BY created DESC LIMIT ?",
            (user_id, MAX_KEEP),
        ).fetchall()
    return {"sessions": [_to_session(row) for row in reversed(rows)]}


@router.post("")
def add_session(body: SessionBody, request: Request) -> dict:
    with _conn() as conn:
        user_id = _user_id(conn, request)
        _insert(conn, user_id, body)
        _prune(conn, user_id)
    return {"ok": True}


@router.post("/import")
def import_sessions(body: ImportBody, request: Request) -> dict:
    with _conn() as conn:
        user_id = _user_id(conn, request)
        imported = sum(_insert(conn, user_id, item) for item in body.sessions)
        _prune(conn, user_id)
    return {"imported": imported}


@router.delete("")
def clear_history(request: Request) -> dict:
    with _conn() as conn:
        user_id = _user_id(conn, request)
        conn.execute("DELETE FROM practice WHERE user_id = ?", (user_id,))
    return {"ok": True}
