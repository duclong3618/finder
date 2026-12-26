"""Hệ thống sự kiện realtime (SSE) kèm ticket ngắn hạn dùng 1 lần.

Không truyền Bearer token trên URL query để tránh lộ token trong access log.
Client gọi POST /api/events/ticket (Bearer header) để nhận ticket 60s, sau đó mở
EventSource('/api/events?ticket=...').
"""

import secrets
import threading
import time
from typing import Dict, Iterable, Optional, Tuple

TICKET_TTL_SECONDS = 60.0

_lock = threading.Lock()
_versions: Dict[str, int] = {}
_tickets: Dict[str, Tuple[int, float]] = {}  # ticket -> (user_id, expires_monotonic)
_rtc_seq = 0
_rtc_signals: Dict[str, list] = {}  # room_code -> [(seq, from_uid, kind, data, expires_monotonic)]
RTC_TTL_SECONDS = 90.0
RTC_MAX_PER_ROOM = 60


def notify_user(*user_ids: Optional[Iterable[int]]) -> None:
    ids = set()
    for item in user_ids:
        if item is None:
            continue
        if isinstance(item, (list, tuple, set)):
            ids.update(int(uid) for uid in item if uid is not None)
        else:
            ids.add(int(item))
    if not ids:
        return
    with _lock:
        for uid in ids:
            k = f"u:{uid}"
            _versions[k] = _versions.get(k, 0) + 1


def notify_room(room_code: str) -> None:
    if not room_code:
        return
    code = room_code.strip().upper()
    with _lock:
        k = f"r:{code}"
        _versions[k] = _versions.get(k, 0) + 1


def version_user(user_id: int) -> int:
    with _lock:
        return _versions.get(f"u:{int(user_id)}", 0)


def version_room(room_code: str) -> int:
    with _lock:
        return _versions.get(f"r:{room_code.strip().upper()}", 0)


def issue_ticket(user_id: int) -> str:
    ticket = secrets.token_urlsafe(24)
    now = time.monotonic()
    with _lock:
        # Dọn ticket hết hạn
        expired = [k for k, (_, exp) in _tickets.items() if exp <= now]
        for k in expired:
            _tickets.pop(k, None)
        _tickets[ticket] = (int(user_id), now + TICKET_TTL_SECONDS)
    return ticket


def consume_ticket(ticket: str) -> Optional[int]:
    if not ticket:
        return None
    now = time.monotonic()
    with _lock:
        entry = _tickets.pop(ticket.strip(), None)
        if not entry:
            return None
        user_id, exp = entry
        if exp <= now:
            return None
        return user_id


def push_rtc_signal(room_code: str, from_uid: int, kind: str, data: dict) -> int:
    global _rtc_seq
    code = room_code.strip().upper()
    now = time.monotonic()
    with _lock:
        _rtc_seq += 1
        seq = _rtc_seq
        bucket = _rtc_signals.setdefault(code, [])
        bucket[:] = [item for item in bucket if item[4] > now]
        bucket.append((seq, int(from_uid), kind, data, now + RTC_TTL_SECONDS))
        if len(bucket) > RTC_MAX_PER_ROOM:
            del bucket[:-RTC_MAX_PER_ROOM]
        k = f"r:{code}"
        _versions[k] = _versions.get(k, 0) + 1
    return seq


def pull_rtc_signals(room_code: str, viewer_uid: int, after_seq: int = 0) -> Tuple[list, int]:
    code = room_code.strip().upper()
    now = time.monotonic()
    with _lock:
        bucket = _rtc_signals.get(code)
        if not bucket:
            return [], after_seq
        bucket[:] = [item for item in bucket if item[4] > now]
        out = []
        last = after_seq
        for seq, from_uid, kind, data, _ in bucket:
            if seq > last:
                last = seq
            if seq > after_seq and from_uid != int(viewer_uid):
                out.append({"seq": seq, "from_uid": from_uid, "kind": kind, "data": data})
        return out, last


def reset() -> None:
    global _rtc_seq
    with _lock:
        _versions.clear()
        _tickets.clear()
        _rtc_signals.clear()
        _rtc_seq = 0
