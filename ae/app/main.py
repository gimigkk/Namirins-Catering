"""FastAPI production entrypoint for ae-api (--workers 1, Contract 2 & 3)."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
import json
import logging
import os
import re
from typing import Any, Dict, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from palipi import serve_api as palipi_api
from palipi.serve_api import verify_internal_api_key

from .agent_bot import AgentBotClient
from .buffer import FsApiClient, LivingBuffer
from .waha import (
    WahaClient,
    extract_chat_jid,
    extract_message_body,
    extract_sent_at_iso,
    is_allowed_by_dev_allowlist,
    is_bot_echo,
    is_ignored_jid,
    normalize_phone,
    verify_waha_hmac,
)

log = logging.getLogger(__name__)


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


palipi_engine = palipi_api.engine

waha_client = WahaClient(
    base_url=os.environ.get("WAHA_API_URL", "http://waha:3000"),
    api_key=os.environ.get("WAHA_API_KEY", ""),
    session=os.environ.get("WAHA_SESSION", "default"),
    dry_run=_env_bool("WAHA_DRY_RUN", False),
)

fs_client = FsApiClient(
    base_url=os.environ.get("FS_API_URL", "http://fs-api:4000"),
    internal_api_key=os.environ.get("INTERNAL_API_KEY", ""),
)

agent_bot = AgentBotClient(
    base_url=os.environ.get("LLM_BASE_URL", ""),
    api_key=os.environ.get("LLM_API_KEY", ""),
    model=os.environ.get("LLM_MODEL", "gemini-2.5-flash"),
    timeout=float(os.environ.get("AGENT_BOT_TIMEOUT_SEC", "30.0")),
)

living_buffer = LivingBuffer(
    palipi_engine=palipi_engine,
    fs_client=fs_client,
    agent_bot=agent_bot,
    debounce_seconds=float(os.environ.get("LIVING_BUFFER_DEBOUNCE_SEC", "2.5")),
)


async def _recover() -> None:
    try:
        recovered = await living_buffer.recover_pending_episodes()
        if recovered:
            log.info("Recovered %d pending chat episodes on startup", recovered)
    except Exception:
        log.exception("Startup orphan recovery failed")


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    if os.environ.get("PALIPI_SKIP_WARMUP", "0") != "1":
        await palipi_engine.warmup()
    # Recovery may wait for fs-api after a reboot. New webhooks must not wait with it.
    recovery = asyncio.create_task(_recover()) if os.environ.get("AE_SKIP_RECOVERY", "0") != "1" else None
    try:
        yield
    finally:
        if recovery:
            recovery.cancel()
            await asyncio.gather(recovery, return_exceptions=True)
        await living_buffer.shutdown()
        await palipi_engine.aclose()
        await waha_client.aclose()
        await fs_client.aclose()
        await agent_bot.aclose()


app = FastAPI(
    title="Namirims Catering AI Gateway (PaLiPi v2 + WAHA + Agentic Reply Bot)",
    version="2.0.0",
    lifespan=_lifespan,
    docs_url="/ai/docs",
    openapi_url="/ai/openapi.json",
    servers=[
        {"url": "/ai", "description": "Public HTTPS via Caddy"},
        {"url": "/", "description": "Direct ae-api"},
    ],
)
app.include_router(palipi_api.router)


class PreviewFaq(BaseModel):
    title: str = Field(min_length=1, max_length=60)
    question: str = Field(min_length=1, max_length=200)
    answer: str = Field(min_length=1, max_length=400)
    enabled: bool


class FaqPreviewRequest(BaseModel):
    question: str = Field(min_length=1, max_length=400)
    faqs: list[PreviewFaq] = Field(max_length=10)


@app.post("/internal/faq-preview", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def preview_faq(body: FaqPreviewRequest):
    # No customer context, buffer, outbox or persistence in a preview.
    entries = [item.model_dump() for item in body.faqs if item.enabled]
    result = await agent_bot.respond([{"role": "user", "content": body.question}], context_doc={"faqs": entries})
    if result.fallback:
        raise HTTPException(status_code=503, detail="Preview unavailable")
    plan = result.plan or {}
    title = None
    if not result.takeover and plan.get("topics") == ["faq"]:
        title = entries[plan["faq_index"]]["title"]
    return {"reply": result.text, "faq_title": title, "takeover": result.takeover}


class WaSendRequest(BaseModel):
    chat_id: str = Field(..., min_length=3)
    text: str = Field(..., min_length=1)
    send_seen: bool = True


class WaPairCodeRequest(BaseModel):
    phone_number: str = Field(..., min_length=8)


@app.get("/health")
async def health() -> Dict[str, Any]:
    llama_info = await palipi_engine.health()
    llama_ok = llama_info.get("status") == "ok"
    try:
        wa_info = await waha_client.get_status()
        waha_status = str(wa_info.get("status") or "UNKNOWN")
    except Exception as exc:
        waha_status = f"UNREACHABLE:{type(exc).__name__}"
    overall = "ok" if llama_ok and waha_status == "WORKING" else "degraded"
    return {
        "status": overall,
        "llama_ok": llama_ok,
        "waha_status": waha_status,
        "model": llama_info.get("model", "palipi-qwen3-1.7b-q4_k_m"),
    }


@app.post("/internal/webhooks/waha", include_in_schema=False)
async def waha_webhook(
    request: Request,
    x_webhook_hmac: Optional[str] = Header(default=None, alias="X-Webhook-Hmac"),
) -> Dict[str, Any]:
    raw_body = await request.body()
    secret = os.environ.get("WHATSAPP_HOOK_HMAC_KEY", "").strip()
    if not verify_waha_hmac(raw_body, x_webhook_hmac, secret):
        raise HTTPException(status_code=401, detail="Invalid WAHA HMAC-SHA512 signature")

    try:
        body = json.loads(raw_body.decode("utf-8"))
        if not isinstance(body, dict):
            raise ValueError("payload must be an object")
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid JSON payload") from exc

    event = str(body.get("event") or "").strip()
    payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}

    if event == "session.status":
        me = body.get("me") if isinstance(body.get("me"), dict) else {}
        me_id = str(me.get("id") or "")
        me_phone = normalize_phone(me_id.split("@", 1)[0]) if me_id else None
        status_payload = {
            "session": str(body.get("session") or waha_client.session),
            "status": str(payload.get("status") or "UNKNOWN"),
            "me_phone": me_phone,
            "detail": payload.get("detail") or payload.get("statuses"),
        }
        await fs_client.post_wa_status(status_payload)
        return {"status": "ok", "handled": "session.status", "wa_status": status_payload["status"]}

    if event != "message.any":
        return {"status": "ignored", "reason": f"event:{event}"}

    if is_bot_echo(payload):
        return {"status": "ignored", "reason": "bot_echo"}

    wa_chat_id = extract_chat_jid(body)
    if not wa_chat_id or is_ignored_jid(wa_chat_id):
        return {"status": "ignored", "reason": "jid_filtered"}

    chat_key, resolved_jid = await waha_client.resolve_chat_key(wa_chat_id)
    allowlist = os.environ.get("WAHA_DEV_ALLOWLIST", "")
    if not is_allowed_by_dev_allowlist(chat_key, allowlist):
        return {"status": "ignored", "reason": "dev_allowlist"}

    msg_body, media_mime = extract_message_body(payload)
    if not msg_body:
        return {"status": "ignored", "reason": "empty_body"}

    sender_role = "admin" if payload.get("fromMe") else "user"
    wamid = str(payload.get("id") or "").strip()
    if not wamid:
        return {"status": "ignored", "reason": "missing_wamid"}

    # Keep even malformed commands and media captions out of chat history and AI.
    if "NAMIRIMS-LINK" in msg_body.upper():
        command = re.fullmatch(r"NAMIRIMS-LINK ([A-Za-z0-9_-]{32})", msg_body)
        if (
            not command
            or payload.get("body") != msg_body
            or payload.get("fromMe") is not False
            or body.get("session", waha_client.session) != waha_client.session
            or not isinstance(payload.get("id"), str)
            or not re.fullmatch(r"[0-9]+@(?:c\.us|s\.whatsapp\.net|lid)", wa_chat_id)
            or not re.fullmatch(r"62[0-9]{8,13}", chat_key)
            or resolved_jid not in (f"{chat_key}@c.us", f"{chat_key}@s.whatsapp.net")
        ):
            return {"status": "ignored", "reason": "invalid_google_link"}
        await fs_client.post_google_whatsapp(token=command[1], phone=chat_key, wamid=wamid)
        return {"status": "ok", "handled": "google_link"}

    turn_resp = await living_buffer.persist_turn(
        {
            "wamid": wamid,
            "chat_key": chat_key,
            "wa_chat_id": resolved_jid,
            "sender_role": sender_role,
            "body": msg_body,
            "media_mime": media_mime,
            "sent_at": extract_sent_at_iso(payload),
        }
    )
    buf_res = await living_buffer.on_turn_persisted(chat_key, resolved_jid, turn_resp, sender_role=sender_role)
    return {"status": "ok", "chat_key": chat_key, **buf_res}


@app.post("/internal/wa/send", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def wa_send(req: WaSendRequest) -> Dict[str, Any]:
    try:
        return await waha_client.send_text(req.chat_id, req.text, send_seen=req.send_seen)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WAHA send failed: {exc}") from exc


@app.post("/internal/wa/pair-code", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def wa_pair_code(req: WaPairCodeRequest) -> Dict[str, Any]:
    try:
        return await waha_client.request_pair_code(req.phone_number)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WAHA pair-code failed: {exc}") from exc


@app.get("/internal/wa/qr", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def wa_qr() -> Dict[str, Any]:
    try:
        return await waha_client.get_qr()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WAHA QR failed: {exc}") from exc


@app.get("/internal/wa/status", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def wa_status() -> Dict[str, Any]:
    try:
        return await waha_client.get_status()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WAHA status failed: {exc}") from exc


@app.post("/internal/wa/logout", dependencies=[Depends(verify_internal_api_key)], include_in_schema=False)
async def wa_logout() -> Dict[str, Any]:
    try:
        return await waha_client.logout()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"WAHA logout failed: {exc}") from exc
