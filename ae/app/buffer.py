"""Crash-safe Living Buffer (2.5s trailing-edge debounce, epoch guard, orphan recovery) + fs-api client."""
from __future__ import annotations

import asyncio
import itertools
import json
import logging
from pathlib import Path
import sys
import time
from typing import Any, Awaitable, Callable, Dict, List, Optional

import httpx

# Local uvicorn starts in ae/. Docker already includes the repository root.
if str(Path(__file__).resolve().parents[2]) not in sys.path:
    sys.path.append(str(Path(__file__).resolve().parents[2]))
from ds.allergens.allergen_ner import review_dietary
from palipi.common import parse_clock
from palipi.pipeline import PaLiPiEngine

from .agent_bot import AgentBotClient, should_reply_agent

log = logging.getLogger(__name__)

# Covers a blue/green switch or container restart of fs-api, about 30 seconds in total.
FS_RETRY_DELAYS = (1.0, 2.0, 4.0, 8.0, 15.0)
_MAX_UNANSWERED = 1000


def _may_succeed_later(exc: httpx.HTTPError) -> bool:
    """fs-api ignores a second ingest of a turn, so a lost response is as safe to repeat as a refused connection."""
    if isinstance(exc, httpx.HTTPStatusError):
        return exc.response.status_code in (500, 502, 503, 504)
    return isinstance(exc, httpx.TransportError)


def _parse_raw_json(raw_output: Any) -> Dict[str, Any]:
    text = str(raw_output or "").strip()
    s, e = text.find("{"), text.rfind("}")
    if s != -1 and e > s:
        try:
            parsed = json.loads(text[s : e + 1])
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return {"raw_output": text} if text else {}


def normalize_decision_for_ingest(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Normalize PaLiPiEngine output to Contract 2 /internal/hitl/ingest decision schema."""
    args = raw.get("arguments") or {}
    action = raw.get("action")
    cutoff_blocked = bool(raw.get("cutoff_rejected", False))
    if action is None:
        action = "CUTOFF_REJECTED" if cutoff_blocked else "NEEDS_REVIEW_CLARIFY"
    session = args.get("session") or "unspecified"
    return {
        "action": str(action),
        "target_slots": list(args.get("slots") or []),
        "rejected_slots": list(raw.get("rejected_slots") or []),
        "session": str(session),
        "package_tier": str(args.get("tier") or "unspecified"),
        "dietary_notes": args.get("dietary_notes"),
        "allergens": list(args.get("allergens") or []),
        "risk_flag": str(raw.get("risk") or "SAFE_AUTOMATED"),
        "confidence": float(raw.get("min_token_prob", 0.0)),
        "abstained": bool(raw.get("abstained", False)),
        "cutoff_blocked": cutoff_blocked,
        "raw_json": _parse_raw_json(raw.get("raw_output")),
    }


def build_degraded_decision() -> Dict[str, Any]:
    """Fallback decision when llama-server is unreachable (Contract 1 & 2)."""
    return {
        "action": "DEGRADED_MANUAL",
        "target_slots": [],
        "rejected_slots": [],
        "session": "unspecified",
        "package_tier": "unspecified",
        "dietary_notes": None,
        "allergens": [],
        "risk_flag": "ESCALATE_TO_HUMAN",
        "confidence": 0.0,
        "abstained": True,
        "cutoff_blocked": False,
        "raw_json": {},
    }


class FsApiClient:
    """Internal HTTP client from ae-api to sole PostgreSQL writer fs-api (Contract 2)."""

    def __init__(
        self,
        base_url: str = "http://fs-api:4000",
        internal_api_key: str = "",
        timeout: float = 10.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.internal_api_key = internal_api_key.strip()
        self.timeout = float(timeout)
        self._client: Optional[httpx.AsyncClient] = None

    def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            headers = {"X-Internal-Api-Key": self.internal_api_key} if self.internal_api_key else {}
            self._client = httpx.AsyncClient(timeout=self.timeout, headers=headers)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def persist_turn(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        resp = await self._http().post(f"{self.base_url}/internal/chat/turns", json=payload)
        resp.raise_for_status()
        return resp.json()

    async def post_google_whatsapp(self, *, token: str, phone: str, wamid: str) -> None:
        resp = await self._http().post(
            f"{self.base_url}/internal/auth/google/whatsapp",
            json={"token": token, "phone": phone, "wamid": wamid},
        )
        resp.raise_for_status()

    async def ingest_hitl(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        resp = await self._http().post(f"{self.base_url}/internal/hitl/ingest", json=payload)
        resp.raise_for_status()
        return resp.json()

    async def fetch_pending_episodes(self) -> List[Dict[str, Any]]:
        resp = await self._http().get(f"{self.base_url}/internal/chat/pending-episodes")
        resp.raise_for_status()
        data = resp.json()
        if isinstance(data, list):
            return data
        if isinstance(data, dict) and isinstance(data.get("episodes"), list):
            return data["episodes"]
        return []

    async def post_wa_status(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        resp = await self._http().post(f"{self.base_url}/internal/wa/status-event", json=payload)
        resp.raise_for_status()
        return resp.json()


class LivingBuffer:
    """In-memory per-chat_key trailing-edge debounce with epoch watermark guard."""

    # ponytail: in-memory asyncio dict assumes uvicorn --workers 1; move to Redis/BullMQ only if multi-worker needed
    def __init__(
        self,
        palipi_engine: PaLiPiEngine,
        fs_client: FsApiClient,
        agent_bot: AgentBotClient,
        debounce_seconds: float = 2.5,
        model_name: str = "palipi-qwen3-1.7b-q4_k_m",
    ) -> None:
        self.palipi = palipi_engine
        self.fs = fs_client
        self.agent_bot = agent_bot
        self.debounce_seconds = float(debounce_seconds)
        self.model_name = model_name
        self._epochs: Dict[str, int] = {}
        self._epoch_counter = itertools.count(1)
        self._tasks: Dict[str, asyncio.Task[Any]] = {}
        self._contexts: Dict[str, Dict[str, Any]] = {}
        self._unanswered: Dict[str, None] = {}

    async def persist_turn(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """Store a message. If fs-api stored it before but its answer got lost, WAHA's retry is no duplicate for us."""
        wamid = payload["wamid"]
        try:
            turn_resp = await self.fs.persist_turn(payload)
        except httpx.HTTPError:
            self._unanswered[wamid] = None
            if len(self._unanswered) > _MAX_UNANSWERED:
                del self._unanswered[next(iter(self._unanswered))]
            raise
        if wamid in self._unanswered:
            del self._unanswered[wamid]
            return {**turn_resp, "duplicate": False}
        return turn_resp

    async def on_turn_persisted(
        self,
        chat_key: str,
        wa_chat_id: str,
        turn_resp: Dict[str, Any],
        delay_override: Optional[float] = None,
        sender_role: str = "user",
    ) -> Dict[str, Any]:
        """Queue debounced inference; short-circuit immediately on duplicate wamid."""
        if turn_resp.get("duplicate"):
            return {"queued": False, "duplicate": True}
        # persist_turn calls and startup recovery can finish out of order. The newest snapshot contains older turns.
        newest = self._contexts.get(chat_key)
        if newest and turn_resp["turn_id"] <= newest["last_turn_id"]:
            return {"queued": False, "duplicate": False}

        epoch = self._epochs[chat_key] = next(self._epoch_counter)
        self._contexts[chat_key] = {
            "deescalation_attempted": turn_resp.get("deescalation_attempted") is True,
            "owner_takeover": turn_resp.get("owner_takeover"),
            "chat_key": chat_key,
            "wa_chat_id": wa_chat_id,
            "last_turn_id": turn_resp["turn_id"],
            "sender_role": sender_role,
            "active_mode": str(turn_resp.get("active_mode") or "PASSIVE").upper(),
            "bot_schedule": turn_resp.get("bot_schedule"),
            "clock_wib": str(turn_resp.get("clock_wib") or ""),
            "turns": list(turn_resp.get("turns") or []),
            "customer_dossier": turn_resp.get("customer_dossier") or {},
            "context_doc": turn_resp.get("context_doc") or {},
        }

        prev = self._tasks.get(chat_key)
        if prev is not None and not prev.done():
            prev.cancel()

        delay = self.debounce_seconds if delay_override is None else float(delay_override)
        task = asyncio.create_task(self._flush_after_delay(chat_key, epoch, delay))
        self._tasks[chat_key] = task
        return {"queued": True, "duplicate": False, "epoch": epoch}

    async def _flush_after_delay(self, chat_key: str, epoch: int, delay: float) -> None:
        try:
            if delay > 0:
                await asyncio.sleep(delay)
            if self._epochs.get(chat_key) != epoch:
                return
            ctx = self._contexts.get(chat_key)
            if not ctx or not (ctx["turns"] or ctx["sender_role"] == "user"):
                return
            await self._process_episode(chat_key, epoch, ctx)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            log.exception("LivingBuffer flush error for chat_key=%s: %s", chat_key, exc)
        finally:
            # A newer turn owns the entry once it has replaced this epoch.
            if self._epochs.get(chat_key) == epoch:
                for state in (self._epochs, self._contexts, self._tasks):
                    state.pop(chat_key, None)

    async def _process_episode(self, chat_key: str, epoch: int, ctx: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        # FS persists inbound messages and owns the hold across restarts.
        if ctx.get("owner_takeover") is not False:
            return None
        t0 = time.perf_counter()
        degraded = False
        try:
            if not ctx["turns"]:
                # fs-api leaves messages older than 12 hours out of the window. A person still has to see this one.
                raise ValueError("the message arrived too late for the conversation window")
            raw_decision = await self.palipi.decide(clock=ctx["clock_wib"], turns=ctx["turns"])
            decision = normalize_decision_for_ingest(raw_decision)
            latency_ms = int(round(float(raw_decision.get("latency_ms", (time.perf_counter() - t0) * 1000.0))))
        except Exception as exc:
            log.error("PaLiPi inference failed for %s (falling back to DEGRADED_MANUAL): %s", chat_key, exc)
            degraded = True
            decision = build_degraded_decision()
            latency_ms = int(round((time.perf_counter() - t0) * 1000.0))

        # Epoch guard before calling 9router-go or ingesting stale work
        if self._epochs.get(chat_key) != epoch:
            return None

        mode = str(ctx.get("active_mode") or "PASSIVE").upper()
        clock_dt = parse_clock(ctx["clock_wib"]) if ctx.get("clock_wib") else None
        clarified = False
        agent_reply_text: Optional[str] = None
        if not degraded and should_reply_agent(mode, ctx["turns"], now_wib=clock_dt, bot_schedule=ctx.get("bot_schedule")):
            result = await self.agent_bot.respond(
                turns=ctx["turns"],
                attempted=ctx["deescalation_attempted"],
                customer_dossier=ctx.get("customer_dossier"),
                context_doc={**(ctx.get("context_doc") or {}), "clock_wib": ctx["clock_wib"]},
            )
            clarified = result.clarified
            agent_reply_text = result.text
            if result.takeover:
                preserved_tier = decision.get("package_tier") or "unspecified"
                decision.update(action="ESCALATE_OWNER", risk_flag="ESCALATE_TO_HUMAN",
                                target_slots=[], session="unspecified", package_tier=preserved_tier,
                                dietary_notes=None, allergens=[])
        if self._epochs.get(chat_key) != epoch:
            return None

        # Keep evidence separate from the primary decision, even on takeover.
        evidence = review_dietary("\n".join(
            str(turn.get("content") or "") for turn in ctx["turns"] if turn.get("role") == "user"
        ))
        decision.update(evidence)
        if evidence["dietary_notes"] and decision["action"] == "QUERY_ONLY":
            decision["action"] = "UPDATE_DIETARY"
            agent_reply_text = None

        ingest_payload = {
            "chat_key": chat_key,
            "wa_chat_id": ctx["wa_chat_id"],
            "last_turn_id": ctx["last_turn_id"],
            "mode": mode,
            "degraded": degraded,
            "model_name": self.model_name,
            "latency_ms": latency_ms,
            "decision": decision,
            "agent_reply_text": agent_reply_text,
            "deescalation_attempted": clarified,
        }

        async def ingest() -> Dict[str, Any]:
            try:
                return await self.fs.ingest_hitl(ingest_payload)
            except httpx.HTTPError:
                # The owner may have answered meanwhile, and that message may be stuck in the same outage.
                ingest_payload["agent_reply_text"] = None
                raise

        return await self._when_reachable(ingest, wanted=lambda: self._epochs.get(chat_key) == epoch)

    async def _when_reachable(self, call: Callable[[], Awaitable[Any]], wanted: Callable[[], bool] = lambda: True) -> Any:
        """Retry through a short fs-api outage while the result is still wanted."""
        for delay in (*FS_RETRY_DELAYS, None):
            try:
                return await call()
            except httpx.HTTPError as exc:
                if delay is None or not _may_succeed_later(exc):
                    raise
                log.warning("fs-api unreachable (%s), retrying in %gs", exc, delay)
            await asyncio.sleep(delay)
            if not wanted():
                return None

    async def recover_pending_episodes(self) -> int:
        """Startup orphan recovery via GET /internal/chat/pending-episodes (Failure-Mode #11)."""
        try:
            episodes = await self._when_reachable(self.fs.fetch_pending_episodes)
        except Exception as exc:
            log.warning("Startup orphan recovery skipped (fs-api unreachable): %s", exc)
            return 0
        count = 0
        for ep in episodes:
            chat_key = str(ep.get("chat_key") or "").strip()
            wa_chat_id = str(ep.get("wa_chat_id") or chat_key).strip()
            if not chat_key or not ep.get("turn_id"):
                continue
            res = await self.on_turn_persisted(chat_key, wa_chat_id, ep, delay_override=0.0)
            if res.get("queued"):
                count += 1
        return count

    async def drain(self) -> None:
        """Await all currently scheduled tasks (used by tests & graceful shutdown)."""
        pending = [t for t in self._tasks.values() if not t.done()]
        if pending:
            await asyncio.gather(*pending, return_exceptions=True)

    async def shutdown(self) -> None:
        for task in self._tasks.values():
            if not task.done():
                task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks.values(), return_exceptions=True)
        self._tasks.clear()
