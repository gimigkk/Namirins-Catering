"""Signed WAHA webhooks through the real FastAPI app. Only fs-api, WAHA and the buffer are faked."""
import asyncio
import hashlib
import json
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from ae_support import CHAT, JID, fs_turn, http, sign
from app import main as M
from app.waha import WahaClient, extract_sent_at_iso
from palipi.common import WIB

pytestmark = pytest.mark.integration
KEY = {"X-Internal-Api-Key": "test-internal-key"}


@pytest.fixture
def rig(monkeypatch):
    """Webhook sender. `persisted` and `queued` record what got past the filters."""
    class Rig:
        persisted, queued = [], []
        client = TestClient(M.app, raise_server_exceptions=False)

        def raw(self, body, signature=None):
            return self.client.post("/internal/webhooks/waha", content=body, headers={"X-Webhook-Hmac": signature or sign(body)})

        def message(self, me=None, **payload):
            payload = {"id": "wamid-1", "from": JID, "fromMe": False, "source": "app", "body": "halo", **payload}
            return self.raw(json.dumps({"event": "message.any", "me": me, "payload": payload}).encode())

    async def persist(payload):
        Rig.persisted.append(payload)
        return fs_turn(7)

    async def queue(chat_key, jid, response):
        Rig.queued.append((chat_key, jid, response["turn_id"]))
        return {"queued": True}

    Rig.persisted, Rig.queued = [], []
    monkeypatch.setattr(M.fs_client, "persist_turn", persist)
    monkeypatch.setattr(M.living_buffer, "on_turn_persisted", queue)
    monkeypatch.setattr(M.waha_client, "dry_run", True)
    return Rig()


def test_startup_serves_webhooks_while_recovery_still_waits_for_fs_api(monkeypatch):
    state = []

    async def recover():
        state.append("started")
        try:
            async with asyncio.timeout(5):  # only expires if startup waits for recovery
                await asyncio.Event().wait()
        except asyncio.CancelledError:
            state.append("cancelled")
            raise

    monkeypatch.setenv("AE_SKIP_RECOVERY", "0")
    monkeypatch.setattr(M.living_buffer, "recover_pending_episodes", recover)
    with TestClient(M.app) as client:
        assert client.get("/ai/openapi.json").status_code == 200
        assert state == ["started"]
    assert state == ["started", "cancelled"], "Shutdown must stop a recovery that is still retrying"


@pytest.mark.parametrize("signature", ["é".encode("latin-1"), "ＡＢＣ".encode(), b"\xff" * 128])
def test_non_ascii_signature_is_unauthorized_not_a_crash(rig, signature):
    assert rig.raw(b"{}", signature).status_code == 401


@pytest.mark.parametrize("path", ["/v1/decision", "/v1/predict-intent", "/internal/wa/send"])
def test_non_ascii_api_key_is_unauthorized_not_a_crash(rig, path):
    assert rig.client.post(path, headers={"X-Internal-Api-Key": "kunci-é".encode("latin-1")}, json={}).status_code == 401


@pytest.mark.parametrize("body", [b"[]", b"null", b'"text"', b"1", b"true", b"{", b"", b"\xff\xfe", b"[" * 100_000],
                         ids=["list", "null", "string", "number", "bool", "truncated", "empty", "invalid-utf8", "deep-nesting"])
def test_signed_body_that_is_not_a_json_object_is_rejected_without_retries(rig, body):
    response = rig.raw(body)
    assert response.status_code == 400, f"WAHA retries a {response.status_code} eight times"
    assert response.json() == {"detail": "Invalid JSON payload"} and not rig.persisted


NOW = datetime(2026, 11, 28, 7, 45, tzinfo=WIB)


@pytest.mark.parametrize("stamp", [
    NOW.timestamp() * 1000, -1, 0, True, 1, float("inf"), float("-inf"), float("nan"), 10**400, None, "1764290700", [],
    (NOW + timedelta(minutes=6)).timestamp(),
], ids=lambda value: str(value)[:12])
def test_absurd_timestamp_falls_back_to_arrival_time(stamp, monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW

    monkeypatch.setattr("app.waha.datetime", Clock)
    assert extract_sent_at_iso({"timestamp": stamp}) == NOW.isoformat(), "A wrong time drops the message from the 12h window or misjudges cutoffs"


@pytest.mark.parametrize("sent, stored", [("skip\x00 besok", "skip besok"), ("halo \ud83d", "halo ?"), ("nasi 🍚", "nasi 🍚")],
                         ids=["nul", "half-emoji", "emoji"])
def test_text_postgres_cannot_store_does_not_lose_the_message(rig, sent, stored):
    assert rig.message(body=sent).json()["queued"], "fs-api or httpx fails and the message is lost after 8 retries"
    assert rig.persisted[0]["body"] == stored


def test_message_with_only_nul_characters_is_empty(rig):
    assert rig.message(body="\x00\x00").json()["reason"] == "empty_body"


def test_office_document_with_a_long_mime_type_is_accepted_by_fs_api(rig):
    docx = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    assert rig.message(body="daftar menu", hasMedia=True, media={"mimetype": docx}).json()["queued"]
    assert rig.persisted[0]["media_mime"] == docx[:64], "Contract 1 stores VARCHAR(64) and fs-api answers 400 for more"
    assert rig.persisted[0]["body"] == f"[MEDIA:{docx}] daftar menu"


@pytest.mark.parametrize("me", ["628111@c.us", ["628111@c.us"], 5])
def test_unexpected_me_shape_does_not_lose_an_admin_message(rig, me):
    assert rig.message(me=me, fromMe=True).json()["queued"]
    assert rig.persisted[0]["sender_role"] == "admin"
