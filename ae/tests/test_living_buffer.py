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
