from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from fastapi import BackgroundTasks, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

DOWNLOAD_SLOTS = asyncio.Semaphore(2)
MAX_BYTES = 80 * 1024 * 1024
MAX_DURATION = 180
METADATA_TIMEOUT = 45
DOWNLOAD_TIMEOUT = 180
ALLOWED_HOSTS = {
    "tiktok.com",
    "www.tiktok.com",
    "vm.tiktok.com",
    "vt.tiktok.com",
    "instagram.com",
    "www.instagram.com",
}
TIKTOK_PATH = re.compile(r"^/@[A-Za-z0-9._-]{1,64}/video/[0-9]{5,30}/?$")
TIKTOK_SHORT_PATH = re.compile(r"^/[A-Za-z0-9_-]{5,40}/?$")
INSTAGRAM_PATH = re.compile(r"^/(?:reel|reels|p|tv)/[A-Za-z0-9_-]{3,32}/?$")

app = FastAPI(title="Sound Sticker Studio media preview", docs_url=None, redoc_url=None)
origins_setting = os.getenv("FRONTEND_ORIGINS", os.getenv("FRONTEND_ORIGIN", "https://nicollashuntton.github.io"))
allowed_origins = [value.strip().rstrip("/") for value in origins_setting.split(",") if value.strip()]
if not allowed_origins:
    allowed_origins = ["https://nicollashuntton.github.io"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)


class VideoRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


def validate_public_url(raw_url: str) -> str:
    try:
        parts = urlsplit(raw_url.strip())
        if (
            parts.scheme != "https"
            or parts.hostname not in ALLOWED_HOSTS
            or parts.username is not None
            or parts.password is not None
            or parts.port is not None
            or not parts.path
        ):
            raise ValueError
        if parts.hostname in {"vm.tiktok.com", "vt.tiktok.com"}:
            valid_path = TIKTOK_SHORT_PATH.fullmatch(parts.path)
        elif parts.hostname.endswith("tiktok.com"):
            valid_path = TIKTOK_PATH.fullmatch(parts.path)
        else:
            valid_path = INSTAGRAM_PATH.fullmatch(parts.path)
        if not valid_path:
            raise ValueError
        # Drop tracking query strings and fragments before sending the URL upstream.
        return urlunsplit(("https", parts.netloc.lower(), parts.path, "", ""))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail="Use um link HTTPS de vídeo público do TikTok ou Instagram.",
        )


def _run_ytdlp(args: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(
            [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-cookies",
             "--no-playlist", "--no-warnings", "--no-progress",
             "--socket-timeout", "15", "--retries", "1", *args],
            check=False,
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="O serviço de vídeo demorou demais. Tente novamente.")


def _download_public_video(url: str, folder: str) -> Path:
    metadata = _run_ytdlp(["--dump-single-json", url], METADATA_TIMEOUT)
    if metadata.returncode != 0:
        raise HTTPException(
            status_code=422,
            detail="Não consegui acessar este vídeo público. Ele pode estar indisponível ou exigir login.",
        )
    try:
        info = json.loads(metadata.stdout)
    except (json.JSONDecodeError, TypeError):
        raise HTTPException(status_code=422, detail="O site não retornou dados de vídeo válidos.")

    extractor = str(info.get("extractor_key") or info.get("extractor") or "").lower()
    availability = info.get("availability")
    if not (extractor.startswith("tiktok") or extractor.startswith("instagram")):
        raise HTTPException(status_code=400, detail="O link não corresponde a um vídeo do TikTok ou Instagram.")
    if availability not in (None, "public"):
        raise HTTPException(status_code=403, detail="Este vídeo não está marcado como público.")
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        raise HTTPException(status_code=422, detail="Transmissões ao vivo não são aceitas.")
    duration = info.get("duration")
    if not isinstance(duration, (int, float)) or duration <= 0 or duration > MAX_DURATION:
        raise HTTPException(status_code=413, detail="O vídeo precisa ter duração de até 3 minutos.")

    output = str(Path(folder) / "%(id)s.%(ext)s")
    result = _run_ytdlp(
        ["--max-filesize", str(MAX_BYTES), "-f", "best[ext=mp4]/best",
         "-o", output, url],
        DOWNLOAD_TIMEOUT,
    )
    if result.returncode != 0:
        raise HTTPException(
            status_code=422,
            detail="Não foi possível baixar uma prévia. O vídeo pode exceder o limite de 80 MB.",
        )

    candidates = [
        path for path in Path(folder).iterdir()
        if path.is_file() and path.suffix.lower() in {".mp4", ".webm", ".mov", ".m4v"}
    ]
    if len(candidates) != 1:
        raise HTTPException(status_code=422, detail="O site não retornou um único arquivo de vídeo.")
    video = candidates[0]
    if video.stat().st_size > MAX_BYTES:
        raise HTTPException(status_code=413, detail="O vídeo excede o limite de 80 MB.")
    return video


@app.middleware("http")
async def limit_request_body(request: Request, call_next):
    length = request.headers.get("content-length")
    if length and (not length.isdigit() or int(length) > 4096):
        return JSONResponse({"detail": "Requisição muito grande."}, status_code=413)
    return await call_next(request)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/api/video")
async def get_video(payload: VideoRequest, background_tasks: BackgroundTasks):
    safe_url = validate_public_url(payload.url)
    folder = tempfile.mkdtemp(prefix="sound-sticker-")
    try:
        async with DOWNLOAD_SLOTS:
            video = await asyncio.wait_for(
                asyncio.to_thread(_download_public_video, safe_url, folder),
                timeout=DOWNLOAD_TIMEOUT + METADATA_TIMEOUT + 10,
            )
        media_type = {
            ".mp4": "video/mp4",
            ".m4v": "video/mp4",
            ".mov": "video/quicktime",
            ".webm": "video/webm",
        }[video.suffix.lower()]
        background_tasks.add_task(shutil.rmtree, folder, ignore_errors=True)
        return FileResponse(
            video,
            media_type=media_type,
            filename="video-preview" + video.suffix.lower(),
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
            background=background_tasks,
        )
    except HTTPException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    except TimeoutError:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(status_code=504, detail="O serviço de vídeo demorou demais. Tente novamente.")
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(status_code=502, detail="Falha ao preparar a prévia do vídeo.")
