import json

from litellm.exceptions import RateLimitError

from orchestrator.cli import main as cli_main
from orchestrator.ledger import LedgerStore
from orchestrator.models import BlockStatus, EventKind, LimitReason, Message, SessionConfig
from orchestrator.router import WorkspaceRouter


class DummyResp:
    def __init__(self, text: str, completion_tokens: int = 18) -> None:
        self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
        self.usage = type("U", (), {"completion_tokens": completion_tokens})()


def _make_rate_limit_error(model: str) -> RateLimitError:
    return RateLimitError(message=f"429 rate limit on {model}", llm_provider="test", model=model)


def test_auto_fallback_from_passthrough_on_rate_limit(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase3_fallback.sqlite3")
    cfg = SessionConfig(
        auto_switch_on_limit=True,
        fallback_models=["gemini/gemini-2.5-flash", "anthropic/claude-sonnet-4-20250514"],
    )
    router = WorkspaceRouter(ledger, cfg)

    calls = []

    def fake_completion(model, messages, **kw):
        calls.append(model)
        if model == "openai/gpt-4o":
            raise _make_rate_limit_error(model)
        return DummyResp(f"Handled by {model}")

    monkeypatch.setattr("litellm.completion", fake_completion)

    res = router.send_turn(
        "sess-fb",
        "Draft the migration checklist.",
        "openai/gpt-4o",
        history=[Message(role="system", content="Be concise.")],
        multi_model_enabled=False,
    )

    assert calls == ["openai/gpt-4o", "gemini/gemini-2.5-flash"]
    assert res.limit_reached is False
    assert res.used_layer is True
    assert res.model_used == "gemini/gemini-2.5-flash"
    assert res.fallback_from == "openai/gpt-4o"
    assert res.reason == "auto_fallback_from_openai/gpt-4o"
    assert ledger.get_last_active_model("sess-fb") == "gemini/gemini-2.5-flash"

    # Passthrough system history + user turn + assistant reply were promoted to SQLite
    rules = ledger.list_events("sess-fb", kinds={EventKind.PINNED_RULE})
    turns = ledger.list_events("sess-fb", kinds={EventKind.CHAT_TURN})
    assert len(rules) == 1
    assert len(turns) == 2
    ledger.close()


def test_auto_fallback_exhausted_returns_limit_pause(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase3_exhausted.sqlite3")
    cfg = SessionConfig(
        auto_switch_on_limit=True,
        fallback_models=["gemini/gemini-2.5-flash"],
    )
    router = WorkspaceRouter(ledger, cfg)

    monkeypatch.setattr(
        "litellm.completion",
        lambda model, messages, **kw: (_ for _ in ()).throw(_make_rate_limit_error(model)),
    )

    res = router.send_turn(
        "sess-ex",
        "Run analysis",
        "openai/gpt-4o",
        multi_model_enabled=True,
    )
    assert res.limit_reached is True
    assert res.limit_reason == LimitReason.RATE_OR_QUOTA_LIMIT
    assert "auto_fallback:gemini/gemini-2.5-flash" in res.suggested_actions
    ledger.close()


def test_stream_turn_commits_full_reply_and_artifact(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase3_stream_ok.sqlite3")
    router = WorkspaceRouter(ledger)

    def fake_stream(model, messages, **kw):
        assert kw.get("stream") is True
        return iter(
            [
                {"choices": [{"delta": {"content": "Hello "}}]},
                {"choices": [{"delta": {"content": "Continuum"}}]},
                {"choices": [{"delta": {"content": "!"}}]},
            ]
        )

    monkeypatch.setattr("litellm.completion", fake_stream)

    chunks = list(
        router.stream_turn(
            "sess-s1",
            "Say hello",
            "gemini/gemini-2.5-flash",
            target_block_id="blk-greet",
            target_block_title="Greeting",
        )
    )

    deltas = [c.delta for c in chunks if not c.done]
    assert deltas == ["Hello ", "Continuum", "!"]
    assert chunks[-1].done is True
    assert chunks[-1].result is not None
    assert chunks[-1].result.content == "Hello Continuum!"
    assert chunks[-1].result.limit_reached is False

    blk = ledger.get_block("sess-s1", "blk-greet")
    assert blk is not None
    assert blk.status == BlockStatus.COMMITTED
    assert blk.content == "Hello Continuum!"
    ledger.close()


def test_stream_interruption_saves_partial_block_for_handoff(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "phase3_stream_handoff.sqlite3")
    router = WorkspaceRouter(ledger)

    def broken_stream(model, messages, **kw):
        if kw.get("stream"):
            def gen():
                yield {"choices": [{"delta": {"content": "def add(a, b):\n"}}]}
                yield {"choices": [{"delta": {"content": "    total = a + b"}}]}
                raise _make_rate_limit_error(model)

            return gen()
        # Handoff completion on fallback model
        return DummyResp("    total = a + b\n    return total\n", completion_tokens=12)

    monkeypatch.setattr("litellm.completion", broken_stream)

    chunks = list(
        router.stream_turn(
            "sess-s2",
            "Write an add function",
            "openai/gpt-4o",
            target_block_id="blk-add",
            target_block_title="add.py",
        )
    )

    final_chunk = chunks[-1]
    assert final_chunk.done is True
    assert final_chunk.partial_block_id == "blk-add"
    assert final_chunk.result is not None
    assert final_chunk.result.limit_reached is True
    assert final_chunk.result.limit_reason == LimitReason.RATE_OR_QUOTA_LIMIT

    partial = ledger.get_block("sess-s2", "blk-add")
    assert partial is not None
    assert partial.status == BlockStatus.PARTIAL
    assert partial.content == "def add(a, b):\n    total = a + b"

    # Seamlessly finish the interrupted block on another model via Phase 2 handoff
    ho = router.handoff_block("sess-s2", "blk-add", "gemini/gemini-2.5-pro", mark_committed=True)
    assert ho.block.status == BlockStatus.COMMITTED
    assert ho.overlap_trimmed == len("    total = a + b")
    assert ho.block.content == "def add(a, b):\n    total = a + b\n    return total\n"
    ledger.close()


def test_cli_end_to_end_workflow(tmp_path, monkeypatch, capsys):
    db_file = str(tmp_path / "cli_test.sqlite3")
    monkeypatch.setattr(
        "litellm.completion",
        lambda model, messages, **kw: DummyResp(f"[{model}] cli reply"),
    )

    assert cli_main(["--db", db_file, "rule", "--session", "s-cli", "Keep answers short."]) == 0
    _ = capsys.readouterr()

    assert (
        cli_main(
            [
                "--db",
                db_file,
                "block",
                "save",
                "--session",
                "s-cli",
                "--block-id",
                "doc-1",
                "--title",
                "Notes",
                "--status",
                "PARTIAL",
                "--content",
                "Line 1\nLine 2\nLine 3",
            ]
        )
        == 0
    )
    _ = capsys.readouterr()

    assert (
        cli_main(
            [
                "--db",
                db_file,
                "chat",
                "--session",
                "s-cli",
                "--model",
                "gemini/gemini-2.5-flash",
                "--multi-model",
                "--block",
                "doc-1",
                "--json",
                "Review Notes",
            ]
        )
        == 0
    )
    chat_out = json.loads(capsys.readouterr().out)
    assert chat_out["content"] == "[gemini/gemini-2.5-flash] cli reply"
    assert chat_out["used_layer"] is True

    assert cli_main(["--db", db_file, "inspect", "--session", "s-cli", "--json"]) == 0
    insp = json.loads(capsys.readouterr().out)
    assert insp["session_id"] == "s-cli"
    assert insp["last_active_model"] == "gemini/gemini-2.5-flash"
    assert len(insp["blocks"]) == 1
    assert insp["blocks"][0]["block_id"] == "doc-1"
