"""Tiện ích tạo License Key, chuẩn hóa JSON và ký/xác thực HMAC-SHA256."""

import hashlib
import hmac
import json
import secrets
import string
import time
from typing import Any, Dict, Optional

from server.config import get_hmac_secret


def generate_license_key(prefix: str = "TOOL") -> str:
    alphabet = string.ascii_uppercase + string.digits
    p1 = "".join(secrets.choice(alphabet) for _ in range(4))
    p2 = "".join(secrets.choice(alphabet) for _ in range(4))
    p3 = "".join(secrets.choice(alphabet) for _ in range(4))
    return f"{prefix.upper()}-{p1}-{p2}-{p3}"


def canonical_payload(data: Dict[str, Any]) -> str:
    """Chuẩn hóa JSON (khớp từng byte với JS/Kotlin client, giữ nguyên UTF-8)."""
    return json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sign_response(
    payload: Dict[str, Any],
    secret: Optional[str] = None,
    ts_override: Optional[int] = None,
) -> Dict[str, Any]:
    """Đính kèm ts, nonce và chữ ký HMAC-SHA256 hex chữ thường vào phản hồi."""
    key = secret if secret is not None else get_hmac_secret()
    body = dict(payload)
    body["ts"] = int(time.time()) if ts_override is None else int(ts_override)
    body["nonce"] = secrets.token_hex(8)
    raw = canonical_payload(body).encode("utf-8")
    body["sig"] = hmac.new(key.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    return body


def verify_signed_response(
    signed_payload: Dict[str, Any],
    secret: Optional[str] = None,
    max_skew_seconds: int = 300,
    now_override: Optional[int] = None,
) -> bool:
    """Xác thực chữ ký HMAC-SHA256 và kiểm tra độ lệch timestamp chống replay attack."""
    if not isinstance(signed_payload, dict):
        return False

    key = secret if secret is not None else get_hmac_secret()
    data = dict(signed_payload)
    received_sig = data.pop("sig", None)
    ts = data.get("ts")

    if not received_sig or not isinstance(ts, int) or isinstance(ts, bool):
        return False

    now_sec = int(time.time()) if now_override is None else int(now_override)
    if abs(now_sec - ts) > max_skew_seconds:
        return False

    raw = canonical_payload(data).encode("utf-8")
    expected = hmac.new(key.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, str(received_sig).lower())
