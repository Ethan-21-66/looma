from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from .key_vault import AccountKeyVault, AccountStatusRecord

accounts_router = APIRouter(tags=["accounts"])


class AccountConnectRequest(BaseModel):
    api_key: str
    provider_id: str | None = None


class AccountStatusResponse(BaseModel):
    provider_id: str
    provider_name: str
    status: str
    masked_key: str | None = None
    matched_prefix: str | None = None
    custom_format: bool = False
    updated_at: float | None = None


class AccountListResponse(BaseModel):
    backend: str
    accounts: list[AccountStatusResponse]


def _get_vault(request: Request) -> AccountKeyVault:
    vault = getattr(request.app.state, "key_vault", None)
    if vault is None:
        vault = AccountKeyVault()
        request.app.state.key_vault = vault
    return vault


def _record_to_response(rec: AccountStatusRecord) -> AccountStatusResponse:
    return AccountStatusResponse(
        provider_id=rec.provider_id,
        provider_name=rec.provider_name,
        status=rec.status,
        masked_key=rec.masked_key,
        matched_prefix=rec.matched_prefix,
        custom_format=rec.custom_format,
        updated_at=rec.updated_at,
    )


@accounts_router.get("/accounts", response_model=AccountListResponse)
def list_accounts(request: Request) -> AccountListResponse:
    vault = _get_vault(request)
    records = vault.list_accounts()
    return AccountListResponse(
        backend=vault.backend_name,
        accounts=[_record_to_response(r) for r in records],
    )


@accounts_router.post("/accounts/connect", response_model=AccountStatusResponse)
def connect_account(req: AccountConnectRequest, request: Request) -> AccountStatusResponse:
    vault = _get_vault(request)
    try:
        record = vault.connect(req.api_key, provider_id=req.provider_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _record_to_response(record)


@accounts_router.delete("/accounts/{provider}", response_model=AccountStatusResponse)
def disconnect_account(provider: str, request: Request) -> AccountStatusResponse:
    vault = _get_vault(request)
    try:
        record = vault.disconnect(provider)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _record_to_response(record)
