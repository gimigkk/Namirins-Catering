import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "ae"), str(ROOT)]

# app.main reads these at import time, before any fixture runs.
TEST_ENV = {
    "PALIPI_SKIP_WARMUP": "1",
    "AE_SKIP_RECOVERY": "1",
    "INTERNAL_API_KEY": "test-internal-key",
    "WHATSAPP_HOOK_HMAC_KEY": "test-waha-hmac",
    "WAHA_DEV_ALLOWLIST": "",
}
os.environ.update(TEST_ENV)

LEVELS = {"unit", "integration", "eval"}


def pytest_collection_modifyitems(items):
    for item in items:
        if not LEVELS & {mark.name for mark in item.iter_markers()}:
            item.add_marker(pytest.mark.unit)


@pytest.fixture(autouse=True)
def _isolated_env(monkeypatch):
    for name, value in TEST_ENV.items():
        monkeypatch.setenv(name, value)
