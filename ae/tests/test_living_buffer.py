"""Living Buffer on a virtual clock: debounce, ordering, epoch guard, fs-api outages, recovery."""
import asyncio
import json

import httpx
import pytest

from ae_support import CHAT, JID, decision, fs_turn, http, run_virtual
from app.buffer import FsApiClient, LivingBuffer
from app.reply_policy import Outcome


class Rig:
    """Real buffer and FsApiClient. Scripted fs-api (`fs` = status codes or exceptions), PaLiPi and reply agent."""

    def __init__(self, *, fs=(), result=None, infer=0.0, reply=None, reply_time=0.0, episodes=None, **options):
        self.log, self.ingests, self.errors = [], [], []
        self.fs, self.result, self.infer = list(fs), result or decision(), infer
        self.reply, self.reply_time, self.episodes = reply or Outcome("Halo kakk"), reply_time, episodes or []
        client = FsApiClient("http://fs-api:4000", "key")
        client._client = http(self._fs_api)
        self.buf = LivingBuffer(self, client, self, **options)

    @property
    def now(self):
        return asyncio.get_running_loop().time() - 1000

    async def decide(self, clock, turns):
        self.log.append(("palipi", round(self.now, 3), turns[-1]["content"]))
        await asyncio.sleep(self.infer)
        if isinstance(self.result, Exception):
            raise self.result
        return self.result

    async def respond(self, turns, attempted, customer_dossier, context_doc):
        self.log.append(("agent", round(self.now, 3), turns[-1]["content"]))
        await asyncio.sleep(self.reply_time)
        return self.reply

    def _fs_api(self, request):
        step = self.fs.pop(0) if self.fs else 200
        self.log.append((request.url.path.rsplit("/", 1)[-1], round(self.now, 3), step if isinstance(step, int) else type(step).__name__))
        if isinstance(step, Exception):
            raise step
        if step == 200 and request.method == "POST":
            self.ingests.append(json.loads(request.content))
        return httpx.Response(step, json=self.episodes if request.method == "GET" else {"ignored_stale": False})

    async def turn(self, turn_id, chat=CHAT, **changes):
        return await self.buf.on_turn_persisted(chat, f"{chat}@c.us", fs_turn(turn_id, **changes))

    def times(self, step):
        return [at for name, at, _ in self.log if name == step]

    def turn_ids(self):
        return [payload["last_turn_id"] for payload in self.ingests]


def user(*texts):
    return [{"role": "user", "content": text, "timestamp": "2026-11-28 07:45:00"} for text in texts]


def test_older_turn_finishing_last_does_not_replace_the_newest_message():
    async def run():
        rig = Rig()
        await rig.turn(8, turns=user("besok skip", "eh yang sore"))
        await asyncio.sleep(1)
        late = await rig.turn(7, turns=user("besok skip"))
        await rig.buf.drain()
        assert rig.turn_ids() == [8], "fs-api answers ignored_stale for turn 7, so the customer's last message gets no draft"
        assert late["queued"] is False
        assert rig.log[0] == ("palipi", 2.5, "eh yang sore"), "A late older turn must not restart the timer either"
    run_virtual(run())


def outage(*codes, then=200):
    return [*codes, then]


REFUSED = httpx.ConnectError("connection refused")


@pytest.mark.parametrize("fs", [
    outage(REFUSED), outage(httpx.ConnectTimeout("no route")), outage(500), outage(502), outage(503), outage(504), outage(REFUSED, 502, REFUSED, 503),
    outage(httpx.ReadTimeout("slow")), outage(httpx.ReadError("reset")), outage(httpx.RemoteProtocolError("closed")), outage(httpx.WriteError("reset")),
], ids=["refused", "connect-timeout", "500", "502", "503", "504", "mixed", "read-timeout", "reset", "closed", "write"])
def test_draft_survives_a_short_fs_outage_during_a_deploy(fs):
    async def run():
        rig = Rig(fs=fs)
        await rig.turn(1)
        await rig.buf.drain()
        assert rig.turn_ids() == [1], f"The episode was lost after a transient failure: {rig.log}"
        assert len(rig.times("palipi")) == 1, "Only the ingest is retried, never the inference"
    run_virtual(run())


def test_retry_after_an_outage_keeps_the_draft_but_not_the_automatic_reply():
    async def run():
        rig = Rig(fs=[REFUSED])
        await rig.turn(1, active_mode="AGENTIC")
        await rig.buf.drain()
        sent, = rig.ingests
        assert sent["agent_reply_text"] is None, "The owner may have answered during the outage"
        assert sent["decision"]["action"] == "APPLY_SKIP"
    run_virtual(run())


@pytest.mark.parametrize("failure", [400, 401, 422])
def test_rejected_ingest_is_not_replayed(failure):
    async def run():
        rig = Rig(fs=[failure])
        await rig.turn(1)
        await rig.buf.drain()
        assert len(rig.times("ingest")) == 1
    run_virtual(run())


def test_long_fs_outage_gives_up_after_bounded_backoff():
    async def run():
        rig = Rig(fs=[REFUSED] * 50)
        await rig.turn(1)
        await rig.buf.drain()
        assert rig.times("ingest") == [2.5, 3.5, 5.5, 9.5, 17.5, 32.5], "Expected waits of 1, 2, 4, 8 and 15 seconds, then stop"
    run_virtual(run())


def test_newer_message_during_an_outage_replaces_the_retry():
    async def run():
        rig = Rig(fs=[REFUSED, REFUSED])
        await rig.turn(1)
        await asyncio.sleep(4)  # first try at 2.5 s, second at 3.5 s, third planned at 5.5 s
        await rig.turn(2)
        await rig.buf.drain()
        assert rig.turn_ids() == [2] and rig.times("ingest") == [2.5, 3.5, 6.5], rig.log
    run_virtual(run())


def test_finished_chats_do_not_stay_in_memory():
    async def run():
        rig = Rig()
        for n in range(50):
            await rig.turn(n + 1, chat=f"62800{n}", owner_takeover=n % 2 == 0)
        await rig.buf.drain()
        kept = {name: len(value) for name, value in vars(rig.buf).items() if isinstance(value, dict) and value}
        assert not kept, f"Messages and dossiers of finished chats are kept until restart: {kept}"
    run_virtual(run())


def test_replaced_timer_does_not_erase_the_newer_turn():
    async def run():
        rig = Rig()
        await rig.turn(1)
        await asyncio.sleep(1)
        await rig.turn(2)
        await asyncio.sleep(0.5)
        assert rig.buf._contexts[CHAT]["last_turn_id"] == 2
        await rig.buf.drain()
        assert rig.turn_ids() == [2] and rig.times("ingest") == [3.5]
    run_virtual(run())


def episode(turn_id, chat=CHAT, **changes):
    """One item of GET /internal/chat/pending-episodes. Unlike a turn response it has no duplicate or bot_schedule key."""
    item = {**fs_turn(turn_id, **changes), "chat_key": chat, "wa_chat_id": f"{chat}@c.us"}
    return {key: value for key, value in item.items() if key not in ("duplicate", "bot_schedule")}


def test_restart_recovers_every_pending_chat_at_once():
    async def run():
        rig = Rig(episodes=[episode(5, "628111"), episode(9, "628222"), {"chat_key": "", "turn_id": 1}, {"chat_key": "628333"}])
        assert await rig.buf.recover_pending_episodes() == 2, "Items without a chat or turn cannot be recovered"
        await rig.buf.drain()
        assert sorted(rig.turn_ids()) == [5, 9] and rig.times("palipi") == [0, 0], "Recovered chats already waited, no new debounce"
    run_virtual(run())


def test_recovery_waits_for_fs_api_when_the_whole_server_reboots():
    async def run():
        rig = Rig(fs=[httpx.ReadTimeout("slow"), 502], episodes=[episode(5)])
        assert await rig.buf.recover_pending_episodes() == 1, f"Pending chats stay lost until the next ae-api restart: {rig.log}"
        await rig.buf.drain()
        assert rig.turn_ids() == [5] and rig.times("pending-episodes") == [0, 1, 3]
    run_virtual(run())


@pytest.mark.parametrize("fs, tries", [([401], 1), ([REFUSED] * 50, 6)], ids=["rejected", "still-down"])
def test_recovery_gives_up_quietly_so_ae_api_still_starts(fs, tries):
    async def run():
        rig = Rig(fs=fs)
        assert await rig.buf.recover_pending_episodes() == 0
        assert len(rig.times("pending-episodes")) == tries
    run_virtual(run())


def test_recovery_does_not_restart_a_turn_that_is_already_in_progress():
    async def run():
        rig = Rig(infer=10, episodes=[episode(5)])
        await rig.turn(5)
        await asyncio.sleep(6)
        assert await rig.buf.recover_pending_episodes() == 0
        await rig.buf.drain()
        assert len(rig.times("palipi")) == 1 and rig.turn_ids() == [5], rig.log
    run_virtual(run())


def test_reply_waits_exactly_2_5_seconds_after_the_last_message():
    async def run():
        rig = Rig()
        for turn_id, gap in ((1, 0), (2, 2.4), (3, 2.499)):
            await asyncio.sleep(gap)
            await rig.turn(turn_id)
        await rig.buf.drain()
        assert rig.log == [("palipi", 7.399, "pesan 3"), ("ingest", 7.399, 200)], "Three quick messages must give one draft"
        assert rig.turn_ids() == [3]
    run_virtual(run())


def test_repeated_webhook_delivery_neither_extends_the_timer_nor_replies_twice():
    async def run():
        rig = Rig()
        await rig.turn(1)
        await asyncio.sleep(2)
        assert await rig.turn(1, duplicate=True) == {"queued": False, "duplicate": True}
        await rig.buf.drain()
        await rig.turn(1, duplicate=True)
        await rig.buf.drain()
        assert rig.log == [("palipi", 2.5, "pesan 1"), ("ingest", 2.5, 200)]
    run_virtual(run())


def test_chats_that_interleave_are_answered_independently():
    async def run():
        rig = Rig()
        await rig.turn(1, chat="628111")
        await asyncio.sleep(1)
        await rig.turn(2, chat="628222")
        await asyncio.sleep(1)
        await rig.turn(3, chat="628111")
        await rig.buf.drain()
        assert [(p["chat_key"], p["wa_chat_id"], p["last_turn_id"]) for p in rig.ingests] == [
            ("628222", "628222@c.us", 2), ("628111", "628111@c.us", 3)]
        assert rig.times("ingest") == [3.5, 4.5]
    run_virtual(run())


@pytest.mark.parametrize("arrives, slow", [(5, dict(infer=5)), (5, dict(reply_time=5))], ids=["during-palipi", "during-llm"])
def test_message_during_inference_discards_the_stale_answer(arrives, slow):
    async def run():
        rig = Rig(**slow)
        await rig.turn(1, active_mode="AGENTIC")
        await asyncio.sleep(arrives)
        await rig.turn(2, active_mode="AGENTIC")
        await rig.buf.drain()
        assert rig.turn_ids() == [2] and rig.times("ingest") == [arrives + 7.5], rig.log
    run_virtual(run())


@pytest.mark.parametrize("bump_after, steps", [("palipi", ["palipi"]), ("agent", ["palipi", "agent"]), ("ingest", ["palipi", "agent", "ingest"])])
def test_epoch_guard_stops_stale_work_before_every_side_effect(bump_after, steps):
    """The guard itself, without the task cancellation that normally accompanies a new turn."""
    async def run():
        rig = Rig(fs=[503], infer=1, reply_time=1)
        ctx = {**fs_turn(1, active_mode="AGENTIC"), "chat_key": CHAT, "wa_chat_id": JID, "last_turn_id": 1, "deescalation_attempted": False}
        rig.buf._epochs[CHAT] = 1
        task = asyncio.create_task(rig.buf._process_episode(CHAT, 1, ctx))
        while bump_after not in [name for name, *_ in rig.log]:
            await asyncio.sleep(0.5)
        rig.buf._epochs[CHAT] = 2
        assert await task is None and not rig.ingests, "Stale work reached fs-api"
        assert [name for name, *_ in rig.log] == steps
    run_virtual(run())


def test_admin_answering_silences_the_bot_but_still_updates_the_draft():
    async def run():
        rig = Rig()
        await rig.turn(1, active_mode="AGENTIC", turns=[*user("besok skip"), {"role": "admin", "content": "siap kak"}])
        await rig.buf.drain()
        assert [name for name, *_ in rig.log] == ["palipi", "ingest"], "The bot must never talk over the owner"
        assert rig.ingests[0]["agent_reply_text"] is None and rig.ingests[0]["decision"]["action"] == "APPLY_SKIP"
    run_virtual(run())


@pytest.mark.parametrize("hold", [True, None, "missing", "false", 0])
def test_bot_stays_silent_unless_fs_says_the_chat_is_not_held(hold):
    async def run():
        rig, resp = Rig(), fs_turn(1, active_mode="AGENTIC", owner_takeover=hold)
        if hold == "missing":
            del resp["owner_takeover"]
        await rig.buf.on_turn_persisted(CHAT, JID, resp)
        await rig.buf.drain()
        assert rig.log == [], f"owner_takeover={hold!r} must fail closed"
    run_virtual(run())


def test_shutdown_cancels_timers_and_inference_without_a_late_draft():
    async def run():
        rig = Rig(infer=60)
        await rig.turn(1, chat="628111")
        await asyncio.sleep(3)
        await rig.turn(2, chat="628222")
        tasks = list(rig.buf._tasks.values())
        await rig.buf.shutdown()
        assert all(task.done() for task in tasks) and rig.now == 3, "Shutdown must not wait for a slow model"
        assert not rig.ingests and not rig.buf._tasks
    run_virtual(run())


def test_model_outage_produces_a_manual_draft_without_an_automatic_reply():
    async def run():
        rig = Rig(result=httpx.ConnectError("llama-server down"))
        await rig.turn(1, active_mode="AGENTIC")
        await rig.buf.drain()
        sent, = rig.ingests
        assert (sent["degraded"], sent["decision"]["action"], sent["decision"]["risk_flag"], sent["agent_reply_text"]) == (
            True, "DEGRADED_MANUAL", "ESCALATE_TO_HUMAN", None)
        assert not rig.times("agent"), "A degraded model must not trigger the reply bot"
    run_virtual(run())


def test_takeover_clears_the_suggested_mutation_and_keeps_the_safety_text():
    async def run():
        rig = Rig(reply=Outcome("Segera ke IGD sekarang.", takeover=True))
        await rig.turn(1, active_mode="AGENTIC", turns=user("saya alergi udang", "aku sesak"))
        await rig.buf.drain()
        got = rig.ingests[0]["decision"]
        assert (got["action"], got["risk_flag"], got["target_slots"]) == ("ESCALATE_OWNER", "ESCALATE_TO_HUMAN", [])
        assert got["allergens"] == ["udang"], "The allergy stays visible to the owner"
        assert rig.ingests[0]["agent_reply_text"] == "Segera ke IGD sekarang."
    run_virtual(run())


def test_ingest_carries_the_contract_2_fields():
    async def run():
        rig = Rig(reply=Outcome("Maksudnya yang mana kakk?", clarified=True))
        await rig.turn(412, active_mode="AGENTIC")
        await rig.buf.drain()
        sent, = rig.ingests
        assert {**sent, "decision": None} == {
            "chat_key": CHAT, "wa_chat_id": JID, "last_turn_id": 412, "mode": "AGENTIC", "degraded": False,
            "model_name": "palipi-qwen3-1.7b-q4_k_m", "latency_ms": 120, "decision": None,
            "agent_reply_text": "Maksudnya yang mana kakk?", "deescalation_attempted": True}
        assert sent["decision"].keys() == {
            "action", "target_slots", "rejected_slots", "session", "package_tier", "dietary_notes", "allergens",
            "risk_flag", "confidence", "abstained", "cutoff_blocked", "raw_json"}
    run_virtual(run())


@pytest.mark.parametrize("role, hold, opened", [("user", False, True), ("admin", False, False), ("user", True, False)])
def test_message_that_arrives_after_12_hours_still_reaches_a_person(role, hold, opened):
    """fs-api stores it but its conversation window is empty, for example after a night without connection."""
    async def run():
        rig = Rig()
        await rig.buf.on_turn_persisted(CHAT, JID, fs_turn(1, active_mode="AGENTIC", owner_takeover=hold) | {"turns": []}, sender_role=role)
        await rig.buf.drain()
        assert [name for name, *_ in rig.log] == (["ingest"] if opened else []), "Neither the model nor the bot can judge an empty chat"
        assert [(p["degraded"], p["decision"]["action"], p["agent_reply_text"]) for p in rig.ingests] == ([(True, "DEGRADED_MANUAL", None)] if opened else [])
    run_virtual(run())


def test_lost_answers_do_not_fill_the_memory():
    async def run():
        rig = Rig(fs=[503] * 1200)
        for n in range(1200):
            with pytest.raises(httpx.HTTPStatusError):
                await rig.buf.persist_turn({"wamid": f"w{n}"})
        assert len(rig.buf._unanswered) == 1000 and "w1199" in rig.buf._unanswered
    run_virtual(run())


def test_fs_client_sends_the_internal_key_and_tolerates_unexpected_recovery_bodies():
    async def run():
        seen = []

        def handle(request):
            seen.append((request.method, request.url.path, request.headers.get("x-internal-api-key")))
            return httpx.Response(200, json=bodies.pop(0))

        bodies = [{"ok": 1}, [episode(1)], {"episodes": [episode(2)]}, {"episodes": None}, "nope"]
        client = FsApiClient("http://fs-api:4000/", " key ")
        client._client = http(handle, headers=client._http().headers)
        assert await client.post_wa_status({}) == {"ok": 1}
        assert [len(await client.fetch_pending_episodes()) for _ in range(4)] == [1, 1, 0, 0]
        assert set(seen) == {("POST", "/internal/wa/status-event", "key"), ("GET", "/internal/chat/pending-episodes", "key")}
        await client.aclose()
        await client.aclose()
    run_virtual(run())


@pytest.mark.parametrize("text, allergens", [
    ("Saya alergi berat kacang", ["kacang"]), ("aku alergi kacang, menu hari ini aman ga?", ["kacang"]), ("ada alergi udang kak", ["udang"]),
    ("teman saya alergi ikan", []), (None, None),
])
def test_allergy_in_a_passive_chat_opens_a_review_even_if_the_model_misses_it(text, allergens):
    async def run():
        rig = Rig(result=decision("QUERY_ONLY"))
        await rig.turn(1, turns=[*user("halo"), {"role": "user", "content": text}, {"role": "admin", "content": "saya alergi susu"}])
        await rig.buf.drain()
        got = rig.ingests[0]["decision"]
        assert got["action"] == ("QUERY_ONLY" if text is None else "UPDATE_DIETARY"), "fs-api drops PASSIVE + QUERY_ONLY without a draft"
        assert (got["dietary_notes"] is None) is (text is None) and got["allergens"] == (allergens or [])
    run_virtual(run())


def test_hypothetical_allergy_does_not_suppress_the_faq_or_a_later_reply():
    async def run():
        rig = Rig(result=decision("QUERY_ONLY"), reply=Outcome("Ada pilihan pengganti."))
        turns = user("Kalau alergi telur bisa diganti lauk lain ga?")
        await rig.turn(1, active_mode="AGENTIC", turns=turns)
        await rig.buf.drain()
        turns += [{"role": "bot", "content": "Ada pilihan pengganti."}, *user("Kapan konfirmasinya?")]
        await rig.turn(2, active_mode="AGENTIC", turns=turns)
        await rig.buf.drain()
        assert len(rig.ingests) == 2
        for payload in rig.ingests:
            assert payload["decision"]["action"] == "QUERY_ONLY"
            assert payload["decision"]["dietary_notes"] is None
            assert payload["agent_reply_text"] == "Ada pilihan pengganti."
    run_virtual(run())
