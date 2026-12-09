from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Sequence

from .ledger import LedgerStore
from .models import BlockStatus, EventKind, SessionConfig
from .router import WorkspaceRouter


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="continuum",
        description="Continuum multi-AI workspace orchestrator CLI.",
    )
    parser.add_argument(
        "--db",
        default="workspace_ledger.sqlite3",
        help="Path to the SQLite ledger database (default: workspace_ledger.sqlite3).",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    # chat
    p_chat = sub.add_parser("chat", help="Send a prompt turn to a model within a session.")
    p_chat.add_argument("--session", required=True, help="Session ID.")
    p_chat.add_argument("--model", required=True, help="LiteLLM model identifier.")
    p_chat.add_argument("prompt", help="User prompt text.")
    p_chat.add_argument("--multi-model", action="store_true", help="Enable orchestrated ledger mode.")
    p_chat.add_argument("--stream", action="store_true", help="Stream tokens as they arrive.")
    p_chat.add_argument("--block", action="append", default=[], help="Active artifact block ID(s) to slice into context.")
    p_chat.add_argument("--target-block", default=None, help="Save streamed output into this artifact block ID.")
    p_chat.add_argument("--target-title", default=None, help="Title for --target-block.")
    p_chat.add_argument("--fallback", action="append", default=[], help="Fallback model(s) on rate/context limit.")
    p_chat.add_argument("--json", action="store_true", dest="as_json", help="Emit structured JSON output.")

    # rule / spec
    p_rule = sub.add_parser("rule", help="Add or supersede a PINNED_RULE in a session.")
    p_rule.add_argument("--session", required=True)
    p_rule.add_argument("content", help="Pinned rule text.")
    p_rule.add_argument("--supersedes", default=None, help="Optional event_id to supersede.")

    p_spec = sub.add_parser("spec", help="Add or supersede an ACTIVE_SPEC in a session.")
    p_spec.add_argument("--session", required=True)
    p_spec.add_argument("content", help="Active spec text.")
    p_spec.add_argument("--supersedes", default=None, help="Optional event_id to supersede.")

    # block
    p_block = sub.add_parser("block", help="Manage artifact blocks (save, slice, handoff).")
    bsub = p_block.add_subparsers(dest="block_cmd", required=True)

    pb_save = bsub.add_parser("save", help="Save or update an artifact block.")
    pb_save.add_argument("--session", required=True)
    pb_save.add_argument("--block-id", required=True)
    pb_save.add_argument("--title", required=True)
    pb_save.add_argument("--status", choices=[s.value for s in BlockStatus], default=BlockStatus.DRAFT.value)
    pb_save.add_argument("--model", default=None)
    pb_save.add_argument("--file", default=None, help="Read block content from a file path.")
    pb_save.add_argument("--content", default=None, help="Inline block content.")

    pb_slice = bsub.add_parser("slice", help="Extract a line- or token-bounded slice of a block.")
    pb_slice.add_argument("--session", required=True)
    pb_slice.add_argument("--block-id", required=True)
    pb_slice.add_argument("--start-line", type=int, default=1)
    pb_slice.add_argument("--end-line", type=int, default=None)
    pb_slice.add_argument("--max-tokens", type=int, default=None)
    pb_slice.add_argument("--tail-only", action="store_true")
    pb_slice.add_argument("--model", default="gpt-4o")

    pb_ho = bsub.add_parser("handoff", help="Hand off a DRAFT/PARTIAL block to another model.")
    pb_ho.add_argument("--session", required=True)
    pb_ho.add_argument("--block-id", required=True)
    pb_ho.add_argument("--target-model", required=True)
    pb_ho.add_argument("--instruction", default=None)
    pb_ho.add_argument("--partial", action="store_true", help="Keep block PARTIAL instead of COMMITTED.")
    pb_ho.add_argument("--json", action="store_true", dest="as_json")

    # compress
    p_comp = sub.add_parser("compress", help="Compress the oldest CHAT_TURN span in a session.")
    p_comp.add_argument("--session", required=True)
    p_comp.add_argument("--model", default="gpt-4o")
    p_comp.add_argument("--keep-recent", type=int, default=4)
    p_comp.add_argument("--min-span", type=int, default=4)

    # inspect
    p_insp = sub.add_parser("inspect", help="Inspect active events and blocks in a session.")
    p_insp.add_argument("--session", required=True)
    p_insp.add_argument("--all", action="store_true", dest="include_inactive", help="Include archived/superseded events.")
    p_insp.add_argument("--json", action="store_true", dest="as_json")

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    ledger = LedgerStore(args.db)
    try:
        router = WorkspaceRouter(ledger)

        if args.command == "chat":
            cfg = SessionConfig(
                auto_switch_on_limit=bool(args.fallback),
                fallback_models=list(args.fallback),
            )
            if args.stream:
                final_res = None
                for chunk in router.stream_turn(
                    args.session,
                    args.prompt,
                    args.model,
                    multi_model_enabled=args.multi_model or True,
                    config=cfg,
                    active_block_ids=args.block or None,
                    target_block_id=args.target_block,
                    target_block_title=args.target_title,
                ):
                    if not chunk.done and not args.as_json:
                        sys.stdout.write(chunk.delta)
                        sys.stdout.flush()
                    if chunk.done:
                        final_res = chunk.result
                if not args.as_json:
                    sys.stdout.write("\n")
                elif final_res is not None:
                    print(json.dumps(final_res.__dict__, default=str, indent=2))
                return 0 if (final_res and not final_res.limit_reached) else 2

            res = router.send_turn(
                args.session,
                args.prompt,
                args.model,
                multi_model_enabled=args.multi_model,
                config=cfg,
                active_block_ids=args.block or None,
            )
            if args.as_json:
                print(json.dumps(res.__dict__, default=str, indent=2))
            elif res.limit_reached:
                print(f"[LIMIT: {res.limit_reason.value if res.limit_reason else 'UNKNOWN'}] {res.reason}")
                return 2
            else:
                print(res.content)
            return 0

        if args.command in ("rule", "spec"):
            ledger.ensure_session(args.session)
            kind = EventKind.PINNED_RULE if args.command == "rule" else EventKind.ACTIVE_SPEC
            ev = ledger.append_event(
                args.session,
                kind,
                role="system",
                content=args.content,
                supersedes_id=args.supersedes,
            )
            print(json.dumps({"event_id": ev.event_id, "seq": ev.seq, "kind": ev.kind.value}))
            return 0

        if args.command == "block":
            ledger.ensure_session(args.session)
            if args.block_cmd == "save":
                if args.file:
                    content = Path(args.file).read_text(encoding="utf-8")
                elif args.content is not None:
                    content = args.content
                else:
                    parser.error("block save requires either --file or --content")
                blk = router.artifacts.save_block(
                    args.session,
                    args.block_id,
                    args.title,
                    content,
                    status=BlockStatus(args.status),
                    model_used=args.model,
                )
                print(json.dumps({"block_id": blk.block_id, "status": blk.status.value, "chars": len(blk.content)}))
                return 0

            if args.block_cmd == "slice":
                sl = router.artifacts.slice_block(
                    args.session,
                    args.block_id,
                    start_line=args.start_line,
                    end_line=args.end_line,
                    max_tokens=args.max_tokens,
                    model=args.model,
                    tail_only=args.tail_only,
                )
                print(router.artifacts.format_slice_for_prompt(sl))
                return 0

            if args.block_cmd == "handoff":
                res = router.handoff_block(
                    args.session,
                    args.block_id,
                    args.target_model,
                    continuation_instruction=args.instruction,
                    mark_committed=not args.partial,
                )
                if args.as_json:
                    print(
                        json.dumps(
                            {
                                "block_id": res.block.block_id,
                                "status": res.block.status.value,
                                "model_used": res.model_used,
                                "overlap_trimmed": res.overlap_trimmed,
                                "appended_text": res.appended_text,
                            },
                            indent=2,
                        )
                    )
                else:
                    print(res.appended_text)
                return 0

        if args.command == "compress":
            ledger.ensure_session(args.session)
            comp = router.compressor.compress_oldest_span(
                args.session,
                args.model,
                keep_recent_turns=args.keep_recent,
                min_span_turns=args.min_span,
            )
            if comp is None:
                print(json.dumps({"compressed": False, "reason": "Not enough active turns to compress."}))
            else:
                print(
                    json.dumps(
                        {
                            "compressed": True,
                            "span": [comp.span_start, comp.span_end],
                            "archived_count": comp.archived_count,
                            "original_tokens": comp.original_tokens,
                            "summary_tokens": comp.summary_tokens,
                        },
                        indent=2,
                    )
                )
            return 0

        if args.command == "inspect":
            events = ledger.list_events(args.session, active_only=not args.include_inactive)
            blocks = ledger.list_blocks(args.session)
            payload = {
                "session_id": args.session,
                "last_active_model": ledger.get_last_active_model(args.session),
                "events": [
                    {
                        "seq": e.seq,
                        "event_id": e.event_id,
                        "kind": e.kind.value,
                        "role": e.role,
                        "status": e.status.value,
                        "content": e.content,
                    }
                    for e in events
                ],
                "blocks": [
                    {
                        "block_id": b.block_id,
                        "title": b.title,
                        "status": b.status.value,
                        "model_used": b.model_used,
                        "chars": len(b.content),
                    }
                    for b in blocks
                ],
            }
            if args.as_json:
                print(json.dumps(payload, indent=2))
            else:
                print(f"Session: {payload['session_id']} | Last Model: {payload['last_active_model']}")
                print(f"Events ({len(events)}):")
                for e in events:
                    print(f"  [{e.seq}] {e.kind.value} ({e.status.value}) {e.role}: {e.content[:80]}")
                print(f"Blocks ({len(blocks)}):")
                for b in blocks:
                    print(f"  - {b.block_id} ({b.title}) [{b.status.value}] {len(b.content)} chars")
            return 0

        return 1
    finally:
        ledger.close()


if __name__ == "__main__":
    raise SystemExit(main())
