"""Lớp dữ liệu MongoDB Atlas cho Arcana Duel (có TTL index tự dọn bản ghi hết hạn).

Hỗ trợ `mongomock://...` để chạy thử hoặc kiểm thử trong bộ nhớ.
"""

import os
import threading
from datetime import datetime, timezone
from typing import Dict

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.errors import DuplicateKeyError, PyMongoError

_client_lock = threading.Lock()
_clients: Dict[str, object] = {}
_initialized: set = set()


class ArcanaDbError(Exception):
    """Lỗi cấu hình hoặc kết nối MongoDB cho Arcana Duel."""


def get_mongo_uri() -> str:
    return (
        os.getenv("ARCANA_MONGODB_URI", "").strip()
        or os.getenv("FRIENDLY_MONGODB_URI", "").strip()
    )


def get_mongo_db_name() -> str:
    return (
        os.getenv("ARCANA_MONGODB_DB", "").strip()
        or os.getenv("FRIENDLY_MONGODB_DB", "").strip()
        or "arcana_duel"
    )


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
        raise ArcanaDbError(
            "Chưa cấu hình ARCANA_MONGODB_URI (hoặc FRIENDLY_MONGODB_URI)."
        )
    with _client_lock:
        client = _clients.get(uri)
        if client is None:
            client = _make_client(uri)
            _clients[uri] = client
        return client


def get_db():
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
    database.users.create_index([("rating", DESCENDING)], name="idx_users_rating")

    database.sessions.create_index([("token_hash", ASCENDING)], unique=True, name="uq_token")
    database.sessions.create_index([("user_id", ASCENDING)], name="idx_sessions_user")
    database.sessions.create_index(
        [("expires_at_dt", ASCENDING)], expireAfterSeconds=0, name="ttl_sessions"
    )

    database.challenges.create_index([("challenge_id", ASCENDING)], unique=True, name="uq_challenge")
    database.challenges.create_index(
        [("expires_at_dt", ASCENDING)], expireAfterSeconds=0, name="ttl_challenges"
    )

    database.login_locks.create_index([("key", ASCENDING)], unique=True, name="uq_login_lock")
    database.login_locks.create_index(
        [("expires_at_dt", ASCENDING)], expireAfterSeconds=0, name="ttl_login_locks"
    )

    database.decks.create_index(
        [("user_id", ASCENDING), ("name", ASCENDING)], unique=True, name="uq_deck_name"
    )
    database.decks.create_index([("user_id", ASCENDING)], name="idx_decks_user")

    database.rooms.create_index([("code", ASCENDING)], unique=True, name="uq_room_code")
    database.rooms.create_index([("status", ASCENDING), ("mode", ASCENDING)], name="idx_room_status")
    database.rooms.create_index(
        [("expires_at_dt", ASCENDING)], expireAfterSeconds=0, name="ttl_rooms"
    )

    database.matches.create_index([("created_at", DESCENDING)], name="idx_matches_created")


def next_id(database, name: str) -> int:
    doc = database.counters.find_one_and_update(
        {"_id": name},
        {"$inc": {"seq": 1}},
        upsert=True,
        return_document=True,
    )
    return int(doc["seq"])


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def is_duplicate_error(exc: Exception) -> bool:
    return isinstance(exc, DuplicateKeyError)


def is_db_error(exc: Exception) -> bool:
    return isinstance(exc, PyMongoError)


def reset_for_tests() -> None:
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
