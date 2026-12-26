"""Nghiệp vụ Arcana Duel: tài khoản, CAPTCHA toán học, bộ bài, phòng đấu, rank Elo."""

import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import Any, Dict, List, Optional

from pymongo import DESCENDING

from arcana import captcha, duel_engine, events
from arcana.cards import build_ai_deck, build_starter_deck, validate_deck
from arcana.db import get_db, is_duplicate_error, next_id, utc_now

SESSION_TTL_DAYS = 30
ROOM_TTL_HOURS = 4
STARTING_RATING = 1000


class ArcanaError(Exception):
    def __init__(self, status: int, detail: str, extra: Optional[Dict[str, Any]] = None):
        super().__init__(detail)
        self.status = status
        self.detail = detail
        self.extra = extra or {}


def _iso(dt) -> str:
    return dt.isoformat()


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 120_000)
    return f"pbkdf2_sha256$120000${salt.hex()}${digest.hex()}"


def _verify_password(password: str, stored: str) -> bool:
    try:
        algo, iterations, salt_hex, digest_hex = stored.split("$")
        if algo != "pbkdf2_sha256":
            return False
        digest = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), int(iterations)
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (ValueError, TypeError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _rank_badge(rating: int) -> str:
    if rating >= 1600:
        return "King of Games"
    if rating >= 1400:
        return "Legend"
    if rating >= 1250:
        return "Platinum"
    if rating >= 1100:
        return "Gold"
    if rating >= 1000:
        return "Silver"
    return "Bronze"


def _public_user(doc: Dict[str, Any]) -> Dict[str, Any]:
    rating = int(doc.get("rating", STARTING_RATING))
    return {
        "id": int(doc["_id"]),
        "username": doc["username"],
        "display_name": doc.get("display_name") or doc["username"],
        "rating": rating,
        "rank": _rank_badge(rating),
        "wins": int(doc.get("wins", 0)),
        "losses": int(doc.get("losses", 0)),
        "draws": int(doc.get("draws", 0)),
        "active_deck_id": doc.get("active_deck_id"),
    }


def _create_session(database, user_id: int) -> str:
    now = utc_now()
    token = secrets.token_urlsafe(32)
    database.sessions.insert_one(
        {
            "token_hash": _token_hash(token),
            "user_id": int(user_id),
            "created_at": _iso(now),
            "expires_at_dt": now + timedelta(days=SESSION_TTL_DAYS),
        }
    )
    return token


def _ensure_starter_deck(database, user_id: int) -> int:
    existing = database.decks.find_one({"user_id": user_id})
    if existing:
        return int(existing["_id"])
    deck_id = next_id(database, "decks")
    cards = build_starter_deck()
    database.decks.insert_one(
        {
            "_id": deck_id,
            "user_id": user_id,
            "name": "Starter Deck",
            "cards": cards,
            "updated_at": _iso(utc_now()),
        }
    )
    database.users.update_one({"_id": user_id}, {"$set": {"active_deck_id": deck_id}})
    return deck_id


def _get_active_deck_cards(database, user_id: int) -> List[int]:
    user = database.users.find_one({"_id": user_id})
    deck_id = user.get("active_deck_id") if user else None
    deck = database.decks.find_one({"_id": deck_id, "user_id": user_id}) if deck_id else None
    if not deck:
        deck = database.decks.find_one({"user_id": user_id})
    if not deck or not deck.get("cards"):
        return build_starter_deck()
    return [int(c) for c in deck["cards"]]


# ---------------------------------------------------------------------------
# Tài khoản + CAPTCHA toán học
# ---------------------------------------------------------------------------


def _is_ip_locked(database, client_ip: str) -> bool:
    if not client_ip:
        return False
    doc = database.login_locks.find_one({"key": f"ip:{client_ip}"})
    return bool(doc and int(doc.get("fails", 0)) >= captcha.MAX_FAILED_LOGINS)


def _bump_ip_fail(database, client_ip: str) -> int:
    if not client_ip:
        return 0
    now = utc_now()
    doc = database.login_locks.find_one_and_update(
        {"key": f"ip:{client_ip}"},
        {"$inc": {"fails": 1}, "$set": {"expires_at_dt": now + timedelta(minutes=30)}},
        upsert=True,
        return_document=True,
    )
    return int(doc.get("fails", 1))


def _reset_ip_fail(database, client_ip: str) -> None:
    if client_ip:
        database.login_locks.delete_one({"key": f"ip:{client_ip}"})


def get_login_challenge(username: str = "", client_ip: str = "") -> Dict[str, Any]:
    database = get_db()
    uname = (username or "").strip().lower()
    locked = _is_ip_locked(database, client_ip)
    if uname and not locked:
        doc = database.users.find_one({"username": uname})
        if doc and int(doc.get("failed_logins", 0)) >= captcha.MAX_FAILED_LOGINS:
            locked = True
    kind = "calculus" if locked else "quadratic"
    chal = captcha.create_challenge(database, kind=kind, username=uname)
    chal["locked"] = locked
    return chal


def register(username: str, display_name: str, password: str) -> Dict[str, Any]:
    database = get_db()
    uname = username.strip().lower()
    dname = (display_name or "").strip() or username.strip()
    now = utc_now()
    user_id = next_id(database, "users")
    try:
        database.users.insert_one(
            {
                "_id": user_id,
                "username": uname,
                "display_name": dname,
                "password_hash": _hash_password(password),
                "rating": STARTING_RATING,
                "wins": 0,
                "losses": 0,
                "draws": 0,
                "failed_logins": 0,
                "active_deck_id": None,
                "created_at": _iso(now),
            }
        )
    except Exception as exc:
        if is_duplicate_error(exc):
            raise ArcanaError(409, "Tên đăng nhập đã tồn tại.") from exc
        raise
    _ensure_starter_deck(database, user_id)
    token = _create_session(database, user_id)
    user = database.users.find_one({"_id": user_id})
    return {"token": token, "user": _public_user(user)}


def login(
    username: str,
    password: str,
    challenge_id: str,
    challenge_answer: str,
    client_ip: str = "",
    is_ai: bool = False,
) -> Dict[str, Any]:
    database = get_db()
    uname = username.strip().lower()
    user = database.users.find_one({"username": uname})

    user_locked = bool(user and int(user.get("failed_logins", 0)) >= captcha.MAX_FAILED_LOGINS)
    is_locked = user_locked or _is_ip_locked(database, client_ip)
    expected_kind = "calculus" if is_locked else "quadratic"

    # Lựa chọn "Tôi là AI": bỏ qua phương trình bậc 2 lúc đăng nhập thường,
    # nhưng khi đã bị khóa (sai mật khẩu 3 lần) thì AI cũng phải giải vi tích phân!
    if is_ai and not is_locked:
        ok, msg = True, "AI verified"
    else:
        ok, msg = captcha.verify_and_consume(database, challenge_id, challenge_answer, expected_kind)
    if not ok:
        next_chal = captcha.create_challenge(database, kind=expected_kind, username=uname)
        next_chal["locked"] = is_locked
        if is_ai and is_locked:
            msg = "AI cũng phải giải vi tích phân khi sai mật khẩu 3 lần!"
        raise ArcanaError(
            403 if is_locked else 400,
            msg,
            extra={"challenge": next_chal, "locked": is_locked},
        )

    # Nếu vừa giải xong bài vi tích phân, vẫn phải khớp mật khẩu mới reset đếm lỗi
    if not user or not _verify_password(password, user["password_hash"]):
        new_fails = int(user.get("failed_logins", 0)) + 1 if user else 0
        if user:
            database.users.update_one({"_id": user["_id"]}, {"$set": {"failed_logins": new_fails}})
        ip_fails = _bump_ip_fail(database, client_ip)
        now_locked = bool((user and new_fails >= captcha.MAX_FAILED_LOGINS) or ip_fails >= captcha.MAX_FAILED_LOGINS)
        next_kind = "calculus" if now_locked else "quadratic"
        next_chal = captcha.create_challenge(database, kind=next_kind, username=uname)
        next_chal["locked"] = now_locked
        if now_locked:
            shown = max(new_fails, ip_fails)
            detail = (
                f"Sai mật khẩu {shown} lần! Đã bật khóa bảo mật — hãy giải bài vi tích phân để mở khóa đăng nhập."
            )
            raise ArcanaError(423, detail, extra={"challenge": next_chal, "locked": True})
        remaining = max(0, captcha.MAX_FAILED_LOGINS - max(new_fails, ip_fails))
        extra_txt = f" (Còn {remaining} lần trước khi bị bắt giải vi tích phân)"
        raise ArcanaError(
            401,
            f"Sai tên đăng nhập hoặc mật khẩu{extra_txt}.",
            extra={"challenge": next_chal, "locked": False},
        )

    # Đăng nhập thành công -> reset đếm sai (cả username & IP)
    if int(user.get("failed_logins", 0)) != 0:
        database.users.update_one({"_id": user["_id"]}, {"$set": {"failed_logins": 0}})
        user["failed_logins"] = 0
    _reset_ip_fail(database, client_ip)
    _ensure_starter_deck(database, user["_id"])
    token = _create_session(database, user["_id"])
    fresh = database.users.find_one({"_id": user["_id"]})
    return {"token": token, "user": _public_user(fresh)}


def authenticate(token: str) -> Dict[str, Any]:
    database = get_db()
    sess = database.sessions.find_one({"token_hash": _token_hash(token)})
    if not sess:
        raise ArcanaError(401, "Phiên đăng nhập hết hạn hoặc không hợp lệ.")
    exp = sess.get("expires_at_dt")
    if exp is not None:
        from datetime import timezone

        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < utc_now():
            database.sessions.delete_one({"_id": sess["_id"]})
            raise ArcanaError(401, "Phiên đăng nhập đã hết hạn.")
    user = database.users.find_one({"_id": sess["user_id"]})
    if not user:
        raise ArcanaError(401, "Tài khoản không còn tồn tại.")
    return _public_user(user)


def logout(token: str) -> Dict[str, Any]:
    database = get_db()
    database.sessions.delete_one({"token_hash": _token_hash(token)})
    return {"ok": True}


def logout_all(user_id: int) -> Dict[str, Any]:
    database = get_db()
    database.sessions.delete_many({"user_id": int(user_id)})
    return {"ok": True}


def change_password(user_id: int, current_password: str, new_password: str) -> Dict[str, Any]:
    database = get_db()
    user = database.users.find_one({"_id": int(user_id)})
    if not user or not _verify_password(current_password, user["password_hash"]):
        raise ArcanaError(400, "Mật khẩu hiện tại không đúng.")
    database.users.update_one(
        {"_id": int(user_id)},
        {"$set": {"password_hash": _hash_password(new_password), "failed_logins": 0}},
    )
    database.sessions.delete_many({"user_id": int(user_id)})
    token = _create_session(database, int(user_id))
    return {"ok": True, "token": token}


def delete_account(user_id: int) -> Dict[str, Any]:
    """Xóa sạch tài khoản, phiên đăng nhập và bộ bài của người dùng."""
    database = get_db()
    uid = int(user_id)
    database.sessions.delete_many({"user_id": uid})
    database.decks.delete_many({"user_id": uid})
    database.users.delete_one({"_id": uid})
    return {"ok": True, "message": "Đã xóa tài khoản."}


def update_profile(user_id: int, display_name: Optional[str] = None, active_deck_id: Optional[int] = None) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    updates: Dict[str, Any] = {}
    if display_name is not None:
        cleaned = display_name.strip()
        if not cleaned:
            raise ArcanaError(400, "Tên hiển thị không được để trống.")
        updates["display_name"] = cleaned[:36]
    if active_deck_id is not None:
        deck = database.decks.find_one({"_id": int(active_deck_id), "user_id": uid})
        if not deck:
            raise ArcanaError(404, "Không tìm thấy bộ bài.")
        updates["active_deck_id"] = int(active_deck_id)
    if updates:
        database.users.update_one({"_id": uid}, {"$set": updates})
    return _public_user(database.users.find_one({"_id": uid}))


# ---------------------------------------------------------------------------
# Bộ bài (Deck Builder)
# ---------------------------------------------------------------------------


def list_decks(user_id: int) -> List[Dict[str, Any]]:
    database = get_db()
    uid = int(user_id)
    _ensure_starter_deck(database, uid)
    docs = list(database.decks.find({"user_id": uid}).sort("_id", 1))
    return [
        {
            "id": int(d["_id"]),
            "name": d["name"],
            "cards": [int(c) for c in d.get("cards", [])],
            "count": len(d.get("cards", [])),
            "updated_at": d.get("updated_at", ""),
        }
        for d in docs
    ]


def save_deck(user_id: int, name: str, card_ids: List[int], deck_id: Optional[int] = None) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    clean_name = name.strip()[:32]
    if not clean_name:
        raise ArcanaError(400, "Tên bộ bài không được để trống.")
    ok, msg, cleaned = validate_deck(card_ids)
    if not ok:
        raise ArcanaError(400, msg)

    now_iso = _iso(utc_now())
    if deck_id is not None:
        existing = database.decks.find_one({"_id": int(deck_id), "user_id": uid})
        if not existing:
            raise ArcanaError(404, "Không tìm thấy bộ bài.")
        try:
            database.decks.update_one(
                {"_id": int(deck_id)},
                {"$set": {"name": clean_name, "cards": cleaned, "updated_at": now_iso}},
            )
        except Exception as exc:
            if is_duplicate_error(exc):
                raise ArcanaError(409, "Bạn đã có bộ bài khác trùng tên.") from exc
            raise
        target_id = int(deck_id)
    else:
        target_id = next_id(database, "decks")
        try:
            database.decks.insert_one(
                {
                    "_id": target_id,
                    "user_id": uid,
                    "name": clean_name,
                    "cards": cleaned,
                    "updated_at": now_iso,
                }
            )
        except Exception as exc:
            if is_duplicate_error(exc):
                raise ArcanaError(409, "Tên bộ bài đã tồn tại.") from exc
            raise
    database.users.update_one({"_id": uid}, {"$set": {"active_deck_id": target_id}})
    return {"id": target_id, "name": clean_name, "cards": cleaned, "count": len(cleaned), "updated_at": now_iso}


def delete_deck(user_id: int, deck_id: int) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    all_decks = list(database.decks.find({"user_id": uid}))
    if len(all_decks) <= 1:
        raise ArcanaError(400, "Cần giữ lại ít nhất 1 bộ bài.")
    res = database.decks.delete_one({"_id": int(deck_id), "user_id": uid})
    if res.deleted_count == 0:
        raise ArcanaError(404, "Không tìm thấy bộ bài.")
    remaining = database.decks.find_one({"user_id": uid})
    if remaining:
        database.users.update_one({"_id": uid}, {"$set": {"active_deck_id": int(remaining["_id"])}})
    return {"ok": True}


# ---------------------------------------------------------------------------
# Phòng đấu (Mã đấu / Rank Elo / AI Bot) & Bảng xếp hạng
# ---------------------------------------------------------------------------


def _gen_room_code(database) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    for _ in range(20):
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if not database.rooms.find_one({"code": code}):
            return code
    return secrets.token_hex(3).upper()


def _viewer_index(room: Dict[str, Any], user_id: int) -> int:
    for i, uid in enumerate(room.get("players", [])):
        if uid == user_id:
            return i
    raise ArcanaError(403, "Bạn không nằm trong phòng đấu này.")


def _serialize_room(room: Dict[str, Any], user_id: int) -> Dict[str, Any]:
    players = room.get("players", [])
    if user_id in players:
        viewer_idx = players.index(user_id)
        out = {
            "code": room["code"],
            "mode": room["mode"],
            "status": room["status"],
            "viewer_idx": viewer_idx,
            "is_spectator": False,
            "rating_delta": (room.get("rating_deltas") or {}).get(str(user_id)),
        }
        if room.get("state"):
            out["state"] = duel_engine.view_for(room["state"], viewer_idx)
        return out
    # Spectator view (ẩn cả hai tay bài)
    out = {
        "code": room["code"],
        "mode": room["mode"],
        "status": room["status"],
        "viewer_idx": -1,
        "is_spectator": True,
        "rating_delta": None,
    }
    if room.get("state"):
        out["state"] = duel_engine.spectator_view(room["state"])
    return out


def _apply_elo_result(database, room: Dict[str, Any]) -> None:
    if room.get("elo_applied") or room["mode"] == "bot":
        return
    state = room.get("state")
    if not state or state["winner"] is None:
        return
    p0_id, p1_id = room["players"][0], room["players"][1]
    u0 = database.users.find_one({"_id": p0_id})
    u1 = database.users.find_one({"_id": p1_id})
    if not u0 or not u1:
        return
    r0, r1 = int(u0.get("rating", STARTING_RATING)), int(u1.get("rating", STARTING_RATING))
    e0 = 1.0 / (1.0 + 10.0 ** ((r1 - r0) / 400.0))
    e1 = 1.0 - e0
    k = 32 if room["mode"] == "ranked" else 16
    winner = state["winner"]
    if winner == "draw":
        s0, s1 = 0.5, 0.5
        database.users.update_one({"_id": p0_id}, {"$inc": {"draws": 1}})
        database.users.update_one({"_id": p1_id}, {"$inc": {"draws": 1}})
    elif winner == 0:
        s0, s1 = 1.0, 0.0
        database.users.update_one({"_id": p0_id}, {"$inc": {"wins": 1}})
        database.users.update_one({"_id": p1_id}, {"$inc": {"losses": 1}})
    else:
        s0, s1 = 0.0, 1.0
        database.users.update_one({"_id": p1_id}, {"$inc": {"wins": 1}})
        database.users.update_one({"_id": p0_id}, {"$inc": {"losses": 1}})

    d0 = round(k * (s0 - e0))
    d1 = round(k * (s1 - e1))
    database.users.update_one({"_id": p0_id}, {"$set": {"rating": max(0, r0 + d0)}})
    database.users.update_one({"_id": p1_id}, {"$set": {"rating": max(0, r1 + d1)}})
    database.rooms.update_one(
        {"_id": room["_id"]},
        {
            "$set": {
                "elo_applied": True,
                "status": "finished",
                "rating_deltas": {str(p0_id): d0, str(p1_id): d1},
            }
        },
    )
    room["elo_applied"] = True
    room["status"] = "finished"
    room["rating_deltas"] = {str(p0_id): d0, str(p1_id): d1}
    database.matches.insert_one(
        {
            "room_code": room["code"],
            "mode": room["mode"],
            "p0": u0["display_name"],
            "p1": u1["display_name"],
            "winner": "draw" if winner == "draw" else (u0["display_name"] if winner == 0 else u1["display_name"]),
            "created_at": _iso(utc_now()),
        }
    )


FORTUNES = [
    {"name": "Đại Cát", "desc": "Rút thêm 1 lá bài đầu trận!", "bonus": "draw"},
    {"name": "Trung Cát", "desc": "Khởi đầu trận với +500 LP.", "bonus": "hp500"},
    {"name": "Tiểu Cát", "desc": "Khởi đầu trận với +250 LP.", "bonus": "hp250"},
    {"name": "Bình", "desc": "Tâm tĩnh như nước — trận đấu cân bằng.", "bonus": "none"},
    {"name": "Hung", "desc": "Khởi đầu sẵn 30% Nghịch Thiên Cải Mệnh.", "bonus": "fate30"},
]


def get_fortune(user_id: int) -> Optional[Dict[str, Any]]:
    database = get_db()
    today = utc_now().strftime("%Y-%m-%d")
    doc = database.users.find_one({"_id": int(user_id)})
    f = (doc or {}).get("fortune")
    if isinstance(f, dict) and f.get("date") == today:
        return f
    return None


def roll_fortune(user_id: int) -> Dict[str, Any]:
    database = get_db()
    existing = get_fortune(user_id)
    if existing:
        return existing
    today = utc_now().strftime("%Y-%m-%d")
    picked = secrets.choice(FORTUNES)
    fortune = {"date": today, **picked, "used": False}
    database.users.update_one({"_id": int(user_id)}, {"$set": {"fortune": fortune}})
    return fortune


def _apply_daily_fortune(database, user_id: int, player_state: Dict[str, Any]) -> None:
    f = get_fortune(user_id)
    if not f or f.get("used"):
        return
    bonus = f.get("bonus")
    if bonus == "hp500":
        player_state["lp"] += 500
    elif bonus == "hp250":
        player_state["lp"] += 250
    elif bonus == "fate30":
        player_state["fate"] = min(100, int(player_state.get("fate", 0)) + 30)
    elif bonus == "draw" and player_state["deck"]:
        player_state["hand"].append(player_state["deck"].pop())
    database.users.update_one({"_id": int(user_id)}, {"$set": {"fortune.used": True}})


def create_bot_duel(user_id: int) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    user = database.users.find_one({"_id": uid})
    if not user:
        raise ArcanaError(404, "Không tìm thấy người dùng.")
    code = _gen_room_code(database)
    p0_deck = _get_active_deck_cards(database, uid)
    ai_deck = build_ai_deck()
    state = duel_engine.new_duel_state(user["display_name"], uid, p0_deck, "Seto Bot (AI)", None, ai_deck)
    _apply_daily_fortune(database, uid, state["players"][0])
    now = utc_now()
    room = {
        "code": code,
        "mode": "bot",
        "status": "playing",
        "players": [uid, None],
        "state": state,
        "elo_applied": False,
        "created_at": _iso(now),
        "expires_at_dt": now + timedelta(hours=ROOM_TTL_HOURS),
    }
    res = database.rooms.insert_one(room)
    room["_id"] = res.inserted_id
    return _serialize_room(room, uid)


def create_room(user_id: int, mode: str = "code") -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    mode = "ranked" if mode == "ranked" else "code"
    if mode == "ranked":
        # Tìm phòng ranked đang chờ của người khác
        waiting = database.rooms.find_one(
            {"mode": "ranked", "status": "waiting", "players.0": {"$ne": uid}}
        )
        if waiting:
            return join_room(uid, waiting["code"])

    code = _gen_room_code(database)
    now = utc_now()
    room = {
        "code": code,
        "mode": mode,
        "status": "waiting",
        "players": [uid, None],
        "state": None,
        "elo_applied": False,
        "created_at": _iso(now),
        "expires_at_dt": now + timedelta(hours=ROOM_TTL_HOURS),
    }
    res = database.rooms.insert_one(room)
    room["_id"] = res.inserted_id
    return _serialize_room(room, uid)


def join_room(user_id: int, code: str) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    clean_code = code.strip().upper()
    room = database.rooms.find_one({"code": clean_code})
    if not room:
        raise ArcanaError(404, f"Không tìm thấy phòng đấu '{clean_code}'.")
    if uid in room.get("players", []):
        return _serialize_room(room, uid)
    if room["status"] != "waiting" or room["players"][1] is not None:
        # Cho phép vào xem trực tiếp (Spectator) nếu trận đang diễn ra
        if room.get("state") and room["mode"] != "bot":
            return _serialize_room(room, uid)
        raise ArcanaError(409, "Phòng đấu đã đủ người hoặc đã bắt đầu.")

    p0 = database.users.find_one({"_id": room["players"][0]})
    p1 = database.users.find_one({"_id": uid})
    if not p0 or not p1:
        raise ArcanaError(404, "Không tìm thấy thông tin người chơi.")

    d0 = _get_active_deck_cards(database, p0["_id"])
    d1 = _get_active_deck_cards(database, p1["_id"])
    state = duel_engine.new_duel_state(p0["display_name"], p0["_id"], d0, p1["display_name"], p1["_id"], d1)
    _apply_daily_fortune(database, p0["_id"], state["players"][0])
    _apply_daily_fortune(database, p1["_id"], state["players"][1])
    database.rooms.update_one(
        {"_id": room["_id"]},
        {"$set": {"players": [p0["_id"], p1["_id"]], "status": "playing", "state": state}},
    )
    room["players"] = [p0["_id"], p1["_id"]]
    room["status"] = "playing"
    room["state"] = state
    events.notify_room(clean_code)
    events.notify_user(p0["_id"], p1["_id"])
    return _serialize_room(room, uid)


def get_room(user_id: int, code: str) -> Dict[str, Any]:
    database = get_db()
    clean = code.strip().upper()
    room = database.rooms.find_one({"code": clean})
    if not room:
        raise ArcanaError(404, "Phòng đấu không tồn tại hoặc đã hết hạn.")
    if room.get("state") and room["status"] == "playing":
        if duel_engine.check_turn_timeout(room["state"]):
            database.rooms.update_one({"_id": room["_id"]}, {"$set": {"state": room["state"]}})
            events.notify_room(clean)
    return _serialize_room(room, int(user_id))


def rematch_room(user_id: int, code: str) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    clean = code.strip().upper()
    room = database.rooms.find_one({"code": clean})
    if not room:
        raise ArcanaError(404, "Không tìm thấy phòng đấu.")
    _viewer_index(room, uid)
    if room.get("state") and room["state"].get("winner") is None:
        raise ArcanaError(409, "Trận đấu chưa kết thúc.")

    if room["mode"] == "bot":
        user = database.users.find_one({"_id": uid})
        p0_deck = _get_active_deck_cards(database, uid)
        new_state = duel_engine.new_duel_state(user["display_name"], uid, p0_deck, "Seto Bot (AI)", None, build_ai_deck())
    else:
        p0 = database.users.find_one({"_id": room["players"][0]})
        p1 = database.users.find_one({"_id": room["players"][1]})
        if not p0 or not p1:
            raise ArcanaError(404, "Không tìm thấy người chơi để đấu lại.")
        d0 = _get_active_deck_cards(database, p0["_id"])
        d1 = _get_active_deck_cards(database, p1["_id"])
        new_state = duel_engine.new_duel_state(p0["display_name"], p0["_id"], d0, p1["display_name"], p1["_id"], d1)

    now = utc_now()
    database.rooms.update_one(
        {"_id": room["_id"]},
        {
            "$set": {
                "state": new_state,
                "status": "playing",
                "elo_applied": False,
                "rating_deltas": {},
                "expires_at_dt": now + timedelta(hours=ROOM_TTL_HOURS),
            }
        },
    )
    room["state"] = new_state
    room["status"] = "playing"
    room["elo_applied"] = False
    room["rating_deltas"] = {}
    events.notify_room(clean)
    return _serialize_room(room, uid)


def send_emote(user_id: int, code: str, emote_id: str) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    clean = code.strip().upper()
    room = database.rooms.find_one({"code": clean})
    if not room or not room.get("state"):
        raise ArcanaError(404, "Không tìm thấy trận đấu.")
    _viewer_index(room, uid)
    user = database.users.find_one({"_id": uid})
    try:
        duel_engine.push_emote(room["state"], user["display_name"] if user else "Duelist", emote_id)
    except ValueError as exc:
        raise ArcanaError(400, str(exc)) from exc
    database.rooms.update_one({"_id": room["_id"]}, {"$set": {"state": room["state"]}})
    events.notify_room(clean)
    return _serialize_room(room, uid)


def list_open_rooms(user_id: int, limit: int = 12) -> List[Dict[str, Any]]:
    """Danh sách phòng đấu PvP đang chờ đối thủ để người chơi bấm vào đấu ngay."""
    database = get_db()
    rows = list(
        database.rooms.find({"status": "waiting", "mode": {"$in": ["code", "ranked"]}})
        .sort("created_at", DESCENDING)
        .limit(max(1, min(30, limit)))
    )
    out = []
    for r in rows:
        host_id = (r.get("players") or [None])[0]
        if host_id is None:
            continue
        host = database.users.find_one({"_id": host_id})
        if not host:
            continue
        out.append(
            {
                "code": r["code"],
                "mode": r["mode"],
                "host_name": host.get("display_name") or host["username"],
                "host_rating": int(host.get("rating", STARTING_RATING)),
                "host_rank": _rank_badge(int(host.get("rating", STARTING_RATING))),
                "is_mine": host_id == int(user_id),
            }
        )
    return out


def list_matches(limit: int = 20) -> List[Dict[str, Any]]:
    database = get_db()
    rows = list(database.matches.find().sort("created_at", DESCENDING).limit(max(1, min(50, limit))))
    return [
        {
            "room_code": r.get("room_code", ""),
            "mode": r.get("mode", "code"),
            "p0": r.get("p0", ""),
            "p1": r.get("p1", ""),
            "winner": r.get("winner", ""),
            "created_at": r.get("created_at", ""),
        }
        for r in rows
    ]


def perform_action(user_id: int, code: str, action: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    database = get_db()
    uid = int(user_id)
    clean_code = code.strip().upper()
    room = database.rooms.find_one({"code": clean_code})
    if not room:
        raise ArcanaError(404, "Không tìm thấy phòng đấu.")
    if room["status"] == "waiting":
        raise ArcanaError(409, "Đang chờ đối thủ vào phòng.")
    viewer_idx = _viewer_index(room, uid)
    state = room["state"]
    ok, msg = duel_engine.apply_action(state, viewer_idx, action, payload)
    if not ok:
        raise ArcanaError(400, msg)

    # Nếu đấu với AI và đã đến lượt AI -> AI tự chơi ngay
    if room["mode"] == "bot" and state["winner"] is None and state["active"] == 1:
        duel_engine.ai_take_turn(state, 1)

    new_status = "finished" if state["winner"] is not None else "playing"
    database.rooms.update_one(
        {"_id": room["_id"]},
        {"$set": {"state": state, "status": new_status}},
    )
    room["status"] = new_status
    if state["winner"] is not None:
        _apply_elo_result(database, room)
        # Nếu thắng/thua với bot cũng cộng thống kê nhỏ
        if room["mode"] == "bot" and not room.get("elo_applied"):
            field = "draws" if state["winner"] == "draw" else ("wins" if state["winner"] == 0 else "losses")
            database.users.update_one({"_id": uid}, {"$inc": {field: 1}})
            database.rooms.update_one({"_id": room["_id"]}, {"$set": {"elo_applied": True}})

    events.notify_room(clean_code)
    return {**_serialize_room(room, uid), "message": msg}


def leaderboard(limit: int = 20) -> List[Dict[str, Any]]:
    database = get_db()
    rows = list(database.users.find().sort("rating", DESCENDING).limit(max(1, min(50, limit))))
    return [_public_user(r) for r in rows]
