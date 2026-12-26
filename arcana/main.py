"""Entrypoint FastAPI độc lập cho Arcana Duel (game đấu bài đối kháng kiểu Yu-Gi-Oh!)."""

from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import PyMongoError

from arcana.api import router as arcana_router
from arcana.db import ArcanaDbError
from arcana.service import ArcanaError

load_dotenv()

app = FastAPI(
    title="Arcana Duel API",
    version="2.0.0",
    description="Backend và giao diện web cho game đấu bài đối kháng kiểu Yu-Gi-Oh!.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

WEB_DIR = Path(__file__).resolve().parent / "web"

app.include_router(arcana_router)
if WEB_DIR.exists():
    app.mount("/assets", StaticFiles(directory=WEB_DIR / "assets"), name="arcana-assets")
    app.mount("/static", StaticFiles(directory=WEB_DIR), name="arcana-static")


@app.exception_handler(ArcanaError)
async def arcana_error_handler(request: Request, exc: ArcanaError):
    body = {"detail": exc.detail, **exc.extra}
    return JSONResponse(status_code=exc.status, content=body)


@app.exception_handler(ArcanaDbError)
@app.exception_handler(PyMongoError)
async def arcana_db_error_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=503,
        content={"detail": "Arcana Duel chưa kết nối được MongoDB. Kiểm tra ARCANA_MONGODB_URI / FRIENDLY_MONGODB_URI."},
    )


@app.get("/health")
def health_check():
    return {"status": "ok", "app": "Arcana Duel", "utc": datetime.now(timezone.utc).isoformat()}
