"""Lớp dữ liệu SQLite cho Friendly (tách riêng khỏi DB license của Auto Core)."""

import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator, Optional

_initialized: set = set()


def get_db_path() -> str:
    return os.getenv("FRIENDLY_DB_PATH", "data/friendly.db")


def _resolve_path(db_path: Optional[str] = None) -> str:
    resolved = db_path if db_path is not None else get_db_path()
    if resolved != ":memory:":
        parent = Path(resolved).parent
        if str(parent) not in ("", "."):
            parent.mkdir(parents=True, exist_ok=True)
    return resolved


def get_conn(db_path: Optional[str] = None) -> sqlite3.Connection:
    conn = sqlite3.connect(_resolve_path(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db(db_path: Optional[str] = None) -> None:
    with get_conn(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                share_paused INTEGER NOT NULL DEFAULT 0,
                share_duration_hours INTEGER NOT NULL DEFAULT 24,
                created_at TEXT NOT NULL,
                last_seen_at TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS invites (
                code TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS links (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                status TEXT NOT NULL,
                share_requester INTEGER NOT NULL DEFAULT 1,
                share_addressee INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL,
                responded_at TEXT,
                expires_at TEXT,
                UNIQUE(requester_id, addressee_id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS locations (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                accuracy REAL,
                captured_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_links_addressee ON links(addressee_id, status)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_links_requester ON links(requester_id, status)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_invites_user ON invites(user_id)")


def ensure_db(db_path: Optional[str] = None) -> None:
    resolved = _resolve_path(db_path)
    if resolved not in _initialized:
        init_db(resolved)
        _initialized.add(resolved)


@contextmanager
def db(db_path: Optional[str] = None) -> Iterator[sqlite3.Connection]:
    """Mở kết nối, commit khi thành công, rollback khi lỗi và luôn đóng."""
    ensure_db(db_path)
    conn = get_conn(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
