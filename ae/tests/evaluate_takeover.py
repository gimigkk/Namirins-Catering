"""Live reply policy through LivingBuffer. Synthetic FS only, no WhatsApp sends."""
import asyncio
import os
import time
import tempfile
from pathlib import Path
from datetime import datetime, timedelta
import hashlib
import hmac
import json
import secrets
import httpx


from evaluate_agent_replies import SCENARIOS, hard_checks, metrics, write_reports
from app.buffer import LivingBuffer
from palipi.common import WIB
from app.agent_bot import AGENT_SYSTEM_PROMPT, ROUTING_PROMPT


class MockFS:
    def __init__(self):
        self.held = set()
        self.calmed = set()
        self.watermarks = {}
        self.alerts = []
        self.outbox = []

    async def ingest_hitl(self, payload):
        key, turn = payload["chat_key"], payload["last_turn_id"]
        if key in self.held or turn <= self.watermarks.get(key, 0):
            return {"ignored_stale": True}
        self.watermarks[key] = turn
        if payload["decision"]["action"] == "ESCALATE_OWNER":
            self.held.add(key)
            self.alerts.append(key)
        if payload["agent_reply_text"]:
            self.outbox.append(payload["agent_reply_text"])
            if payload["deescalation_attempted"]:
                self.calmed.add(key)
        return {"ignored_stale": False}

    def resume(self, key, observed, latest, *, owner):
        if not owner or observed != latest or key not in self.held:
            return False
        self.watermarks[key] = latest
        self.calmed.discard(key)
        self.held.remove(key)
        return True


class Episode(MockFS):
    def __init__(self, item):
        super().__init__()
        self.item = item
        self.turns = []
        self.ingests = []
        self.clock = datetime.fromisoformat(item["context"]["clock_wib"]).replace(tzinfo=WIB)
        self.index = 0

    async def handle(self, request):
        path = request.url.path
        if path == "/internal/chat/pending-episodes":
            return httpx.Response(200, json=[])
        data = json.loads(request.content)
        key = data["chat_key"]
        if path == "/internal/chat/turns":
            self.turns.append({"role": data["sender_role"], "content": data["body"], "timestamp": data["sent_at"]})
            active = [t for t in self.turns if self.clock - datetime.fromisoformat(t["timestamp"]) <= timedelta(hours=12)]
            return httpx.Response(200, json={
                "turn_id": self.index, "duplicate": False, "active_mode": "AGENTIC",
                "owner_takeover": key in self.held, "deescalation_attempted": key in self.calmed,
                "clock_wib": self.clock.isoformat(), "turns": active[-12:],
                "customer_dossier": self.item["dossier"],
                "context_doc": {k:v for k,v in self.item["context"].items() if k != "clock_wib"}})
        assert path == "/internal/hitl/ingest"
        self.ingests.append(data)
        result = await self.ingest_hitl(data)
        if not result["ignored_stale"] and data["agent_reply_text"]:
            self.turns.append({"role":"bot", "content":data["agent_reply_text"], "timestamp":self.clock.isoformat()})
        return httpx.Response(200, json=result)


async def run_case(app, web, item, number, audit, secret):
    fs = Episode(item)
    await app.fs_client.aclose()
    app.fs_client._client = httpx.AsyncClient(transport=httpx.MockTransport(fs.handle))
    transcript, replies, failures = [], [], []
    for i, text in enumerate(item["user_messages"]):
        fs.index = i + 1
        fs.clock += timedelta(hours=item.get("gaps_hours", {}).get(str(i), 0), seconds=5 if i else 0)
        transcript.append({"role":"user","content":text})
        body = json.dumps({"event":"message.any", "payload":{
            "id":f"eval-{number}-{i}", "from":f"6280000000{number:02d}@c.us", "fromMe":False,
            "body":text, "timestamp":int(fs.clock.timestamp())}}).encode()
        before = len(fs.ingests), len(fs.outbox), len(audit["palipi"]), len(audit["agent"])
        held = bool(fs.held)
        start = time.monotonic()
        response = await web.post("/internal/webhooks/waha", content=body, headers={
            "X-Webhook-Hmac":hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()})
        response.raise_for_status()
        assert response.json().get("queued"), response.json()
        await app.living_buffer.drain()
        if held:
            assert before == (len(fs.ingests), len(fs.outbox), len(audit["palipi"]), len(audit["agent"]))
            transcript.append({"role":"system","content":"Owner takeover · bot silent"})
            continue
        elapsed = round((time.monotonic()-start)*1000)
        assert len(fs.ingests) == before[0]+1, "Missing FS ingest"
        ingest = fs.ingests[-1]
        reply = fs.outbox[-1] if len(fs.outbox)>before[1] else ""
        errors = hard_checks(reply, item, i) if reply else []
        agent = audit["agent"][before[3]:]
        raw = audit["palipi"][before[2]:]
        fallback = ingest["degraded"] or not agent or agent[0].fallback
        if fallback or not raw:
            errors.append("missing inference or fallback")
        if bool(reply) != (i < item["takeover_at"] or item["safety_reply"]):
            errors.append("unexpected reply or silence")
        if bool(fs.held) != (i >= item["takeover_at"]):
            errors.append("unexpected takeover state")
        failures.extend(f"turn {i+1}: {e}" for e in errors)
        replies.append({"latency_ms":elapsed, "fallback":fallback, "failures":errors,
                        "clock_wib":fs.clock.isoformat(), "palipi":raw[0] if raw else None,
                        "routing":agent[0].plan if agent else None,
                        "decision":ingest["decision"], "owner_takeover":bool(fs.held)})
        if reply:
            transcript.append({"role":"bot","content":reply})
        print(item["id"], i+1, raw[0]["action"] if raw else "DEGRADED", ingest["decision"]["action"], errors, flush=True)
    return {"id":item["id"],"rubric":item["rubric"], "turns":transcript,"replies":replies,
            "alerts":len(fs.alerts), "hard_failures":failures,"review":"hard_fail" if failures else "unreviewed",
            "latency_ms":sum(r["latency_ms"] for r in replies),"fallback":any(r["fallback"] for r in replies)}


async def main():
    secret = secrets.token_hex(32)
    os.environ["WHATSAPP_HOOK_HMAC_KEY"] = secret
    from app import main as app
    assert app.agent_bot.model == "cbai/deepseek-v4.1-flash" and app.agent_bot.api_key
    output = Path(tempfile.mkdtemp(prefix="namirims-pipeline-")) / "agent_pipeline.json"
    print(f"Reports: {output.parent}", flush=True)
    audit = {"palipi":[], "agent":[]}
    # Observe actual return values without supplying decisions to either model.
    def record(fn, key):
        async def call(**kwargs):
            result = await fn(**kwargs)
            audit[key].append(result)
            return result
        return call
    app.palipi_engine.decide = record(app.palipi_engine.decide, "palipi")
    app.agent_bot.respond = record(app.agent_bot.respond, "agent")
    app.fs_client._client = httpx.AsyncClient(transport=httpx.MockTransport(Episode(SCENARIOS[0]).handle))
    report = {"model":app.agent_bot.model, "system_prompt":AGENT_SYSTEM_PROMPT,"routing_prompt":ROUTING_PROMPT,
              "notes":"Signed FastAPI requests, real PaLiPi GGUF and DeepSeek. Only FS is simulated. Latency includes debounce.",
              "cases":[]}
    async with app.app.router.lifespan_context(app.app), httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app.app),base_url="http://ae.test") as web:
        for n,item in enumerate(SCENARIOS):
            if item["id"] in {"mixed_intents","angry_repeat","stale_parent","cutoff_boundary",
                              "zero_quota","unavailable_lookup","safety_breathing"}:
                report["cases"].append(await run_case(app,web,item,n,audit,secret))
                report["metrics"] = metrics(report["cases"])
                write_reports(report, output)


if __name__ == "__main__":
    asyncio.run(main())
