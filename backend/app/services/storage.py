from collections import OrderedDict
import logging
import os
from pathlib import Path
from typing import Optional

from app.core.config import get_settings

logger = logging.getLogger("fartsounds.storage")


class StorageService:
    """Global track cache backed by Cloudflare R2 (with S3 compat) and local disk LRU fallback."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.base_path = Path(self.settings.STORAGE_PATH).resolve()
        self.audio_dir = self.base_path / "audio"
        self.covers_dir = self.base_path / "covers"
        self.audio_dir.mkdir(parents=True, exist_ok=True)
        self.covers_dir.mkdir(parents=True, exist_ok=True)

        # In-memory LRU index: r2_key -> public_or_marker (avoids redundant HEAD requests)
        self._r2_index: OrderedDict[str, str] = OrderedDict()
        self._r2_index_max = 2000
        self._s3_client = None

    # --- R2 / S3 Configuration ---
    @property
    def _r2_endpoint(self) -> Optional[str]:
        s = self.settings
        if s.R2_ACCOUNT_ID.strip():
            return f"https://{s.R2_ACCOUNT_ID.strip()}.r2.cloudflarestorage.com"
        return s.S3_ENDPOINT_URL.strip() or None

    @property
    def _r2_access_key(self) -> str:
        return (self.settings.R2_ACCESS_KEY_ID or self.settings.S3_ACCESS_KEY_ID).strip()

    @property
    def _r2_secret_key(self) -> str:
        return (self.settings.R2_SECRET_ACCESS_KEY or self.settings.S3_SECRET_ACCESS_KEY).strip()

    @property
    def _r2_bucket(self) -> str:
        return (self.settings.R2_BUCKET_NAME or self.settings.S3_BUCKET).strip()

    @property
    def _r2_public_base(self) -> Optional[str]:
        base = self.settings.R2_PUBLIC_URL.strip().rstrip("/")
        return base or None

    def is_r2_enabled(self) -> bool:
        return bool(
            (self.settings.R2_ACCOUNT_ID.strip() or self.settings.STORAGE_BACKEND == "s3")
            and self._r2_access_key
            and self._r2_secret_key
            and self._r2_bucket
        )

    def _get_s3_client(self):
        if self._s3_client is None:
            import boto3
            from botocore.config import Config

            self._s3_client = boto3.client(
                "s3",
                endpoint_url=self._r2_endpoint,
                aws_access_key_id=self._r2_access_key,
                aws_secret_access_key=self._r2_secret_key,
                region_name=self.settings.S3_REGION or "auto",
                config=Config(max_pool_connections=20, retries={"max_attempts": 2}),
            )
        return self._s3_client

    # --- Keys & Paths ---
    def build_r2_track_key(self, track_id: str, quality: str = "160", ext: Optional[str] = None) -> str:
        chosen_ext = (ext or self.settings.AUDIO_FORMAT).lstrip(".")
        return f"tracks/{track_id}_{quality}.{chosen_ext}"

    def build_audio_filename(self, track_id: str, ext: Optional[str] = None) -> str:
        chosen_ext = (ext or self.settings.AUDIO_FORMAT).lstrip(".")
        return f"{track_id}.{chosen_ext}"

    def get_audio_abs_path(self, relative_or_name: str) -> Path:
        filename = os.path.basename(relative_or_name)
        return (self.audio_dir / filename).resolve()

    def audio_exists(self, relative_or_name: Optional[str]) -> bool:
        if not relative_or_name:
            return False
        path = self.get_audio_abs_path(relative_or_name)
        return path.is_file() and path.stat().st_size > 0

    def touch_local_file(self, path: Path) -> None:
        """Update mtime so LRU eviction keeps frequently played tracks."""
        try:
            os.utime(path, None)
        except OSError:
            pass

    def get_file_size(self, relative_or_name: str) -> int:
        path = self.get_audio_abs_path(relative_or_name)
        return path.stat().st_size if path.is_file() else 0

    def get_x_accel_path(self, relative_or_name: str) -> str:
        filename = os.path.basename(relative_or_name)
        prefix = self.settings.X_ACCEL_PREFIX.rstrip("/")
        return f"{prefix}/{filename}"

    # --- Local LRU Eviction ---
    def enforce_local_lru(self) -> None:
        max_bytes = max(64, int(self.settings.LOCAL_CACHE_MAX_MB)) * 1024 * 1024
        try:
            files = [
                p for p in self.audio_dir.iterdir()
                if p.is_file() and not p.name.endswith(".tmp") and not p.name.endswith(".part")
            ]
            total = sum(p.stat().st_size for p in files)
            if total <= max_bytes:
                return
            # Evict oldest-accessed (lowest mtime) first
            files.sort(key=lambda p: p.stat().st_mtime)
            for p in files:
                if total <= max_bytes * 0.85:
                    break
                try:
                    sz = p.stat().st_size
                    p.unlink(missing_ok=True)
                    total -= sz
                    logger.info("LOCAL LRU EVICT %s (%d bytes)", p.name, sz)
                except OSError:
                    continue
        except Exception as exc:
            logger.debug("LRU cleanup skipped: %s", exc)

    # --- R2 In-Memory Index ---
    def _index_get(self, key: str) -> Optional[str]:
        val = self._r2_index.get(key)
        if val is not None:
            self._r2_index.move_to_end(key)
        return val

    def _index_set(self, key: str, value: str) -> None:
        self._r2_index[key] = value
        self._r2_index.move_to_end(key)
        while len(self._r2_index) > self._r2_index_max:
            self._r2_index.popitem(last=False)

    def _public_or_presigned(self, key: str, expires_in: int = 3600) -> Optional[str]:
        if self._r2_public_base:
            return f"{self._r2_public_base}/{key}"
        return self.get_s3_presigned_url(key, expires_in=expires_in)

    def get_r2_url_if_cached(self, key: str) -> Optional[str]:
        """Returns direct R2 CDN URL or presigned URL if key exists (cached in memory LRU)."""
        if not self.is_r2_enabled():
            return None

        indexed = self._index_get(key)
        if indexed == "__MISS__":
            return None
        if indexed == "__HIT__":
            return self._public_or_presigned(key)
        if indexed and indexed.startswith("http"):
            return indexed

        # Single HEAD check against R2, then cache result in LRU
        try:
            self._get_s3_client().head_object(Bucket=self._r2_bucket, Key=key)
            if self._r2_public_base:
                url = f"{self._r2_public_base}/{key}"
                self._index_set(key, url)
                return url
            self._index_set(key, "__HIT__")
            return self.get_s3_presigned_url(key)
        except Exception:
            self._index_set(key, "__MISS__")
            return None

    def upload_to_r2(self, local_path: Path, key: str, delete_local: bool = False) -> Optional[str]:
        if not self.is_r2_enabled() or not local_path.is_file():
            return None
        ext = local_path.suffix.lower()
        content_type = "audio/mpeg" if ext == ".mp3" else "audio/mp4"
        try:
            self._get_s3_client().upload_file(
                str(local_path),
                self._r2_bucket,
                key,
                ExtraArgs={
                    "ContentType": content_type,
                    "CacheControl": "public, max-age=31536000, immutable",
                },
            )
            if self._r2_public_base:
                self._index_set(key, f"{self._r2_public_base}/{key}")
            else:
                self._index_set(key, "__HIT__")
            if delete_local:
                local_path.unlink(missing_ok=True)
            logger.info("R2 UPLOAD OK key=%s", key)
            return key
        except Exception as exc:
            logger.warning("R2 upload failed for %s: %s", key, exc)
            return None

    # Backward-compatible alias used by audio_worker
    def upload_to_s3_if_enabled(self, local_path: Path, key: str) -> Optional[str]:
        return self.upload_to_r2(local_path, key, delete_local=False)

    def get_s3_presigned_url(self, key: str, expires_in: int = 3600) -> Optional[str]:
        if not self.is_r2_enabled():
            return None
        try:
            return self._get_s3_client().generate_presigned_url(
                "get_object",
                Params={"Bucket": self._r2_bucket, "Key": key},
                ExpiresIn=expires_in,
            )
        except Exception:
            return None


storage_service = StorageService()
