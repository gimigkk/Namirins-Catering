"""Shared fakes: Contract 2 payloads, a virtual clock, scripted fs-api and LLM transports."""
import asyncio
import hashlib
import hmac
import json

import httpx

CHAT, JID = "6281234567890", "6281234567890@c.us"
SLOT = {"date": "2026-11-29", "session": "morning"}


class VirtualClockLoop(asyncio.SelectorEventLoop):
    """Jump straight to the next timer when idle: exact timings, no real waiting."""

    def __init__(self):
        super().__init__()
        self._now, self._clock_resolution = 1000.0, 1e-9
        poll = self._selector.select

        def select(timeout=None):
            events = poll(0)
            if not events and timeout is None:
                raise RuntimeError("Deadlock: every task waits and no timer is scheduled")
            if not events:
                self._now += timeout
            return events

        self._selector.select = select

    def time(self):
        return self._now


def run_virtual(coro):
    with asyncio.Runner(loop_factory=VirtualClockLoop) as runner:
        return runner.run(coro)


def fs_turn(turn_id=412, turns=None, **changes):
    """POST /internal/chat/turns response, key for key as fs/backend/src/routes/internal.js builds it."""
    return {
        "duplicate": False,
        "owner_takeover": False,
        "turn_id": turn_id,
        "active_mode": "PASSIVE",
        "bot_schedule": [],
        "clock_wib": "2026-11-28 07:45:00",
        "turns": turns or [{"role": "user", "content": f"pesan {turn_id}", "timestamp": "2026-11-28 07:45:00"}],
        "customer_dossier": {
            "registered": True, "customer_id": "a1b2c3d4-0000-4000-8000-000000000000",
            "full_name": "Budi Santoso", "dorm_cluster": "Asrama IPB C1", "dietary_notes": "", "allergens": [],
            "remaining_quota": 12,
            "upcoming_deliveries": [{"date": "2026-11-29", "session": "morning", "status": "SCHEDULED"},
                                    {"date": "2026-11-29", "session": "afternoon", "status": "SKIPPED"}],
        },
        "context_doc": {
            "today_menu": {"morning": "Ayam Bakar + Sayur Asem", "afternoon": "Telur Balado + Capcay"},
            "packages": [
                {
                    "code": "HARIAN_HEMAT_10",
                    "name": "Paket Hemat 10 Porsi",
                    "tier": "hemat",
                    "meals_included": 10,
                    "sessions_allowed": ["morning", "afternoon"],
                    "delivery_days": [1, 2, 3, 4, 5, 6, 7],
                    "price_idr": 150000,
                }
            ],
        },
        **changes,
    }


def decision(action="APPLY_SKIP", **changes):
    """PaLiPiEngine.decide() result."""
    slots = [SLOT] if action == "APPLY_SKIP" else []
    return {
        "action": action,
        "arguments": {"slots": slots, "session": "morning" if slots else None, "tier": "unspecified",
                      "dietary_notes": None, "allergens": []},
        "rejected_slots": [], "risk": "SAFE_AUTOMATED", "min_token_prob": 0.92, "abstained": False,
        "cutoff_rejected": False, "latency_ms": 120.0, "raw_output": '{"a":"%s"}' % action, **changes,
    }


def http(handler, **options):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler), **options)


def completion(content, **choice):
    return httpx.Response(200, json={"choices": [{"message": {"content": content}, **choice}]})


def plan(*topics, handling="routine", **fields):
    return json.dumps({"handling": handling, "topics": list(topics), **fields})


OK = '{"valid":true}'


def script_llm(client, *steps):
    """Answer each LLM call with the next step (text, response or exception). Returns the sent bodies."""
    calls, queue = [], iter(steps)

    def handle(request):
        calls.append(json.loads(request.content))
        step = next(queue, None)
        if step is None:
            raise AssertionError(f"Unexpected LLM call #{len(calls)}")
        if isinstance(step, Exception):
            raise step
        return completion(step) if isinstance(step, str) else step

    client._client = http(handle)
    return calls


def sign(body, secret="test-waha-hmac", digest=hashlib.sha512):
    return hmac.new(secret.encode(), body, digest).hexdigest()
