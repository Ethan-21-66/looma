from orchestrator.ledger import LedgerStore
from orchestrator.models import EventKind, Message, SessionConfig
from orchestrator.router import WorkspaceRouter


def test_single_model_passthrough_and_mid_chat_switch(tmp_path, monkeypatch):
    ledger = LedgerStore(tmp_path / "test.sqlite3")
    router = WorkspaceRouter(ledger, SessionConfig(passthrough_token_limit=30_000))

    class DummyResp:
        def __init__(self, text: str) -> None:
            self.choices = [type("C", (), {"message": type("M", (), {"content": text})()})()]
            self.usage = type("U", (), {"completion_tokens": 12})()

    monkeypatch.setattr("litellm.completion", lambda model, messages, **kw: DummyResp(f"[{model}] ok"))

    r1 = router.send_turn(
        "sess-1",
        "Hi there",
        "ollama/qwen2.5-coder",
        history=[Message(role="system", content="Be brief.")],
        multi_model_enabled=False,
    )
    assert r1.used_layer is False
    assert r1.reason == "single_model_passthrough"
    assert ledger.list_events("sess-1") == []

    r2 = router.send_turn(
        "sess-1",
        "Now review this plan",
        "gemini/gemini-2.5-flash",
        history=[Message(role="system", content="Be brief.")],
        multi_model_enabled=False,
    )
    assert r2.used_layer is True
    assert r2.reason == "model_switched_from_ollama/qwen2.5-coder"
    events = ledger.list_events("sess-1", kinds={EventKind.CHAT_TURN})
    assert len(events) == 2

    old_rule = ledger.append_event("sess-1", EventKind.PINNED_RULE, "system", "Output as JSON")
    new_rule = ledger.append_event(
        "sess-1",
        EventKind.PINNED_RULE,
        "system",
        "Output as Markdown",
        supersedes_id=old_rule.event_id,
    )
    active_rules = ledger.list_events("sess-1", kinds={EventKind.PINNED_RULE}, active_only=True)
    assert [e.event_id for e in active_rules] == [new_rule.event_id]

    ledger.close()
