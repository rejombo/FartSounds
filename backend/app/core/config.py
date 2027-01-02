from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "FartSounds"
    ENV: str = "development"
    DEBUG: bool = False

    # Security
    JWT_SECRET: str = "change-me-to-a-strong-random-secret-key-at-least-32-chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    INVITE_CODE: str = "FARTSOUNDS-INVITE"

    # Database
    DATABASE_URL: str = "sqlite+aiosqlite:///./fartsounds.db"

    # Redis / ARQ (optional; falls back to FastAPI BackgroundTasks)
    REDIS_URL: str = ""
    USE_ARQ_WORKER: bool = False

    # External Metadata APIs
    GENIUS_ACCESS_TOKEN: str = ""
    ITUNES_COUNTRY: str = "US"
    ITUNES_LIMIT: int = 18

    # Storage
    STORAGE_BACKEND: str = "local"  # "local" or "s3"
    STORAGE_PATH: str = "./storage"
    USE_X_ACCEL_REDIRECT: bool = False
    X_ACCEL_PREFIX: str = "/_protected_audio"

    # S3-compatible storage (MinIO / Cloudflare R2 / AWS S3)
    S3_ENDPOINT_URL: str = ""
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_BUCKET: str = "fartsounds"
    S3_REGION: str = "auto"

    # Dedicated Cloudflare R2 global track cache (preferred over S3_* if set)
    R2_ACCOUNT_ID: str = ""
    R2_ACCESS_KEY_ID: str = ""
    R2_SECRET_ACCESS_KEY: str = ""
    R2_BUCKET_NAME: str = ""
    R2_PUBLIC_URL: str = ""

    # Local disk LRU cache limit (MB) used when R2 is not configured or as staging
    LOCAL_CACHE_MAX_MB: int = 1024

    # Telegram Bot storage & DM delivery
    TELEGRAM_BOT_TOKEN: str = ""
    TELEGRAM_BOT_USERNAME: str = ""
    TELEGRAM_STORAGE_CHAT_ID: str = ""
    TELEGRAM_WEBHOOK_SECRET: str = ""

    # Bot -> Web App ingest endpoint auth
    APP_INGEST_SECRET: str = ""

    # CORS
    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:8080,http://127.0.0.1:5173"

    # Audio pipeline
    AUDIO_FORMAT: str = "m4a"
    AUDIO_BITRATE: str = "160k"
    # Disabled by default for fast downloads on low-CPU servers; enable via env if needed
    FFMPEG_LOUDNORM: bool = False
    DURATION_TOLERANCE_SEC: int = 7

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def async_database_url(self) -> str:
        from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = "postgresql+asyncpg://" + url[len("postgres://") :]
        elif url.startswith("postgresql://"):
            url = "postgresql+asyncpg://" + url[len("postgresql://") :]

        # asyncpg does not support libpq query params like sslmode / channel_binding
        if url.startswith("postgresql+asyncpg://"):
            parts = urlsplit(url)
            params = dict(parse_qsl(parts.query, keep_blank_values=True))
            sslmode = params.pop("sslmode", None)
            params.pop("channel_binding", None)
            if sslmode and sslmode != "disable" and "ssl" not in params:
                params["ssl"] = "require"
            url = urlunsplit(parts._replace(query=urlencode(params)))
        return url


@lru_cache()
def get_settings() -> Settings:
    return Settings()
