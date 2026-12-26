"""Luồng thanh toán VietQR: bảng giá, tạo đơn, dựng mã QR, đối soát webhook và tự cấp License Key."""

import base64
import hashlib
import hmac
import io
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import segno

from server.config import (
    get_bank_account,
    get_bank_account_name,
    get_bank_id,
    get_casso_secure_token,
    get_key_prefix,
    get_order_prefix,
    get_order_ttl_minutes,
    get_payos_checksum_key,
    get_plans_raw,
    get_sepay_api_key,
)
from server.database import (
    create_order_record,
    get_conn,
    get_order,
    get_order_by_txn,
    list_pending_orders,
    mark_order_paid,
    write_audit,
)
from server.notify import notify_admins, notify_buyer
from server.security import generate_license_key

DEFAULT_PLANS: List[Dict[str, Any]] = [
    {"id": "thuong", "name": "Focalors Thường", "days": 30, "price": 5000, "tier": "std"},
    {"id": "pro", "name": "Focalors Pro", "days": 30, "price": 5000, "tier": "pro"},
]

# tier quyết định quyền trong app: "std" = bản thường, "pro" = mở Visual X Scan + profile TURBO.

ORDER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


class PaymentConfigError(RuntimeError):
    """Thiếu cấu hình ngân hàng / cổng thanh toán trong .env."""


def get_plans() -> List[Dict[str, Any]]:
    """Trả về bảng giá; cho phép ghi đè hoàn toàn bằng biến môi trường PLANS_JSON."""
    raw = get_plans_raw().strip()
    if raw:
        try:
            data = json.loads(raw)
            plans: List[Dict[str, Any]] = []
            for item in data:
                plan_id = str(item["id"]).strip()
                tier = str(item.get("tier") or "std").strip().lower()
                plans.append(
                    {
                        "id": plan_id,
                        "name": str(item.get("name") or plan_id),
                        "days": int(item["days"]),
                        "price": int(item["price"]),
                        "tier": "pro" if tier == "pro" else "std",
                    }
                )
            if plans:
                return plans
        except (ValueError, KeyError, TypeError):
            pass
    return [dict(p) for p in DEFAULT_PLANS]


def get_plan(plan_id: str) -> Optional[Dict[str, Any]]:
    wanted = (plan_id or "").strip().lower()
    for plan in get_plans():
        if plan["id"].lower() == wanted:
            return plan
    return None


def generate_order_code() -> str:
    suffix = "".join(secrets.choice(ORDER_CODE_ALPHABET) for _ in range(6))
    return f"{get_order_prefix().upper()}{suffix}"


def _tlv(tag: str, value: str) -> str:
    """Một trường EMVCo: tag + độ dài 2 chữ số + giá trị."""
    return f"{tag}{len(value):02d}{value}"


def crc16_ccitt(text: str) -> str:
    """CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) theo chuẩn EMVCo."""
    crc = 0xFFFF
    for byte in text.encode("utf-8"):
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if (crc & 0x8000) else (crc << 1)
            crc &= 0xFFFF
    return f"{crc:04X}"


def build_vietqr_payload(amount: int, content: str) -> str:
    """Dựng chuỗi QR động chuẩn NAPAS/VietQR (QR liền mạch: có sẵn số tiền + nội dung CK)."""
    bank_id = get_bank_id().strip()
    account = get_bank_account().strip()
    if not bank_id or not account:
        raise PaymentConfigError("Chưa cấu hình BANK_ID và BANK_ACCOUNT trong .env")

    beneficiary = _tlv("00", bank_id) + _tlv("01", account)
    merchant = _tlv("00", "A000000727") + _tlv("01", beneficiary) + _tlv("02", "QRIBFTTA")

    payload = (
        _tlv("00", "01")
        + _tlv("01", "12")
        + _tlv("38", merchant)
        + _tlv("53", "704")
        + _tlv("54", str(int(amount)))
        + _tlv("58", "VN")
    )
    note = normalize_content(content)[:25]
    if note:
        payload += _tlv("62", _tlv("01", note))
    payload += "6304"
    return payload + crc16_ccitt(payload)


def render_qr_png(payload: str) -> bytes:
    """Render chuỗi QR thành ảnh PNG (không cần Internet, không phụ thuộc img.vietqr.io)."""
    buf = io.BytesIO()
    segno.make(payload, error="m").save(buf, kind="png", scale=8, border=2)
    return buf.getvalue()


def qr_png_bytes(amount: int, content: str) -> bytes:
    return render_qr_png(build_vietqr_payload(amount, content))


def qr_data_uri(payload: str) -> str:
    """Data URI để web/simulator hiển thị trực tiếp bằng <img src=...>."""
    encoded = base64.b64encode(render_qr_png(payload)).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def normalize_content(text: str) -> str:
    """Bỏ dấu cách/ký tự đặc biệt để so khớp mã đơn trong nội dung chuyển khoản."""
    return re.sub(r"[^A-Z0-9]", "", (text or "").upper())


def create_order(
    plan_id: str,
    tg_chat_id: Optional[int] = None,
    buyer_name: str = "",
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    plan = get_plan(plan_id)
    if not plan:
        raise ValueError("Gói không tồn tại")

    code = generate_order_code()
    while get_order(code, db_path=db_path) is not None:
        code = generate_order_code()

    order = create_order_record(
        code=code,
        plan_id=plan["id"],
        days=plan["days"],
        amount=plan["price"],
        tg_chat_id=tg_chat_id,
        buyer_name=buyer_name,
        ttl_minutes=get_order_ttl_minutes(),
        tier=plan.get("tier", "std"),
        db_path=db_path,
    )
    order["plan_name"] = plan["name"]
    order["qr_payload"] = build_vietqr_payload(order["amount"], code)
    order["qr_url"] = qr_data_uri(order["qr_payload"])
    order["bank_id"] = get_bank_id().strip()
    order["bank_account"] = get_bank_account().strip()
    order["bank_account_name"] = get_bank_account_name().strip()
    write_audit(
        "ORDER_CREATE",
        None,
        None,
        f"{code} • {plan['name']} • {plan['price']}đ",
        db_path=db_path,
    )
    return order


def order_with_qr(order: Dict[str, Any]) -> Dict[str, Any]:
    enriched = dict(order)
    try:
        payload = build_vietqr_payload(int(order["amount"]), str(order["code"]))
        enriched["qr_payload"] = payload
        enriched["qr_url"] = qr_data_uri(payload)
    except PaymentConfigError:
        enriched["qr_payload"] = ""
        enriched["qr_url"] = ""
    plan = get_plan(str(order.get("plan_id", "")))
    enriched["plan_name"] = plan["name"] if plan else str(order.get("plan_id", ""))
    enriched["bank_account"] = get_bank_account().strip()
    enriched["bank_account_name"] = get_bank_account_name().strip()
    return enriched


# ---------------------------------------------------------------------------
# Xác thực webhook
# ---------------------------------------------------------------------------


def _payos_signature(data: Dict[str, Any], checksum_key: str) -> str:
    raw = "&".join(
        f"{k}={'' if v is None else v}" for k, v in sorted(data.items(), key=lambda kv: kv[0])
    )
    return hmac.new(checksum_key.encode("utf-8"), raw.encode("utf-8"), hashlib.sha256).hexdigest()


def verify_webhook(provider: str, headers: Dict[str, str], payload: Dict[str, Any]) -> Tuple[bool, str]:
    """Kiểm tra chữ ký/token của cổng thanh toán. Trả về (hợp_lệ, thông_điệp)."""
    provider = (provider or "").strip().lower()
    lowered = {str(k).lower(): str(v) for k, v in headers.items()}

    if provider == "sepay":
        expected = get_sepay_api_key().strip()
        if not expected:
            return False, "Chưa cấu hình SEPAY_WEBHOOK_API_KEY"
        raw_auth = lowered.get("authorization", "")
        token = raw_auth.split(" ", 1)[1].strip() if raw_auth.lower().startswith("apikey ") else ""
        if not token:
            token = lowered.get("x-api-key", "").strip()
        if not token or not hmac.compare_digest(token, expected):
            return False, "Sai Authorization Apikey"
        return True, "ok"

    if provider == "casso":
        expected = get_casso_secure_token().strip()
        if not expected:
            return False, "Chưa cấu hình CASSO_SECURE_TOKEN"
        token = lowered.get("secure-token", "").strip() or lowered.get("x-casso-signature", "").strip()
        if not token or not hmac.compare_digest(token, expected):
            return False, "Sai Secure-Token"
        return True, "ok"

    if provider == "payos":
        expected = get_payos_checksum_key().strip()
        if not expected:
            return False, "Chưa cấu hình PAYOS_CHECKSUM_KEY"
        signature = str(payload.get("signature") or "").strip().lower()
        data = payload.get("data")
        if not signature or not isinstance(data, dict):
            return False, "Thiếu signature hoặc data"
        if not hmac.compare_digest(_payos_signature(data, expected), signature):
            return False, "Sai chữ ký PayOS"
        return True, "ok"

    return False, f"Cổng thanh toán không hỗ trợ: {provider or '(trống)'}"


# ---------------------------------------------------------------------------
# Chuẩn hoá payload webhook thành danh sách giao dịch
# ---------------------------------------------------------------------------


def extract_transactions(provider: str, payload: Dict[str, Any]) -> List[Dict[str, Any]]:
    provider = (provider or "").strip().lower()
    result: List[Dict[str, Any]] = []

    def _add(txn_id: Any, amount: Any, content: Any, when: Any = None) -> None:
        try:
            value = int(amount)
        except (TypeError, ValueError):
            return
        if value <= 0:
            return
        result.append(
            {
                "txn_id": str(txn_id or "").strip(),
                "amount": value,
                "content": str(content or ""),
                "when": str(when or ""),
            }
        )

    if provider == "sepay":
        if str(payload.get("transferType", "in")).lower() not in ("in", "credit"):
            return []
        _add(
            payload.get("id") or payload.get("referenceCode"),
            payload.get("transferAmount") or payload.get("amount"),
            payload.get("content") or payload.get("description"),
            payload.get("transactionDate"),
        )
        return result

    if provider == "casso":
        if payload.get("error") not in (0, None, "0"):
            return []
        for item in payload.get("data") or []:
            if not isinstance(item, dict):
                continue
            _add(item.get("tid") or item.get("id"), item.get("amount"), item.get("description"), item.get("when"))
        return result

    if provider == "payos":
        if str(payload.get("code", "00")) != "00":
            return []
        data = payload.get("data") or {}
        if not isinstance(data, dict):
            return []
        _add(
            data.get("reference") or data.get("orderCode"),
            data.get("amount"),
            data.get("description") or data.get("content") or data.get("orderCode"),
            data.get("transactionDateTime"),
        )
        return result

    return result


# ---------------------------------------------------------------------------
# Đối soát & cấp key
# ---------------------------------------------------------------------------


def _issue_license_key(order: Dict[str, Any], db_path: Optional[str] = None) -> Tuple[str, datetime]:
    now = datetime.now(timezone.utc)
    expired_at = now + timedelta(days=int(order["days"]))
    key = generate_license_key(get_key_prefix())
    with get_conn(db_path) as conn:
        conn.execute(
            """
            INSERT INTO licenses (key, hwid, expired_at, is_active, note, tier, created_at)
            VALUES (?, NULL, ?, 1, ?, ?, ?)
            """,
            (
                key,
                expired_at.isoformat(),
                f"VietQR {order['code']} ({order.get('tier', 'std')})",
                order.get("tier", "std"),
                now.isoformat(),
            ),
        )
    write_audit(
        "PAYMENT_ISSUE",
        key,
        None,
        f"Đơn {order['code']} • {order['amount']}đ • {order['days']} ngày",
        db_path=db_path,
    )
    return key, expired_at


def settle_transaction(
    txn: Dict[str, Any],
    provider: str,
    db_path: Optional[str] = None,
) -> Dict[str, Any]:
    """Khớp một giao dịch ngân hàng với đơn hàng rồi cấp key. Idempotent theo mã giao dịch."""
    txn_id = txn.get("txn_id") or ""
    amount = int(txn.get("amount") or 0)
    content = txn.get("content") or ""

    if txn_id:
        existing = get_order_by_txn(txn_id, db_path=db_path)
        if existing:
            return {"result": "duplicate", "order": existing}

    normalized = normalize_content(content)
    order: Optional[Dict[str, Any]] = None
    for candidate in list_pending_orders(db_path=db_path):
        if candidate["code"] in normalized:
            order = candidate
            break

    if order is None:
        write_audit(
            "PAYMENT_UNKNOWN",
            None,
            None,
            f"{provider}:{txn_id} • {amount}đ • {content[:80]}",
            db_path=db_path,
        )
        return {"result": "unknown_order", "content": content, "amount": amount}

    if order["status"] == "paid":
        return {"result": "duplicate", "order": order}

    if amount < int(order["amount"]):
        # Giữ đơn ở trạng thái pending để khách chuyển bù phần còn thiếu vẫn khớp được.
        write_audit(
            "PAYMENT_UNDERPAID",
            None,
            None,
            f"{order['code']} • cần {order['amount']}đ • nhận {amount}đ",
            db_path=db_path,
        )
        notify_admins(
            f"⚠️ Đơn {order['code']} chuyển thiếu: cần {order['amount']}đ, nhận {amount}đ "
            f"(giao dịch {txn_id or 'n/a'}). Đơn đang ở trạng thái underpaid."
        )
        return {"result": "underpaid", "order": order}

    license_key, expired_at = _issue_license_key(order, db_path=db_path)
    mark_order_paid(
        order["code"],
        license_key=license_key,
        provider=provider,
        provider_txn=txn_id,
        db_path=db_path,
    )
    paid_order = get_order(order["code"], db_path=db_path) or order

    plan = get_plan(str(order["plan_id"]))
    notify_buyer(
        paid_order,
        license_key=license_key,
        expired_at=expired_at,
        plan_name=plan["name"] if plan else str(order["plan_id"]),
    )
    notify_admins(
        f"💰 Đã bán đơn {order['code']}: {order['plan_id']} • {amount}đ • key {license_key}"
    )
    return {
        "result": "paid",
        "order": paid_order,
        "license_key": license_key,
        "expired_at": expired_at.isoformat(),
    }


def format_price(amount: int) -> str:
    return f"{int(amount):,}".replace(",", ".") + "đ"
