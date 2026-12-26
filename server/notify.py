"""Gửi thông báo Telegram trực tiếp từ FastAPI (dùng chung TELEGRAM_BOT_TOKEN với bot admin)."""

from datetime import datetime
from typing import Any, Dict, Optional

import httpx

from server.config import get_admin_ids, get_telegram_bot_token

_PLACEHOLDER_TOKEN = "YOUR_TELEGRAM_BOT_TOKEN_HERE"


def _log(text: str) -> None:
    """In log an toàn: console Windows (cp1252) không in được emoji sẽ làm webhook trả 500."""
    try:
        print(text)
    except UnicodeEncodeError:
        print(text.encode("ascii", "backslashreplace").decode("ascii"))


def send_telegram_message(chat_id: Optional[int], text: str) -> bool:
    """Gửi 1 tin nhắn text. Trả về False (không ném lỗi) nếu chưa cấu hình token hoặc mạng lỗi."""
    token = get_telegram_bot_token().strip()
    if not chat_id or not token or token == _PLACEHOLDER_TOKEN:
        _log(f"[NOTIFY][SKIP] chat_id={chat_id} :: {text}")
        return False
    try:
        response = httpx.post(
            f"https://api.telegram.org/bot{token}/sendMessage",
            json={
                "chat_id": int(chat_id),
                "text": text,
                "disable_web_page_preview": True,
            },
            timeout=10.0,
        )
        if response.status_code != 200:
            _log(f"[NOTIFY][FAIL] {response.status_code} :: {response.text[:200]}")
            return False
        return True
    except Exception as exc:  # noqa: BLE001 - không được làm webhook thanh toán thất bại
        _log(f"[NOTIFY][ERROR] {exc}")
        return False


def notify_admins(text: str) -> None:
    for admin_id in get_admin_ids():
        try:
            send_telegram_message(admin_id, text)
        except Exception as exc:  # noqa: BLE001 - lỗi thông báo không được chặn cấp key
            _log(f"[NOTIFY][ERROR] admin={admin_id} :: {exc}")


def format_vnd(amount: Any) -> str:
    return f"{int(amount):,}".replace(",", ".") + "đ"


def notify_buyer(
    order: Dict[str, Any],
    license_key: str,
    expired_at: datetime,
    plan_name: str = "",
) -> None:
    chat_id = order.get("tg_chat_id")
    if not chat_id:
        return
    label = plan_name or str(order.get("plan_id", ""))
    text = (
        "✅ THANH TOÁN THÀNH CÔNG\n\n"
        f"Mã đơn: {order['code']}\n"
        f"Gói: {label} ({order['days']} ngày)\n"
        f"Số tiền: {format_vnd(order['amount'])}\n\n"
        f"🔑 License Key: {license_key}\n"
        f"Hạn dùng: {expired_at.strftime('%Y-%m-%d %H:%M UTC')}\n\n"
        "Mở app Focalors → dán key vào ô kích hoạt để sử dụng."
    )
    try:
        send_telegram_message(int(chat_id), text)
    except Exception as exc:  # noqa: BLE001 - lỗi thông báo không được chặn cấp key
        _log(f"[NOTIFY][ERROR] chat_id={chat_id} :: {exc}")
