"""Optional thin FastAPI HTTP adapter over PaLiPiEngine (plug-and-play)."""
from __future__ import annotations

from contextlib import asynccontextmanager
import os
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field, model_validator

from . import common as C
from .pipeline import PaLiPiEngine

engine = PaLiPiEngine(
    llama_url=os.environ.get("LLAMA_SERVER_URL", "http://127.0.0.1:8081"),
    confidence_threshold=float(os.environ.get("PALIPI_CONFIDENCE_THRESHOLD", "0.55")),
    max_prompt_chars=int(os.environ.get("PALIPI_MAX_PROMPT_CHARS", "4800")),
)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    if os.environ.get("PALIPI_SKIP_WARMUP", "0") != "1":
        await engine.warmup()
    try:
        yield
    finally:
        await engine.aclose()


app = FastAPI(title="PaLiPi Decision Engine (Qwen3-1.7B Q4_K_M)", version="2.0.0", lifespan=_lifespan)


class Turn(BaseModel):
    role: Literal["user", "customer", "CUSTOMER", "admin", "assistant", "ADMIN"]
    content: Optional[str] = None
    text: Optional[str] = None
    timestamp: Optional[str] = None

    @model_validator(mode="after")
    def _check_body(self) -> "Turn":
        body = (self.content if self.content is not None else self.text) or ""
        if not body.strip():
            raise ValueError("turn content/text must be non-empty")
        self.content = body
        return self


class DecisionRequest(BaseModel):
    clock: Optional[str] = Field(default=None, description="WIB timestamp e.g. '2026-11-28 07:45:00'")
    timestamp: Optional[str] = Field(default=None, description="Alias for clock")
    turns: List[Turn] = Field(..., min_length=1)
    confidence_threshold: Optional[float] = Field(default=None, ge=0.0, le=1.0)

    @model_validator(mode="after")
    def _validate_clock(self) -> "DecisionRequest":
        ts = self.clock or self.timestamp
        if not ts:
            raise ValueError("clock or timestamp is required")
        C.parse_clock(ts)
        self.clock = ts
        return self


@app.get("/health")
async def health() -> Dict[str, Any]:
    return await engine.health()


@app.post("/v1/decision")
async def decide(req: DecisionRequest) -> Dict[str, Any]:
    try:
        return await engine.decide(
            clock=req.clock or "",
            turns=[t.model_dump() for t in req.turns],
            confidence_threshold=req.confidence_threshold,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"llama-server error: {exc}") from exc


@app.post("/v1/predict-intent")
async def predict_intent(req: DecisionRequest) -> Dict[str, Any]:
    res = await decide(req)
    return {
        "action": res["action"],
        "risk": res["risk"],
        "confidence": res["min_token_prob"],
        "abstained": res["abstained"],
        "latency_ms": res["latency_ms"],
    }
