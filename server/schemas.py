"""Pydantic v2 request/response schemas cho Auto Core Server."""

from typing import List, Optional

from pydantic import BaseModel, Field, model_validator


class VerifyRequest(BaseModel):
    key: str = Field(..., min_length=1)
    hwid: str = Field(..., min_length=1)
    version: Optional[str] = "1.1.0"


class HeartbeatRequest(BaseModel):
    key: str = Field(..., min_length=1)
    hwid: str = Field(..., min_length=1)


class CreateKeyRequest(BaseModel):
    days: int = Field(default=30, ge=1, le=3650)
    count: int = Field(default=1, ge=1, le=100)
    prefix: str = Field(default="TOOL", min_length=2, max_length=12)
    note: str = ""


class KeyActionRequest(BaseModel):
    key: str = Field(..., min_length=1)


class ExtendKeyRequest(BaseModel):
    key: str = Field(..., min_length=1)
    days: int = Field(default=30, ge=1, le=3650)


class BanKeyRequest(BaseModel):
    key: str = Field(..., min_length=1)
    active: bool


class CreateOrderRequest(BaseModel):
    plan_id: str = Field(..., min_length=1, max_length=32)
    tg_chat_id: Optional[int] = None
    buyer_name: str = Field(default="", max_length=64)


class RemoteConfigSchema(BaseModel):
    targetPackage: str = Field(..., min_length=3)
    minWatchMs: int = Field(ge=1000, le=120000)
    maxWatchMs: int = Field(ge=1000, le=180000)
    rewardIds: List[str] = Field(default_factory=list)
    rewardTexts: List[str] = Field(default_factory=list)
    closeAdIds: List[str] = Field(default_factory=list)
    closeAdTexts: List[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_watch_bounds(self) -> "RemoteConfigSchema":
        if self.minWatchMs > self.maxWatchMs:
            raise ValueError("minWatchMs không được lớn hơn maxWatchMs")
        return self
