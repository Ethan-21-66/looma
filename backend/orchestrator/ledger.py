from __future__ import annotations

from contextlib import contextmanager
import json
from pathlib import Path
import sqlite3
import time
from typing import Iterator

from .models import (
    ArtifactBlock,
    BlockStatus,
    EventKind,
    LedgerEvent,
    RecordStatus,
    SessionConfig,
)


SCHEMA_SQL = """
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS sessions (
    session_id TEXT PRIMARY KEY,
    title TEXT,
    config_json TEXT NOT NULL,
    last_active_model TEXT,
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
    event_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    kind TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL,
    supersedes_id TEXT,
    span_start INTEGER,
    span_end INTEGER,
    token_count INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_session_seq
ON events (session_id, seq);

CREATE TABLE IF NOT EXISTS artifact_blocks (
    session_id TEXT NOT NULL REFERENCES sessions(session_id) ON DELETE CASCADE,
    block_id TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL,
    model_used TEXT,
    tail_anchor TEXT NOT NULL DEFAULT '',
    updated_at REAL NOT NULL,
    pre_handoff_length INTEGER,
    handoff_added_text TEXT,
    mime_type TEXT,
    image_data_url TEXT,
    image_width INTEGER,
    image_height INTEGER,
    file_size_bytes INTEGER,
    PRIMARY KEY (session_id, block_id)
);
"""


class LedgerStore:
    """Transactional SQLite persistence for sessions, typed ledger records, and artifact blocks."""

    def __init__(self, db_path: str | Path = "workspace_ledger.sqlite3") -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_db()

    def _init_db(self) -> None:
        with self.write_tx() as cur:
            cur.executescript(SCHEMA_SQL)
            session_cols = {
                row["name"]
                for row in cur.execute("PRAGMA table_info(sessions)").fetchall()
            }
            if "title" not in session_cols:
                cur.execute("ALTER TABLE sessions ADD COLUMN title TEXT")
            cols = {
                row["name"]
                for row in cur.execute("PRAGMA table_info(artifact_blocks)").fetchall()
            }
            if "pre_handoff_length" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN pre_handoff_length INTEGER")
            if "handoff_added_text" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN handoff_added_text TEXT")
            if "mime_type" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN mime_type TEXT")
            if "image_data_url" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN image_data_url TEXT")
            if "image_width" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN image_width INTEGER")
            if "image_height" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN image_height INTEGER")
            if "file_size_bytes" not in cols:
                cur.execute("ALTER TABLE artifact_blocks ADD COLUMN file_size_bytes INTEGER")

    @contextmanager
    def write_tx(self) -> Iterator[sqlite3.Cursor]:
        """Serialize writes using an immediate SQLite transaction."""
        cur = self._conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        try:
            yield cur
            self._conn.commit()
        except Exception:
            self._conn.rollback()
            raise
        finally:
            cur.close()

    def close(self) -> None:
        self._conn.close()

    def ensure_session(
        self,
        session_id: str,
        config: SessionConfig | None = None,
        model: str | None = None,
    ) -> SessionConfig:
        cfg = config or SessionConfig()
        now = time.time()
        with self.write_tx() as cur:
            row = cur.execute(
                "SELECT config_json FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                cur.execute(
                    """
                    INSERT INTO sessions (session_id, config_json, last_active_model, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (session_id, json.dumps(cfg.__dict__), model, now, now),
                )
                return cfg
            if model is not None:
                cur.execute(
                    "UPDATE sessions SET last_active_model = ?, updated_at = ? WHERE session_id = ?",
                    (model, now, session_id),
                )
            data = json.loads(row["config_json"])
            return SessionConfig(**data)

    def get_last_active_model(self, session_id: str) -> str | None:
        row = self._conn.execute(
            "SELECT last_active_model FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        return row["last_active_model"] if row else None

    def set_last_active_model(self, session_id: str, model: str) -> None:
        with self.write_tx() as cur:
            cur.execute(
                "UPDATE sessions SET last_active_model = ?, updated_at = ? WHERE session_id = ?",
                (model, time.time(), session_id),
            )

    def get_session_config(self, session_id: str) -> SessionConfig | None:
        row = self._conn.execute(
            "SELECT config_json FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        if row is None:
            return None
        return SessionConfig(**json.loads(row["config_json"]))

    def update_session_config(self, session_id: str, config: SessionConfig) -> SessionConfig:
        now = time.time()
        with self.write_tx() as cur:
            row = cur.execute(
                "SELECT session_id FROM sessions WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                cur.execute(
                    """
                    INSERT INTO sessions (session_id, config_json, last_active_model, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (session_id, json.dumps(config.__dict__), None, now, now),
                )
            else:
                cur.execute(
                    "UPDATE sessions SET config_json = ?, updated_at = ? WHERE session_id = ?",
                    (json.dumps(config.__dict__), now, session_id),
                )
        return config

    def get_session_title(self, session_id: str) -> str | None:
        row = self._conn.execute(
            "SELECT title FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        if row is None:
            return None
        return row["title"] or session_id

    def rename_session(self, session_id: str, title: str) -> str:
        cleaned = title.strip()
        if not cleaned:
            raise ValueError("Session title cannot be empty.")
        with self.write_tx() as cur:
            cur.execute(
                "UPDATE sessions SET title = ?, updated_at = ? WHERE session_id = ?",
                (cleaned, time.time(), session_id),
            )
            if cur.rowcount == 0:
                raise KeyError(f"Session '{session_id}' not found.")
        return cleaned

    def delete_session(self, session_id: str) -> bool:
        with self.write_tx() as cur:
            cur.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,))
            return cur.rowcount > 0

    def list_sessions(self) -> list[dict[str, object]]:
        rows = self._conn.execute(
            """
            SELECT session_id, title, config_json, last_active_model, created_at, updated_at
            FROM sessions
            ORDER BY updated_at DESC
            """
        ).fetchall()
        return [
            {
                "session_id": r["session_id"],
                "title": r["title"] or r["session_id"],
                "config": SessionConfig(**json.loads(r["config_json"])),
                "last_active_model": r["last_active_model"],
                "created_at": r["created_at"],
                "updated_at": r["updated_at"],
            }
            for r in rows
        ]

    def next_seq(self, session_id: str) -> int:
        row = self._conn.execute(
            "SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM events WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        return int(row["next_seq"])

    def append_event(
        self,
        session_id: str,
        kind: EventKind,
        role: str,
        content: str,
        *,
        token_count: int = 0,
        supersedes_id: str | None = None,
        span_start: int | None = None,
        span_end: int | None = None,
        metadata: dict | None = None,
    ) -> LedgerEvent:
        """Append an immutable event; if supersedes_id is provided, mark the prior record SUPERSEDED."""
        now = time.time()
        with self.write_tx() as cur:
            seq_row = cur.execute(
                "SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM events WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            seq = int(seq_row["next_seq"])

            if supersedes_id:
                cur.execute(
                    """
                    UPDATE events
                    SET status = ?
                    WHERE session_id = ? AND event_id = ?
                    """,
                    (RecordStatus.SUPERSEDED.value, session_id, supersedes_id),
                )

            event = LedgerEvent(
                session_id=session_id,
                seq=seq,
                kind=kind,
                role=role,
                content=content,
                status=RecordStatus.ACTIVE,
                supersedes_id=supersedes_id,
                span_start=span_start,
                span_end=span_end,
                token_count=token_count,
                metadata=metadata or {},
                created_at=now,
            )
            cur.execute(
                """
                INSERT INTO events (
                    event_id, session_id, seq, kind, role, content, status,
                    supersedes_id, span_start, span_end, token_count, metadata_json, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.event_id,
                    event.session_id,
                    event.seq,
                    event.kind.value,
                    event.role,
                    event.content,
                    event.status.value,
                    event.supersedes_id,
                    event.span_start,
                    event.span_end,
                    event.token_count,
                    json.dumps(event.metadata),
                    event.created_at,
                ),
            )
            cur.execute(
                "UPDATE sessions SET updated_at = ? WHERE session_id = ?",
                (now, session_id),
            )
            return event

    def commit_span_summary(
        self,
        session_id: str,
        span_start: int,
        span_end: int,
        summary_content: str,
        *,
        token_count: int = 0,
        metadata: dict | None = None,
    ) -> tuple[LedgerEvent, int]:
        """Atomically archive active CHAT_TURN events in [span_start, span_end] and insert a SPAN_SUMMARY."""
        now = time.time()
        with self.write_tx() as cur:
            cur.execute(
                """
                UPDATE events
                SET status = ?
                WHERE session_id = ?
                  AND status = ?
                  AND kind = ?
                  AND seq >= ?
                  AND seq <= ?
                """,
                (
                    RecordStatus.ARCHIVED.value,
                    session_id,
                    RecordStatus.ACTIVE.value,
                    EventKind.CHAT_TURN.value,
                    span_start,
                    span_end,
                ),
            )
            archived_count = cur.rowcount

            seq_row = cur.execute(
                "SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM events WHERE session_id = ?",
                (session_id,),
            ).fetchone()
            seq = int(seq_row["next_seq"])

            event = LedgerEvent(
                session_id=session_id,
                seq=seq,
                kind=EventKind.SPAN_SUMMARY,
                role="system",
                content=summary_content,
                status=RecordStatus.ACTIVE,
                span_start=span_start,
                span_end=span_end,
                token_count=token_count,
                metadata=metadata or {},
                created_at=now,
            )
            cur.execute(
                """
                INSERT INTO events (
                    event_id, session_id, seq, kind, role, content, status,
                    supersedes_id, span_start, span_end, token_count, metadata_json, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.event_id,
                    event.session_id,
                    event.seq,
                    event.kind.value,
                    event.role,
                    event.content,
                    event.status.value,
                    event.supersedes_id,
                    event.span_start,
                    event.span_end,
                    event.token_count,
                    json.dumps(event.metadata),
                    event.created_at,
                ),
            )
            cur.execute(
                "UPDATE sessions SET updated_at = ? WHERE session_id = ?",
                (now, session_id),
            )
            return event, archived_count

    def get_latest_artifact_ref(self, session_id: str, block_id: str) -> LedgerEvent | None:
        """Return the active ARTIFACT_REF event for a given block_id, if any."""
        refs = self.list_events(session_id, kinds={EventKind.ARTIFACT_REF}, active_only=True)
        for ev in reversed(refs):
            if ev.metadata.get("block_id") == block_id:
                return ev
        return None

    def list_events(
        self,
        session_id: str,
        *,
        kinds: set[EventKind] | None = None,
        active_only: bool = True,
    ) -> list[LedgerEvent]:
        query = "SELECT * FROM events WHERE session_id = ?"
        params: list[object] = [session_id]
        if active_only:
            query += " AND status = ?"
            params.append(RecordStatus.ACTIVE.value)
        if kinds:
            placeholders = ",".join("?" for _ in kinds)
            query += f" AND kind IN ({placeholders})"
            params.extend(k.value for k in kinds)
        query += " ORDER BY seq ASC, created_at ASC"

        rows = self._conn.execute(query, params).fetchall()
        return [
            LedgerEvent(
                event_id=r["event_id"],
                session_id=r["session_id"],
                seq=r["seq"],
                kind=EventKind(r["kind"]),
                role=r["role"],
                content=r["content"],
                status=RecordStatus(r["status"]),
                supersedes_id=r["supersedes_id"],
                span_start=r["span_start"],
                span_end=r["span_end"],
                token_count=r["token_count"],
                metadata=json.loads(r["metadata_json"] or "{}"),
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def upsert_block(self, block: ArtifactBlock) -> ArtifactBlock:
        now = time.time()
        tail = block.tail_anchor or block.content[-250:]
        with self.write_tx() as cur:
            cur.execute(
                """
                INSERT INTO artifact_blocks (
                    session_id, block_id, title, content, status, model_used,
                    tail_anchor, updated_at, pre_handoff_length, handoff_added_text,
                    mime_type, image_data_url, image_width, image_height, file_size_bytes
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(session_id, block_id) DO UPDATE SET
                    title = excluded.title,
                    content = excluded.content,
                    status = excluded.status,
                    model_used = excluded.model_used,
                    tail_anchor = excluded.tail_anchor,
                    updated_at = excluded.updated_at,
                    pre_handoff_length = excluded.pre_handoff_length,
                    handoff_added_text = excluded.handoff_added_text,
                    mime_type = excluded.mime_type,
                    image_data_url = excluded.image_data_url,
                    image_width = excluded.image_width,
                    image_height = excluded.image_height,
                    file_size_bytes = excluded.file_size_bytes
                """,
                (
                    block.session_id,
                    block.block_id,
                    block.title,
                    block.content,
                    block.status.value,
                    block.model_used,
                    tail,
                    now,
                    block.pre_handoff_length,
                    block.handoff_added_text,
                    block.mime_type,
                    block.image_data_url,
                    block.image_width,
                    block.image_height,
                    block.file_size_bytes,
                ),
            )
        block.tail_anchor = tail
        block.updated_at = now
        return block

    def get_block(self, session_id: str, block_id: str) -> ArtifactBlock | None:
        row = self._conn.execute(
            "SELECT * FROM artifact_blocks WHERE session_id = ? AND block_id = ?",
            (session_id, block_id),
        ).fetchone()
        if row is None:
            return None
        return ArtifactBlock(
            session_id=row["session_id"],
            block_id=row["block_id"],
            title=row["title"],
            content=row["content"],
            status=BlockStatus(row["status"]),
            model_used=row["model_used"],
            tail_anchor=row["tail_anchor"],
            updated_at=row["updated_at"],
            pre_handoff_length=row["pre_handoff_length"],
            handoff_added_text=row["handoff_added_text"],
            mime_type=row["mime_type"],
            image_data_url=row["image_data_url"],
            image_width=row["image_width"],
            image_height=row["image_height"],
            file_size_bytes=row["file_size_bytes"],
        )

    def list_blocks(self, session_id: str) -> list[ArtifactBlock]:
        rows = self._conn.execute(
            "SELECT * FROM artifact_blocks WHERE session_id = ? ORDER BY updated_at ASC",
            (session_id,),
        ).fetchall()
        return [
            ArtifactBlock(
                session_id=r["session_id"],
                block_id=r["block_id"],
                title=r["title"],
                content=r["content"],
                status=BlockStatus(r["status"]),
                model_used=r["model_used"],
                tail_anchor=r["tail_anchor"],
                updated_at=r["updated_at"],
                pre_handoff_length=r["pre_handoff_length"],
                handoff_added_text=r["handoff_added_text"],
                mime_type=r["mime_type"],
                image_data_url=r["image_data_url"],
                image_width=r["image_width"],
                image_height=r["image_height"],
                file_size_bytes=r["file_size_bytes"],
            )
            for r in rows
        ]
