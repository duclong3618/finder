"""API HTTP cho Arcana Duel + SSE ticket ngắn hạn + trang web tĩnh."""

import asyncio
import base64
import io
import math
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import segno
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

from arcana import cards, events, service
from arcana.ratelimit import limiter

WEB_DIR = Path(__file__).resolve().parent / "web"
router = APIRouter()
api = APIRouter(prefix="/api", tags=["arcana"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=24, pattern=r"^[A-Za-z0-9_.]+$")
    display_name: str = Field(default="", max_length=36)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=24)
    password: str = Field(..., min_length=1, max_length=128)
    challenge_id: str = Field(default="", max_length=128)
    challenge_answer: str = Field(default="", max_length=64)
    is_ai: bool = False


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=6, max_length=128)


class UpdateProfileRequest(BaseModel):
    display_name: Optional[str] = Field(default=None, max_length=36)
    active_deck_id: Optional[int] = None


class SaveDeckRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=32)
    cards: List[int] = Field(..., min_length=1, max_length=40)


class CreateRoomRequest(BaseModel):
    mode: str = Field(default="code", pattern=r"^(code|ranked)$")


class JoinRoomRequest(BaseModel):
    code: str = Field(..., min_length=4, max_length=8)


class ActionRequest(BaseModel):
    action: str = Field(..., min_length=1, max_length=32)
    payload: Dict[str, Any] = Field(default_factory=dict)


class EmoteRequest(BaseModel):
    emote_id: str = Field(..., min_length=1, max_length=24)


class RtcSignalRequest(BaseModel):
    kind: str = Field(..., pattern=r"^(join|leave|offer|answer|ice|mute)$")
    data: Dict[str, Any] = Field(default_factory=dict)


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
    ident = f"u{user['id']}" if user else f"ip{(request.client.host if request.client else 'unknown')}"
    allowed, retry = limiter.hit(f"{bucket}:{ident}", limit, window)
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail="Bạn thao tác quá nhanh. Hãy thử lại sau ít phút.",
            headers={"Retry-After": str(max(1, int(math.ceil(retry))))},
        )


# ---------------------------------------------------------------------------
# Auth + CAPTCHA toán học
# ---------------------------------------------------------------------------


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "").strip()
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


@api.get("/auth/challenge")
def get_challenge(request: Request, username: str = ""):
    _rate_limit(request, "challenge", 40, 60)
    return service.get_login_challenge(username=username, client_ip=_client_ip(request))


@api.post("/auth/register")
def register(req: RegisterRequest, request: Request):
    _rate_limit(request, "register", 12, 600)
    return service.register(req.username, req.display_name, req.password)


@api.post("/auth/login")
def login(req: LoginRequest, request: Request):
    _rate_limit(request, "login", 30, 300)
    return service.login(
        req.username, req.password, req.challenge_id, req.challenge_answer,
        client_ip=_client_ip(request), is_ai=req.is_ai,
    )


@api.post("/auth/logout")
def logout(authorization: Optional[str] = Header(default=None)):
    token = _bearer(authorization)
    service.authenticate(token)
    return service.logout(token)


@api.post("/auth/logout-all")
def logout_all(user: Dict[str, Any] = Depends(_current_user)):
    return service.logout_all(user["id"])


@api.post("/auth/change-password")
def change_password(req: ChangePasswordRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.change_password(user["id"], req.current_password, req.new_password)


@api.get("/me")
def get_me(user: Dict[str, Any] = Depends(_current_user)):
    return user


@api.get("/fortune")
def get_daily_fortune(user: Dict[str, Any] = Depends(_current_user)):
    return {"fortune": service.get_fortune(user["id"])}


@api.post("/fortune/roll")
def roll_daily_fortune(user: Dict[str, Any] = Depends(_current_user)):
    return {"fortune": service.roll_fortune(user["id"])}


@api.patch("/me")
def update_me(req: UpdateProfileRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.update_profile(user["id"], display_name=req.display_name, active_deck_id=req.active_deck_id)


@api.delete("/me")
def delete_me(user: Dict[str, Any] = Depends(_current_user)):
    return service.delete_account(user["id"])


# ---------------------------------------------------------------------------
# Catalog lá bài & Bộ bài (Deck Builder)
# ---------------------------------------------------------------------------


@api.get("/cards")
def get_cards():
    return {"cards": cards.load_catalog()}


@api.get("/decks")
def list_decks(user: Dict[str, Any] = Depends(_current_user)):
    return {"decks": service.list_decks(user["id"])}


@api.post("/decks")
def create_deck(req: SaveDeckRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.save_deck(user["id"], req.name, req.cards)


@api.put("/decks/{deck_id}")
def update_deck(deck_id: int, req: SaveDeckRequest, user: Dict[str, Any] = Depends(_current_user)):
    return service.save_deck(user["id"], req.name, req.cards, deck_id=deck_id)


@api.delete("/decks/{deck_id}")
def remove_deck(deck_id: int, user: Dict[str, Any] = Depends(_current_user)):
    return service.delete_deck(user["id"], deck_id)


# ---------------------------------------------------------------------------
# Phòng đấu, Rank Elo & Bảng xếp hạng
# ---------------------------------------------------------------------------


@api.get("/leaderboard")
def get_leaderboard():
    return {"players": service.leaderboard(20)}


@api.get("/matches")
def get_matches():
    return {"matches": service.list_matches(20)}


@api.post("/rooms/bot")
def create_bot_room(request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "room", 20, 120, user)
    return service.create_bot_duel(user["id"])


@api.post("/rooms")
def create_room(req: CreateRoomRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "room", 20, 120, user)
    return service.create_room(user["id"], mode=req.mode)


@api.post("/rooms/join")
def join_room(req: JoinRoomRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "room", 30, 120, user)
    return service.join_room(user["id"], req.code)


@api.get("/rooms/open")
def get_open_rooms(user: Dict[str, Any] = Depends(_current_user)):
    return {"rooms": service.list_open_rooms(user["id"])}


@api.get("/rooms/{code}/qr")
def get_room_qr(code: str, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    room = service.get_room(user["id"], code)
    base = str(request.base_url).rstrip("/")
    join_url = f"{base}/?room={room['code']}"
    buf = io.BytesIO()
    segno.make(join_url, error="m").save(buf, kind="png", scale=8, border=2)
    qr_url = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    return {"code": room["code"], "join_url": join_url, "qr_url": qr_url}


@api.get("/rooms/{code}")
def get_room(code: str, user: Dict[str, Any] = Depends(_current_user)):
    return service.get_room(user["id"], code)


@api.post("/rooms/{code}/action")
def room_action(code: str, req: ActionRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "action", 120, 60, user)
    return service.perform_action(user["id"], code, req.action, req.payload)


@api.post("/rooms/{code}/rematch")
def room_rematch(code: str, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "room", 20, 120, user)
    return service.rematch_room(user["id"], code)


@api.post("/rooms/{code}/emote")
def room_emote(code: str, req: EmoteRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "emote", 20, 60, user)
    return service.send_emote(user["id"], code, req.emote_id)


@api.post("/rooms/{code}/rtc")
def post_rtc_signal(code: str, req: RtcSignalRequest, request: Request, user: Dict[str, Any] = Depends(_current_user)):
    _rate_limit(request, "rtc", 180, 60, user)
    room = service.get_room(user["id"], code)
    if room.get("is_spectator"):
        raise HTTPException(status_code=403, detail="Khán giả không dùng mic trong phòng đấu.")
    seq = events.push_rtc_signal(room["code"], user["id"], req.kind, req.data)
    return {"ok": True, "seq": seq}


@api.get("/rooms/{code}/rtc")
def get_rtc_signals(code: str, after: int = 0, user: Dict[str, Any] = Depends(_current_user)):
    room = service.get_room(user["id"], code)
    signals, last_seq = events.pull_rtc_signals(room["code"], user["id"], after_seq=after)
    return {"signals": signals, "last_seq": last_seq}


# ---------------------------------------------------------------------------
# Realtime SSE với ticket ngắn hạn (không lộ Bearer token trên URL)
# ---------------------------------------------------------------------------


@api.post("/events/ticket")
def create_sse_ticket(user: Dict[str, Any] = Depends(_current_user)):
    ticket = events.issue_ticket(user["id"])
    return {"ticket": ticket, "ttl_seconds": int(events.TICKET_TTL_SECONDS)}


@api.get("/events")
async def sse_stream(request: Request, ticket: str = "", room: str = ""):
    user_id = events.consume_ticket(ticket)
    if user_id is None:
        raise HTTPException(status_code=401, detail="SSE ticket không hợp lệ hoặc đã hết hạn.")
    room_code = room.strip().upper()

    async def gen():
        last_u = -1
        last_r = -1
        last_ping = 0.0
        yield "retry: 3000\n\n"
        while True:
            if await request.is_disconnected():
                break
            cu = events.version_user(user_id)
            cr = events.version_room(room_code) if room_code else 0
            now = time.monotonic()
            if cu != last_u or cr != last_r:
                last_u, last_r = cu, cr
                last_ping = now
                yield f'event: sync\ndata: {{"u":{cu},"r":{cr}}}\n\n'
            elif now - last_ping >= 15:
                last_ping = now
                yield ": ping\n\n"
            await asyncio.sleep(0.4)

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


# ---------------------------------------------------------------------------
# Giao diện Web
# ---------------------------------------------------------------------------


@router.get("/", include_in_schema=False)
@router.get("/play", include_in_schema=False)
@router.get("/friendly", include_in_schema=False)
def serve_index():
    index = WEB_DIR / "index.html"
    if not index.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy giao diện Arcana Duel")
    return FileResponse(index)


router.include_router(api)
