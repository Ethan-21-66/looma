from orchestrator.artifacts import ArtifactManager
from orchestrator.compressor import SpanCompressor
from orchestrator.handoff import BlockHandoffManager
from orchestrator.ledger import LedgerStore
from orchestrator.models import BlockStatus, EventKind, RecordStatus, SessionConfig
from orchestrator.router import WorkspaceRouter


class DummyResp:
    def __init__(self, text: str, completion_tokens: int = 24) -> None:
        self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
        self.usage = type("U", (), {"completion_tokens": completion_tokens})()


def test_span_compression_archives_old_turns_and_preserves_rules(tmp_path):
    ledger = LedgerStore(tmp_path / "phase2_compress.sqlite3")
    ledger.ensure_session("sess-c1")
    rule = ledger.append_event("sess-c1", EventKind.PINNED_RULE, "system", "Always use type hints.")

    for i in range(1, 9):
        role = "user" if i % 2 == 1 else "assistant"
        ledger.append_event("sess-c1", EventKind.CHAT_TURN, role, f"Turn {i}: " + ("detail " * 40))

    compressor = SpanCompressor(ledger)
    result = compressor.compress_oldest_span(
        "sess-c1",
        "gpt-4o",
        keep_recent_turns=4,
        min_span_turns=4,
        max_span_turns=4,
        summarizer=lambda events, model: f"Compressed {len(events)} turns cleanly.",
    )

    assert result is not None
    assert result.archived_count == 4
    assert result.summary_event.kind == EventKind.SPAN_SUMMARY
    assert result.summary_tokens < result.original_tokens

    active_turns = ledger.list_events("sess-c1", kinds={EventKind.CHAT_TURN}, active_only=True)
    assert len(active_turns) == 4
    assert [e.seq for e in active_turns] == [6, 7, 8, 9]

    all_turns = ledger.list_events("sess-c1", kinds={EventKind.CHAT_TURN}, active_only=False)
    archived = [e for e in all_turns if e.status == RecordStatus.ARCHIVED]
    assert len(archived) == 4

    active_rules = ledger.list_events("sess-c1", kinds={EventKind.PINNED_RULE}, active_only=True)
    assert [e.event_id for e in active_rules] == [rule.event_id]
    ledger.close()


def test_router_auto_compresses_before_hitting_context_limit(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase2_router_compress.sqlite3")
    cfg = SessionConfig(
        default_context_window=3_000,
        reserved_output_tokens=1_000,
        handoff_threshold_ratio=0.50,  # ceiling = 1,000 tokens
        auto_compress=True,
        keep_recent_turns=2,
        min_compress_turns=4,
    )
    router = WorkspaceRouter(ledger, cfg)
    ledger.ensure_session("sess-auto", cfg)

    # Seed 6 verbose turns (~1,200+ tokens total)
    for i in range(6):
        role = "user" if i % 2 == 0 else "assistant"
        ledger.append_event(
            "sess-auto",
            EventKind.CHAT_TURN,
            role,
            f"Verbose message {i}: " + ("architecture decision token payload " * 60),
        )

    captured_messages = []

    def fake_completion(model, messages, **kw):
        captured_messages.append(messages)
        return DummyResp("Short summarized reply")

    monkeypatch.setattr("litellm.completion", fake_completion)

    result = router.send_turn(
        "sess-auto",
        "Summarize next step briefly.",
        "custom/small-window-model",
        multi_model_enabled=True,
        summarizer=lambda events, model: "Compact decision log.",
    )

    assert result.limit_reached is False
    assert result.compressed_spans >= 1
    assert result.content == "Short summarized reply"

    # Verify SPAN_SUMMARY was placed chronologically before recent verbatim turns
    sent = captured_messages[-1]
    summary_idx = next(i for i, m in enumerate(sent) if "[Span Summary" in m["content"])
    last_user_idx = next(i for i, m in enumerate(sent) if "Summarize next step briefly." in m["content"])
    assert summary_idx < last_user_idx
    ledger.close()


def test_artifact_slices_and_ref_superseding(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase2_artifacts.sqlite3")
    ledger.ensure_session("sess-art")
    artifacts = ArtifactManager(ledger)

    body_v1 = "\n".join(f"line {i}: implementation detail for module" for i in range(1, 81))
    artifacts.save_block(
        "sess-art",
        "blk-code",
        "engine.py",
        body_v1,
        status=BlockStatus.PARTIAL,
        model_used="ollama/qwen2.5-coder",
    )
    body_v2 = body_v1 + "\nline 81: final tail anchor line"
    artifacts.save_block(
        "sess-art",
        "blk-code",
        "engine.py",
        body_v2,
        status=BlockStatus.PARTIAL,
        model_used="ollama/qwen2.5-coder",
    )

    active_refs = ledger.list_events("sess-art", kinds={EventKind.ARTIFACT_REF}, active_only=True)
    assert len(active_refs) == 1
    assert active_refs[0].metadata["line_count"] == 81

    # Explicit line range slice
    range_slice = artifacts.slice_block("sess-art", "blk-code", start_line=10, end_line=15)
    assert range_slice.start_line == 10
    assert range_slice.end_line == 15
    assert range_slice.total_lines == 81
    assert range_slice.truncated is True
    assert "line 10:" in range_slice.content
    assert "line 15:" in range_slice.content

    # Tail-only token-bounded slice for PARTIAL block
    tail_slice = artifacts.slice_block(
        "sess-art", "blk-code", max_tokens=120, model="gpt-4o", tail_only=True
    )
    assert tail_slice.truncated is True
    assert tail_slice.end_line == 81
    assert "final tail anchor line" in tail_slice.content

    # Verify router injects formatted slice when active_block_ids is passed
    router = WorkspaceRouter(ledger)
    seen_payloads = []
    monkeypatch.setattr(
        "litellm.completion",
        lambda model, messages, **kw: (seen_payloads.append(messages), DummyResp("Reviewed slice"))[1],
    )
    turn = router.send_turn(
        "sess-art",
        "Check the end of engine.py",
        "gemini/gemini-2.5-flash",
        active_block_ids=["blk-code"],
    )
    assert turn.used_layer is True
    assert any("[Artifact Slice: engine.py (blk-code)" in m["content"] for m in seen_payloads[-1])
    ledger.close()


def test_block_handoff_stitches_without_duplicate_overlap(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase2_handoff.sqlite3")
    router = WorkspaceRouter(ledger)
    ledger.ensure_session("sess-ho")
    ledger.append_event("sess-ho", EventKind.PINNED_RULE, "system", "Keep Python 3.11+ typing.")

    initial_content = "def compute(x: int) -> int:\n    step1 = x * 2\n    return step1"
    router.artifacts.save_block(
        "sess-ho",
        "blk-fn",
        "math_utils.py",
        initial_content,
        status=BlockStatus.PARTIAL,
        model_used="ollama/qwen2.5-coder",
    )

    # Simulate target model accidentally repeating the last line ("    return step1")
    def fake_handoff_completion(model, messages, **kw):
        assert any("<<<TAIL_ANCHOR>>>" in m["content"] for m in messages)
        assert any("[Pinned Rule] Keep Python 3.11+ typing." in m["content"] for m in messages)
        return DummyResp("    return step1 + 1\n", completion_tokens=10)

    monkeypatch.setattr("litellm.completion", fake_handoff_completion)

    res = router.handoff_block(
        "sess-ho",
        "blk-fn",
        "gemini/gemini-2.5-pro",
        mark_committed=True,
    )

    assert res.overlap_trimmed == len("    return step1")
    assert res.appended_text == " + 1\n"
    assert res.block.status == BlockStatus.COMMITTED
    assert res.block.model_used == "gemini/gemini-2.5-pro"
    assert res.block.content == "def compute(x: int) -> int:\n    step1 = x * 2\n    return step1 + 1\n"
    assert ledger.get_last_active_model("sess-ho") == "gemini/gemini-2.5-pro"
    ledger.close()
