"""Quản lý SQLite chế độ WAL dùng chung an toàn giữa FastAPI và Telegram Bot."""

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from server.config import get_db_path

DEFAULT_CONFIG: Dict[str, Any] = {
    "targetPackage": "com.ss.android.ugc.trill",
    "minWatchMs": 5000,
    "maxWatchMs": 12000,
    "rewardIds": ["btn_claim_coin", "tv_claim_reward"],
    "rewardTexts": ["Nhận ngay", "Nhận xu", "Mở rương", "Điểm danh"],
    "closeAdIds": ["iv_close_ad", "btn_skip_ad"],
    "closeAdTexts": ["Đóng", "Bỏ qua", "Skip", "Không, cảm ơn", "X"],
}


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
    return conn


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, decl: str) -> None:
    """Thêm cột vào bảng cũ (migration nhẹ) để DB đang chạy không phải xoá đi tạo lại."""
    existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {decl}")


def init_db(db_path: Optional[str] = None) -> None:
    with get_conn(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS licenses (
                key TEXT PRIMARY KEY,
                hwid TEXT,
                expired_at TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                note TEXT DEFAULT '',
                tier TEXT NOT NULL DEFAULT 'std',
                created_at TEXT NOT NULL,
                last_seen_at TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS remote_config (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                config_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event TEXT NOT NULL,
                key TEXT,
                hwid TEXT,
                detail TEXT,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS orders (
                code TEXT PRIMARY KEY,
                plan_id TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'std',
                days INTEGER NOT NULL,
                amount INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                license_key TEXT,
                tg_chat_id INTEGER,
                buyer_name TEXT DEFAULT '',
                provider TEXT,
                provider_txn TEXT,
                created_at TEXT NOT NULL,
                paid_at TEXT,
                expires_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_txn
            ON orders(provider_txn) WHERE provider_txn IS NOT NULL
            """
        )
        _ensure_column(conn, "licenses", "tier", "TEXT NOT NULL DEFAULT 'std'")
        _ensure_column(conn, "orders", "tier", "TEXT NOT NULL DEFAULT 'std'")
        row = conn.execute("SELECT id FROM remote_config WHERE id = 1").fetchone()
        if not row:
            now = datetime.now(timezone.utc).isoformat()
            conn.execute(
                "INSERT INTO remote_config (id, config_json, updated_at) VALUES (1, ?, ?)",
                (json.dumps(DEFAULT_CONFIG, ensure_ascii=False), now),
            )


def write_audit(
    event: str,
    key: Optional[str] = None,
    hwid: Optional[str] = None,
    detail: str = "",
    db_path: Optional[str] = None,
    conn: Optional[sqlite3.Connection] = None,
) -> None:
    """Ghi audit log. Truyền conn khi đang ở trong một transaction khác để tránh SQLite lock."""
    now = datetime.now(timezone.utc).isoformat()
    sql = "INSERT INTO audit_logs (event, key, hwid, detail, created_at) VALUES (?, ?, ?, ?, ?)"
    params = (event, key, hwid, detail, now)
    if conn is not None:
        conn.execute(sql, params)
        return
    with get_conn(db_path) as own_conn:
        own_conn.execute(sql, params)


def get_remote_config(db_path: Optional[str] = None) -> Dict[str, Any]:
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT config_json FROM remote_config WHERE id = 1").fetchone()
        if not row:
            return dict(DEFAULT_CONFIG)
        cfg = json.loads(row["config_json"])
        merged = dict(DEFAULT_CONFIG)
        merged.update(cfg)
        return merged


def set_remote_config(cfg: Dict[str, Any], db_path: Optional[str] = None) -> str:
    now = datetime.now(timezone.utc).isoformat()
    with get_conn(db_path) as conn:
        conn.execute(
            "UPDATE remote_config SET config_json = ?, updated_at = ? WHERE id = 1",
            (json.dumps(cfg, ensure_ascii=False), now),
        )
    return now


def create_order_record(
    code: str,
    plan_id: str,
    days: int,
    amount: int,
    tg_chat_id: Optional[int] = None,
    buyer_name: str = "",
    ttl_minutes: int = 30,
    tier: str = "std",
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=max(5, int(ttl_minutes)))
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO orders (code, plan_id, tier, days, amount, status, tg_chat_id, buyer_name, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
            """,
            (
                code,
                plan_id,
                tier,
                int(days),
                int(amount),
                tg_chat_id,
                buyer_name,
                now.isoformat(),
                expires_at.isoformat(),
            ),
        )
    return {
        "code": code,
        "plan_id": plan_id,
        "tier": tier,
        "days": int(days),
        "amount": int(amount),
        "status": "pending",
        "license_key": None,
        "tg_chat_id": tg_chat_id,
        "buyer_name": buyer_name,
        "provider": None,
        "provider_txn": None,
        "created_at": now.isoformat(),
        "paid_at": None,
        "expires_at": expires_at.isoformat(),
    }


def get_order(code: str, db_path: Optional[str] = None) -> Optional[Dict[str, Any]]:
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT * FROM orders WHERE code = ?", (str(code).strip().upper(),)).fetchone()
    return dict(row) if row else None


def get_order_by_txn(provider_txn: str, db_path: Optional[str] = None) -> Optional[Dict[str, Any]]:
    if not provider_txn:
        return None
    with get_conn(db_path) as conn:
        row = conn.execute("SELECT * FROM orders WHERE provider_txn = ?", (provider_txn,)).fetchone()
    return dict(row) if row else None


def list_pending_orders(limit: int = 200, db_path: Optional[str] = None) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(500, int(limit)))
    with get_conn(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM orders WHERE status = 'pending' ORDER BY created_at DESC LIMIT ?",
            (safe_limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def set_order_status(code: str, status: str, db_path: Optional[str] = None) -> None:
    with get_conn(db_path) as conn:
        conn.execute(
            "UPDATE orders SET status = ? WHERE code = ?",
            (status, str(code).strip().upper()),
        )


def mark_order_paid(
    code: str,
    license_key: str,
    provider: str = "",
    provider_txn: str = "",
    db_path: Optional[str] = None,
) -> None:
    now = datetime.now(timezone.utc).isoformat()
    with get_conn(db_path) as conn:
        conn.execute(
            """
            UPDATE orders
            SET status = 'paid', license_key = ?, provider = ?, provider_txn = ?, paid_at = ?
            WHERE code = ?
            """,
            (license_key, provider, provider_txn or None, now, str(code).strip().upper()),
        )


def list_recent_logs(limit: int = 30, db_path: Optional[str] = None) -> List[Dict[str, Any]]:
    safe_limit = max(1, min(100, int(limit)))
    with get_conn(db_path) as conn:
        rows = conn.execute(
            "SELECT id, event, key, hwid, detail, created_at FROM audit_logs ORDER BY id DESC LIMIT ?",
            (safe_limit,),
        ).fetchall()
    return [dict(r) for r in rows]
