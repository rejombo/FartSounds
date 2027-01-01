import os
from pathlib import Path
from typing import Optional

from app.core.config import get_settings


class StorageService:
    """Abstraction over local filesystem storage (with optional S3-compatible upload)."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self.base_path = Path(self.settings.STORAGE_PATH).resolve()
        self.audio_dir = self.base_path / "audio"
        self.covers_dir = self.base_path / "covers"
        self.audio_dir.mkdir(parents=True, exist_ok=True)
        self.covers_dir.mkdir(parents=True, exist_ok=True)

    def get_audio_abs_path(self, relative_or_name: str) -> Path:
        filename = os.path.basename(relative_or_name)
        return (self.audio_dir / filename).resolve()

    def build_audio_filename(self, track_id: str, ext: Optional[str] = None) -> str:
        chosen_ext = (ext or self.settings.AUDIO_FORMAT).lstrip(".")
        return f"{track_id}.{chosen_ext}"

    def audio_exists(self, relative_or_name: Optional[str]) -> bool:
        if not relative_or_name:
            return False
        path = self.get_audio_abs_path(relative_or_name)
        return path.is_file() and path.stat().st_size > 0

    def get_file_size(self, relative_or_name: str) -> int:
        path = self.get_audio_abs_path(relative_or_name)
        return path.stat().st_size if path.is_file() else 0

    def get_x_accel_path(self, relative_or_name: str) -> str:
        filename = os.path.basename(relative_or_name)
        prefix = self.settings.X_ACCEL_PREFIX.rstrip("/")
        return f"{prefix}/{filename}"

    def upload_to_s3_if_enabled(self, local_path: Path, key: str) -> Optional[str]:
        if self.settings.STORAGE_BACKEND != "s3":
            return None
        if not self.settings.S3_BUCKET or not self.settings.S3_ACCESS_KEY_ID:
            return None
        try:
            import boto3

            s3 = boto3.client(
                "s3",
                endpoint_url=self.settings.S3_ENDPOINT_URL or None,
                aws_access_key_id=self.settings.S3_ACCESS_KEY_ID,
                aws_secret_access_key=self.settings.S3_SECRET_ACCESS_KEY,
                region_name=self.settings.S3_REGION or "auto",
            )
            s3.upload_file(str(local_path), self.settings.S3_BUCKET, key)
            return key
        except Exception:
            return None

    def get_s3_presigned_url(self, key: str, expires_in: int = 3600) -> Optional[str]:
        if self.settings.STORAGE_BACKEND != "s3":
            return None
        if not self.settings.S3_BUCKET or not self.settings.S3_ACCESS_KEY_ID:
            return None
        try:
            import boto3

            s3 = boto3.client(
                "s3",
                endpoint_url=self.settings.S3_ENDPOINT_URL or None,
                aws_access_key_id=self.settings.S3_ACCESS_KEY_ID,
                aws_secret_access_key=self.settings.S3_SECRET_ACCESS_KEY,
                region_name=self.settings.S3_REGION or "auto",
            )
            return s3.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.settings.S3_BUCKET, "Key": key},
                ExpiresIn=expires_in,
            )
        except Exception:
            return None


storage_service = StorageService()
