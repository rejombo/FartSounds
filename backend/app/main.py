from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import get_settings
from app.core.database import init_db
from app.routers import auth, cover, ingest, player_state, playlists, search, stream, telegram, tracks, wave
from app.services.http_client import close_http_client

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield
    await close_http_client()


app = FastAPI(
    title="FartSounds API",
    version="1.0.0",
    description="Private music streaming catalog and metadata API for FartSounds.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Range", "Accept-Ranges", "Content-Length"],
)

app.include_router(auth.router)
app.include_router(cover.router)
app.include_router(search.router)
app.include_router(tracks.router)
app.include_router(playlists.router)
app.include_router(player_state.router)
app.include_router(stream.router)
app.include_router(telegram.router)
app.include_router(ingest.router)
app.include_router(wave.router)


@app.get("/api/health", tags=["system"])
async def health():
    return {"status": "ok", "app": settings.APP_NAME}


# Optional single-container SPA serving (used for 1-service free cloud deploy)
_STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
if _STATIC_DIR.is_dir():
    _assets = _STATIC_DIR / "assets"
    if _assets.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets)), name="assets")
    _icons = _STATIC_DIR / "icons"
    if _icons.is_dir():
        app.mount("/icons", StaticFiles(directory=str(_icons)), name="icons")
    _audio = _STATIC_DIR / "audio"
    if _audio.is_dir():
        app.mount("/audio", StaticFiles(directory=str(_audio)), name="audio")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        candidate = (_STATIC_DIR / full_path).resolve()
        no_cache = {"Cache-Control": "no-cache, no-store, must-revalidate"}
        if full_path and candidate.is_file() and _STATIC_DIR in candidate.parents:
            if candidate.name in {"sw.js", "registerSW.js", "index.html", "manifest.webmanifest"}:
                return FileResponse(str(candidate), headers=no_cache)
            return FileResponse(str(candidate))
        return FileResponse(str(_STATIC_DIR / "index.html"), headers=no_cache)

