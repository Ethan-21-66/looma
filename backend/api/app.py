from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
import logging
from pathlib import Path
import re
from typing import Any, Awaitable, Callable
import uuid

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from orchestrator.ledger import LedgerStore
from orchestrator.router import WorkspaceRouter

from .key_vault import AccountKeyVault
from .routes_accounts import accounts_router
from .routes_artifacts import create_artifacts_router
from .routes_bridge import create_bridge_router
from .routes_models import models_router
from .routes_sessions import create_sessions_router
from .routes_turns import create_turns_router
from .runtime import (
    ApiSettings,
    load_api_settings,
    resolve_storage_mode,
    resolve_vault_mode,
)
from .schemas import AccountValidateRequest, AccountValidateResponse
from .serializers import (
    ORDERED_PROVIDER_PREFIXES,
    PROVIDER_LABELS,
    _block_to_schema,
    _cfg_to_schema,
    _event_to_schema,
    _mask_key,
    _schema_to_cfg,
    _sse_event,
    _turn_to_schema,
    detect_provider_key,
)

_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")


def _resolve_request_id(raw_value: str | None) -> str:
    candidate = (raw_value or "").strip()
    if candidate and _REQUEST_ID_RE.match(candidate):
        return candidate
    return str(uuid.uuid4())


STATIC_DIR = Path(__file__).parent / "static"

RESERVED_SPA_PREFIXES: tuple[str, ...] = (
    "api/",
    "sessions/",
    "accounts",
    "models",
    "ws/",
    "health",
    "test-ui",
    "docs",
    "redoc",
    "openapi.json",
)

__all__ = [
    "ORDERED_PROVIDER_PREFIXES",
    "PROVIDER_LABELS",
    "STATIC_DIR",
    "_block_to_schema",
    "_cfg_to_schema",
    "_event_to_schema",
    "_mask_key",
    "_schema_to_cfg",
    "_sse_event",
    "_turn_to_schema",
    "app",
    "create_app",
    "detect_provider_key",
]


def _mount_spa_if_present(application: FastAPI, ui_dist_dir: str | Path | None) -> None:
    resolved_dist = (
        Path(ui_dist_dir)
        if ui_dist_dir is not None
        else Path(__file__).resolve().parent.parent / "ui" / "dist"
    )
    index_html = resolved_dist / "index.html"
    if not index_html.is_file():
        return

    assets_dir = resolved_dist / "assets"
    if assets_dir.is_dir():
        application.mount(
            "/assets",
            StaticFiles(directory=str(assets_dir)),
            name="ui-assets",
        )

    @application.get("/", include_in_schema=False)
    def serve_spa_root() -> FileResponse:
        return FileResponse(str(index_html))

    @application.get("/{full_path:path}", include_in_schema=False)
    def serve_spa_fallback(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith(RESERVED_SPA_PREFIXES):
            raise HTTPException(status_code=404, detail="Not found.")
        candidate = (resolved_dist / full_path).resolve()
        if candidate.is_file() and resolved_dist.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(index_html))


def create_app(
    *,
    db_path: str | Path | None = None,
    cors_origins: list[str] | None = None,
    cors_origin_regex: str | None = None,
    settings: ApiSettings | None = None,
    key_vault: AccountKeyVault | None = None,
    ui_dist_dir: str | Path | None = None,
) -> FastAPI:
    """Create a decoupled FastAPI application backed by the core orchestrator engine."""
    resolved = settings or load_api_settings()
    if resolved.is_vercel and resolved.service_secret is None:
        logging.warning(
            "VERCEL=1 is set without LOOMA_BACKEND_SHARED_SECRET; service-token auth is disabled."
        )

    final_db_path = str(db_path) if db_path is not None else resolved.db_path
    final_origins = cors_origins if cors_origins is not None else resolved.cors_origins
    final_regex = cors_origin_regex if cors_origin_regex is not None else resolved.cors_origin_regex

    effective_settings = ApiSettings(
        db_path=final_db_path,
        cors_origins=final_origins,
        cors_origin_regex=final_regex,
        vercel_mode=resolved.vercel_mode,
        service_secret=resolved.service_secret,
        is_vercel=resolved.is_vercel,
    )

    ledger = LedgerStore(final_db_path)
    vault = key_vault or AccountKeyVault()
    router = WorkspaceRouter(ledger, key_vault=vault)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        try:
            yield
        finally:
            ledger.close()

    application = FastAPI(
        title="Continuum Multi-AI Workspace API",
        version="0.4.0",
        description="Decoupled FastAPI backend for the Continuum multi-AI orchestrator.",
        lifespan=lifespan,
    )
    application.state.settings = effective_settings
    application.state.ledger = ledger
    application.state.router = router
    application.state.key_vault = vault

    application.add_middleware(
        CORSMiddleware,
        allow_origins=final_origins,
        allow_origin_regex=final_regex,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.middleware("http")
    async def service_auth_and_request_id(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        request_id = _resolve_request_id(request.headers.get("X-Request-Id"))

        if effective_settings.service_secret is not None:
            is_public = request.method == "OPTIONS" or (
                request.method == "GET" and request.url.path == "/health"
            )
            if not is_public:
                provided = request.headers.get("X-Looma-Service-Token", "")
                if not provided or not hmac.compare_digest(
                    provided.encode("utf-8"),
                    effective_settings.service_secret.encode("utf-8"),
                ):
                    return JSONResponse(
                        status_code=401,
                        content={"detail": "Invalid or missing service token"},
                        headers={"X-Request-Id": request_id},
                    )

        response = await call_next(request)
        response.headers["X-Request-Id"] = request_id
        return response

    @application.get("/health")
    def health() -> dict[str, Any]:
        active_vault: AccountKeyVault = application.state.key_vault
        return {
            "status": "ok",
            "engine": "continuum-orchestrator",
            "storage_mode": resolve_storage_mode(final_db_path),
            "vault_mode": resolve_vault_mode(active_vault.backend_name),
            "vercel_mode": effective_settings.vercel_mode,
        }

    @application.post("/api/accounts/validate", response_model=AccountValidateResponse)
    def validate_account_key(req: AccountValidateRequest) -> AccountValidateResponse:
        return detect_provider_key(req.api_key, req.provider_id)

    @application.get("/test-ui", response_class=HTMLResponse)
    def test_ui() -> HTMLResponse:
        html_path = STATIC_DIR / "test_ui.html"
        if not html_path.exists():
            raise HTTPException(status_code=404, detail="Test UI page not found.")
        return HTMLResponse(content=html_path.read_text(encoding="utf-8"))

    application.include_router(accounts_router)
    application.include_router(models_router)
    application.include_router(create_bridge_router(effective_settings))
    application.include_router(create_sessions_router(ledger))
    application.include_router(create_turns_router(ledger, router))
    application.include_router(create_artifacts_router(ledger, router))

    _mount_spa_if_present(application, ui_dist_dir)

    return application


app = create_app()
