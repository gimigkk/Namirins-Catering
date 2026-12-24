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
    outage(REFUSED), outage(httpx.ConnectTimeout("no route")), outage(500), outage(502), outage(503), outage(REFUSED, 502, REFUSED, 503),
], ids=["refused", "connect-timeout", "500", "502", "503", "mixed"])
def test_draft_survives_a_short_fs_outage_during_a_deploy(fs):
    async def run():
        rig = Rig(fs=fs)
        await rig.turn(1)
        await rig.buf.drain()
        assert rig.turn_ids() == [1], f"The episode was lost after a transient failure: {rig.log}"
        assert len(rig.times("palipi")) == 1, "Only the ingest is retried, never the inference"
    run_virtual(run())


@pytest.mark.parametrize("failure", [
    httpx.ReadTimeout("slow"), httpx.ReadError("reset"), httpx.RemoteProtocolError("closed"), httpx.WriteError("reset"), 504, 400, 401, 422,
], ids=lambda f: type(f).__name__ if isinstance(f, Exception) else str(f))
def test_ingest_that_may_have_been_applied_or_is_rejected_is_not_replayed(failure):
    async def run():
        rig = Rig(fs=[failure])
        await rig.turn(1)
        await rig.buf.drain()
        assert len(rig.times("ingest")) == 1, "A replay can enqueue the same WhatsApp reply twice"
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
        rig = Rig(fs=[REFUSED, 502], episodes=[episode(5)])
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
