"""Bộ đếm sự kiện trong bộ nhớ để đẩy cập nhật realtime (SSE) tới từng người dùng.

Mỗi thay đổi dữ liệu liên quan tới một người dùng sẽ tăng số phiên bản của người đó.
Endpoint SSE so sánh số phiên bản để phát sự kiện `sync`; client gọi lại API để lấy dữ liệu mới.
Cách này không phụ thuộc event loop nên gọi được từ các hàm nghiệp vụ đồng bộ (threadpool).
"""

import threading
from typing import Iterable, Optional

_lock = threading.Lock()
_versions: dict = {}


def notify(*user_ids: Optional[Iterable[int]]) -> None:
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
            _versions[uid] = _versions.get(uid, 0) + 1


def version(user_id: int) -> int:
    with _lock:
        return _versions.get(int(user_id), 0)


def reset() -> None:
    """Dùng cho kiểm thử."""
    with _lock:
        _versions.clear()
