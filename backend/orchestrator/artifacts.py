from __future__ import annotations

import mimetypes
from pathlib import Path
import re
import uuid

from .ledger import LedgerStore
from .models import ArtifactBlock, ArtifactSlice, BlockStatus, EventKind
from .tokens import count_message_tokens

IMAGE_EXTENSIONS: frozenset[str] = frozenset(
    {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".svg"}
)


def is_image_artifact(filename: str, mime_type: str | None = None) -> bool:
    if mime_type and mime_type.lower().startswith("image/"):
        return True
    return Path(filename).suffix.lower() in IMAGE_EXTENSIONS


def _format_size_human(size_bytes: int | None) -> str:
    if not size_bytes or size_bytes <= 0:
        return "unknown size"
    if size_bytes >= 1024 * 1024:
        return f"{size_bytes / (1024 * 1024):.1f} MB"
    if size_bytes >= 1024:
        return f"{size_bytes / 1024:.1f} KB"
    return f"{size_bytes} B"


class ArtifactManager:
    """Manages large artifact blocks, lightweight ARTIFACT_REF ledger records, and token-bounded slices."""

    def __init__(self, ledger: LedgerStore) -> None:
        self.ledger = ledger

    def save_block(
        self,
        session_id: str,
        block_id: str,
        title: str,
        content: str,
        *,
        status: BlockStatus = BlockStatus.DRAFT,
        model_used: str | None = None,
        tail_chars: int = 250,
        record_ref: bool = True,
        pre_handoff_length: int | None = None,
        handoff_added_text: str | None = None,
        mime_type: str | None = None,
        image_data_url: str | None = None,
        image_width: int | None = None,
        image_height: int | None = None,
        file_size_bytes: int | None = None,
    ) -> ArtifactBlock:
        """Persist an ArtifactBlock and optionally record/supersede an ARTIFACT_REF event."""
        tail_anchor = content[-tail_chars:] if tail_chars > 0 else ""
        block = ArtifactBlock(
            session_id=session_id,
            block_id=block_id,
            title=title,
            content=content,
            status=status,
            model_used=model_used,
            tail_anchor=tail_anchor,
            pre_handoff_length=pre_handoff_length,
            handoff_added_text=handoff_added_text,
            mime_type=mime_type,
            image_data_url=image_data_url,
            image_width=image_width,
            image_height=image_height,
            file_size_bytes=file_size_bytes,
        )
        saved = self.ledger.upsert_block(block)

        if record_ref:
            prior_ref = self.ledger.get_latest_artifact_ref(session_id, block_id)
            line_count = len(content.splitlines()) if content else 0
            ref_summary = (
                f"Artifact '{title}' (id={block_id}, status={status.value}, "
                f"lines={line_count}, chars={len(content)})"
            )
            self.ledger.append_event(
                session_id,
                EventKind.ARTIFACT_REF,
                role="system",
                content=ref_summary,
                supersedes_id=prior_ref.event_id if prior_ref else None,
                metadata={
                    "block_id": block_id,
                    "title": title,
                    "status": status.value,
                    "line_count": line_count,
                    "char_count": len(content),
                    "model_used": model_used,
                },
            )

        return saved

    def update_block(
        self,
        session_id: str,
        block_id: str,
        *,
        content: str,
        title: str | None = None,
        status: BlockStatus | None = None,
        model_used: str | None = None,
        tail_chars: int = 250,
        record_ref: bool = True,
    ) -> ArtifactBlock:
        """Update an existing ArtifactBlock's content (and optional title/status), preserving tail_anchor."""
        existing = self.ledger.get_block(session_id, block_id)
        if existing is None:
            raise KeyError(f"ArtifactBlock '{block_id}' not found in session '{session_id}'.")

        return self.save_block(
            session_id,
            block_id,
            title if title is not None else existing.title,
            content,
            status=status if status is not None else existing.status,
            model_used=model_used if model_used is not None else existing.model_used,
            tail_chars=tail_chars,
            record_ref=record_ref,
            pre_handoff_length=existing.pre_handoff_length,
            handoff_added_text=existing.handoff_added_text,
        )

    def slice_block(
        self,
        session_id: str,
        block_id: str,
        *,
        start_line: int = 1,
        end_line: int | None = None,
        max_tokens: int | None = None,
        model: str = "gpt-4o",
        tail_only: bool = False,
    ) -> ArtifactSlice:
        """Extract a line-bounded or token-bounded slice from a stored ArtifactBlock."""
        block = self.ledger.get_block(session_id, block_id)
        if block is None:
            raise KeyError(f"ArtifactBlock '{block_id}' not found in session '{session_id}'.")

        lines = block.content.splitlines()
        total_lines = len(lines)
        if total_lines == 0:
            return ArtifactSlice(
                session_id=session_id,
                block_id=block.block_id,
                title=block.title,
                status=block.status,
                content="",
                start_line=1,
                end_line=0,
                total_lines=0,
                truncated=False,
                token_count=0,
                tail_anchor="",
            )

        clamped_start = max(1, min(start_line, total_lines))
        clamped_end = total_lines if end_line is None else max(clamped_start, min(end_line, total_lines))
        selected = lines[clamped_start - 1 : clamped_end]
        truncated = clamped_start > 1 or clamped_end < total_lines

        if max_tokens is not None and max_tokens > 0:
            selected, adj_start, adj_end, did_trim = self._fit_lines_to_token_budget(
                selected,
                base_start=clamped_start,
                max_tokens=max_tokens,
                model=model,
                keep_tail=tail_only,
            )
            clamped_start = adj_start
            clamped_end = adj_end
            truncated = truncated or did_trim

        slice_text = "\n".join(selected)
        token_count = count_message_tokens([{"role": "system", "content": slice_text}], model)

        return ArtifactSlice(
            session_id=session_id,
            block_id=block.block_id,
            title=block.title,
            status=block.status,
            content=slice_text,
            start_line=clamped_start,
            end_line=clamped_end,
            total_lines=total_lines,
            truncated=truncated,
            token_count=token_count,
            tail_anchor=block.tail_anchor,
        )

    def build_context_slices(
        self,
        session_id: str,
        *,
        block_ids: list[str] | None = None,
        max_tokens_per_block: int = 800,
        model: str = "gpt-4o",
        tail_for_partial: bool = True,
    ) -> list[ArtifactSlice]:
        """Build token-bounded slices for requested (or all) artifact blocks in a session."""
        blocks = self.ledger.list_blocks(session_id)
        if block_ids is not None:
            requested = set(block_ids)
            blocks = [b for b in blocks if b.block_id in requested]

        slices: list[ArtifactSlice] = []
        for block in blocks:
            use_tail = tail_for_partial and block.status in (BlockStatus.DRAFT, BlockStatus.PARTIAL)
            slices.append(
                self.slice_block(
                    session_id,
                    block.block_id,
                    max_tokens=max_tokens_per_block,
                    model=model,
                    tail_only=use_tail,
                )
            )
        return slices

    @staticmethod
    def format_slice_for_prompt(artifact_slice: ArtifactSlice) -> str:
        header = (
            f"[Artifact Slice: {artifact_slice.title} ({artifact_slice.block_id}) | "
            f"status={artifact_slice.status.value} | "
            f"lines {artifact_slice.start_line}-{artifact_slice.end_line}/{artifact_slice.total_lines}]"
        )
        if artifact_slice.truncated:
            header += " (truncated)"
        return f"{header}\n{artifact_slice.content}"

    def ingest_and_slice_artifact(
        self,
        session_id: str,
        filename: str,
        content: str,
        *,
        block_id: str | None = None,
        max_lines_per_slice: int = 120,
        max_tokens_per_slice: int = 800,
        model: str = "gpt-4o",
        model_used: str | None = None,
        tail_chars: int = 250,
        mime_type: str | None = None,
        image_data_url: str | None = None,
        image_width: int | None = None,
        image_height: int | None = None,
        file_size_bytes: int | None = None,
    ) -> tuple[ArtifactBlock, list[ArtifactSlice], int]:
        """Save an uploaded/attached file as an ArtifactBlock and partition it into indexed slices."""
        slug = re.sub(r"[^a-z0-9]+", "-", filename.lower()).strip("-")[:24] or "artifact"
        resolved_id = block_id or f"file-{slug}-{uuid.uuid4().hex[:6]}"

        resolved_mime = mime_type or mimetypes.guess_type(filename)[0]
        if is_image_artifact(filename, resolved_mime) or image_data_url:
            dims = f"{image_width}x{image_height}" if image_width and image_height else "image"
            size_str = _format_size_human(file_size_bytes)
            safe_summary = f"Image attachment: {filename} ({dims}, {size_str}, {resolved_mime or 'image'})"
            block = self.save_block(
                session_id,
                resolved_id,
                filename,
                safe_summary,
                status=BlockStatus.COMMITTED,
                model_used=model_used,
                tail_chars=tail_chars,
                record_ref=True,
                mime_type=resolved_mime or "image/jpeg",
                image_data_url=image_data_url,
                image_width=image_width,
                image_height=image_height,
                file_size_bytes=file_size_bytes,
            )
            summary_slice = self.slice_block(session_id, resolved_id, model=model)
            return (
                block,
                [summary_slice],
                count_message_tokens([{"role": "system", "content": safe_summary}], model),
            )

        clean_content = content.replace("\x00", "")
        block = self.save_block(
            session_id,
            resolved_id,
            filename,
            clean_content,
            status=BlockStatus.COMMITTED,
            model_used=model_used,
            tail_chars=tail_chars,
            record_ref=True,
            mime_type=resolved_mime,
            file_size_bytes=file_size_bytes,
        )
        content = clean_content

        estimated_tokens = (
            count_message_tokens([{"role": "system", "content": content}], model)
            if content
            else 0
        )

        lines = content.splitlines()
        total_lines = len(lines)
        if total_lines == 0:
            empty_slice = self.slice_block(session_id, resolved_id, model=model)
            return block, [empty_slice], 0

        slices: list[ArtifactSlice] = []
        cursor = 1
        step_lines = max(1, max_lines_per_slice)
        while cursor <= total_lines:
            window_end = min(total_lines, cursor + step_lines - 1)
            sl = self.slice_block(
                session_id,
                resolved_id,
                start_line=cursor,
                end_line=window_end,
                max_tokens=max_tokens_per_slice,
                model=model,
                tail_only=False,
            )
            slices.append(sl)
            cursor = max(cursor + 1, sl.end_line + 1)

        return block, slices, estimated_tokens

    @staticmethod
    def _fit_lines_to_token_budget(
        lines: list[str],
        *,
        base_start: int,
        max_tokens: int,
        model: str,
        keep_tail: bool,
    ) -> tuple[list[str], int, int, bool]:
        full_text = "\n".join(lines)
        if count_message_tokens([{"role": "system", "content": full_text}], model) <= max_tokens:
            return lines, base_start, base_start + len(lines) - 1, False

        kept: list[str] = []
        ordered = list(reversed(lines)) if keep_tail else lines

        for line in ordered:
            candidate = list(reversed([*kept, line])) if keep_tail else [*kept, line]
            toks = count_message_tokens([{"role": "system", "content": "\n".join(candidate)}], model)
            if toks <= max_tokens:
                kept.append(line)
            else:
                if not kept:
                    # Single line exceeds budget: truncate characters to fit roughly.
                    approx_chars = max(16, max_tokens * 3)
                    clipped = line[-approx_chars:] if keep_tail else line[:approx_chars]
                    kept.append(clipped)
                break

        if keep_tail:
            kept.reverse()
            new_end = base_start + len(lines) - 1
            new_start = new_end - len(kept) + 1
        else:
            new_start = base_start
            new_end = base_start + len(kept) - 1

        return kept, new_start, new_end, True
