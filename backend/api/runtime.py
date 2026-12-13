from __future__ import annotations

from dataclasses import dataclass, field
import os
from pathlib import Path
import posixpath
from typing import Literal


DEV_HOSTS: tuple[str, ...] = ("localhost", "127.0.0.1")
DEV_PORTS: tuple[int, ...] = (3000, 5173, 8501, 8000)
VERCEL_FRONTEND_ORIGINS: tuple[str, ...] = ("https://looma-ashy.vercel.app",)


def default_dev_origins() -> list[str]:
    return [
        *(f"http://{host}:{port}" for port in DEV_PORTS for host in DEV_HOSTS),
        *VERCEL_FRONTEND_ORIGINS,
    ]


DEFAULT_DEV_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"
    r"|^https://looma(-[a-z0-9-]+)?\.vercel\.app$"
)


def is_vercel_runtime() -> bool:
    """Return True when running inside Vercel's serverless runtime."""
    return os.getenv("VERCEL") == "1"


def default_db_path() -> str:
    """Use writable /tmp on Vercel serverless when CONTINUUM_DB_PATH is unset."""
    if is_vercel_runtime():
        return "/tmp/workspace_ledger.sqlite3"
    return "workspace_ledger.sqlite3"


def resolve_storage_mode(db_path: str | Path) -> Literal["ephemeral_tmp", "local_sqlite"]:
    """Classify storage location without exposing filesystem paths."""
    normalized = posixpath.normpath(str(db_path).strip().replace("\\", "/"))
    if (
        normalized == "/tmp"
        or normalized.startswith("/tmp/")
        or normalized == "/private/tmp"
        or normalized.startswith("/private/tmp/")
    ):
        return "ephemeral_tmp"
    return "local_sqlite"


def resolve_vault_mode(backend_name: str) -> Literal["keyring", "in_memory"]:
    """Normalize secret-vault backend names to a safe public mode label."""
    if "keyring" in backend_name.strip().lower():
        return "keyring"
    return "in_memory"


@dataclass
class ApiSettings:
    db_path: str = field(default_factory=default_db_path)
    cors_origins: list[str] = field(default_factory=default_dev_origins)
    cors_origin_regex: str | None = DEFAULT_DEV_ORIGIN_REGEX
    vercel_mode: bool = field(default_factory=is_vercel_runtime)
    service_secret: str | None = None
    is_vercel: bool | None = None

    def __post_init__(self) -> None:
        if self.is_vercel is None:
            self.is_vercel = self.vercel_mode
        else:
            self.vercel_mode = self.is_vercel


def load_api_settings() -> ApiSettings:
    """Load API server settings from environment variables with local-dev defaults."""
    vercel_mode = is_vercel_runtime()
    db_path = os.getenv("CONTINUUM_DB_PATH") or default_db_path()
    raw_origins = os.getenv("CONTINUUM_CORS_ORIGINS", "").strip()
    if raw_origins:
        origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    else:
        origins = default_dev_origins()

    raw_regex = os.getenv("CONTINUUM_CORS_ORIGIN_REGEX")
    origin_regex = DEFAULT_DEV_ORIGIN_REGEX if raw_regex is None else (raw_regex.strip() or None)
    service_secret = os.getenv("LOOMA_BACKEND_SHARED_SECRET", "").strip() or None

    return ApiSettings(
        db_path=db_path,
        cors_origins=origins,
        cors_origin_regex=origin_regex,
        vercel_mode=vercel_mode,
        service_secret=service_secret,
        is_vercel=vercel_mode,
    )
