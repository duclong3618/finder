"""Giới hạn tần suất API Friendly (cửa sổ trượt trong bộ nhớ tiến trình)."""

import threading
import time
from collections import deque
from typing import Deque, Dict, Tuple


class RateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: Dict[str, Deque[float]] = {}

    def hit(self, key: str, limit: int, window: float) -> Tuple[bool, float]:
        """Trả về (được phép, số giây cần chờ)."""
        now = time.monotonic()
        cutoff = now - window
        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                bucket = deque()
                self._hits[key] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return False, max(0.0, bucket[0] + window - now)
            bucket.append(now)
            return True, 0.0

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = RateLimiter()
