"""API HTTP cho Friendly + trang web tĩnh."""

import asyncio
import base64
import io
import math
import time
from pathlib import Path
from typing import Any, Dict, Optional

import segno
from fastapi import APIRouter, Body, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from friendly import events, service
from friendly.ratelimit import limiter

WEB_DIR = Path(__file__).resolve().parent / "web"
router = APIRouter()
api = APIRouter(prefix="/api/friendly", tags=["friendly"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=24, pattern=r"^[A-Za-z0-9_.]+$")
    display_name: str = Field(default="", max_length=40)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=24)
    password: str = Field(..., min_length=1, max_length=128)


class UpdateMeRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, max_length=40)
    share_paused: Optional[bool] = None
    share_duration_hours: Optional[int] = Field(default=None, ge=1, le=168)


class SendRequestRequest(BaseModel):
    code: str = Field(..., min_length=1, max_length=12)


class AcceptRequest(BaseModel):
    hours: Optional[int] = Field(default=None, ge=1, le=168)


class ShareRequest(BaseModel):
    enabled: bool
    hours: Optional[int] = Field(default=None, ge=1, le=168)


class LocationRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    accuracy: Optional[float] = Field(default=None, ge=0, le=100000)
    captured_at: Optional[str] = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


# ---------------------------------------------------------------------------
# Phụ trợ
# ---------------------------------------------------------------------------


def _bearer(authorization: Optional[str]) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Thiếu token đăng nhập")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Thiếu token đăng nhập")
    return token


def _current_user(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    return service.authenticate(_bearer(authorization))


def _rate_limit(request: Request, bucket: str, limit: int, window: int, user: Optional[Dict[str, Any]] = None) -> None:
    """Chặn lạm dụng API: mỗi IP (chưa đăng nhập) hoặc mỗi tài khoản có hạn mức riêng."""
    if user:
        ident = f"u{user['id']}"
    else:
        host = request.client.host if request.client else "unknown"
        ident = f"ip{host}"
    allowed, retry = limiter.hit(f"{bucket}:{ident}", limit, window)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Bạn thao tác quá nhanh. Hãy thử lại sau ít phút.",
            headers={"Retry-After": str(max(1, int(math.ceil(retry))))},
        )


def _qr_data_uri(payload: str) -> str:
    buf = io.BytesIO()
    segno.make(payload, error="m").save(buf, kind="png", scale=8, border=2)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _invite_view(invite: Dict[str, Any], request: Request) -> Dict[str, Any]:
    base = str(request.base_url).rstrip("/")
    payload = f"{base}/friendly?invite={invite['code']}"
    return {
        "code": invite["code"],
        "expires_at": invite["expires_at"],
        "qr_payload": payload,
        "qr_url": _qr_data_uri(payload),
    }


# ---------------------------------------------------------------------------
# Tài khoản
# ---------------------------------------------------------------------------


@api.post("/auth/register")
def register(req: RegisterRequest, request: Request):
    _rate_limit(request, "register", 10, 600)
    return service.register(req.username, req.display_name, req.password)


@api.post("/auth/login")
def login(req: LoginRequest, request: Request):
    _rate_limit(request, "login", 20, 300)
    return service.login(req.username, req.password)


@api.post("/auth/logout")
def logout(authorization: Optional[str] = Header(default=None)):
    token = _bearer(authorization)
    service.authenticate(token)
    return service.logout(token)


@api.post("/auth/change-password")
def change_password(req: ChangePasswordRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.change_password(user["id"], req.current_password, req.new_password)


@api.post("/auth/logout-all")
def logout_all(user: Dict[str, Any] = Depends(_current_user)):
    return service.logout_all(user["id"])


@api.get("/me")
def get_me(user: Dict[str, Any] = Depends(_current_user)):
    return service.get_me(user["id"])


@api.patch("/me")
def update_me(req: UpdateMeRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.update_me(
        user["id"],
        display_name=req.display_name,
        share_paused=req.share_paused,
        share_duration_hours=req.share_duration_hours,
    )


# ---------------------------------------------------------------------------
# Mã mời
# ---------------------------------------------------------------------------


@api.get("/invite")
def get_invite(request: Request, user: Dict[str, Any] = Depends(_current_user)):
    return _invite_view(service.get_invite(user["id"]), request)


@api.post("/invite/regenerate")
def regenerate_invite(request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "invite-regen", 10, 600, user)
    return _invite_view(service.regenerate_invite(user["id"]), request)


# ---------------------------------------------------------------------------
# Lời mời / đồng thuận
# ---------------------------------------------------------------------------


@api.post("/requests")
def send_request(req: SendRequestRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "requests", 20, 600, user)
    result = service.send_request(user["id"], req.code)
    if result.get("status") == "accepted":
        return result
    return {**result, "message": "Đã gửi lời mời, chờ đối phương đồng ý"}


@api.get("/requests")
def list_requests(user: Dict[str, Any] = Depends(_current_user)):
    return service.list_requests(user["id"])


@api.post("/requests/{link_id}/accept")
def accept_request(
    link_id: int,
    req: AcceptRequest = Body(default_factory=AcceptRequest),
    user: Dict[str, Any] = Depends(_current_user),
):
    return service.respond_request(user["id"], link_id, True, hours=req.hours)


@api.post("/requests/{link_id}/decline")
def decline_request(link_id: int, user: Dict[str, Any] = Depends(_current_user)):
    return service.respond_request(user["id"], link_id, False)


# ---------------------------------------------------------------------------
# Bạn bè / chia sẻ
# ---------------------------------------------------------------------------


@api.get("/friends")
def list_friends(user: Dict[str, Any] = Depends(_current_user)):
    return service.list_friends(user["id"])


@api.get("/friends/{link_id}")
def get_friend(link_id: int, user: Dict[str, Any] = Depends(_current_user)):
    return service.get_friend(user["id"], link_id)


@api.post("/friends/{link_id}/share")
def set_friend_share(link_id: int, req: ShareRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.set_friend_share(user["id"], link_id, req.enabled, hours=req.hours)


@api.delete("/friends/{link_id}")
def remove_friend(link_id: int, user: Dict[str, Any] = Depends(_current_user)):
    return service.remove_friend(user["id"], link_id)


# ---------------------------------------------------------------------------
# Vị trí
# ---------------------------------------------------------------------------


@api.post("/location")
def update_location(req: LocationRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "location", 120, 60, user)
    return service.update_location(
        user["id"],
        req.lat,
        req.lng,
        accuracy=req.accuracy,
        captured_at=req.captured_at,
    )


# ---------------------------------------------------------------------------
# Cập nhật thời gian thực (Server-Sent Events)
# ---------------------------------------------------------------------------


@api.get("/events")
async def events_stream(request: Request, token: str = ""):
    """Kênh SSE: gửi sự kiện `sync` khi dữ liệu của người dùng thay đổi.

    EventSource của trình duyệt không đặt được header, nên token truyền qua query (?token=...).
    Kết nối cũng được dùng để đánh dấu người dùng đang hoạt động.
    """
    user = service.authenticate(token)
    user_id = user["id"]

    async def gen():
        last_version = -1
        last_sent = 0.0
        yield "retry: 3000\n\n"
        while True:
            if await request.is_disconnected():
                break
            current = events.version(user_id)
            now = time.monotonic()
            if current != last_version:
                last_version = current
                last_sent = now
                yield "event: sync\ndata: {\"v\": " + str(current) + "}\n\n"
            elif now - last_sent >= 15:
                last_sent = now
                yield ": ping\n\n"
            await asyncio.sleep(0.4)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


# ---------------------------------------------------------------------------
# Trang web
# ---------------------------------------------------------------------------


@router.get("/friendly", include_in_schema=False)
@router.get("/friendly/", include_in_schema=False)
def friendly_page():
    index = WEB_DIR / "index.html"
    if not index.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy giao diện Friendly")
    return FileResponse(index)


router.include_router(api)
