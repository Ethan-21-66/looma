from __future__ import annotations

from dataclasses import dataclass, field
import os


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


def default_db_path() -> str:
    """Use writable /tmp on Vercel serverless when CONTINUUM_DB_PATH is unset."""
    if os.getenv("VERCEL") == "1":
        return "/tmp/workspace_ledger.sqlite3"
    return "workspace_ledger.sqlite3"


@dataclass
class ApiSettings:
    db_path: str = field(default_factory=default_db_path)
    cors_origins: list[str] = field(default_factory=default_dev_origins)
    cors_origin_regex: str | None = DEFAULT_DEV_ORIGIN_REGEX
    service_secret: str | None = None
    is_vercel: bool = field(default_factory=lambda: os.getenv("VERCEL") == "1")


def load_api_settings() -> ApiSettings:
    """Load API server settings from environment variables with local-dev defaults."""
    db_path = os.getenv("CONTINUUM_DB_PATH") or default_db_path()
    raw_origins = os.getenv("CONTINUUM_CORS_ORIGINS", "").strip()
    if raw_origins:
        origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    else:
        origins = default_dev_origins()

    raw_regex = os.getenv("CONTINUUM_CORS_ORIGIN_REGEX")
    origin_regex = DEFAULT_DEV_ORIGIN_REGEX if raw_regex is None else (raw_regex.strip() or None)
    service_secret = os.getenv("LOOMA_BACKEND_SHARED_SECRET", "").strip() or None
    is_vercel = os.getenv("VERCEL") == "1"

    return ApiSettings(
        db_path=db_path,
        cors_origins=origins,
        cors_origin_regex=origin_regex,
        service_secret=service_secret,
        is_vercel=is_vercel,
    )
