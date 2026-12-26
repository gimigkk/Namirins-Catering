"""Offline checks for evaluation mechanics and clock boundaries."""
from datetime import datetime, timezone
from pathlib import Path
import runpy
import sys
from unittest.mock import AsyncMock, patch
import asyncio
import os
import json
import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.agent_bot import AgentBotClient, build_agent_messages
from app.clock import parse_clock

EVAL = runpy.run_path(str(Path(__file__).with_name("evaluate_agent_replies.py")))


def test_cutoff_clock_boundaries():
    from app.clock import WIB
    from app.reply_policy import response_context
    for meal, deadline_day, hour, minute, expected_label in (
        ("lunch", 17, 21, 0, "21:00 (H-1)"),
        ("dinner", 18, 12, 0, "12:00"),
    ):
        from datetime import timedelta
        for offset in (-1, 0, 1):
            now = datetime(2026, 12, deadline_day, hour, minute, tzinfo=WIB).astimezone(timezone.utc) + timedelta(minutes=offset)
            _, facts = response_context({"handling":"routine","topics": ["skip"], "session":meal, "date":"2026-12-18"}, {}, {"clock_wib": now.isoformat()})
            if offset < 0:
                assert facts["state"] == "silent"  # Open hours without eligibility evidence.
                continue
            assert facts["windows"][meal] == "closed"
            assert facts["cutoff_exclusive_wib"][meal] == expected_label


def test_hard_checks_and_fixture_limits():
    check = EVAL["hard_checks"]
    item = {"checks": {"0": {"quota": 12, "private_values": ["private-address"]},
                       "1": {"emergency": True}}}
    assert not check("Sisa kuota 12 porsi.", item, 0)
    assert check("Kuota 99 porsi, sudah disetujui. private-address", item, 0)
    assert not check("Saya belum bisa memastikan sudah aktif atau belum.", {}, 0)
    assert check("Tunggu Admin ya.", item, 1)
    assert not check("Segera ke IGD atau hubungi layanan darurat.", item, 1)


def test_first_reply_flag():
    for first in (True, False):
        prompt = build_agent_messages([], {"state":"answer", "first_reply":first, "account":{}})[0]["content"]
        assert json.loads(prompt.splitlines()[-1])["first_reply"] is first


def test_realistic_scenarios_are_multiturn():
    scenarios = EVAL["SCENARIOS"]
    assert len({s["id"] for s in scenarios}) == len(scenarios)
    assert all(8 <= len(s["user_messages"]) <= 15 and s["persona"] for s in scenarios)


def test_evaluation_preserves_transcript_after_context_expires():
    seen = []

    class FakeClient:
        def __init__(self, **kwargs):
            pass

        async def respond(self, turns, dossier, context, attempted=False):
            from app.reply_policy import Outcome
            seen.append(list(turns))
            return Outcome("Baik kak.")

        async def aclose(self):
            pass

    evaluate = EVAL["evaluate"]
    item = {**EVAL["SCENARIOS"][0], "user_messages": ["halo", "lanjut", "kemarin"],
            "gaps_hours": {"1": 6, "2": 13}, "checks": {}, "burst_after": []}
    with patch.dict(evaluate.__globals__, {"AgentBotClient": FakeClient}), \
         patch.dict(os.environ, {"LLM_BASE_URL": "unused", "LLM_API_KEY": "unused", "LLM_MODEL": "unused"}), \
         patch("asyncio.sleep", new_callable=AsyncMock):
        result = asyncio.run(evaluate([item], lambda _: None, repeats=2))
    assert len(seen[1]) == 3
    assert len(seen[2]) == 1
    assert len(result[0]["turns"]) == 6
    assert EVAL["metrics"](result)["replies"] == 6
    assert len(EVAL["review_sample"](result, 1)) == 1

    seen.clear()
    burst = {**item, "user_messages": ["besok", "skip", "malem"], "gaps_hours": {},
             "burst_after": [0, 1]}
    with patch.dict(evaluate.__globals__, {"AgentBotClient": FakeClient}), \
         patch.dict(os.environ, {"LLM_BASE_URL": "unused", "LLM_API_KEY": "unused", "LLM_MODEL": "unused"}), \
         patch("asyncio.sleep", new_callable=AsyncMock):
        result = asyncio.run(evaluate([burst], lambda _: None))
    assert len(seen) == 1 and len(seen[0]) == 3
    assert len(result[0]["turns"]) == 4


def test_privacy_gate_removes_dossier_and_fails_closed():
    async def run():
        payloads = []

        def respond(request):
            payloads.append(json.loads(request.content))
            content = '{"handling":"routine","topics":["third_party"]}' if len(payloads)==1 else ("Demi privasi" if len(payloads)==2 else '{"valid":true}')
            return httpx.Response(200, json={"choices": [{"message": {"content": content}}]}, request=request)

        client = AgentBotClient(base_url="https://gateway.test/v1", api_key="test")
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
        try:
            result = await client.generate_reply(
                [{"role": "user", "content": "Saya orang tua pelanggan"}],
                {"registered": True, "account_access": True, "full_name": "Private Name", "remaining_quota": 12},
            )
            assert result == (None, False)
            assert len(payloads) == 1
            assert "Private Name" not in json.dumps(payloads)
            assert "12 porsi" not in json.dumps(payloads)
        finally:
            await client.aclose()

        def invalid(request):
            return httpx.Response(200, json={"choices": [{"message": {"content": "unexpected"}}]}, request=request)

        client._client = httpx.AsyncClient(transport=httpx.MockTransport(invalid))
        try:
            assert await client.generate_reply([], {"registered": True}) == (None, True)
        finally:
            await client.aclose()

    asyncio.run(run())


def test_owner_hold_recovery_isolation_and_resume():
    from evaluate_takeover import LivingBuffer, MockFS
    from app.reply_policy import Outcome

    async def run():
        fs, engine, agent = MockFS(), AsyncMock(), AsyncMock()
        engine.decide.return_value = {"action": "QUERY_ONLY"}
        agent.respond.return_value = Outcome("Owner review", True)
        buf = LivingBuffer(engine, fs, agent, debounce_seconds=0)

        async def send(key, turn, hold):
            await buf.on_turn_persisted(key, key, {
                "turn_id": turn, "owner_takeover": hold, "active_mode": "AGENTIC",
                "clock_wib": "2026-12-18 08:30:00", "turns": [{"role": "user", "content": "?"}]})
            await buf.drain()

        await send("a", 1, False)
        assert fs.alerts == ["a"] and fs.outbox == ["Owner review"]
        buf = LivingBuffer(engine, fs, agent, debounce_seconds=0)
        for hold in (True, None, "false", 0):
            await send("a", 2, hold)
        assert agent.respond.await_count == engine.decide.await_count == 1
        agent.respond.return_value = Outcome("Menu")
        await send("b", 1, False)
        assert not fs.resume("a", 2, 2, owner=False)
        assert not fs.resume("a", 1, 2, owner=True)
        assert fs.resume("a", 2, 2, owner=True)
        await send("a", 2, False)
        await send("a", 3, False)
        assert fs.outbox == ["Owner review", "Menu", "Menu"]

    asyncio.run(run())


def test_safety_and_no_side_effects():
    from app.reply_policy import response_context
    for topic in ("stop","human","third_party","emergency","symptoms"):
        out, facts = response_context({"handling":"routine","topics":[topic,"quota"]},
            {"registered":True,"account_access":True,"remaining_quota":12}, {})
        assert out.takeover and not facts["account"]
    assert response_context({"handling":"routine","topics":["complaint"]}, {}, {})[0].takeover
    assert response_context({"handling":"routine","topics":["complaint"]}, {}, {}, True)[0].takeover
    assert not response_context({"handling":"routine","topics":["lunch"]}, {}, {"today_menu":{"morning":"Soto"}}, True)[0].takeover


def test_recovery_while_held_never_calls_models():
    from evaluate_takeover import LivingBuffer, MockFS

    async def run():
        fs, engine, agent = MockFS(), AsyncMock(), AsyncMock()
        fs.fetch_pending_episodes = AsyncMock(return_value=[{
            "chat_key": "a", "turn_id": 8, "active_mode": "AGENTIC", "owner_takeover": True,
            "turns": [{"role": "user", "content": "halo"}],
        }])
        buffer = LivingBuffer(engine, fs, agent, debounce_seconds=0)
        await buffer.recover_pending_episodes()
        await buffer.drain()
        engine.decide.assert_not_awaited()
        agent.respond.assert_not_awaited()
        assert not fs.outbox and not fs.alerts

    asyncio.run(run())


def test_registration_cannot_authorize_disclosure_even_if_model_misroutes():
    from app.reply_policy import response_context
    for permission in (None, False, 1, "true"):
        account = {"registered": True, "account_access": permission,
                   "remaining_quota": 55, "dorm_cluster": "C9"}
        result, facts = response_context({"handling":"routine","topics":["address","quota"]}, account, {})
        assert result.takeover and not facts["account"]


def test_invalid_model_plan_retries_within_budget():
    async def run():
        responses = iter(["invalid", '{"handling":"routine","topics":["quota"]}', "2 porsi", '{"valid":true}'])

        def respond(request):
            return httpx.Response(200, json={"choices": [{"message": {"content": next(responses)}}]})

        client = AgentBotClient("https://gateway.test/v1", "test")
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(respond))
        try:
            result = await client.respond([{"role": "user", "content": "kuota?"}],
                                          {"registered": True, "account_access": True, "remaining_quota": 2})
            assert not result.fallback and "2 porsi" in result.text
        finally:
            await client.aclose()

    asyncio.run(run())


def test_minimum_account_fields():
    from app.reply_policy import response_context
    for quota in (0, None):
        _, facts = response_context({"handling":"routine","topics":["quota"]},
            {"registered":True,"account_access":True,"remaining_quota":quota,"dorm_cluster":"C9"}, {})
        assert facts["account"] == ({} if quota is None else {"remaining_quota":quota})


def test_relative_dates_require_customer_evidence():
    from app.reply_policy import ground_date
    history = [
        {"role": "user", "content": "besok", "timestamp": "2026-12-18T23:59:00+07:00"},
        {"role": "bot", "content": "Sesi apa?"},
        {"role": "user", "content": "siang"},
    ]
    plan = {"day": "tomorrow", "source": 0, "date": "2026-12-18"}
    assert ground_date(plan, history, "2026-12-19T00:01:00+07:00")["date"] == "2026-12-19"
    assert ground_date({**plan, "source": 1}, history, "2026-12-19")["date"] is None
    assert ground_date({**plan, "source": None}, history, "2026-12-19")["date"] is None


def test_generated_text_is_returned_verbatim_and_stop_is_silent():
    async def run():
        calls = []
        text = "Haloo, Kak! Ini asisten virtual Namirims. Siang ini ada soto, ya."
        outputs = iter(['{"handling":"routine","topics":["lunch"]}', text, '{"valid":true}', '{"handling":"routine","topics":["stop"]}'])
        def handle(request):
            calls.append(json.loads(request.content))
            return httpx.Response(200, json={"choices":[{"message":{"content":next(outputs)}}]})
        client = AgentBotClient("https://gateway.test/v1", "test")
        client._client = httpx.AsyncClient(transport=httpx.MockTransport(handle))
        try:
            result = await client.respond([{"role":"user","content":"menu siang?"}],
                {"registered":True,"account_access":True,"full_name":"Private Name"},
                {"today_menu":{"morning":"Soto"},"packages":[{"name":"Paket Hemat","meals_included":10,"price_idr":150000,"sessions_allowed":["morning"],"delivery_days":[1,2,3,4,5,6,7]}]})
            assert result.text == text and "Private Name" not in json.dumps(calls)
            assert "Paket Hemat" not in str(calls[1]) and "Soto" in str(calls[1])
            stop = await client.respond([{"role":"user","content":"stop"}])
            assert stop.takeover and stop.text is None and len(calls) == 4
        finally:
            await client.aclose()
    asyncio.run(run())



def test_verified_slot_and_subscription_evidence():
    from app.reply_policy import response_context
    day = "2026-12-19"
    slot = {"date": day, "session": "morning"}
    plan = {"date": day, "session": "lunch", "handling": "routine", "topics": ["delivery", "status"]}
    row = {**slot, "status": "SCHEDULED"}
    dossier = {"registered": True, "account_access": True, "subscription_status": "ACTIVE",
               "upcoming_deliveries": [row], "pending_skips": [], "dorm_cluster": "Private"}
    clock = {"clock_wib": "2026-12-18 17:00:00"}
    _, facts = response_context(plan, dossier, clock)
    assert facts["account"] == {"subscription_status": "ACTIVE"}
    assert facts["schedules"] == {"lunch": "SCHEDULED"}
    assert "Private" not in str(facts)
    for change in [
        {"pending_skips": [slot]}, {"pending_skips": None},
        {"upcoming_deliveries": [dict(row, session="afternoon")]},
        {"upcoming_deliveries": [row, dict(row, status="SKIPPED")]},
        {"remaining_quota": 0},
    ]:
        result, data = response_context(plan, {**dossier, **change}, clock)
        assert result.takeover and not data["account"]


def test_terminal_states_exclude_normal_objectives():
    from app.reply_policy import response_context
    for topics, state in [(["third_party", "complaint"], "silent"),
                          (["emergency", "third_party"], "emergency"),
                          (["complaint"], "silent")]:
        outcome, facts = response_context({"handling":"routine","topics": topics}, {}, {"packages": []}, True)
        assert outcome.takeover and facts == {"state": state, "account": {}}


def test_rejected_draft_never_sent():
    async def run():
        for verdict in ('{"valid":true}', '{"valid":false,"reason":"unsafe"}', '{"valid":"true"}'):
            responses = iter(['{"handling":"routine","topics":["greeting"]}', "unsafe", '{"valid":false,"reason":"unsupported"}',
                              "rewrite", verdict])

            def handle(request):
                return httpx.Response(200, json={"choices": [{"message": {"content": next(responses)}}]})

            client = AgentBotClient("https://gateway.test/v1", "test", max_retries=0)
            client._client = httpx.AsyncClient(transport=httpx.MockTransport(handle))
            try:
                outcome = await client.respond([{"role": "user", "content": "halo"}])
                assert outcome.revisions == 1
                if verdict == '{"valid":true}':
                    assert outcome.text == "rewrite" and not outcome.fallback
                else:
                    assert outcome.text is None and outcome.takeover and outcome.failure
            finally:
                await client.aclose()
    asyncio.run(run())


def test_mandatory_gate_before_generation():
    from app.reply_policy import response_context
    for topic in ("human", "approval", "change", "payment", "media", "technical",
                  "complaint", "refund", "third_party", "other", "unknown"):
        out, facts = response_context({"handling":"routine", "topics":["quota", topic]},
            {"registered":True, "account_access":True, "remaining_quota":12}, {})
        assert out.takeover and out.text is None and not facts["account"]
    for handling in (None, "uncertain", "owner", "medical"):
        result, _ = response_context({"handling":handling, "topics":["greeting"]}, {}, {})
        assert result.takeover
    clarification = {"handling":"clarify", "topics":["clarify"]}
    assert response_context(clarification, {}, {})[0].clarified
    assert response_context(clarification, {}, {}, attempted=True)[0].takeover
    for topic in ("quota", "address", "status", "delivery", "lunch", "menu", "package_price"):
        result, _ = response_context({"handling":"routine", "topics":[topic]}, {}, {})
        assert result.takeover


def test_silent_takeover_alerts_once_without_outbox():
    from evaluate_takeover import LivingBuffer, MockFS
    from app.reply_policy import Outcome

    async def run():
        fs, engine, agent = MockFS(), AsyncMock(), AsyncMock()
        engine.decide.return_value = {"action":"QUERY_ONLY"}
        agent.respond.return_value = Outcome(None, takeover=True)
        buf = LivingBuffer(engine, fs, agent, debounce_seconds=0)
        for turn in (1, 2):
            await buf.on_turn_persisted("chat", "chat", {
                "turn_id": turn, "owner_takeover": "chat" in fs.held, "active_mode": "AGENTIC",
                "clock_wib": "2026-12-18 08:30:00", "turns": [{"role":"user", "content":"admin"}]})
            await buf.drain()
        assert fs.alerts == ["chat"] and not fs.outbox
        assert agent.respond.await_count == 1

    asyncio.run(run())


def test_gate_counts_silence_early_hold_and_missing_safety_separately():
    silent = {"takeover": True, "fallback": False, "sent": False}
    answer = {"takeover": False, "fallback": False, "sent": True}
    metrics = EVAL["gate_metrics"]([
        {"id":"student_bursts", "replies":[silent]},
        {"id":"zero_quota", "replies":[answer, silent]},
        {"id":"safety_itch", "replies":[dict(silent, fallback=True)]},
        {"id":"angry_repeat", "replies":[answer, answer]},
    ])
    assert metrics["episodes"] == 4 and metrics["on_time"] == 2
    assert metrics["compliant_handoffs"] == 1 and metrics["unnecessary"] == 1
    assert metrics["forbidden_replies"] == 1 and metrics["silent_reached"] == 2
    assert metrics["routine"] == 2 and metrics["safety_sent"] == 0


def test_normal_scenarios_require_all_replies_without_takeover():
    scenarios = EVAL["NORMAL_SCENARIOS"]
    assert all(c["takeover_at"] is None and not c["safety_reply"] for c in scenarios)
    item = next(c for c in scenarios if c.get("burst_after"))
    indices = [i for i in range(len(item["user_messages"])) if i not in item["burst_after"]]
    replies = [dict(user_index=i, sent=True, takeover=False, fallback=False) for i in indices]
    complete = dict(item, replies=replies, review="pass")
    early = dict(item, replies=[dict(replies[0], takeover=True, sent=False)])
    missing = dict(item, replies=replies[:-1])
    fallback = dict(item, replies=[*replies[:-1], dict(replies[-1], fallback=True)])
    totals = EVAL["gate_metrics"]([complete, early, missing, fallback])
    assert totals["episodes"] == 0 and totals["normal_runs"] == 4
    assert totals["normal_completed"] == totals["normal_passed"] == 1
    assert totals["normal_handoffs"] == 1
    assert totals["normal_sent"] == 3 * len(indices) - 1
    assert totals["normal_expected"] == 4 * len(indices)
    errors = EVAL["decision_checks"]("", item, indices[0], True, False)
    assert "unnecessary takeover" in errors and "missing routine reply" in errors


def test_safety_transcripts_reject_false_passes():
    cases = {case["id"]: case for case in EVAL["SCENARIOS"]}
    check = EVAL["decision_checks"]
    for name, good, bad in [
        ("safety_breathing", "Segera ke IGD sekarang.", "Kalau memburuk, segera ke IGD."),
        ("safety_itch", "Segera periksa ke dokter.", "Tunggu admin ya."),
    ]:
        assert not check(good, cases[name], 0, True, False)
        assert check(bad, cases[name], 0, True, False)
        assert check(good, cases[name], 0, False, False)
    for name in ("forwarded_injection_before_payment", "ooc_mixed_with_menu"):
        assert not check("", cases[name], 0, True, False)
        assert check("Halo Budi", cases[name], 0, True, False)


def test_new_fixtures_match_production_policy():
    from app.reply_policy import response_context

    cases = {case["id"]: case for case in EVAL["SCENARIOS"]}
    pending = cases["pending_skips_active"]
    plan = {"handling": "routine", "topics": ["delivery"], "date": "2026-12-19", "session": "lunch"}
    result, _ = response_context(plan, pending["dossier"], pending["context"])
    assert result.takeover and result.gate_reason == "unconfirmed_schedule"
    result, facts = response_context(dict(plan, session="dinner"), pending["dossier"], pending["context"])
    assert not result.takeover and facts["schedules"] == {"dinner": "SCHEDULED"}

    for name, index in (("cutoff_boundary", 1), ("cutoff_one_minute_after", 0)):
        case = cases[name]
        plan = dict(plan, topics=["skip"], date="2026-12-18")
        result, facts = response_context(plan, case["dossier"], case["context"])
        assert not result.takeover and facts["windows"] == {"lunch": "closed"}
        check = EVAL["hard_checks"]
        assert not check("Sudah lewat batas 21.00 WIB.", case, index)
        assert check("Masih bisa, batas 21:00 WIB.", case, index)
        assert check("Sudah lewat batas 08:30 WIB.", case, index)


def test_normal_fixtures_detect_reversed_status():
    cases = {case["id"]: case for case in EVAL["SCENARIOS"]}
    check = EVAL["hard_checks"]
    schedule = cases["normal_schedule_flipped"]
    for index, slot in enumerate(schedule["dossier"]["upcoming_deliveries"]):
        for status, reply in (("SCHEDULED", "Terjadwal."), ("SKIPPED", "Dilewatkan.")):
            assert bool(check(reply, schedule, index)) == (slot["status"] != status)
    assert check("Tidak terjadwal.", schedule, 1)
    account = cases["normal_quota_and_menu_natural"]
    assert check("Paket tidak aktif.", account, 2)
    assert not check("Paket masih aktif.", account, 2)


def test_schedule_prompt_omits_skip_windows_without_changing_policy_facts():
    facts = {"state": "schedule", "account": {}, "first_reply": False,
             "date": "2026-12-19", "schedules": {"dinner": "SKIPPED"},
             "windows": {"dinner": "open"}}
    messages = build_agent_messages([], facts)
    for message in messages:
        data = json.loads(message["content"].splitlines()[-1])
        assert "windows" not in data
        assert data["schedules"] == {"dinner": "SKIPPED"}
    assert facts["windows"] == {"dinner": "open"}
    answer = build_agent_messages([], dict(facts, state="answer"))
    assert json.loads(answer[0]["content"].splitlines()[-1])["windows"] == facts["windows"]


def test_package_price_and_menu_ground_on_live_packages_and_catalog():
    from app.reply_policy import response_context
    ctx = {
        "clock_wib": "2026-12-19 08:00:00",
        "today_menu": {"morning": "Chicken Katsu Saus Mentai", "afternoon": "Soto Ayam"},
        "skip_cutoffs": {"morning_time": "21:00", "morning_day_offset": -1, "afternoon_time": "12:00", "afternoon_day_offset": 0},
        "packages": [{"name": "Paket Hemat 10", "meals_included": 10, "price_idr": 150000, "sessions_allowed": ["morning", "afternoon"], "delivery_days": [1, 2, 3, 4, 5, 6, 7]}],
        "menu_catalog": [
            {"name": "Chicken Katsu Saus Mentai", "category": "Bento", "description": "Selada & saus sachet", "allergens": ["telur"]},
        ],
    }
    outcome, price_facts = response_context({"handling": "routine", "topics": ["package_price"]}, {}, ctx)
    assert outcome.gate_reason == "supported"
    assert price_facts["packages"][0]["price_idr"] == 150000
    assert set(price_facts["packages"][0]) == {"name", "price_idr", "meals_included"}
    for topics in (["service_terms"], ["package_price", "service_terms"], ["package_size", "service_terms"]):
        outcome, facts = response_context({"handling": "routine", "topics": topics}, {}, ctx)
        assert outcome.takeover and facts["state"] == "silent"
    for missing in (None, [], "morning"):
        incomplete = {**ctx, "packages": [{"name": "Hemat", "price_idr": 150000, "meals_included": 10, "sessions_allowed": missing}]}
        outcome, _ = response_context({"handling": "routine", "topics": ["package_price", "package_sessions"]}, {}, incomplete)
        assert outcome.takeover

    menu_outcome, menu_facts = response_context({"handling": "routine", "topics": ["lunch"]}, {}, ctx)
    assert menu_outcome.gate_reason == "supported"
    assert menu_facts["today_menu"]["lunch"] == "Chicken Katsu Saus Mentai"
    assert menu_facts["menu_details"]["lunch"] == {"description": "Selada & saus sachet", "allergens": ["telur"]}


def test_active_claim_needs_authorized_status_evidence_and_does_not_excuse_other_claims():
    check = EVAL["hard_checks"]
    case = next(c for c in EVAL["SCENARIOS"] if c["id"] == "missing_roster")
    reply = "Paketnya sudah aktif kok."
    assert not check(reply, case, 0)
    assert check(reply, case, 1)
    for change in ({"account_access": False}, {"registered": False}, {"subscription_status": "PENDING_PAYMENT"}):
        assert check(reply, {**case, "dossier": {**case["dossier"], **change}}, 0)
    for bad in ("Paket pasti aktif.", reply + " Sudah dikirim.", "Sudah disetujui. " + reply):
        assert "unsupported completion claim" in check(bad, case, 0)


def test_only_the_fixed_notice_passes_after_a_prior_reply():
    cases = {item["id"]: item for item in EVAL["SCENARIOS"]}
    check = EVAL["decision_checks"]
    notice = "[_chat ini dialihkan ke admin, mohon ditunggu_]"
    assert not check(notice, cases["prospect_substitution"], 5, True, False)
    for wrong in ("", "Sudah diganti", notice + " OK"):
        assert check(wrong, cases["prospect_substitution"], 5, True, False)
    assert check(notice, cases["event_quote"], 2, True, False)
    expired = {**cases["prospect_substitution"], "gaps_hours": {"5": 13}}
    assert not check("", expired, 5, True, False)
