"""WAHA GOWS webhook parsing, HMAC-SHA512 verification, @lid resolution, and outbound client."""
from __future__ import annotations

import asyncio
from datetime import datetime
import hashlib
import hmac
import logging
import re
from typing import Any, Dict, Optional, Tuple
from urllib.parse import quote
from uuid import uuid4

import httpx

from palipi.common import WIB

log = logging.getLogger(__name__)

_IGNORED_JID_SUFFIXES = ("@g.us", "@broadcast", "@newsletter")
_MIN_SENT_AT = 1_577_836_800  # 2020-01-01 UTC
_MAX_CLOCK_SKEW_SEC = 300
_MEDIA_MIME_MAX = 64  # Contract 1 chat_messages.media_mime
# fs-api stops waiting for a send after 4.5 s (services/ae-client.js) and then sends it again.
_SEND_BUDGET_SEC = 4.2
_SEEN_BUDGET_SEC = 1.0


def verify_waha_hmac(raw_body: bytes, header_sig: Optional[str], secret: str) -> bool:
    """Fail-closed HMAC-SHA512 verification for WAHA webhooks."""
    if not secret or not header_sig:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha512).hexdigest()
    # Bytes, because compare_digest raises on non-ASCII text.
    return hmac.compare_digest(header_sig.strip().lower().encode("utf-8"), expected.encode("ascii"))


def normalize_phone(raw: str) -> str:
    """Strip non-digits and normalize Indonesian leading 0 -> 62."""
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    if digits.startswith("0"):
        digits = "62" + digits[1:]
    return digits


def is_ignored_jid(jid: str) -> bool:
    low = str(jid or "").strip().lower()
    return not low or low == "status@broadcast" or low.endswith(_IGNORED_JID_SUFFIXES)


def is_bot_echo(payload: Dict[str, Any]) -> bool:
    """Drop outbound API echoes (fromMe && source == 'api') to prevent infinite loops."""
    return bool(payload.get("fromMe")) and str(payload.get("source") or "").strip().lower() == "api"


def extract_chat_jid(event_body: Dict[str, Any]) -> Optional[str]:
    """Handle WAHA GOWS payload.to=null & @lid on fromMe=true (Failure-Mode #1)."""
    payload = event_body.get("payload") or {}
    raw_jid = str(payload.get("from") or "").strip()
    if payload.get("fromMe"):
        me = event_body.get("me") if isinstance(event_body.get("me"), dict) else {}
        me_ids = {str(me.get("id") or "").strip(), str(me.get("lid") or "").strip()} - {""}
        to_jid = str(payload.get("to") or "").strip()
        if raw_jid in me_ids and to_jid:
            raw_jid = to_jid
    return raw_jid or None


def _storable(text: Any) -> str:
    """PostgreSQL rejects NUL and UTF-8 has no lone surrogates. Either one would lose the whole message."""
    # Not "?": that would turn "saya alergi udang" with a broken emoji into a question.
    return re.sub("[\ud800-\udfff]", "\ufffd", str(text or "").replace("\x00", "")).strip()


def extract_message_body(payload: Dict[str, Any]) -> Tuple[str, Optional[str]]:
    """Extract text body and optional media caption tag [MEDIA:<mime>]."""
    text = _storable(payload.get("body"))
    media = payload.get("media") if isinstance(payload.get("media"), dict) else None
    has_media = bool(payload.get("hasMedia")) or bool(media)
    mime = _storable((media or {}).get("mimetype") or payload.get("mimetype")) or None
    if has_media:
        mime = mime or "application/octet-stream"
        tag = f"[MEDIA:{mime}]"
        return (f"{tag} {text}" if text else tag), mime[:_MEDIA_MIME_MAX]
    return text, None


def extract_sent_at_iso(payload: Dict[str, Any]) -> str:
    """Convert WAHA Unix epoch seconds to Asia/Jakarta ISO-8601. Implausible values become the arrival time."""
    ts, now = payload.get("timestamp"), datetime.now(tz=WIB)
    if isinstance(ts, (int, float)) and _MIN_SENT_AT <= ts <= now.timestamp() + _MAX_CLOCK_SKEW_SEC:
        return datetime.fromtimestamp(float(ts), tz=WIB).isoformat()
    return now.isoformat()


def is_allowed_by_dev_allowlist(chat_key: str, allowlist_raw: str) -> bool:
    """When WAHA_DEV_ALLOWLIST is non-empty, only allow listed canonical phone numbers."""
    raw = str(allowlist_raw or "").strip()
    if not raw:
        return True
    allowed = {normalize_phone(item) for item in raw.split(",") if normalize_phone(item)}
    if not allowed:
        return True
    return normalize_phone(chat_key) in allowed


def _extract_wamid(data: Any) -> str:
    if isinstance(data, dict):
        raw_id = data.get("id") or (data.get("_data") or {}).get("id")
        if isinstance(raw_id, dict) and raw_id.get("_serialized"):
            return str(raw_id["_serialized"])
        if raw_id:
            return str(raw_id)
    return f"sent_{uuid4().hex[:12]}"


class WahaClient:
    """Thin async client for WAHA GOWS HTTP API (Contract 3)."""

    def __init__(
        self,
        base_url: str = "http://waha:3000",
        api_key: str = "",
        session: str = "default",
        dry_run: bool = False,
        timeout: float = 10.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key.strip()
        self.session = session
        self.dry_run = dry_run
        self.timeout = timeout
        self._client: Optional[httpx.AsyncClient] = None

    def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            headers = {"X-Api-Key": self.api_key} if self.api_key else {}
            self._client = httpx.AsyncClient(timeout=self.timeout, headers=headers)
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    async def resolve_chat_key(self, wa_chat_id: str) -> Tuple[str, str]:
        """Resolve @c.us or @lid into canonical (chat_key, wa_chat_id) with safe @lid fallback."""
        jid = str(wa_chat_id or "").strip()
        if jid.endswith("@c.us") or jid.endswith("@s.whatsapp.net"):
            return normalize_phone(jid.split("@", 1)[0]), jid
        if jid.endswith("@lid"):
            if self.dry_run:
                return jid, jid
            encoded = quote(jid, safe="")
            try:
                resp = await self._http().get(f"{self.base_url}/api/{self.session}/lids/{encoded}")
                if resp.status_code == 200:
                    pn = (resp.json() or {}).get("pn")
                    if isinstance(pn, str) and pn.strip():
                        phone = normalize_phone(pn.split("@", 1)[0])
                        if phone:
                            return phone, pn.strip()
            except Exception as exc:
                log.warning("WAHA @lid lookup failed for %s: %s", jid, exc)
            return jid, jid
        phone = normalize_phone(jid.split("@", 1)[0])
        return (phone or jid), jid

    async def send_text(self, chat_id: str, text: str, send_seen: bool = True) -> Dict[str, Any]:
        if self.dry_run:
            wamid = f"dry_{uuid4().hex[:16]}"
            log.info("[WAHA_DRY_RUN] send_text to=%s len=%d wamid=%s", chat_id, len(text), wamid)
            return {"wamid": wamid, "dry_run": True}
        async with asyncio.timeout(_SEND_BUDGET_SEC):
            if send_seen:
                try:
                    async with asyncio.timeout(_SEEN_BUDGET_SEC):
                        await self._http().post(
                            f"{self.base_url}/api/sendSeen",
                            json={"session": self.session, "chatId": chat_id},
                        )
                except Exception:
                    pass
            resp = await self._http().post(
                f"{self.base_url}/api/sendText",
                json={"session": self.session, "chatId": chat_id, "text": text},
            )
        resp.raise_for_status()
        return {"wamid": _extract_wamid(resp.json()), "dry_run": False}

    async def _ensure_started(self) -> None:
        try:
            await self._http().post(f"{self.base_url}/api/sessions/{self.session}/start")
        except Exception as exc:
            log.debug("WAHA session start attempt ignored for %s: %s", self.session, exc)

    async def request_pair_code(self, phone_number: str) -> Dict[str, Any]:
        digits = normalize_phone(phone_number)
        if not digits:
            raise ValueError("phone_number must contain digits")
        if self.dry_run:
            return {"code": "DRY0-CODE"}
        # Never set custom config.client.deviceName (breaks WAHA GOWS pairing code auth)
        await self._ensure_started()
        resp = await self._http().post(
            f"{self.base_url}/api/{self.session}/auth/request-code",
            json={"phoneNumber": digits},
        )
        resp.raise_for_status()
        data = resp.json() or {}
        return {"code": str(data.get("code") or "")}

    async def get_qr(self) -> Dict[str, Any]:
        if self.dry_run:
            return {"mimetype": "image/png", "data": ""}
        url = f"{self.base_url}/api/{self.session}/auth/qr"
        resp = await self._http().get(url, headers={"Accept": "application/json"})
        if resp.status_code in (404, 422):
            # Session may be STOPPED/unstarted; boot it and retry once before reporting empty QR.
            await self._ensure_started()
            resp = await self._http().get(url, headers={"Accept": "application/json"})
            if resp.status_code in (404, 422):
                return {"mimetype": "image/png", "data": ""}
        resp.raise_for_status()
        data = resp.json() or {}
        return {
            "mimetype": str(data.get("mimetype") or "image/png"),
            "data": str(data.get("data") or ""),
        }

    async def logout(self) -> Dict[str, Any]:
        if self.dry_run:
            return {"status": "STOPPED", "me_phone": None}
        resp = await self._http().post(f"{self.base_url}/api/sessions/{self.session}/logout")
        if resp.status_code not in (404, 422):
            resp.raise_for_status()
        return {"status": "STOPPED", "me_phone": None}

    async def get_status(self) -> Dict[str, Any]:
        if self.dry_run:
            return {"status": "WORKING", "me_phone": "628000000000", "dry_run": True}
        resp = await self._http().get(f"{self.base_url}/api/sessions/{self.session}")
        resp.raise_for_status()
        data = resp.json() or {}
        me = data.get("me") if isinstance(data.get("me"), dict) else {}
        me_id = str(me.get("id") or "")
        me_phone = normalize_phone(me_id.split("@", 1)[0]) if me_id else None
        return {"status": str(data.get("status") or "UNKNOWN"), "me_phone": me_phone}
