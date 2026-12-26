"""FastAPI License Key, HWID Lock, Heartbeat, Remote Config & Simulator Host."""

import hmac
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from friendly.api import router as friendly_router
from friendly.db import FriendlyDbError
from friendly.service import FriendlyError
from pymongo.errors import PyMongoError

from server.config import get_admin_secret, get_bank_account, get_payment_provider
from server.database import (
    get_conn,
    get_order,
    get_remote_config,
    init_db,
    list_recent_logs,
    set_remote_config,
    write_audit,
)
from server.payments import (
    PaymentConfigError,
    create_order,
    extract_transactions,
    get_plans,
    order_with_qr,
    settle_transaction,
    verify_webhook,
)
from server.schemas import (
    BanKeyRequest,
    CreateKeyRequest,
    CreateOrderRequest,
    ExtendKeyRequest,
    HeartbeatRequest,
    KeyActionRequest,
    RemoteConfigSchema,
    VerifyRequest,
)
from server.security import generate_license_key, sign_response

init_db()

app = FastAPI(
    title="Auto Core License & Remote Config Server",
    version="1.2.0",
    description="Backend xác thực License Key/HWID, Heartbeat, HMAC-SHA256 và Remote Config OTA.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

SIMULATOR_HTML = Path(__file__).resolve().parent.parent / "simulator" / "index.html"
FRIENDLY_WEB_DIR = Path(__file__).resolve().parent.parent / "friendly" / "web"

app.include_router(friendly_router)
if FRIENDLY_WEB_DIR.exists():
    app.mount("/friendly-assets", StaticFiles(directory=FRIENDLY_WEB_DIR), name="friendly-assets")


@app.exception_handler(FriendlyError)
async def friendly_error_handler(request: Request, exc: FriendlyError):
    return JSONResponse(status_code=exc.status, content={"detail": exc.detail})


@app.exception_handler(FriendlyDbError)
@app.exception_handler(PyMongoError)
async def friendly_db_error_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=503,
        content={"detail": "Friendly chưa kết nối được database MongoDB. Kiểm tra FRIENDLY_MONGODB_URI."},
    )


def require_admin(x_admin_secret: str = Header(..., alias="X-Admin-Secret")) -> None:
    if not hmac.compare_digest(x_admin_secret, get_admin_secret()):
        raise HTTPException(status_code=403, detail="Sai X-Admin-Secret")


@app.get("/", include_in_schema=False)
def root_redirect():
    return RedirectResponse(url="/simulator")


@app.get("/simulator", include_in_schema=False)
def serve_simulator():
    if not SIMULATOR_HTML.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy simulator/index.html")
    return FileResponse(SIMULATOR_HTML)


@app.get("/health")
def health_check():
    return {"status": "ok", "utc": datetime.now(timezone.utc).isoformat()}


@app.post("/api/verify")
def verify_license(req: VerifyRequest):
    key = req.key.strip().upper()
    hwid = req.hwid.strip().upper()
    if not key or not hwid:
        return sign_response({"valid": False, "message": "Thiếu Key hoặc HWID"})

    now = datetime.now(timezone.utc)
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM licenses WHERE key = ?", (key,)).fetchone()
        if not row:
            write_audit("VERIFY_FAIL", key, hwid, "Key không tồn tại", conn=conn)
            return sign_response({"valid": False, "message": "License Key không tồn tại"})

        if row["is_active"] == 0:
            write_audit("VERIFY_FAIL", key, hwid, "Key đã bị khóa (BAN)", conn=conn)
            return sign_response({"valid": False, "message": "Key đã bị vô hiệu hóa (BAN)"})

        expired_dt = datetime.fromisoformat(row["expired_at"])
        if now > expired_dt:
            write_audit("VERIFY_FAIL", key, hwid, "Key hết hạn", conn=conn)
            return sign_response({"valid": False, "message": "Key đã hết hạn sử dụng"})

        saved_hwid = row["hwid"]
        if not saved_hwid:
            conn.execute(
                "UPDATE licenses SET hwid = ?, last_seen_at = ? WHERE key = ?",
                (hwid, now.isoformat(), key),
            )
            write_audit("HWID_BOUND", key, hwid, f"Gắn thiết bị lần đầu (v{req.version})", conn=conn)
        elif saved_hwid != hwid:
            write_audit("HWID_MISMATCH", key, hwid, f"Khác HWID đã lưu ({saved_hwid})", conn=conn)
            return sign_response(
                {"valid": False, "message": "Key đã được kích hoạt trên thiết bị khác"}
            )
        else:
            conn.execute(
                "UPDATE licenses SET last_seen_at = ? WHERE key = ?",
                (now.isoformat(), key),
            )
            write_audit("VERIFY_OK", key, hwid, f"Đăng nhập hợp lệ (v{req.version})", conn=conn)

    return sign_response(
        {
            "valid": True,
            "expired_at": expired_dt.strftime("%Y-%m-%d %H:%M UTC"),
            "tier": str(row["tier"] or "std"),
            "config": get_remote_config(),
        }
    )


@app.post("/api/heartbeat")
def heartbeat(req: HeartbeatRequest):
    """Kiểm tra định kỳ từ Android client để ngắt ngay nếu Admin BAN hoặc key hết hạn."""
    key = req.key.strip().upper()
    hwid = req.hwid.strip().upper()
    now = datetime.now(timezone.utc)

    with get_conn() as conn:
        row = conn.execute("SELECT * FROM licenses WHERE key = ?", (key,)).fetchone()
        if not row:
            return sign_response({"valid": False, "message": "Key không tồn tại"})
        if row["is_active"] == 0:
            write_audit("HEARTBEAT_STOP", key, hwid, "Key bị BAN khi đang chạy", conn=conn)
            return sign_response({"valid": False, "message": "Key đã bị khóa bởi Admin"})
        expired_dt = datetime.fromisoformat(row["expired_at"])
        if now > expired_dt:
            write_audit("HEARTBEAT_STOP", key, hwid, "Key hết hạn khi đang chạy", conn=conn)
            return sign_response({"valid": False, "message": "Key đã hết hạn sử dụng"})
        if row["hwid"] != hwid:
            write_audit("HEARTBEAT_STOP", key, hwid, "HWID bị reset hoặc thay đổi", conn=conn)
            return sign_response({"valid": False, "message": "Thiết bị không còn khớp HWID"})

        conn.execute(
            "UPDATE licenses SET last_seen_at = ? WHERE key = ?",
            (now.isoformat(), key),
        )

    return sign_response(
        {
            "valid": True,
            "expired_at": expired_dt.strftime("%Y-%m-%d %H:%M UTC"),
            "tier": str(row["tier"] or "std"),
            "config": get_remote_config(),
        }
    )


@app.get("/api/plans")
def public_plans():
    """Bảng giá công khai để bot và web hiển thị cho khách."""
    return {
        "plans": get_plans(),
        "provider": get_payment_provider(),
        "bank_configured": bool(get_bank_account().strip()),
    }


@app.post("/api/orders")
def create_payment_order(req: CreateOrderRequest):
    """Tạo đơn hàng + mã QR VietQR. Khách chuyển đúng nội dung = mã đơn."""
    try:
        order = create_order(req.plan_id, tg_chat_id=req.tg_chat_id, buyer_name=req.buyer_name)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PaymentConfigError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return order


@app.get("/api/orders/{code}")
def payment_order_status(code: str):
    order = get_order(code)
    if not order:
        raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng")
    return order_with_qr(order)


@app.post("/webhook/payment")
async def payment_webhook(request: Request, provider: str = ""):
    """Webhook SePay / Casso / PayOS: đối soát giao dịch và tự cấp License Key."""
    chosen = (provider or get_payment_provider()).strip().lower()
    try:
        payload = await request.json()
    except Exception as exc:  # noqa: BLE001 - payload hỏng do cổng thanh toán gửi sai
        raise HTTPException(status_code=400, detail="Payload không phải JSON hợp lệ") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Payload không hợp lệ")

    valid, message = verify_webhook(chosen, dict(request.headers), payload)
    if not valid:
        status_code = 503 if message.startswith("Chưa cấu hình") else 401
        write_audit("PAYMENT_REJECT", None, None, f"{chosen}: {message}")
        raise HTTPException(status_code=status_code, detail=message)

    transactions = extract_transactions(chosen, payload)
    results = [settle_transaction(txn, chosen) for txn in transactions]
    return {
        "success": True,
        "provider": chosen,
        "processed": len(results),
        "paid": sum(1 for r in results if r["result"] == "paid"),
        "results": [
            {"result": r["result"], "code": (r.get("order") or {}).get("code")} for r in results
        ],
    }


@app.post("/admin/create-key", dependencies=[Depends(require_admin)])
def create_keys(req: CreateKeyRequest):
    now = datetime.now(timezone.utc)
    expired_at = (now + timedelta(days=req.days)).isoformat()
    created_keys: List[str] = []

    with get_conn() as conn:
        for _ in range(req.count):
            new_key = generate_license_key(req.prefix)
            conn.execute(
                """
                INSERT INTO licenses (key, hwid, expired_at, is_active, note, created_at)
                VALUES (?, NULL, ?, 1, ?, ?)
                """,
                (new_key, expired_at, req.note, now.isoformat()),
            )
            created_keys.append(new_key)

    write_audit("ADMIN_CREATE", created_keys[0], None, f"Tạo {req.count} key ({req.days} ngày)")
    return {"created": created_keys, "expired_at": expired_at}


@app.post("/admin/reset-hwid", dependencies=[Depends(require_admin)])
def reset_hwid(req: KeyActionRequest):
    key = req.key.strip().upper()
    with get_conn() as conn:
        cur = conn.execute("UPDATE licenses SET hwid = NULL WHERE key = ?", (key,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Không tìm thấy key")
    write_audit("ADMIN_RESET_HWID", key, None, "Đã xóa ràng buộc HWID")
    return {"ok": True, "message": f"Đã reset HWID cho key {key}"}


@app.post("/admin/extend-key", dependencies=[Depends(require_admin)])
def extend_key(req: ExtendKeyRequest):
    key = req.key.strip().upper()
    with get_conn() as conn:
        row = conn.execute("SELECT expired_at FROM licenses WHERE key = ?", (key,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy key")
        now = datetime.now(timezone.utc)
        base = max(now, datetime.fromisoformat(row["expired_at"]))
        new_dt = base + timedelta(days=req.days)
        conn.execute("UPDATE licenses SET expired_at = ? WHERE key = ?", (new_dt.isoformat(), key))
    write_audit("ADMIN_EXTEND", key, None, f"+{req.days} ngày")
    return {"ok": True, "key": key, "expired_at": new_dt.isoformat()}


@app.post("/admin/set-status", dependencies=[Depends(require_admin)])
def set_key_status(req: BanKeyRequest):
    key = req.key.strip().upper()
    status = 1 if req.active else 0
    with get_conn() as conn:
        cur = conn.execute("UPDATE licenses SET is_active = ? WHERE key = ?", (status, key))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Không tìm thấy key")
    write_audit("ADMIN_STATUS", key, None, "ACTIVE" if req.active else "BANNED")
    return {"ok": True, "key": key, "active": req.active}


@app.get("/admin/config", dependencies=[Depends(require_admin)])
def read_remote_config():
    return get_remote_config()


@app.put("/admin/config", dependencies=[Depends(require_admin)])
def update_remote_config(cfg: RemoteConfigSchema):
    updated_at = set_remote_config(cfg.model_dump())
    write_audit("ADMIN_CONFIG", None, None, f"Cập nhật package={cfg.targetPackage}")
    return {"ok": True, "updated_at": updated_at, "config": cfg.model_dump()}


@app.get("/admin/keys", dependencies=[Depends(require_admin)])
def list_keys():
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT key, hwid, expired_at, is_active, note, created_at, last_seen_at
            FROM licenses ORDER BY created_at DESC LIMIT 100
            """
        ).fetchall()
    return [dict(r) for r in rows]


@app.get("/admin/logs", dependencies=[Depends(require_admin)])
def get_logs(limit: int = 30):
    return list_recent_logs(limit=limit)


@app.get("/admin/orders", dependencies=[Depends(require_admin)])
def list_orders(limit: int = 50):
    safe_limit = max(1, min(200, int(limit)))
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM orders ORDER BY created_at DESC LIMIT ?", (safe_limit,)
        ).fetchall()
    return [dict(r) for r in rows]
