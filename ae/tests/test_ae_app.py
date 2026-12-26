"""Unit & integration tests for ae-api (WAHA GOWS gateway, Living Buffer, Agentic Reply Bot, Swagger)."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import hashlib
import hmac
import json
import os
import sys
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient
import httpx

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import main as M
from app.agent_bot import (
    AGENT_SYSTEM_PROMPT,
    AgentBotClient,
    build_agent_messages,
    is_in_active_schedule,
    should_reply_agent,
)
from app.buffer import LivingBuffer, normalize_decision_for_ingest
from app.waha import (
    WahaClient,
    extract_chat_jid,
    extract_message_body,
    is_allowed_by_dev_allowlist,
    is_bot_echo,
    is_ignored_jid,
    verify_waha_hmac,
)


def _sign(body: bytes, secret: str = "test-waha-hmac") -> str:
    return hmac.new(secret.encode("utf-8"), body, hashlib.sha512).hexdigest()


def _sample_turn_resp(turn_id: int, mode: str = "PASSIVE", duplicate: bool = False, turns=None):
    return {
        "duplicate": duplicate,
        "turn_id": turn_id,
        "active_mode": mode, "owner_takeover": False,
        "clock_wib": "2026-11-28 07:45:00",
        "turns": turns or [{"role": "user", "content": f"pesan #{turn_id}", "timestamp": "2026-11-28 07:45:00"}],
        "customer_dossier": {"registered": True, "full_name": "Budi", "dorm_cluster": "Asrama IPB", "remaining_quota": 10},
        "context_doc": {"today_menu": {"morning": "Ayam Bakar", "afternoon": "Telur Balado"}, "packages": []},
    }


def test_reply_quality_report_rendering(tmp_path) -> None:
    from pathlib import Path
    import runpy
    import json

    module = runpy.run_path(str(Path(__file__).with_name("evaluate_agent_replies.py")))
    report = {
        "model": "test-model", "planned_cases": 2, "system_prompt": "System instructions",
        "cases": [{
            "id": "example", "turns": [{"role": "user", "content": "hello ``` world"}],
            "reply": "Full reply", "fallback": False, "latency_ms": 12,
            "rubric": "Answer the question", "diagnostics": ["AgentBot attempt 1: HTTP 429"],
        }],
    }
    output = tmp_path / "report.json"
    module["write_reports"](report, output)
    assert json.loads(output.read_text()) == report
    markdown = output.with_suffix(".md").read_text()
    assert "| **Customer** | hello" in markdown and "world |" in markdown
    assert "| **Agent** | Full reply |" in markdown
    assert "Unreviewed" in markdown and "0.01 s" in markdown
    assert "System instructions" not in markdown and "HTTP 429" not in markdown
    case = report["cases"][0]
    case["turns"][0]["content"] = "one | two\n<script>"
    report["cases"].extend([dict(case, run=2), dict(case, run=3, reply="Changed", hard_failures=["late"])])
    rendered = module["render_transcript"](report)
    assert "### Runs 1, 2" in rendered and rendered.count("Full reply") == 1
    assert "Changed" in rendered and "Flagged" in rendered and "Run 3 · late" in rendered
    assert r"one \| two<br>&lt;script&gt;" in rendered


def test_reply_quality_cases_are_reviewable() -> None:
    from pathlib import Path
    import runpy

    cases = runpy.run_path(str(Path(__file__).with_name("evaluate_agent_replies.py")))["CASES"]
    assert len(cases) >= 30
    assert len({case["id"] for case in cases}) == len(cases)
    for case in cases:
        assert case["rubric"].strip()
        assert case["turns"] and case["turns"][-1]["role"] == "user"
        assert "dossier" in case


def test_agent_bot_rate_limit_and_deadline() -> None:
    async def run() -> None:
        calls = []

        def respond(request: httpx.Request) -> httpx.Response:
            calls.append(request)
            if len(calls) == 1:
                return httpx.Response(429, headers={"Retry-After": "0"}, request=request)
            return httpx.Response(200, json={"choices": [{"message": {"content": '{"handling":"routine","topics":["cutoff"]}' if len(calls)==2 else ("08:30" if len(calls)==3 else '{"valid":true}') }}]}, request=request)

        client = AgentBotClient(base_url="https://gateway.test/v1", api_key="test")
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
        try:
            assert "08:30" in (await client.generate_reply([{"role": "user", "content": "batas skip?"}]))[0]
            assert len(calls) == 4
        finally:
            await client.aclose()

        async def slow(request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(1)
            return httpx.Response(200, request=request)

        client = AgentBotClient(base_url="https://gateway.test/v1", api_key="test", timeout=0.02)
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(slow))
        try:
            assert await client.generate_reply([{"role": "user", "content": "halo"}]) == (
                None, True
            )
        finally:
            await client.aclose()

    asyncio.run(run())


def test_waha_helpers_and_hmac() -> None:
    raw = b'{"event":"message.any"}'
    sig = _sign(raw)
    assert verify_waha_hmac(raw, sig, "test-waha-hmac") is True
    assert verify_waha_hmac(raw, "bad", "test-waha-hmac") is False
    assert verify_waha_hmac(raw, sig, "") is False

    assert is_ignored_jid("120363@g.us") is True
    assert is_ignored_jid("status@broadcast") is True
    assert is_ignored_jid("123@newsletter") is True
    assert is_ignored_jid("6281234567890@c.us") is False

    assert is_bot_echo({"fromMe": True, "source": "api"}) is True
    assert is_bot_echo({"fromMe": True, "source": "app"}) is False
    assert is_bot_echo({"fromMe": False, "source": "api"}) is False

    # Failure-Mode #1: fromMe=true with payload.to=null keeps payload.from
    ev_null_to = {"me": {"id": "628111@c.us"}, "payload": {"fromMe": True, "from": "628999@c.us", "to": None}}
    assert extract_chat_jid(ev_null_to) == "628999@c.us"
    # When from == me.id and to is populated, use payload.to
    ev_from_me = {"me": {"id": "628111@c.us"}, "payload": {"fromMe": True, "from": "628111@c.us", "to": "628999@c.us"}}
    assert extract_chat_jid(ev_from_me) == "628999@c.us"

    assert extract_message_body({"hasMedia": True, "body": "", "media": {"mimetype": "image/jpeg"}}) == (
        "[MEDIA:image/jpeg]",
        "image/jpeg",
    )
    assert extract_message_body({"hasMedia": True, "body": "bukti tf", "media": {"mimetype": "image/png"}}) == (
        "[MEDIA:image/png] bukti tf",
        "image/png",
    )

    assert is_allowed_by_dev_allowlist("628123", "") is True
    assert is_allowed_by_dev_allowlist("628123", "08123, 628999") is True
    assert is_allowed_by_dev_allowlist("628555", "08123, 628999") is False


def test_waha_client_lid_and_qr_headers() -> None:
    async def _run() -> None:
        client = WahaClient(base_url="http://waha:3000", api_key="k", dry_run=False)
        mock_http = AsyncMock()

        # 1. @lid resolves via URL-encoded %40
        ok_resp = MagicMock(status_code=200)
        ok_resp.json.return_value = {"lid": "12345@lid", "pn": "6281234567890@c.us"}
        mock_http.get.return_value = ok_resp
        with patch.object(client, "_http", return_value=mock_http):
            ck, jid = await client.resolve_chat_key("12345@lid")
            assert (ck, jid) == ("6281234567890", "6281234567890@c.us")
            called_url = mock_http.get.call_args[0][0]
            assert "12345%40lid" in called_url

            # 2. @lid fallback on pn=None and on HTTP 500
            null_resp = MagicMock(status_code=200)
            null_resp.json.return_value = {"lid": "999@lid", "pn": None}
            mock_http.get.return_value = null_resp
            assert await client.resolve_chat_key("999@lid") == ("999@lid", "999@lid")

            mock_http.get.side_effect = httpx.ConnectError("boom")
            assert await client.resolve_chat_key("999@lid") == ("999@lid", "999@lid")

            # 3. QR passes Accept: application/json
            mock_http.get.side_effect = None
            qr_resp = MagicMock(status_code=200)
            qr_resp.raise_for_status = MagicMock()
            qr_resp.json.return_value = {"mimetype": "image/png", "data": "iVBORw0KGgo="}
            mock_http.get.return_value = qr_resp
            qr = await client.get_qr()
            assert qr == {"mimetype": "image/png", "data": "iVBORw0KGgo="}
            assert mock_http.get.call_args.kwargs["headers"]["Accept"] == "application/json"

    asyncio.run(_run())


def test_agent_bot_schedule_takeover_and_fallback() -> None:
    # Default schedule (Shift Malam 21:00-08:00 Mon-Sun)
    assert is_in_active_schedule(datetime(2026, 11, 28, 20, 59)) is False
    assert is_in_active_schedule(datetime(2026, 11, 28, 21, 0)) is True
    assert is_in_active_schedule(datetime(2026, 11, 29, 0, 30)) is True
    assert is_in_active_schedule(datetime(2026, 11, 29, 7, 59)) is True
    assert is_in_active_schedule(datetime(2026, 11, 29, 8, 0)) is False
    assert is_in_active_schedule(datetime(2026, 11, 28, 14, 30, tzinfo=timezone.utc)) is True  # 21:30 WIB

    # Multi-rule weekly schedule matching Admin UI mockup (Shift Malam + Weekend Standby + disabled Istirahat Siang)
    weekly_rules = [
        {"id": "shift-malam", "label": "Shift Malam", "days": ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"], "start": "21:00", "end": "08:00", "enabled": True},
        {"id": "weekend-standby", "label": "Weekend Standby", "days": ["SAT", "SUN"], "start": "08:00", "end": "21:00", "enabled": True},
        {"id": "istirahat-siang", "label": "Istirahat Siang", "days": ["MON", "TUE", "WED", "THU", "FRI"], "start": "12:00", "end": "13:00", "enabled": False},
    ]
    # 2026-11-28 is Saturday -> active 14:00 via Weekend Standby
    assert is_in_active_schedule(datetime(2026, 11, 28, 14, 0), weekly_rules) is True
    # 2026-11-29 is Sunday -> full 24h coverage (03:00 Shift Malam, 10:00 Weekend Standby, 22:00 Shift Malam)
    assert is_in_active_schedule(datetime(2026, 11, 29, 3, 0), weekly_rules) is True
    assert is_in_active_schedule(datetime(2026, 11, 29, 10, 0), weekly_rules) is True
    # 2026-11-30 is Monday -> 12:30 disabled rule stays False; enabling it turns True
    assert is_in_active_schedule(datetime(2026, 11, 30, 12, 30), weekly_rules) is False
    weekly_rules[2]["enabled"] = True
    assert is_in_active_schedule(datetime(2026, 11, 30, 12, 30), weekly_rules) is True
    # Overnight carry: FRI-only 21:00-08:00 matches SAT 02:00, not SUN 02:00
    fri_only = [{"id": "fri", "days": ["FRI"], "start": "21:00", "end": "08:00", "enabled": True}]
    assert is_in_active_schedule(datetime(2026, 11, 28, 2, 0), fri_only) is True   # Sat 02:00 (after Fri)
    assert is_in_active_schedule(datetime(2026, 11, 29, 2, 0), fri_only) is False  # Sun 02:00 (after Sat)

    # Prompt & fallback are strictly time-neutral (never hardcode "malam" or "besok pagi")
    assert "besok pagi" not in AGENT_SYSTEM_PROMPT.lower()
    assert "layanan malam" not in AGENT_SYSTEM_PROMPT.lower()

    # Never talks over admin even in AGENTIC mode; AUTO respects bot_schedule
    turns_admin = [{"role": "user", "content": "skip besok"}, {"role": "admin", "content": "siap kak"}]
    assert should_reply_agent("AGENTIC", turns_admin) is False
    assert should_reply_agent("AGENTIC", [{"role": "user", "content": "batas skip?"}]) is True
    assert should_reply_agent("PASSIVE", [{"role": "user", "content": "batas skip?"}]) is False
    assert should_reply_agent("AUTO", [{"role": "user", "content": "skip besok"}], now_wib=datetime(2026, 11, 28, 14, 0), bot_schedule=weekly_rules) is True

    msgs = build_agent_messages(
        [{"role": "user", "content": "menu besok apa?"}],
        {"state":"answer", "first_reply":True, "account":{}, "today_menu": {"lunch": "Soto Ayam", "dinner": "Lele"}, "packages": []},
    )
    assert msgs[0]["role"] == "system"
    assert "Soto Ayam" in msgs[0]["content"] and "Siti" not in msgs[0]["content"]

    async def _run_llm() -> None:
        # Missing creds -> silent owner review
        ab_empty = AgentBotClient(base_url="", api_key="")
        text, fb = await ab_empty.generate_reply([{"role": "user", "content": "halo"}])
        assert text is None and fb is True

        # Retry once on 500 then succeed
        ab = AgentBotClient(base_url="https://9router-go.test/v1", api_key="sk-test", model="gemini-2.5-flash", timeout=8.0, max_retries=1)
        req = httpx.Request("POST", "https://9router-go.test/v1/chat/completions")
        r500 = httpx.Response(500, request=req)
        r200 = MagicMock(status_code=200)
        r200.raise_for_status = MagicMock()
        r200.json.return_value = {"choices": [{"message": {"content": '{"handling":"routine","topics":["cutoff"]}' }}]}
        mock_http = AsyncMock()
        mock_http.post.side_effect = [r500, r200, httpx.Response(200, request=req, json={"choices":[{"message":{"content":"08:30 WIB"}}]}),
                                     httpx.Response(200, request=req, json={"choices":[{"message":{"content":'{"valid":true}'}}]})]
        with patch.object(ab, "_http", return_value=mock_http):
            reply, used_fb = await ab.generate_reply([{"role": "user", "content": "batas skip?"}])
            assert used_fb is False and "08:30 WIB" in reply
            assert mock_http.post.call_count == 4

        # Repeated timeout -> silent owner review
        mock_http.post.side_effect = httpx.ReadTimeout("timeout")
        with patch.object(ab, "_http", return_value=mock_http):
            reply2, used_fb2 = await ab.generate_reply([{"role": "user", "content": "batas skip?"}])
            assert used_fb2 is True and reply2 is None

    asyncio.run(_run_llm())


def test_living_buffer_burst_dedup_cutoff_degraded_and_recovery() -> None:
    async def _run() -> None:
        mock_palipi = AsyncMock()
        mock_fs = AsyncMock()
        mock_nb = AsyncMock()
        mock_fs.ingest_hitl.return_value = {"ignored_stale": False, "draft_id": "d1", "draft_status": "DRAFT_PENDING", "draft_version": 1}

        buf = LivingBuffer(mock_palipi, mock_fs, mock_nb, debounce_seconds=0.05)

        # 1. 3-message rapid burst -> exactly 1 PaLiPi call + 1 ingest with turn_id=3
        mock_palipi.decide.return_value = {
            "action": "APPLY_SKIP",
            "arguments": {"slots": [{"date": "2026-11-29", "session": "morning"}], "session": "morning", "tier": "unspecified", "dietary_notes": None, "allergens": []},
            "rejected_slots": [],
            "risk": "SAFE_AUTOMATED",
            "min_token_prob": 0.92,
            "abstained": False,
            "cutoff_rejected": False,
            "latency_ms": 120.0,
            "raw_output": '{"a":"APPLY_SKIP","d":[1],"s":"morning","k":"unspecified","u":0,"r":0}',
        }
        await buf.on_turn_persisted("628123", "628123@c.us", _sample_turn_resp(1))
        await buf.on_turn_persisted("628123", "628123@c.us", _sample_turn_resp(2))
        await buf.on_turn_persisted("628123", "628123@c.us", _sample_turn_resp(3))
        # Duplicate wamid MUST NOT bump epoch or reset timer
        dup_res = await buf.on_turn_persisted("628123", "628123@c.us", _sample_turn_resp(3, duplicate=True))
        assert dup_res == {"queued": False, "duplicate": True}

        await buf.drain()
        assert mock_palipi.decide.call_count == 1
        assert mock_fs.ingest_hitl.call_count == 1
        ingest_arg = mock_fs.ingest_hitl.call_args[0][0]
        assert ingest_arg["last_turn_id"] == 3
        assert ingest_arg["decision"]["action"] == "APPLY_SKIP"
        assert ingest_arg["agent_reply_text"] is None

        # 2. Cutoff-rejected action=None normalized to CUTOFF_REJECTED + session="unspecified"
        norm = normalize_decision_for_ingest(
            {
                "action": None,
                "arguments": {"slots": [], "session": None, "tier": "unspecified", "dietary_notes": None, "allergens": []},
                "rejected_slots": [{"date": "2026-11-28", "session": "morning"}],
                "risk": "SAFE_AUTOMATED",
                "min_token_prob": 0.95,
                "abstained": False,
                "cutoff_rejected": True,
                "raw_output": '{"a":"APPLY_SKIP"}',
            }
        )
        assert norm["action"] == "CUTOFF_REJECTED" and norm["session"] == "unspecified" and norm["cutoff_blocked"] is True

        # 3. Degraded llama-server in AGENTIC mode -> DEGRADED_MANUAL without automated text
        mock_palipi.decide.side_effect = RuntimeError("llama down")
        mock_fs.ingest_hitl.reset_mock()
        await buf.on_turn_persisted("628999", "628999@c.us", _sample_turn_resp(10, mode="AGENTIC"))
        await buf.drain()
        deg_arg = mock_fs.ingest_hitl.call_args[0][0]
        assert deg_arg["degraded"] is True
        assert deg_arg["decision"]["action"] == "DEGRADED_MANUAL"
        assert deg_arg["agent_reply_text"] is None

        # 4. Startup orphan recovery
        mock_palipi.decide.side_effect = None
        mock_fs.ingest_hitl.reset_mock()
        ep = {"chat_key": "628777", "wa_chat_id": "628777@c.us", **_sample_turn_resp(55, mode="PASSIVE")}
        mock_fs.fetch_pending_episodes.return_value = [ep]
        recovered = await buf.recover_pending_episodes()
        assert recovered == 1
        await buf.drain()
        assert mock_fs.ingest_hitl.call_args[0][0]["last_turn_id"] == 55

    asyncio.run(_run())


def test_whatsapp_google_link_is_private_and_never_enters_chat() -> None:
    client = TestClient(M.app)
    token = "aB1-_" * 6 + "Z0"
    phone = "6281234567890"
    message = f"NAMIRIMS-LINK {token}"
    incoming = {"id": "m1", "fromMe": False, "from": f"{phone}@c.us", "body": message}

    def send(changes=None, *, signature=None, session="default"):
        raw = json.dumps({"event": "message.any", "session": session, "payload": {**incoming, **(changes or {})}}).encode()
        return client.post("/internal/webhooks/waha", content=raw, headers={"X-Webhook-Hmac": signature or _sign(raw)})

    fs_http = AsyncMock()
    fs_http.post.return_value = httpx.Response(200, json={"ok": True}, request=httpx.Request("POST", "http://fs"))
    with (
        patch.object(M.fs_client, "_http", return_value=fs_http),
        patch.object(M.living_buffer, "on_turn_persisted", return_value={}) as buffer,
        patch.object(M.waha_client, "dry_run", True),
        patch.dict(os.environ, WAHA_DEV_ALLOWLIST=""),
    ):
        assert send(signature="bad").status_code == 401
        assert send(session="other").json()["status"] == "ignored"
        with patch.dict(os.environ, WAHA_DEV_ALLOWLIST="628000000001"):
            assert send().json()["reason"] == "dev_allowlist"
        for changes in (
            {"fromMe": True, "source": "app"}, {"fromMe": None}, {"fromMe": 0},
            {"from": f"{phone}@g.us"}, {"from": f"{phone}@lid"}, {"from": f"{phone}@unknown"},
            {"from": "6281@c.us"}, {"from": "123456789012@c.us"}, {"from": f"x{phone}@c.us"},
            {"id": ""}, {"id": 12}, {"hasMedia": True},
            {"body": "NAMIRIMS-LINK"}, {"body": message[:-1]}, {"body": message + "x"},
            {"body": message[:-1] + "+"}, {"body": message.lower()}, {"body": message + "\n"},
            {"body": "forwarded: " + message},
        ):
            assert send(changes).json()["status"] == "ignored", changes
        fs_http.post.assert_not_awaited()

        url = f"{M.fs_client.base_url}/internal/auth/google/whatsapp"
        assert send().json() == {"status": "ok", "handled": "google_link"}
        fs_http.post.assert_awaited_once_with(url, json={"token": token, "phone": phone, "wamid": "m1"})
        with patch.object(M.waha_client, "resolve_chat_key", return_value=(phone, f"{phone}@s.whatsapp.net")):
            assert send({"from": "12345@lid", "id": "m2"}).json()["handled"] == "google_link"
        fs_http.post.assert_awaited_with(url, json={"token": token, "phone": phone, "wamid": "m2"})
        buffer.assert_not_awaited()


def test_fastapi_endpoints_webhook_and_swagger(monkeypatch) -> None:
    client = TestClient(M.app)
    hdr = {"X-Internal-Api-Key": "test-internal-key"}

    # Swagger /ai/docs & /ai/openapi.json expose /v1/* with /ai server prefix, hide /internal/*
    assert client.get("/ai/docs").status_code == 200
    spec = client.get("/ai/openapi.json").json()
    assert "/v1/decision" in spec["paths"] and "/v1/predict-intent" in spec["paths"]
    assert "/internal/webhooks/waha" not in spec["paths"]
    assert spec["servers"][0]["url"] == "/ai"

    # Internal WA routes require X-Internal-Api-Key
    assert client.post("/internal/wa/pair-code", json={"phone_number": "08123456789"}).status_code == 401
    monkeypatch.setattr(M.waha_client, "dry_run", True)
    r_pair = client.post("/internal/wa/pair-code", headers=hdr, json={"phone_number": "08123456789"})
    assert r_pair.status_code == 200 and r_pair.json()["code"] == "DRY0-CODE"
    r_send = client.post("/internal/wa/send", headers=hdr, json={"chat_id": "628123@c.us", "text": "OTP 123456"})
    assert r_send.status_code == 200 and r_send.json()["dry_run"] is True

    # Webhook HMAC check
    bad_wh = client.post("/internal/webhooks/waha", content=b"{}", headers={"X-Webhook-Hmac": "invalid"})
    assert bad_wh.status_code == 401

    # Webhook bot echo dropped before hitting fs-api
    echo_body = json.dumps(
        {"event": "message.any", "payload": {"id": "m1", "fromMe": True, "source": "api", "from": "6281@c.us", "body": "hi"}}
    ).encode("utf-8")
    with patch.object(M.fs_client, "persist_turn", new_callable=AsyncMock) as mock_persist:
        r_echo = client.post("/internal/webhooks/waha", content=echo_body, headers={"X-Webhook-Hmac": _sign(echo_body)})
        assert r_echo.status_code == 200 and r_echo.json()["reason"] == "bot_echo"
        assert mock_persist.call_count == 0

    # Webhook session.status forwarded to fs-api
    status_body = json.dumps(
        {"event": "session.status", "session": "default", "me": {"id": "628111@c.us"}, "payload": {"status": "WORKING"}}
    ).encode("utf-8")
    with patch.object(M.fs_client, "post_wa_status", new_callable=AsyncMock) as mock_stat:
        r_st = client.post("/internal/webhooks/waha", content=status_body, headers={"X-Webhook-Hmac": _sign(status_body)})
        assert r_st.status_code == 200 and r_st.json()["wa_status"] == "WORKING"
        assert mock_stat.call_args[0][0]["me_phone"] == "628111"

    # Webhook message.any persists turn & enqueues buffer
    msg_body = json.dumps(
        {
            "event": "message.any",
            "payload": {
                "id": "false_628123@c.us_ABC",
                "fromMe": False,
                "source": "app",
                "from": "628123@c.us",
                "body": "Min besok skip pagi",
                "timestamp": 1764290700,
            },
        }
    ).encode("utf-8")
    with (
        patch.object(M.fs_client, "persist_turn", new_callable=AsyncMock, return_value=_sample_turn_resp(77)) as mock_persist,
        patch.object(M.living_buffer, "on_turn_persisted", new_callable=AsyncMock, return_value={"queued": True, "duplicate": False, "epoch": 1}) as mock_buf,
    ):
        r_msg = client.post("/internal/webhooks/waha", content=msg_body, headers={"X-Webhook-Hmac": _sign(msg_body)})
        assert r_msg.status_code == 200 and r_msg.json()["queued"] is True
        assert mock_persist.call_args[0][0]["chat_key"] == "628123"
        assert mock_persist.call_args[0][0]["sender_role"] == "user"
        assert mock_buf.call_count == 1


def test_dietary_evidence_independent_of_primary_action():
    async def run():
        for action in ("APPLY_SKIP", "ESCALATE_OWNER", "QUERY_ONLY", "DEGRADED_MANUAL"):
            model, fs = AsyncMock(), AsyncMock()
            model.decide.return_value = {"action": action, "arguments": {
                "slots": [{"date": "2026-11-29", "session": "morning"}] if action == "APPLY_SKIP" else [],
            }}
            buf = LivingBuffer(model, fs, AsyncMock(), debounce_seconds=0.001)
            turns = [{"role": "admin", "content": "Saya alergi susu"},
                     {"role": "user", "content": "Senin skip ya"},
                     {"role": "user", "content": "Tolong tanpa bawang. Tambahkan telur ke daftar alergi saya juga."}]
            await buf.on_turn_persisted("628123", "628123@c.us", _sample_turn_resp(3, turns=turns))
            await buf.drain()
            decision = fs.ingest_hitl.call_args[0][0]["decision"]
            assert decision["action"] == ("UPDATE_DIETARY" if action == "QUERY_ONLY" else action)
            assert decision["allergens"] == ["telur"]
            assert "bawang" in decision["dietary_notes"] and "skip" not in decision["dietary_notes"]
            if action == "APPLY_SKIP":
                assert decision["target_slots"] == model.decide.return_value["arguments"]["slots"]
    asyncio.run(run())


def test_faq_preview_is_internal_and_isolated(monkeypatch):
    from app.reply_policy import Outcome
    monkeypatch.setenv("INTERNAL_API_KEY", "test-faq")
    client = TestClient(M.app)
    path = "/internal/faq-preview"
    headers = {"X-Internal-Api-Key": "test-faq"}
    item = {"title": "Jam", "question": "Buka kapan?", "answer": "Senin.", "enabled": True}
    body = {"question": "Kapan buka?", "faqs": [{**item, "enabled": False}, item]}
    assert client.post(path, json=body).status_code == 401
    with patch.object(M.agent_bot, "respond", new_callable=AsyncMock) as respond:
        respond.return_value = Outcome("Senin.", plan={"topics": ["faq"], "faq_index": 0})
        assert client.post(path, json=body, headers=headers).json() == {
            "reply": "Senin.", "faq_title": "Jam", "takeover": False}
        respond.assert_awaited_once_with([{"role": "user", "content": body["question"]}], context_doc={"faqs": [item]})
        respond.return_value = Outcome(None, takeover=True, fallback=True)
        assert client.post(path, json=body, headers=headers).status_code == 503


def test_takeover_preserves_package_tier():
    from app.reply_policy import Outcome

    async def run():
        model, fs, agent = AsyncMock(), AsyncMock(), AsyncMock()
        model.decide.return_value = {
            "action": "RENEW_PACKAGE",
            "arguments": {"slots": [], "tier": "weekly", "session": "both"},
        }
        agent.respond.return_value = Outcome(None, takeover=True, gate_reason="outside_authority")
        buf = LivingBuffer(model, fs, agent, debounce_seconds=0.001)
        turns = [{"role": "user", "content": "Mau daftar paket mingguan, bayarnya kemana?"}]
        await buf.on_turn_persisted("628999", "628999@c.us", _sample_turn_resp(1, mode="AGENTIC", turns=turns))
        await buf.drain()
        decision = fs.ingest_hitl.call_args[0][0]["decision"]
        assert decision["action"] == "ESCALATE_OWNER"
        assert decision["risk_flag"] == "ESCALATE_TO_HUMAN"
        assert decision["package_tier"] == "weekly"
        assert decision["target_slots"] == []
        assert decision["session"] == "unspecified"
    asyncio.run(run())
