"""PaLiPi output to HITL decision: parsing, confidence gate, WIB cutoffs, Contract 2 normalisation."""
import asyncio
import json
import math

import httpx
import pytest
from fastapi.testclient import TestClient

from ae_support import http
from app.buffer import build_degraded_decision, normalize_decision_for_ingest
from palipi import PaLiPiEngine, serve_api
from palipi.pipeline import build_chatml_prompt, normalize_row

TODAY, TOMORROW = "2026-11-28", "2026-11-29"


def model_json(**changes):
    return json.dumps({"a": "APPLY_SKIP", "d": [1], "s": "lunch", "k": "unspecified", "u": 0, "r": 0, **changes})


def decide(content=None, clock=f"{TODAY} 07:45:00", turns=None, probs=(0.99,), threshold=None, **fields):
    completion = {"content": model_json(**fields) if content is None else content}
    if probs is not None:
        completion["completion_probabilities"] = [{"logprob": math.log(p)} for p in probs]
    engine = PaLiPiEngine("http://llama:8080")
    engine._async_client = http(lambda request: httpx.Response(200, json=completion))
    return asyncio.run(engine.decide(clock, turns or [{"role": "user", "content": "skip kak"}], threshold))


@pytest.mark.parametrize("content", [
    "", "maaf saya tidak tahu", "{", '{"a":"APPLY_SKIP","d":[1]', "[]", "null", '"APPLY_SKIP"', model_json() + model_json(),
    model_json(a=None), model_json(a=["APPLY_SKIP"]), model_json(a="apply_skip"), model_json(s="pagi"), model_json(s=["lunch"]),
    model_json(k="premium"), model_json(d="1"), model_json(d=None), model_json(d={"0": 1}), model_json(d=["x"]), model_json(d=[None]),
    model_json(d=[16]), model_json(d=[-1]), model_json(d=[1, 99]), model_json(d=[True]), model_json(d=[1.5]), model_json(d=[[1]]),
    model_json(u="satu"), model_json(u=None), model_json(r=2), model_json(r="x"), model_json(r=None),
], ids=lambda value: value[:60] or "empty")
def test_unusable_model_output_goes_to_human_review_and_never_skips_a_meal(content):
    got = decide(content)
    assert (got["action"], got["json_valid"], got["risk"], got["needs_review"]) == ("NEEDS_REVIEW_CLARIFY", False, "ESCALATE_TO_HUMAN", True)
    assert got["arguments"]["slots"] == []


@pytest.mark.parametrize("content", [
    model_json(), f"```json\n{model_json()}\n```", f"Baik, ini hasilnya: {model_json()} semoga membantu", model_json(u=9), model_json(u=-3),
], ids=["plain", "fenced", "extra-text", "turn-age-high", "turn-age-low"])
def test_valid_json_is_used_despite_text_around_it(content):
    got = decide(content)
    assert got["action"] == "APPLY_SKIP" and got["arguments"]["slots"] == [{"date": TOMORROW, "session": "morning"}]


@pytest.mark.parametrize("handler, status", [
    (lambda r: httpx.Response(503), 503), (lambda r: httpx.Response(200, text="<html>"), 503), (lambda r: httpx.Response(200, json={}), 200),
], ids=["model-down", "not-json", "empty-completion"])
def test_public_decision_api_reports_model_failures(monkeypatch, handler, status):
    monkeypatch.setattr(serve_api.engine, "_async_client", http(handler))
    body = {"clock": f"{TODAY} 07:45:00", "turns": [{"role": "user", "content": "x"}]}
    response = TestClient(serve_api.app).post("/v1/decision", json=body, headers={"X-Internal-Api-Key": "test-internal-key"})
    assert response.status_code == status, response.text
    if status == 200:
        assert response.json()["action"] == "NEEDS_REVIEW_CLARIFY"
