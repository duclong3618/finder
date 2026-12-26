"""Đọc và cung cấp cấu hình môi trường tập trung cho Server và Telegram Bot."""

import os
from pathlib import Path
from typing import Set

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass


def get_admin_secret() -> str:
    return os.getenv("ADMIN_SECRET", "CHANGE_ME_SUPER_SECRET_123")


def get_hmac_secret() -> str:
    return os.getenv("HMAC_SECRET", "CHANGE_ME_HMAC_SIGNING_KEY_999")


def get_db_path() -> str:
    return os.getenv("DB_PATH", "data/licenses.db")


def get_telegram_bot_token() -> str:
    return os.getenv("TELEGRAM_BOT_TOKEN", "YOUR_TELEGRAM_BOT_TOKEN_HERE")


def get_key_prefix() -> str:
    return os.getenv("KEY_PREFIX", "TOOL")


def get_bank_id() -> str:
    return os.getenv("BANK_ID", "970436")


def get_bank_account() -> str:
    return os.getenv("BANK_ACCOUNT", "")


def get_bank_account_name() -> str:
    return os.getenv("BANK_ACCOUNT_NAME", "FOCALORS")


def get_order_prefix() -> str:
    return os.getenv("ORDER_PREFIX", "FOCA")


def get_order_ttl_minutes() -> int:
    try:
        return max(5, int(os.getenv("ORDER_TTL_MINUTES", "30")))
    except ValueError:
        return 30


def get_payment_provider() -> str:
    return os.getenv("PAYMENT_PROVIDER", "sepay").strip().lower()


def get_sepay_api_key() -> str:
    return os.getenv("SEPAY_WEBHOOK_API_KEY", "")


def get_casso_secure_token() -> str:
    return os.getenv("CASSO_SECURE_TOKEN", "")


def get_payos_checksum_key() -> str:
    return os.getenv("PAYOS_CHECKSUM_KEY", "")


def get_plans_raw() -> str:
    return os.getenv("PLANS_JSON", "")


def get_admin_ids() -> Set[int]:
    raw = os.getenv("ADMIN_IDS", "123456789")
    result: Set[int] = set()
    for part in raw.split(","):
        part = part.strip()
        if part.isdigit():
            result.add(int(part))
    return result
