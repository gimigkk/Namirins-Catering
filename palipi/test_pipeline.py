"""Runnable smoke test for modular PaLiPiEngine (direct PnP + FastAPI HTTP adapter)."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from palipi import PaLiPiEngine, build_chatml_prompt
from palipi import serve_api as S
from palipi.pipeline import normalize_row


def _mock_resp(content: str, min_logprob: float = -0.02) -> MagicMock:
    r = MagicMock()
    r.status_code = 200
    r.raise_for_status = MagicMock()
    r.json.return_value = {
        "content": content,
        "completion_probabilities": [{"logprob": -0.005}, {"logprob": min_logprob}],
    }
    return r


def test_all() -> None:
    # 1. Direct PnP prompt normalization & ChatML format
    row = normalize_row("2026-11-28 07:45:00", [{"role": "customer", "text": "min besok libur siang ya"}])
    assert row["turns"][0]["role"] == "user"
    prompt = build_chatml_prompt(row)
    assert "Pelanggan: min besok libur siang ya" in prompt
    assert prompt.endswith("<|im_start|>assistant\n<think>\n\n</think>\n\n")

    # 2. Direct PnP PaLiPiEngine (zero FastAPI) — valid skip + warmup + cutoff rejection
    eng = PaLiPiEngine(llama_url="http://mock:8081", confidence_threshold=0.55)
    mock_http = AsyncMock()
    mock_http.post.return_value = _mock_resp(
        json.dumps({"a": "APPLY_SKIP", "d": [0], "s": "lunch", "k": "unspecified", "u": 0, "r": 0})
    )
    with patch.object(eng, "_client", return_value=mock_http):
        assert asyncio.run(eng.warmup()) is True
        res = asyncio.run(eng.decide("2026-11-28 07:45:00", [{"role": "customer", "text": "skip siang hari ini"}]))
        assert res["action"] == "APPLY_SKIP" and res["arguments"]["dates"] == ["2026-11-28"] and not res["cutoff_rejected"]

        res_late = asyncio.run(eng.decide("2026-11-28 09:05:00", [{"role": "customer", "text": "skip siang hari ini"}]))
        assert res_late["action"] is None and res_late["cutoff_rejected"] is True

        # Low-confidence mutating action abstains
        mock_http.post.return_value = _mock_resp(
            json.dumps({"a": "APPLY_SKIP", "d": [1], "s": "dinner", "k": "unspecified", "u": 0, "r": 0}),
            min_logprob=-1.2,
        )
        res_abs = asyncio.run(eng.decide("2026-11-28 10:00:00", [{"role": "user", "content": "kayaknya besok gausah"}]))
        assert res_abs["action"] == "NEEDS_REVIEW_CLARIFY" and res_abs["abstained"] is True and res_abs["abstained_from"] == "APPLY_SKIP"

        # Hazard NEVER abstains
        mock_http.post.return_value = _mock_resp(
            json.dumps({"a": "ESCALATE_OWNER", "d": [], "s": "unspecified", "k": "unspecified", "u": 0, "r": 1}),
            min_logprob=-1.2,
        )
        res_haz = asyncio.run(eng.decide("2026-11-28 12:00:00", [{"role": "user", "content": "makanan basi berbelatung"}]))
        assert res_haz["action"] == "ESCALATE_OWNER" and res_haz["abstained"] is False

    # 3. Thin FastAPI adapter routes + 422 validation
    os.environ["PALIPI_SKIP_WARMUP"] = "1"
    client = TestClient(S.app)
    bad = client.post("/v1/decision", json={"clock": "invalid", "turns": [{"role": "user", "content": "hi"}]})
    assert bad.status_code == 422

    mock_http.post.return_value = _mock_resp(
        json.dumps({"a": "QUERY_ONLY", "d": [], "s": "unspecified", "k": "unspecified", "u": 0, "r": 0})
    )
    with patch.object(S.engine, "_client", return_value=mock_http):
        ok = client.post("/v1/decision", json={"timestamp": "2026-11-28 11:00:00", "turns": [{"role": "customer", "text": "besok menu apa?"}]})
        assert ok.status_code == 200 and ok.json()["action"] == "QUERY_ONLY"

    print("ALL 7 MODULAR PnP + FASTAPI ASSERTIONS PASSED")


if __name__ == "__main__":
    test_all()
