"""Signed WAHA webhooks through the real FastAPI app. Only fs-api, WAHA and the buffer are faked."""
import asyncio
import hashlib
import json
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from ae_support import CHAT, JID, fs_turn, http, run_virtual, sign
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

    async def queue(chat_key, jid, response, **options):
        Rig.queued.append((chat_key, jid, response["turn_id"]))
        Rig.roles.append(options["sender_role"])
        return {"queued": True}

    Rig.persisted, Rig.queued, Rig.roles = [], [], []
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


@pytest.mark.parametrize("sent, stored", [("skip\x00 besok", "skip besok"), ("halo \ud83d", "halo \ufffd"), ("nasi 🍚", "nasi 🍚")],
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


BODY = json.dumps({"event": "message.any", "payload": {"id": "w", "from": JID, "body": "besok skip kak"}}).encode()
GOOD = sign(BODY)
FLIP = {str(n): GOOD[:n] + ("0" if GOOD[n] != "0" else "1") + GOOD[n + 1:] for n in range(128)}


@pytest.mark.parametrize("signature, status", [
    (GOOD, 200), (GOOD.upper(), 200), (f"  {GOOD}\t", 200),
    ("", 401), (" ", 401), (GOOD[:-1], 401), (GOOD + "0", 401), (GOOD[:64], 401),
    (sign(BODY, "wrong-key"), 401), (sign(BODY, digest=hashlib.sha256), 401), (sign(BODY + b" "), 401),
], ids=["valid", "upper-case", "whitespace", "empty", "blank", "truncated", "extended", "half", "wrong-key", "sha256", "other-body"])
def test_only_the_exact_hmac_sha512_is_accepted(rig, signature, status):
    headers = {"X-Webhook-Hmac": signature}
    assert rig.client.post("/internal/webhooks/waha", content=BODY, headers=headers).status_code == status
    assert len(rig.persisted) == (status == 200)


def test_every_single_flipped_signature_or_body_byte_is_rejected(rig):
    accepted = [n for n, signature in FLIP.items() if rig.raw(BODY, signature).status_code != 401]
    accepted += [f"body {n}" for n in range(len(BODY))
                 if rig.raw(BODY[:n] + bytes([BODY[n] ^ 1]) + BODY[n + 1:], GOOD).status_code != 401]
    assert not accepted and not rig.persisted, f"Tampering accepted at {accepted}"


def test_missing_signature_or_unset_secret_fails_closed(rig, monkeypatch):
    assert rig.client.post("/internal/webhooks/waha", content=BODY).status_code == 401
    for secret in ("", "   "):
        monkeypatch.setenv("WHATSAPP_HOOK_HMAC_KEY", secret)
        assert rig.raw(BODY, sign(BODY, secret)).status_code == 401, "An empty secret must never validate its own signature"
    monkeypatch.delenv("WHATSAPP_HOOK_HMAC_KEY")
    assert rig.raw(BODY, sign(BODY, "")).status_code == 401
    assert not rig.persisted


def test_large_signed_message_is_accepted_whole(rig):
    text = "nasi " * 200_000
    assert rig.message(body=text).json()["queued"]
    assert rig.persisted[0]["body"] == text.strip()


@pytest.mark.parametrize("payload, reason", [
    ({"from": "120363@g.us"}, "jid_filtered"), ({"from": "120363@G.US"}, "jid_filtered"),
    ({"from": "status@broadcast"}, "jid_filtered"), ({"from": "123@broadcast"}, "jid_filtered"),
    ({"from": "123@newsletter"}, "jid_filtered"), ({"from": ""}, "jid_filtered"), ({"from": None}, "jid_filtered"),
    ({"fromMe": True, "source": "api"}, "bot_echo"), ({"fromMe": True, "source": " API "}, "bot_echo"),
    ({"body": ""}, "empty_body"), ({"body": "  \n"}, "empty_body"), ({"body": None}, "empty_body"),
    ({"id": ""}, "missing_wamid"), ({"id": None}, "missing_wamid"),
])
def test_message_that_is_not_a_customer_chat_is_ignored(rig, payload, reason):
    assert rig.message(**payload).json() == {"status": "ignored", "reason": reason}
    assert not rig.persisted and not rig.queued


def test_unrelated_events_and_non_object_payloads_are_ignored(rig):
    for body in ({"event": "message", "payload": {}}, {}, {"event": None}):
        assert rig.raw(json.dumps(body).encode()).json()["status"] == "ignored"
    assert rig.raw(b'{"event":"message.any","payload":[]}').json()["reason"] == "jid_filtered"


@pytest.mark.parametrize("payload, role, body, mime", [
    ({}, "user", "halo", None),
    ({"fromMe": True}, "admin", "halo", None),
    ({"source": "api"}, "user", "halo", None),
    ({"hasMedia": True, "body": "", "media": {"mimetype": "image/jpeg"}}, "user", "[MEDIA:image/jpeg]", "image/jpeg"),
    ({"hasMedia": True, "body": "bukti tf", "mimetype": "image/png"}, "user", "[MEDIA:image/png] bukti tf", "image/png"),
    ({"hasMedia": True, "body": "", "media": None}, "user", "[MEDIA:application/octet-stream]", "application/octet-stream"),
])
def test_message_reaches_fs_api_with_role_text_and_media(rig, payload, role, body, mime):
    stamp = int((datetime.now(WIB) - timedelta(minutes=1)).timestamp())
    assert rig.message(timestamp=stamp, **payload).json() == {"status": "ok", "chat_key": CHAT, "queued": True}
    assert rig.persisted == [{"wamid": "wamid-1", "chat_key": CHAT, "wa_chat_id": JID, "sender_role": role, "body": body,
                              "media_mime": mime, "sent_at": datetime.fromtimestamp(stamp, WIB).isoformat()}]
    assert rig.queued == [(CHAT, JID, 7)] and rig.roles == [role]


@pytest.mark.parametrize("me, frm, to, chat", [
    ({"id": "628111@c.us"}, "628111@c.us", JID, CHAT), ({"lid": "999@lid"}, "999@lid", JID, CHAT),
    ({"id": "628111@c.us"}, JID, None, CHAT), ({"id": "628111@c.us"}, JID, "628999@c.us", CHAT),
], ids=["own-phone", "own-lid", "to-is-null", "from-is-customer"])
def test_admin_reply_is_filed_under_the_customer_chat(rig, me, frm, to, chat):
    rig.message(me=me, fromMe=True, **{"from": frm, "to": to})
    assert rig.persisted[0]["chat_key"] == chat and rig.persisted[0]["sender_role"] == "admin"


@pytest.mark.parametrize("allowlist, passes", [("", True), (" , ", True), ("0812-3456-7890", True), ("628999, +62 812-3456-7890", True), ("628999", False)])
def test_dev_allowlist_keeps_a_shared_test_number_away_from_real_customers(rig, monkeypatch, allowlist, passes):
    monkeypatch.setenv("WAHA_DEV_ALLOWLIST", allowlist)
    assert (rig.message().json().get("reason") != "dev_allowlist") is passes
    assert len(rig.persisted) == passes


def fail(error):
    def handle(request):
        raise error
    return handle


@pytest.mark.parametrize("waha, resolved", [
    (lambda r: httpx.Response(200, json={"pn": "6281234567890@s.whatsapp.net"}), (CHAT, "6281234567890@s.whatsapp.net")),
    (lambda r: httpx.Response(200, json={"pn": None}), None), (lambda r: httpx.Response(200, json=None), None),
    (lambda r: httpx.Response(200, json=[]), None), (lambda r: httpx.Response(200, text="<html>"), None),
    (lambda r: httpx.Response(500), None), (lambda r: httpx.Response(404), None),
    (fail(httpx.ReadTimeout("slow")), None), (fail(httpx.ConnectError("down")), None),
], ids=["resolved", "pn-null", "null", "list", "html", "500", "404", "timeout", "down"])
def test_lid_sender_is_resolved_or_kept_so_no_message_is_lost(waha, resolved):
    async def run():
        client = WahaClient("http://waha:3000")
        client._client = http(waha)
        assert await client.resolve_chat_key("12345@lid") == (resolved or ("12345@lid", "12345@lid"))
    asyncio.run(run())


def test_unusual_sender_ids_still_get_a_chat_key():
    async def run():
        client = WahaClient(dry_run=True)
        for jid, key in (("08123@s.whatsapp.net", "628123"), ("9@lid", "9@lid"), ("62812", "62812"), ("abc@x", "abc@x")):
            assert await client.resolve_chat_key(jid) == (key, jid)
    asyncio.run(run())


def test_fs_outage_on_arrival_makes_waha_retry(rig, monkeypatch):
    async def down(payload):
        raise httpx.ConnectError("fs-api down")
    monkeypatch.setattr(M.fs_client, "persist_turn", down)
    assert rig.message().status_code >= 500, "A 2xx would tell WAHA the message is safe"
    assert not rig.queued


def test_session_status_is_forwarded_to_the_admin_badge(rig, monkeypatch):
    seen = []

    async def post(payload):
        seen.append(payload)
    monkeypatch.setattr(M.fs_client, "post_wa_status", post)
    rig.raw(b'{"event":"session.status","session":"s2","me":{"id":"628111@c.us"},"payload":{"status":"SCAN_QR_CODE","detail":"x"}}')
    rig.raw(b'{"event":"session.status","payload":{"statuses":[1]}}')
    assert seen == [{"session": "s2", "status": "SCAN_QR_CODE", "me_phone": "628111", "detail": "x"},
                    {"session": M.waha_client.session, "status": "UNKNOWN", "me_phone": None, "detail": [1]}]


@pytest.fixture
def waha(monkeypatch):
    """The real WahaClient over a scripted WAHA. Returns the requests it received."""
    def install(handler):
        seen = []

        def handle(request):
            seen.append((request.method, request.url.path, json.loads(request.content or b"null")))
            return handler(request)
        monkeypatch.setattr(M.waha_client, "dry_run", False)
        monkeypatch.setattr(M.waha_client, "_client", http(handle))
        return seen
    return install


@pytest.mark.parametrize("sent, wamid", [
    ({"id": "true_1"}, "true_1"), ({"id": {"_serialized": "true_2"}}, "true_2"), ({"_data": {"id": "true_3"}}, "true_3"),
])
def test_outbound_message_returns_the_whatsapp_id_even_if_read_receipt_fails(waha, sent, wamid):
    seen = waha(lambda r: httpx.Response(500) if r.url.path == "/api/sendSeen" else httpx.Response(201, json=sent))
    response = TestClient(M.app).post("/internal/wa/send", headers=KEY, json={"chat_id": JID, "text": "OTP 123456"})
    assert response.json() == {"wamid": wamid, "dry_run": False}
    assert [path for _, path, _ in seen] == ["/api/sendSeen", "/api/sendText"]
    assert seen[1][2] == {"session": "default", "chatId": JID, "text": "OTP 123456"}


@pytest.mark.parametrize("slow, status, took", [("sendSeen", 200, 1.0), ("sendText", 502, 4.2), ("both", 502, 4.2)])
def test_slow_whatsapp_ends_before_fs_api_gives_up_and_sends_again(slow, status, took):
    """fs-api waits 4.5 s (fs/backend/src/services/ae-client.js). A send that still runs then reaches the customer twice."""
    async def run():
        async def handle(request):
            if slow == "both" or request.url.path.endswith(slow):
                await asyncio.sleep(60)
            return httpx.Response(201, json={"id": "true_1"})
        client = WahaClient("http://waha:3000")
        client._client = http(handle)
        loop = asyncio.get_running_loop()
        started = loop.time()
        if status == 200:
            assert (await client.send_text(JID, "x"))["wamid"] == "true_1", "A slow read receipt must not cost the message"
        else:
            with pytest.raises(TimeoutError):
                await client.send_text(JID, "x")
        assert loop.time() - started == pytest.approx(took)
    run_virtual(run())


def test_retry_of_a_message_whose_answer_got_lost_is_processed(monkeypatch):
    """fs-api stored it, then the connection broke. WAHA sends it again and fs-api calls that a duplicate."""
    answers = iter([httpx.ReadTimeout("slow"), fs_turn(7, duplicate=True), fs_turn(7, duplicate=True)])
    queued = []

    async def persist(payload):
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return answer

    async def queue(chat_key, jid, response, **options):
        queued.append(response["duplicate"])
        return {}
    monkeypatch.setattr(M.fs_client, "persist_turn", persist)
    monkeypatch.setattr(M.living_buffer, "on_turn_persisted", queue)
    body = json.dumps({"event": "message.any", "payload": {"id": "w-1", "from": JID, "fromMe": False, "body": "Saya alergi telur"}})
    client = TestClient(M.app, raise_server_exceptions=False)
    codes = [client.post("/internal/webhooks/waha", content=body, headers={"X-Webhook-Hmac": sign(body.encode())}).status_code for _ in range(3)]
    assert codes == [500, 200, 200] and queued == [False, True], "Only the first retry stands for the lost answer"


def test_half_an_emoji_does_not_turn_an_allergy_into_a_question():
    from app.waha import extract_message_body
    from ds.allergens.allergen_ner import review_dietary
    for text in ("Saya alergi udang \ud83e", "\udd90 Saya alergi udang"):
        body, _ = extract_message_body({"body": text})
        body.encode("utf-8")
        assert review_dietary(body)["dietary_notes"], body


def test_outbound_message_without_an_id_gets_a_unique_one(waha):
    waha(lambda r: httpx.Response(201, json=[]))
    ids = {TestClient(M.app).post("/internal/wa/send", headers=KEY, json={"chat_id": JID, "text": "x", "send_seen": False}).json()["wamid"]
           for _ in range(3)}
    assert len(ids) == 3, "chat_messages.wamid is UNIQUE, a repeated id drops the bot turn"


@pytest.mark.parametrize("method, path, body", [
    ("POST", "/internal/wa/send", {"chat_id": JID, "text": "x"}), ("POST", "/internal/wa/pair-code", {"phone_number": "08123456789"}),
    ("GET", "/internal/wa/qr", None), ("GET", "/internal/wa/status", None), ("POST", "/internal/wa/logout", None),
])
def test_waha_outage_is_reported_as_502_so_the_outbox_retries(waha, method, path, body):
    waha(fail(httpx.ConnectError("waha down")))
    client = TestClient(M.app)
    assert client.request(method, path, headers=KEY, json=body).status_code == 502
    assert client.request(method, path, json=body).status_code == 401


def test_pairing_and_status_follow_the_waha_contract(waha):
    replies = {"/api/sessions/default/start": {}, "/api/default/auth/request-code": {"code": "ABCD-EFGH"},
               "/api/default/auth/qr": {"mimetype": "image/png", "data": "aGk="},
               "/api/sessions/default": {"status": "WORKING", "me": {"id": "628111@c.us"}},
               "/api/sessions/default/logout": {}}
    seen = waha(lambda r: httpx.Response(200, json=replies[r.url.path]))
    client = TestClient(M.app)
    assert client.post("/internal/wa/pair-code", headers=KEY, json={"phone_number": "0812 3456 789"}).json() == {"code": "ABCD-EFGH"}
    assert seen[1][2] == {"phoneNumber": "628123456789"}, "A custom deviceName or a plus sign breaks pairing"
    assert client.post("/internal/wa/pair-code", headers=KEY, json={"phone_number": "not a phone"}).status_code == 422
    assert client.get("/internal/wa/qr", headers=KEY).json() == {"mimetype": "image/png", "data": "aGk="}
    assert client.get("/internal/wa/status", headers=KEY).json() == {"status": "WORKING", "me_phone": "628111"}
    assert client.post("/internal/wa/logout", headers=KEY).json() == {"status": "STOPPED", "me_phone": None}


def test_qr_starts_stopped_session_before_retrying(waha):
    attempts = {"qr": 0}
    def handler(r):
        if r.url.path == "/api/default/auth/qr":
            attempts["qr"] += 1
            if attempts["qr"] == 1:
                return httpx.Response(422, json={"error": "Session stopped"})
            return httpx.Response(200, json={"mimetype": "image/png", "data": "cmVhZHk="})
        if r.url.path == "/api/sessions/default/start":
            return httpx.Response(201, json={})
        return httpx.Response(404)
    seen = waha(handler)
    assert TestClient(M.app).get("/internal/wa/qr", headers=KEY).json() == {"mimetype": "image/png", "data": "cmVhZHk="}
    assert [s[1] for s in seen] == ["/api/default/auth/qr", "/api/sessions/default/start", "/api/default/auth/qr"]


@pytest.mark.parametrize("llama, waha_reply, expected", [
    ("ok", lambda r: httpx.Response(200, json={"status": "WORKING"}), ("ok", True, "WORKING")),
    ("ok", lambda r: httpx.Response(200, json={"status": "STOPPED"}), ("degraded", True, "STOPPED")),
    ("degraded", lambda r: httpx.Response(200, json={}), ("degraded", False, "UNKNOWN")),
    ("ok", fail(httpx.ConnectError("x")), ("degraded", True, "UNREACHABLE:ConnectError")),
])
def test_health_names_the_broken_dependency(waha, monkeypatch, llama, waha_reply, expected):
    async def health():
        return {"status": llama, "model": "m"}
    monkeypatch.setattr(M.palipi_engine, "health", health)
    waha(waha_reply)
    got = TestClient(M.app).get("/health").json()
    assert (got["status"], got["llama_ok"], got["waha_status"]) == expected


def test_dry_run_never_contacts_whatsapp(monkeypatch):
    monkeypatch.setattr(M.waha_client, "dry_run", True)
    monkeypatch.setattr(M.waha_client, "_client", http(fail(AssertionError("dry run called WAHA"))))
    client = TestClient(M.app)
    assert client.post("/internal/wa/send", headers=KEY, json={"chat_id": JID, "text": "x"}).json()["dry_run"] is True
    assert client.get("/internal/wa/qr", headers=KEY).json() == {"mimetype": "image/png", "data": ""}
    assert client.get("/internal/wa/status", headers=KEY).json()["status"] == "WORKING"
