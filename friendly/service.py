"""Nghiệp vụ Friendly: tài khoản, mã mời, đồng thuận chia sẻ, vị trí mới nhất, thu hồi và hết hạn.

Nguyên tắc riêng tư:
- Chỉ lưu MỘT vị trí mới nhất cho mỗi người dùng (không lưu lịch sử di chuyển).
- Vị trí chỉ được trả về cho bạn bè đã đồng thuận, còn hiệu lực và không bị tạm dừng.
- Thu hồi (tạm dừng / xoá bạn) có hiệu lực ngay ở lần đọc kế tiếp.
"""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from friendly import events
from friendly.db import db

MIN_HOURS = 1
MAX_HOURS = 168
DEFAULT_SHARE_HOURS = 24
SESSION_TTL_DAYS = 30
INVITE_TTL_HOURS = 24
STALE_SECONDS = 300
ONLINE_SECONDS = 120


class FriendlyError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status = status
        self.detail = detail


# ---------------------------------------------------------------------------
# Tiện ích thời gian / mật khẩu
# ---------------------------------------------------------------------------


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat()


def _parse(value: str) -> datetime:
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _clamp_hours(value: Optional[int]) -> int:
    try:
        hours = int(value if value is not None else DEFAULT_SHARE_HOURS)
    except (TypeError, ValueError):
        hours = DEFAULT_SHARE_HOURS
    return max(MIN_HOURS, min(MAX_HOURS, hours))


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


def _create_session(conn, user_id: int, now: datetime) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
        (
            _token_hash(token),
            user_id,
            _iso(now),
            _iso(now + timedelta(days=SESSION_TTL_DAYS)),
        ),
    )
    return token


# ---------------------------------------------------------------------------
# Biểu diễn dữ liệu
# ---------------------------------------------------------------------------


def _get_user(conn, user_id: int):
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        raise FriendlyError(404, "Không tìm thấy người dùng")
    return row


def _friend_ids(conn, user_id: int) -> List[int]:
    """Danh sách id bạn bè đã đồng thuận (để phát sự kiện realtime cho họ)."""
    rows = conn.execute(
        """
        SELECT requester_id, addressee_id FROM links
        WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
        """,
        (user_id, user_id),
    ).fetchall()
    return [r["addressee_id"] if r["requester_id"] == user_id else r["requester_id"] for r in rows]


def _public_user(row, now: datetime) -> Dict[str, Any]:
    last_seen = row["last_seen_at"]
    online = False
    if last_seen:
        online = (now - _parse(last_seen)).total_seconds() <= ONLINE_SECONDS
    return {
        "id": row["id"],
        "username": row["username"],
        "display_name": row["display_name"],
        "last_seen_at": last_seen,
        "online": online,
    }


def _location_from_row(row, now: datetime) -> Dict[str, Any]:
    captured = _parse(row["captured_at"])
    age = max(0, int((now - captured).total_seconds()))
    return {
        "lat": row["lat"],
        "lng": row["lng"],
        "accuracy": row["accuracy"],
        "captured_at": row["captured_at"],
        "updated_at": row["updated_at"],
        "age_seconds": age,
        "stale": age > STALE_SECONDS,
    }


def _location_for(conn, user_id: int, now: datetime) -> Optional[Dict[str, Any]]:
    row = conn.execute("SELECT * FROM locations WHERE user_id = ?", (user_id,)).fetchone()
    return _location_from_row(row, now) if row else None


def _me_view(conn, row, now: datetime) -> Dict[str, Any]:
    view = _public_user(row, now)
    view.update(
        {
            "share_paused": bool(row["share_paused"]),
            "share_duration_hours": int(row["share_duration_hours"]),
            "created_at": row["created_at"],
            "location": _location_for(conn, row["id"], now),
        }
    )
    return view


# ---------------------------------------------------------------------------
# Tài khoản
# ---------------------------------------------------------------------------


def register(username: str, display_name: str, password: str) -> Dict[str, Any]:
    uname = (username or "").strip().lower()
    dname = (display_name or "").strip() or uname
    now = _now()
    with db() as conn:
        exists = conn.execute("SELECT id FROM users WHERE username = ?", (uname,)).fetchone()
        if exists:
            raise FriendlyError(409, "Tên đăng nhập đã được sử dụng")
        cur = conn.execute(
            """
            INSERT INTO users (username, display_name, password_hash, share_duration_hours, created_at, last_seen_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (uname, dname[:40], _hash_password(password), DEFAULT_SHARE_HOURS, _iso(now), _iso(now)),
        )
        user_id = cur.lastrowid
        token = _create_session(conn, user_id, now)
        row = _get_user(conn, user_id)
        return {"token": token, "user": _me_view(conn, row, now)}


def login(username: str, password: str) -> Dict[str, Any]:
    uname = (username or "").strip().lower()
    now = _now()
    with db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (uname,)).fetchone()
        if not row or not _verify_password(password, row["password_hash"]):
            raise FriendlyError(401, "Sai tên đăng nhập hoặc mật khẩu")
        token = _create_session(conn, row["id"], now)
        conn.execute("UPDATE users SET last_seen_at = ? WHERE id = ?", (_iso(now), row["id"]))
        return {"token": token, "user": _me_view(conn, row, now)}


def authenticate(token: str):
    """Trả về bản ghi người dùng từ token còn hiệu lực; cập nhật last_seen_at."""
    if not token:
        raise FriendlyError(401, "Thiếu token đăng nhập")
    now = _now()
    th = _token_hash(token)
    with db() as conn:
        sess = conn.execute("SELECT * FROM sessions WHERE token_hash = ?", (th,)).fetchone()
        if not sess or _parse(sess["expires_at"]) <= now:
            raise FriendlyError(401, "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.")
        row = conn.execute("SELECT * FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
        if not row:
            raise FriendlyError(401, "Tài khoản không tồn tại")
        conn.execute("UPDATE users SET last_seen_at = ? WHERE id = ?", (_iso(now), row["id"]))
        return dict(row)


def logout(token: str) -> Dict[str, Any]:
    with db() as conn:
        sess = conn.execute(
            "SELECT user_id FROM sessions WHERE token_hash = ?", (_token_hash(token),)
        ).fetchone()
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_token_hash(token),))
    if sess:
        events.notify(sess["user_id"])
    return {"ok": True}


def logout_all(user_id: int) -> Dict[str, Any]:
    """Đăng xuất khỏi mọi thiết bị: xoá toàn bộ phiên của tài khoản."""
    with db() as conn:
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
    events.notify(user_id)
    return {"ok": True}


def change_password(user_id: int, current_password: str, new_password: str) -> Dict[str, Any]:
    """Đổi mật khẩu: kiểm tra mật khẩu cũ, thu hồi mọi phiên cũ và cấp phiên mới cho thiết bị hiện tại."""
    if len(new_password or "") < 6:
        raise FriendlyError(400, "Mật khẩu mới cần ít nhất 6 ký tự")
    now = _now()
    with db() as conn:
        row = _get_user(conn, user_id)
        if not _verify_password(current_password or "", row["password_hash"]):
            raise FriendlyError(400, "Mật khẩu hiện tại không đúng")
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (_hash_password(new_password), user_id),
        )
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
        token = _create_session(conn, user_id, now)
    events.notify(user_id)
    return {"ok": True, "token": token}


def get_me(user_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        row = _get_user(conn, user_id)
        return _me_view(conn, row, now)


def update_me(
    user_id: int,
    display_name: Optional[str] = None,
    share_paused: Optional[bool] = None,
    share_duration_hours: Optional[int] = None,
) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        row = _get_user(conn, user_id)
        new_name = row["display_name"]
        if display_name is not None:
            new_name = display_name.strip()[:40]
            if not new_name:
                raise FriendlyError(400, "Tên hiển thị không được để trống")
        new_paused = row["share_paused"]
        if share_paused is not None:
            new_paused = 1 if share_paused else 0
        new_hours = row["share_duration_hours"]
        if share_duration_hours is not None:
            new_hours = _clamp_hours(share_duration_hours)
        conn.execute(
            "UPDATE users SET display_name = ?, share_paused = ?, share_duration_hours = ?, last_seen_at = ? WHERE id = ?",
            (new_name, new_paused, new_hours, _iso(now), user_id),
        )
        friends = _friend_ids(conn, user_id)
        row = _get_user(conn, user_id)
        view = _me_view(conn, row, now)
    events.notify(friends)
    return view


# ---------------------------------------------------------------------------
# Mã mời (6 số)
# ---------------------------------------------------------------------------


def _new_invite_code(conn) -> str:
    for _ in range(50):
        code = f"{secrets.randbelow(1_000_000):06d}"
        taken = conn.execute("SELECT 1 FROM invites WHERE code = ?", (code,)).fetchone()
        if not taken:
            return code
    raise FriendlyError(503, "Không tạo được mã mời, hãy thử lại")


def get_invite(user_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        row = conn.execute(
            "SELECT * FROM invites WHERE user_id = ? AND expires_at > ? ORDER BY expires_at DESC LIMIT 1",
            (user_id, _iso(now)),
        ).fetchone()
        if row:
            return {"code": row["code"], "expires_at": row["expires_at"]}
        conn.execute("DELETE FROM invites WHERE user_id = ? OR expires_at <= ?", (user_id, _iso(now)))
        code = _new_invite_code(conn)
        expires_at = _iso(now + timedelta(hours=INVITE_TTL_HOURS))
        conn.execute(
            "INSERT INTO invites (code, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (code, user_id, _iso(now), expires_at),
        )
        return {"code": code, "expires_at": expires_at}


def regenerate_invite(user_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        conn.execute("DELETE FROM invites WHERE user_id = ?", (user_id,))
        code = _new_invite_code(conn)
        expires_at = _iso(now + timedelta(hours=INVITE_TTL_HOURS))
        conn.execute(
            "INSERT INTO invites (code, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (code, user_id, _iso(now), expires_at),
        )
        return {"code": code, "expires_at": expires_at}


# ---------------------------------------------------------------------------
# Lời mời kết bạn + đồng thuận chia sẻ
# ---------------------------------------------------------------------------


def _request_view(conn, link, viewer_id: int, now: datetime) -> Dict[str, Any]:
    incoming = link["addressee_id"] == viewer_id
    other_id = link["requester_id"] if incoming else link["addressee_id"]
    other = _get_user(conn, other_id)
    return {
        "link_id": link["id"],
        "direction": "incoming" if incoming else "outgoing",
        "status": link["status"],
        "user": _public_user(other, now),
        "created_at": link["created_at"],
    }


def send_request(user_id: int, code: str) -> Dict[str, Any]:
    """Gửi lời mời kết nối + chia sẻ vị trí tới người sở hữu mã mời."""
    now = _now()
    now_iso = _iso(now)
    clean = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(clean) != 6:
        raise FriendlyError(400, "Mã mời phải gồm 6 chữ số")
    with db() as conn:
        invite = conn.execute(
            "SELECT * FROM invites WHERE code = ? AND expires_at > ?", (clean, now_iso)
        ).fetchone()
        if not invite:
            raise FriendlyError(404, "Mã mời không hợp lệ hoặc đã hết hạn")
        target_id = invite["user_id"]
        if target_id == user_id:
            raise FriendlyError(400, "Bạn không thể dùng mã mời của chính mình")

        accepted = conn.execute(
            """
            SELECT * FROM links
            WHERE status = 'accepted'
              AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
            """,
            (user_id, target_id, target_id, user_id),
        ).fetchone()
        if accepted:
            raise FriendlyError(409, "Hai bạn đã là bạn bè")

        existing = conn.execute(
            "SELECT * FROM links WHERE requester_id = ? AND addressee_id = ?", (user_id, target_id)
        ).fetchone()
        if existing and existing["status"] == "pending":
            raise FriendlyError(409, "Bạn đã gửi lời mời, đang chờ đối phương xác nhận")

        reverse = conn.execute(
            "SELECT * FROM links WHERE requester_id = ? AND addressee_id = ?", (target_id, user_id)
        ).fetchone()
        if reverse and reverse["status"] == "pending":
            # Cả hai cùng gửi lời mời -> coi như đồng thuận, kích hoạt chia sẻ ngay.
            me = _get_user(conn, user_id)
            expires_at = _iso(now + timedelta(hours=_clamp_hours(me["share_duration_hours"])))
            conn.execute(
                """
                UPDATE links SET status = 'accepted', share_requester = 1, share_addressee = 1,
                                 responded_at = ?, expires_at = ? WHERE id = ?
                """,
                (now_iso, expires_at, reverse["id"]),
            )
            events.notify(user_id, target_id)
            return {"status": "accepted", "link_id": reverse["id"], "expires_at": expires_at}

        if existing:
            conn.execute(
                """
                UPDATE links SET status = 'pending', share_requester = 1, share_addressee = 1,
                                 created_at = ?, responded_at = NULL, expires_at = NULL WHERE id = ?
                """,
                (now_iso, existing["id"]),
            )
            link_id = existing["id"]
        else:
            cur = conn.execute(
                "INSERT INTO links (requester_id, addressee_id, status, created_at) VALUES (?, ?, 'pending', ?)",
                (user_id, target_id, now_iso),
            )
            link_id = cur.lastrowid
    events.notify(user_id, target_id)
    return {"status": "pending", "link_id": link_id}


def list_requests(user_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        incoming = conn.execute(
            "SELECT * FROM links WHERE addressee_id = ? AND status = 'pending' ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
        outgoing = conn.execute(
            "SELECT * FROM links WHERE requester_id = ? AND status = 'pending' ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
        return {
            "incoming": [_request_view(conn, r, user_id, now) for r in incoming],
            "outgoing": [_request_view(conn, r, user_id, now) for r in outgoing],
        }


def respond_request(user_id: int, link_id: int, accept: bool, hours: Optional[int] = None) -> Dict[str, Any]:
    """Người nhận chủ động Đồng ý hoặc Từ chối. Đồng ý = chia sẻ vị trí hai chiều có thời hạn."""
    now = _now()
    now_iso = _iso(now)
    with db() as conn:
        link = _load_link(conn, link_id)
        if link["addressee_id"] != user_id:
            raise FriendlyError(403, "Bạn không thể phản hồi lời mời này")
        if link["status"] != "pending":
            raise FriendlyError(409, "Lời mời đã được xử lý trước đó")
        if not accept:
            conn.execute(
                "UPDATE links SET status = 'declined', responded_at = ? WHERE id = ?",
                (now_iso, link_id),
            )
            events.notify(link["requester_id"], link["addressee_id"])
            return {"ok": True, "status": "declined", "link_id": link_id}
        me = _get_user(conn, user_id)
        duration = _clamp_hours(hours if hours is not None else me["share_duration_hours"])
        expires_at = _iso(now + timedelta(hours=duration))
        conn.execute(
            """
            UPDATE links SET status = 'accepted', share_requester = 1, share_addressee = 1,
                             responded_at = ?, expires_at = ? WHERE id = ?
            """,
            (now_iso, expires_at, link_id),
        )
        events.notify(link["requester_id"], link["addressee_id"])
        return {"ok": True, "status": "accepted", "link_id": link_id, "expires_at": expires_at}


# ---------------------------------------------------------------------------
# Bạn bè, chia sẻ, thu hồi
# ---------------------------------------------------------------------------


def _load_link(conn, link_id: int):
    link = conn.execute("SELECT * FROM links WHERE id = ?", (link_id,)).fetchone()
    if not link:
        raise FriendlyError(404, "Không tìm thấy liên kết")
    return link


def _load_friend_link(conn, user_id: int, link_id: int):
    link = _load_link(conn, link_id)
    if user_id not in (link["requester_id"], link["addressee_id"]) or link["status"] != "accepted":
        raise FriendlyError(404, "Không tìm thấy bạn bè")
    return link


def _friend_view(conn, me_row, link, now: datetime) -> Dict[str, Any]:
    i_am_requester = link["requester_id"] == me_row["id"]
    other_id = link["addressee_id"] if i_am_requester else link["requester_id"]
    other = _get_user(conn, other_id)

    my_flag = link["share_requester"] if i_am_requester else link["share_addressee"]
    their_flag = link["share_addressee"] if i_am_requester else link["share_requester"]
    me_paused = bool(me_row["share_paused"])
    they_paused = bool(other["share_paused"])

    expires_dt = _parse(link["expires_at"]) if link["expires_at"] else None
    expired = expires_dt is None or expires_dt <= now
    seconds_left = max(0, int((expires_dt - now).total_seconds())) if expires_dt else 0

    i_share = bool(my_flag) and not expired and not me_paused
    they_share = bool(their_flag) and not expired and not they_paused
    location = _location_for(conn, other_id, now) if they_share else None

    return {
        "link_id": link["id"],
        "user": _public_user(other, now),
        "connected_at": link["responded_at"],
        "sharing": {
            "i_share": i_share,
            "they_share": they_share,
            "my_share_enabled": bool(my_flag),
            "their_share_enabled": bool(their_flag),
            "i_paused_global": me_paused,
            "they_paused_global": they_paused,
            "expired": expired,
            "expires_at": link["expires_at"],
            "seconds_left": seconds_left,
        },
        "location": location,
    }


def list_friends(user_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        me_row = _get_user(conn, user_id)
        links = conn.execute(
            """
            SELECT * FROM links
            WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)
            ORDER BY responded_at DESC
            """,
            (user_id, user_id),
        ).fetchall()
        return {"friends": [_friend_view(conn, me_row, link, now) for link in links]}


def get_friend(user_id: int, link_id: int) -> Dict[str, Any]:
    now = _now()
    with db() as conn:
        me_row = _get_user(conn, user_id)
        link = _load_friend_link(conn, user_id, link_id)
        return _friend_view(conn, me_row, link, now)


def set_friend_share(user_id: int, link_id: int, enabled: bool, hours: Optional[int] = None) -> Dict[str, Any]:
    """Bật/tắt chia sẻ vị trí của tôi với một người bạn (thu hồi tức thì khi tắt)."""
    now = _now()
    with db() as conn:
        link = _load_friend_link(conn, user_id, link_id)
        me = _get_user(conn, user_id)
        column = "share_requester" if link["requester_id"] == user_id else "share_addressee"
        expires_at = link["expires_at"]
        if enabled:
            if me["share_paused"]:
                raise FriendlyError(409, "Bạn đang tạm dừng chia sẻ toàn bộ. Hãy bật lại trong Cài đặt.")
            duration = _clamp_hours(hours if hours is not None else me["share_duration_hours"])
            expires_at = _iso(now + timedelta(hours=duration))
            conn.execute(
                f"UPDATE links SET {column} = 1, expires_at = ? WHERE id = ?",
                (expires_at, link_id),
            )
        else:
            conn.execute(f"UPDATE links SET {column} = 0 WHERE id = ?", (link_id,))
        events.notify(link["requester_id"], link["addressee_id"])
        return {"ok": True, "enabled": enabled, "expires_at": expires_at}


def remove_friend(user_id: int, link_id: int) -> Dict[str, Any]:
    """Xoá bạn: cắt chia sẻ cả hai chiều ngay lập tức."""
    with db() as conn:
        link = _load_friend_link(conn, user_id, link_id)
        conn.execute("DELETE FROM links WHERE id = ?", (link_id,))
    events.notify(link["requester_id"], link["addressee_id"])
    return {"ok": True}


# ---------------------------------------------------------------------------
# Vị trí mới nhất
# ---------------------------------------------------------------------------


def update_location(
    user_id: int,
    lat: float,
    lng: float,
    accuracy: Optional[float] = None,
    captured_at: Optional[str] = None,
) -> Dict[str, Any]:
    now = _now()
    now_iso = _iso(now)
    if not (-90.0 <= lat <= 90.0) or not (-180.0 <= lng <= 180.0):
        raise FriendlyError(400, "Tọa độ không hợp lệ")
    if accuracy is not None and (accuracy < 0 or accuracy > 100_000):
        raise FriendlyError(400, "Độ chính xác không hợp lệ")
    if captured_at:
        try:
            captured = _parse(captured_at)
        except (ValueError, TypeError):
            raise FriendlyError(400, "Thời điểm cập nhật không hợp lệ")
    else:
        captured = now
    if captured > now + timedelta(minutes=5):
        raise FriendlyError(400, "Thời điểm cập nhật nằm trong tương lai")

    with db() as conn:
        existing = conn.execute("SELECT * FROM locations WHERE user_id = ?", (user_id,)).fetchone()
        ignored = False
        if existing and _parse(existing["captured_at"]) > captured:
            # Dữ liệu cũ gửi bù sau (mất mạng) không được ghi đè vị trí mới hơn.
            ignored = True
        else:
            conn.execute(
                """
                INSERT INTO locations (user_id, lat, lng, accuracy, captured_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    lat = excluded.lat,
                    lng = excluded.lng,
                    accuracy = excluded.accuracy,
                    captured_at = excluded.captured_at,
                    updated_at = excluded.updated_at
                """,
                (user_id, lat, lng, accuracy, _iso(captured), now_iso),
            )
        conn.execute("UPDATE users SET last_seen_at = ? WHERE id = ?", (now_iso, user_id))
        row = conn.execute("SELECT * FROM locations WHERE user_id = ?", (user_id,)).fetchone()
        friends = [] if ignored else _friend_ids(conn, user_id)
    if not ignored:
        events.notify(friends)
    return {"ok": True, "ignored": ignored, "location": _location_from_row(row, now)}
