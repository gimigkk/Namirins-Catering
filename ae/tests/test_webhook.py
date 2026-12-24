"""Signed WAHA webhooks through the real FastAPI app. Only fs-api, WAHA and the buffer are faked."""
import asyncio

import pytest
from fastapi.testclient import TestClient

from app import main as M

pytestmark = pytest.mark.integration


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
