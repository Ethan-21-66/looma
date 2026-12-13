from __future__ import annotations

from fastapi import APIRouter, HTTPException

from orchestrator.ledger import LedgerStore
from orchestrator.router import WorkspaceRouter

from .schemas import (
    ArtifactIngestSliceRequest,
    ArtifactIngestSliceResponse,
    BlockRefineRequest,
    BlockResponse,
    BlockSaveRequest,
    BlockSliceRequest,
    BlockSliceResponse,
    BlockUpdateRequest,
    HandoffRequest,
    HandoffResponse,
)
from .serializers import _block_to_schema


def create_artifacts_router(ledger: LedgerStore, router: WorkspaceRouter) -> APIRouter:
    """Create the artifact blocks, slicing, refinement, and block handoffs router."""
    api_router = APIRouter(tags=["artifacts"])

    @api_router.get("/api/sessions/{session_id}/blocks", response_model=list[BlockResponse])
    def list_blocks(session_id: str) -> list[BlockResponse]:
        return [_block_to_schema(b) for b in ledger.list_blocks(session_id)]

    @api_router.post("/api/sessions/{session_id}/blocks", response_model=BlockResponse)
    def save_block(session_id: str, req: BlockSaveRequest) -> BlockResponse:
        cfg = ledger.ensure_session(session_id)
        blk = router.artifacts.save_block(
            session_id,
            req.block_id,
            req.title,
            req.content,
            status=req.status,
            model_used=req.model_used,
            tail_chars=cfg.tail_anchor_chars,
            record_ref=req.record_ref,
        )
        return _block_to_schema(blk)

    @api_router.get("/api/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    def get_block(session_id: str, block_id: str) -> BlockResponse:
        blk = ledger.get_block(session_id, block_id)
        if blk is None:
            raise HTTPException(status_code=404, detail=f"Block '{block_id}' not found.")
        return _block_to_schema(blk)

    @api_router.put("/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    @api_router.put("/api/sessions/{session_id}/blocks/{block_id}", response_model=BlockResponse)
    def update_block(
        session_id: str,
        block_id: str,
        req: BlockUpdateRequest,
    ) -> BlockResponse:
        cfg = ledger.ensure_session(session_id)
        try:
            blk = router.artifacts.update_block(
                session_id,
                block_id,
                content=req.content,
                title=req.title,
                status=req.status,
                model_used=req.model_used,
                tail_chars=cfg.tail_anchor_chars,
                record_ref=True,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _block_to_schema(blk)

    @api_router.post("/sessions/{session_id}/blocks/{block_id}/refine", response_model=BlockResponse)
    @api_router.post("/api/sessions/{session_id}/blocks/{block_id}/refine", response_model=BlockResponse)
    def refine_block(
        session_id: str,
        block_id: str,
        req: BlockRefineRequest,
    ) -> BlockResponse:
        if not req.instruction.strip():
            raise HTTPException(status_code=400, detail="Refinement instruction cannot be empty.")
        try:
            blk = router.refine_block(
                session_id,
                block_id,
                req.instruction.strip(),
                model=req.model,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return _block_to_schema(blk)

    @api_router.post("/sessions/{session_id}/artifacts/slice", response_model=ArtifactIngestSliceResponse)
    @api_router.post("/api/sessions/{session_id}/artifacts/slice", response_model=ArtifactIngestSliceResponse)
    def ingest_and_slice_artifact(
        session_id: str,
        req: ArtifactIngestSliceRequest,
    ) -> ArtifactIngestSliceResponse:
        cfg = ledger.ensure_session(session_id)
        blk, slices, estimated_tokens = router.artifacts.ingest_and_slice_artifact(
            session_id,
            req.filename,
            req.content,
            block_id=req.block_id,
            max_lines_per_slice=req.max_lines_per_slice,
            max_tokens_per_slice=req.max_tokens_per_slice,
            model=req.model,
            tail_chars=cfg.tail_anchor_chars,
            mime_type=req.mime_type,
            image_data_url=req.image_data_url,
            image_width=req.image_width,
            image_height=req.image_height,
            file_size_bytes=req.file_size_bytes,
        )
        return ArtifactIngestSliceResponse(
            block=_block_to_schema(blk),
            slice_count=len(slices),
            estimated_tokens=estimated_tokens,
            slices=[
                BlockSliceResponse(
                    session_id=sl.session_id,
                    block_id=sl.block_id,
                    title=sl.title,
                    status=sl.status,
                    content=sl.content,
                    start_line=sl.start_line,
                    end_line=sl.end_line,
                    total_lines=sl.total_lines,
                    truncated=sl.truncated,
                    token_count=sl.token_count,
                    tail_anchor=sl.tail_anchor,
                    formatted=router.artifacts.format_slice_for_prompt(sl),
                )
                for sl in slices
            ],
        )

    @api_router.post(
        "/api/sessions/{session_id}/blocks/{block_id}/slice",
        response_model=BlockSliceResponse,
    )
    def slice_block(
        session_id: str,
        block_id: str,
        req: BlockSliceRequest,
    ) -> BlockSliceResponse:
        try:
            sl = router.artifacts.slice_block(
                session_id,
                block_id,
                start_line=req.start_line,
                end_line=req.end_line,
                max_tokens=req.max_tokens,
                model=req.model,
                tail_only=req.tail_only,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return BlockSliceResponse(
            session_id=sl.session_id,
            block_id=sl.block_id,
            title=sl.title,
            status=sl.status,
            content=sl.content,
            start_line=sl.start_line,
            end_line=sl.end_line,
            total_lines=sl.total_lines,
            truncated=sl.truncated,
            token_count=sl.token_count,
            tail_anchor=sl.tail_anchor,
            formatted=router.artifacts.format_slice_for_prompt(sl),
        )

    @api_router.post("/api/sessions/{session_id}/handoffs", response_model=HandoffResponse)
    def handoff_block(session_id: str, req: HandoffRequest) -> HandoffResponse:
        ledger.ensure_session(session_id)
        try:
            ho = router.handoff_block(
                session_id,
                req.block_id,
                req.target_model,
                source_model=req.source_model,
                continuation_instruction=req.continuation_instruction,
                mark_committed=req.mark_committed,
                tail_chars=req.tail_chars,
                completion_kwargs=req.completion_kwargs,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        return HandoffResponse(
            block=_block_to_schema(ho.block),
            appended_text=ho.appended_text,
            overlap_trimmed=ho.overlap_trimmed,
            model_used=ho.model_used,
            prompt_tokens=ho.prompt_tokens,
            completion_tokens=ho.completion_tokens,
            tail_anchor_used=ho.packet.tail_anchor,
        )

    return api_router
