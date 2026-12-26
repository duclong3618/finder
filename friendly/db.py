"""Lớp dữ liệu MongoDB Atlas cho Friendly (tách riêng khỏi DB license SQLite của Auto Core).

Cấu hình:
- FRIENDLY_MONGODB_URI: connection string MongoDB Atlas, ví dụ
  mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority
- FRIENDLY_MONGODB_DB: tên database (mặc định "friendly")

Kiểm thử dùng URI `mongomock://...` (chạy trong bộ nhớ, không cần MongoDB thật).
"""

import os
import threading
from typing import Dict, Optional

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import DuplicateKeyError, PyMongoError

_client_lock = threading.Lock()
_clients: Dict[str, object] = {}
_initialized: set = set()
COLLECTIONS = ("users", "sessions", "invites", "links", "locations", "counters")


class FriendlyDbError(Exception):
    """Lỗi cấu hình/kết nối database Friendly."""


def get_mongo_uri() -> str:
    return os.getenv("FRIENDLY_MONGODB_URI", "").strip()


def get_mongo_db_name() -> str:
    return os.getenv("FRIENDLY_MONGODB_DB", "friendly").strip() or "friendly"


def _make_client(uri: str):
    if uri.startswith("mongomock://"):
        import mongomock

        return mongomock.MongoClient()
    return MongoClient(
        uri,
        serverSelectionTimeoutMS=8000,
        connectTimeoutMS=8000,
        socketTimeoutMS=15000,
        retryWrites=True,
    )


def get_client():
    uri = get_mongo_uri()
    if not uri:
        raise FriendlyDbError(
            "Chưa cấu hình FRIENDLY_MONGODB_URI (connection string MongoDB Atlas)"
        )
    with _client_lock:
        client = _clients.get(uri)
        if client is None:
            client = _make_client(uri)
            _clients[uri] = client
        return client


def get_db():
    """Trả về database MongoDB cho Friendly (tự bảo đảm index đã tạo)."""
    name = get_mongo_db_name()
    key = f"{get_mongo_uri()}#{name}"
    database = get_client()[name]
    if key not in _initialized:
        with _client_lock:
            if key not in _initialized:
                _ensure_indexes(database)
                _initialized.add(key)
    return database


def _ensure_indexes(database) -> None:
    database.users.create_index([("username", ASCENDING)], unique=True, name="uq_username")
    database.sessions.create_index([("token_hash", ASCENDING)], unique=True, name="uq_token")
    database.sessions.create_index([("user_id", ASCENDING)], name="idx_sessions_user")
    database.invites.create_index([("code", ASCENDING)], unique=True, name="uq_invite_code")
    database.invites.create_index([("user_id", ASCENDING)], name="idx_invites_user")
    database.links.create_index(
        [("requester_id", ASCENDING), ("addressee_id", ASCENDING)],
        unique=True,
        name="uq_link_pair",
    )
    database.links.create_index(
        [("addressee_id", ASCENDING), ("status", ASCENDING)], name="idx_links_addressee"
    )
    database.links.create_index(
        [("requester_id", ASCENDING), ("status", ASCENDING)], name="idx_links_requester"
    )


def next_id(database, name: str) -> int:
    """Sinh số id tự tăng cho users/links (MongoDB không có AUTOINCREMENT)."""
    doc = database.counters.find_one_and_update(
        {"_id": name},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=True,
    )
    return int(doc["seq"])


def is_duplicate_error(exc: Exception) -> bool:
    return isinstance(exc, DuplicateKeyError)


def is_db_error(exc: Exception) -> bool:
    return isinstance(exc, PyMongoError)


def reset_for_tests() -> None:
    """Dùng cho kiểm thử: xoá cache client/khởi tạo."""
    with _client_lock:
        for client in _clients.values():
            close = getattr(client, "close", None)
            if callable(close):
                try:
                    close()
                except Exception:
                    pass
        _clients.clear()
        _initialized.clear()
