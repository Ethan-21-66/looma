from __future__ import annotations

from dataclasses import dataclass, field
import os


DEV_HOSTS: tuple[str, ...] = ("localhost", "127.0.0.1")
DEV_PORTS: tuple[int, ...] = (3000, 5173, 8501, 8000)


def default_dev_origins() -> list[str]:
    return [f"http://{host}:{port}" for port in DEV_PORTS for host in DEV_HOSTS]


DEFAULT_DEV_ORIGIN_REGEX = r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$"


@dataclass
class ApiSettings:
    db_path: str = "workspace_ledger.sqlite3"
    cors_origins: list[str] = field(default_factory=default_dev_origins)
    cors_origin_regex: str | None = DEFAULT_DEV_ORIGIN_REGEX


def load_api_settings() -> ApiSettings:
    """Load API server settings from environment variables with local-dev defaults."""
    db_path = os.getenv("CONTINUUM_DB_PATH", "workspace_ledger.sqlite3")
    raw_origins = os.getenv("CONTINUUM_CORS_ORIGINS", "").strip()
    if raw_origins:
        origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
    else:
        origins = default_dev_origins()

    raw_regex = os.getenv("CONTINUUM_CORS_ORIGIN_REGEX")
    origin_regex = DEFAULT_DEV_ORIGIN_REGEX if raw_regex is None else (raw_regex.strip() or None)

    return ApiSettings(
        db_path=db_path,
        cors_origins=origins,
        cors_origin_regex=origin_regex,
    )
