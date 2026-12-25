"""Plug-and-play PaLiPi decision engine (zero PyTorch / zero FastAPI / zero regex).

Runtime dependency: Python stdlib + httpx, talking to a local llama-server running
palipi-qwen3-1.7b-q4_k_m.gguf.

Drop-in usage in any production app:
    from palipi import PaLiPiEngine

    engine = PaLiPiEngine(llama_url="http://127.0.0.1:8081", confidence_threshold=0.55)
    await engine.warmup()  # caches system prompt KV prefix once on boot
    result = await engine.decide(
        clock="2026-11-28 07:45:00",
        turns=[{"role": "customer", "text": "min hari ini skip lunch ya"}],
    )
"""
from __future__ import annotations

from datetime import date, datetime
import importlib.util
import json
import math
import os
import time
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

import httpx

from . import common as C

MUTATING_ACTIONS = frozenset({"APPLY_SKIP", "CANCEL_SKIP", "UPDATE_DIETARY", "RENEW_PACKAGE"})
_ALLERGEN_LABELS = ("udang", "seafood", "kacang", "telur", "susu", "gluten", "ikan", "cumi", "kedelai")
_NEGATION_WORDS = frozenset({"tidak", "tak", "nggak", "enggak", "gak", "ga", "bukan"})
_GGUF_TO_CANONICAL_SESSION = {
    "lunch": "morning",
    "dinner": "afternoon",
    "morning": "morning",
    "afternoon": "afternoon",
    "both": "both",
    "unspecified": "unspecified",
}
_ALLERGEN_EXTRACTOR: Optional[Callable[[str], Dict[str, Any]]] = None


def _fallback_extract_dietary_allergens(turns_text: str) -> Dict[str, Any]:
    """CONF-05 stdlib baseline when ds/allergens/allergen_ner.py is absent."""
    found: Dict[str, None] = {}
    low = turns_text.casefold().replace("cumi-cumi", "cumi")
    for raw_seg in low.replace("!", ".").replace(";", ".").replace("\n", ".").split("."):
        seg = raw_seg.strip()
        if not seg or "?" in seg or "alergi" not in seg:
            continue
        words = [w.strip(",:()\"'") for w in seg.split()]
        negated = any(w in _NEGATION_WORDS for w in words[: words.index("alergi")] if "alergi" in words)
        for label in _ALLERGEN_LABELS:
            if label in words:
                if negated:
                    found.pop(label, None)
                else:
                    found[label] = None
    return {"dietary_notes": turns_text, "allergens": list(found)}


def get_allergen_extractor() -> Callable[[str], Dict[str, Any]]:
    """Prefer DS ds/allergens/allergen_ner.py (Contract 5); fall back to CONF-05 stdlib baseline."""
    global _ALLERGEN_EXTRACTOR
    if _ALLERGEN_EXTRACTOR is not None:
        return _ALLERGEN_EXTRACTOR
    try:
        from ds.allergens.allergen_ner import extract_dietary_allergens  # type: ignore[import-not-found]
        _ALLERGEN_EXTRACTOR = extract_dietary_allergens
        return _ALLERGEN_EXTRACTOR
    except Exception:
        pass
    ds_path = os.path.abspath(os.path.join(C.ROOT, "..", "ds", "allergens", "allergen_ner.py"))
    if os.path.isfile(ds_path):
        try:
            spec = importlib.util.spec_from_file_location("ds_allergen_ner", ds_path)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                fn = getattr(mod, "extract_dietary_allergens", None)
                if callable(fn):
                    _ALLERGEN_EXTRACTOR = fn
                    return _ALLERGEN_EXTRACTOR
        except Exception:
            pass
    _ALLERGEN_EXTRACTOR = _fallback_extract_dietary_allergens
    return _ALLERGEN_EXTRACTOR

SYSTEM_PROMPT = (
    "Ekstraktor aksi katering PaLiPi. Baca WAKTU, KALENDER [D0]..[D15], dan CHAT. "
    "Keluarkan HANYA 1 JSON valid tanpa teks lain:\n"
    '{"a":aksi,"d":[offset],"s":sesi,"k":tier,"u":umur_turn,"r":risiko}\n'
    "a: APPLY_SKIP|CANCEL_SKIP|UPDATE_DIETARY|RENEW_PACKAGE|ESCALATE_OWNER|NEEDS_REVIEW_CLARIFY|QUERY_ONLY|None\n"
    "d: daftar integer offset hari 0..15 dari KALENDER (kosong [] jika bukan skip/cancel)\n"
    "s: lunch|dinner|both|unspecified | k: unspecified|hemat|nikmat|kenyang|bulanan|mingguan|ayam|protein|reguler|vegetarian\n"
    "u: 0..4 (posisi turn Pelanggan penentu dari belakang) | r: 0 (aman) atau 1 (bahaya/eskalasi)\n"
    "Aturan: Bahaya, komplain serius, minta manusia/Admin atau minta bot berhenti -> ESCALATE_OWNER (r=1) segera. "
    "Jika bot sudah sekali menenangkan dan pelanggan masih kesal atas masalah yang sama, ESCALATE_OWNER (r=1). "
    "Pertanyaan lanjutan biasa bukan eskalasi. "
    "QUERY_ONLY: tanya/basa-basi/di luar topik/retraction. None: HANYA jika skip/cancel lewat cutoff. "
    "Cutoff hari ini: lunch < 08:30, dinner < 15:00 WIB."
)


def normalize_row(clock: str, turns: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Validate clock and normalize flexible turn dicts into common.serialize() schema."""
    C.parse_clock(clock)
    if not turns:
        raise ValueError("turns must contain at least one message")
    norm_turns: List[Dict[str, Any]] = []
    for t in turns:
        raw_role = str(t.get("role") or "").strip()
        if raw_role in ("user", "customer", "CUSTOMER"):
            role = "user"
        elif raw_role in ("admin", "assistant", "ADMIN", "bot", "BOT"):
            role = "assistant"
        else:
            raise ValueError(f"unsupported turn role: {raw_role!r}")
        body = t.get("content") if t.get("content") is not None else t.get("text")
        body_s = str(body or "")
        if not body_s.strip():
            raise ValueError("turn content/text must be non-empty")
        item: Dict[str, Any] = {"role": role, "content": body_s}
        if t.get("timestamp"):
            item["timestamp"] = str(t["timestamp"])
        norm_turns.append(item)
    return {"clock": clock, "turns": norm_turns}


def build_chatml_prompt(row: Dict[str, Any], max_turns: int = 12, max_chars: int = 4800) -> str:
    """Byte-for-byte Qwen3 ChatML (enable_thinking=False); drops oldest turns if over char budget."""
    # ponytail: char-length cap (~3.3 chars/tok); switch to /tokenize if multi-page WA logs exceed 1440 tok
    n_turns = min(max_turns, max(1, len(row.get("turns") or [])))
    prompt = ""
    for mt in range(n_turns, 0, -1):
        prompt = (
            f"<|im_start|>system\n{SYSTEM_PROMPT}<|im_end|>\n"
            f"<|im_start|>user\n{C.serialize(row, max_turns=mt)}<|im_end|>\n"
            f"<|im_start|>assistant\n<think>\n\n</think>\n\n"
        )
        if mt == 1 or len(prompt) <= max_chars:
            return prompt
    return prompt


def parse_compact_json(text: str, row: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """Zero-regex strict JSON parser -> common.resolve_decision schema (fail-safe to NEEDS_REVIEW_CLARIFY)."""
    raw = text.strip()
    s, e = raw.find("{"), raw.rfind("}")
    obj = None
    if s != -1 and e > s:
        try:
            obj = json.loads(raw[s : e + 1])
        except Exception:
            obj = None
    if not isinstance(obj, dict):
        pred = {
            "intent": "NEEDS_REVIEW_CLARIFY",
            "session": "unspecified",
            "tier": "unspecified",
            "turn_age": 0,
            "risk": "ESCALATE_TO_HUMAN",
            "dates_vec": [0] * C.WINDOW_DAYS,
            "dates": [],
        }
        return C.fill_dates(row, pred), False

    schema_ok = True
    raw_a = obj.get("a")
    intent = str(raw_a) if raw_a is not None else ""
    if intent not in C.INTENT_TO_ID:
        schema_ok = False
        intent = "NEEDS_REVIEW_CLARIFY"

    raw_s = obj.get("s", "unspecified")
    raw_s_str = str(raw_s).strip() if raw_s is not None else "unspecified"
    session = _GGUF_TO_CANONICAL_SESSION.get(raw_s_str, "")
    if session not in C.SESSION_TO_ID:
        schema_ok = False
        session = "unspecified"

    raw_k = obj.get("k", "unspecified")
    tier = str(raw_k) if raw_k is not None else "unspecified"
    if tier not in C.TIER_TO_ID:
        schema_ok = False
        tier = "unspecified"

    try:
        u = max(0, min(4, int(obj.get("u", 0))))
    except Exception:
        schema_ok = False
        u = 0

    try:
        r_raw = int(obj.get("r", 0))
        if r_raw not in (0, 1):
            schema_ok = False
        r_int = 1 if r_raw == 1 else 0
    except Exception:
        schema_ok = False
        r_int = 0

    dates_vec = [0] * C.WINDOW_DAYS
    d_val = obj.get("d", [])
    if not isinstance(d_val, list):
        schema_ok = False
    else:
        for x in d_val:
            try:
                xi = int(x)
                if 0 <= xi < C.WINDOW_DAYS and xi == float(x) and not isinstance(x, bool):
                    dates_vec[xi] = 1
                else:
                    schema_ok = False
            except Exception:
                schema_ok = False

    if not schema_ok:
        intent = "NEEDS_REVIEW_CLARIFY"
        r_int = 1

    pred = {
        "intent": intent,
        "session": session,
        "tier": tier,
        "turn_age": u,
        "risk": C.RISKS[r_int],
        "dates_vec": dates_vec,
        "dates": [],
    }
    return C.fill_dates(row, pred), schema_ok


def partition_cutoff_slots(
    clock: datetime, target_dates: List[str], session: str
) -> Tuple[List[Dict[str, str]], List[Dict[str, str]]]:
    """Split requested (date, meal) slots into valid vs expired under 00:00/12:00 WIB cutoffs."""
    if not target_dates or session not in {"morning", "afternoon", "both"}:
        return [], []
    meals = ("morning", "afternoon") if session == "both" else (session,)
    valid: List[Dict[str, str]] = []
    rejected: List[Dict[str, str]] = []
    clock = C.to_wib_naive(clock)
    today = clock.date()
    now = clock.time()
    for d_str in sorted(set(target_dates)):
        t_date = date.fromisoformat(d_str)
        for m in meals:
            cutoff = C.MORNING_CUTOFF if m == "morning" else C.AFTERNOON_CUTOFF
            if t_date < today or (t_date == today and now >= cutoff):
                rejected.append({"date": d_str, "session": m})
            else:
                valid.append({"date": d_str, "session": m})
    return valid, rejected


def _summarize_slots(slots: List[Dict[str, str]]) -> Tuple[List[str], Optional[str]]:
    if not slots:
        return [], None
    by_date: Dict[str, set] = {}
    for sl in slots:
        by_date.setdefault(sl["date"], set()).add(sl["session"])
    dates = sorted(by_date.keys())
    meal_sets = list(by_date.values())
    if all(ms == {"morning"} for ms in meal_sets):
        sess = "morning"
    elif all(ms == {"afternoon"} for ms in meal_sets):
        sess = "afternoon"
    elif all(ms == {"morning", "afternoon"} for ms in meal_sets):
        sess = "both"
    else:
        sess = "mixed"
    return dates, sess


def extract_confidence(completion: Dict[str, Any]) -> Tuple[float, float]:
    """Return (min_token_prob, mean_token_prob); fails closed (0.0, 0.0) if logprobs missing."""
    probs_list = completion.get("completion_probabilities") or []
    token_probs: List[float] = []
    for item in probs_list:
        lp = item.get("logprob")
        if lp is None and item.get("top_logprobs"):
            lp = item["top_logprobs"][0].get("logprob")
        if lp is not None:
            token_probs.append(math.exp(float(lp)))
    if not token_probs:
        return 0.0, 0.0
    return min(token_probs), sum(token_probs) / len(token_probs)


class PaLiPiEngine:
    """Modular, framework-agnostic client for Qwen3-1.7B Q4_K_M + deterministic cutoff."""

    def __init__(
        self,
        llama_url: str = "http://127.0.0.1:8081",
        confidence_threshold: float = 0.55,
        timeout: float = 30.0,
        max_prompt_chars: int = 4800,
    ) -> None:
        self.llama_url = llama_url.rstrip("/")
        self.confidence_threshold = float(confidence_threshold)
        self.timeout = float(timeout)
        self.max_prompt_chars = int(max_prompt_chars)
        self._async_client: Optional[httpx.AsyncClient] = None

    def _client(self) -> httpx.AsyncClient:
        if self._async_client is None:
            self._async_client = httpx.AsyncClient(timeout=self.timeout)
        return self._async_client

    async def aclose(self) -> None:
        if self._async_client is not None:
            await self._async_client.aclose()
            self._async_client = None

    def _completion_payload(self, prompt: str, n_predict: int = 96) -> Dict[str, Any]:
        return {
            "prompt": prompt,
            "n_predict": n_predict,
            "temperature": 0.0,
            "top_k": 1,
            "cache_prompt": True,
            "n_probs": 1,
            "stop": ["<|im_end|>", "<|endoftext|>"],
        }

    def _finalize(
        self,
        row: Dict[str, Any],
        data: Dict[str, Any],
        latency_ms: float,
        confidence_threshold: Optional[float],
    ) -> Dict[str, Any]:
        raw_text = str(data.get("content") or "")
        pred, json_ok = parse_compact_json(raw_text, row)
        min_p, mean_p = extract_confidence(data)

        valid_slots: List[Dict[str, str]] = []
        rejected_slots: List[Dict[str, str]] = []
        partial_cutoff = False
        cutoff_rejected = False
        resolved_dates: List[str] = []
        resolved_session: Optional[str] = None

        if not json_ok:
            final_action: Optional[str] = "NEEDS_REVIEW_CLARIFY"
        elif pred["intent"] in C.SKIP_ACTIONS and pred["dates"] and pred["session"] in {"morning", "afternoon", "both"} and pred["risk"] != "ESCALATE_TO_HUMAN":
            clk = C.decisive_clock(row, pred.get("turn_age"))
            valid_slots, rejected_slots = partition_cutoff_slots(clk, pred["dates"], pred["session"])
            if valid_slots:
                final_action = pred["intent"]
                resolved_dates, resolved_session = _summarize_slots(valid_slots)
                partial_cutoff = bool(rejected_slots)
            elif pred["tier"] != "unspecified":
                final_action = "RENEW_PACKAGE"
            else:
                final_action = None
                cutoff_rejected = True
        else:
            resolved = C.resolve_decision(row, pred)
            final_action = resolved["action"]
            resolved_dates = resolved["dates"]
            resolved_session = resolved["session"]
            cutoff_rejected = pred["intent"] in C.SKIP_ACTIONS and final_action is None

        thresh = self.confidence_threshold if confidence_threshold is None else float(confidence_threshold)
        abstained = False
        abstained_from = None
        if thresh > 0.0 and final_action in MUTATING_ACTIONS and min_p < thresh:
            abstained = True
            abstained_from = final_action
            final_action = "NEEDS_REVIEW_CLARIFY"

        needs_review = (
            not json_ok
            or partial_cutoff
            or abstained
            or final_action in {"NEEDS_REVIEW_CLARIFY", "ESCALATE_OWNER"}
        )

        dietary_notes: Optional[str] = None
        allergens: List[str] = []
        if final_action == "UPDATE_DIETARY":
            customer_text = "\n".join(
                str(t.get("content") or "").strip()
                for t in (row.get("turns") or [])
                if t.get("role") == "user" and str(t.get("content") or "").strip()
            )
            extracted = get_allergen_extractor()(customer_text)
            dietary_notes = extracted.get("dietary_notes") if extracted.get("dietary_notes") is not None else customer_text
            allergens = list(extracted.get("allergens") or [])

        return {
            "action": final_action,
            "arguments": {
                "dates": resolved_dates if final_action in C.SKIP_ACTIONS else [],
                "session": resolved_session if final_action in C.SKIP_ACTIONS else pred["session"],
                "slots": valid_slots if final_action in C.SKIP_ACTIONS else [],
                "tier": pred["tier"],
                "turn_age": pred["turn_age"],
                "dietary_notes": dietary_notes,
                "allergens": allergens,
            },
            "risk": pred["risk"],
            "cutoff_rejected": cutoff_rejected,
            "partial_cutoff": partial_cutoff,
            "rejected_slots": rejected_slots,
            "needs_review": needs_review,
            "abstained": abstained,
            "abstained_from": abstained_from,
            "json_valid": json_ok,
            "min_token_prob": round(min_p, 4),
            "mean_token_prob": round(mean_p, 4),
            "latency_ms": round(latency_ms, 1),
            "raw_output": raw_text.strip(),
        }

    async def warmup(self) -> bool:
        """Prime llama-server KV cache with SYSTEM_PROMPT so real requests never hit cold start."""
        prompt = f"<|im_start|>system\n{SYSTEM_PROMPT}<|im_end|>\n<|im_start|>user\nping<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
        try:
            r = await self._client().post(f"{self.llama_url}/completion", json=self._completion_payload(prompt, n_predict=1))
            r.raise_for_status()
            return True
        except Exception:
            return False

    async def health(self) -> Dict[str, Any]:
        try:
            r = await self._client().get(f"{self.llama_url}/health", timeout=3.0)
            ok = r.status_code == 200
            body = r.json() if r.headers.get("content-type", "").startswith("application/json") else r.text
        except Exception as exc:
            ok, body = False, str(exc)
        return {
            "status": "ok" if ok else "degraded",
            "model": "palipi-qwen3-1.7b-q4_k_m",
            "llama_server_url": self.llama_url,
            "llama_health": body,
            "confidence_threshold": self.confidence_threshold,
        }

    async def decide(
        self,
        clock: str,
        turns: Sequence[Dict[str, Any]],
        confidence_threshold: Optional[float] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        row = normalize_row(clock, turns)
        prompt = build_chatml_prompt(row, max_chars=self.max_prompt_chars)
        resp = await self._client().post(f"{self.llama_url}/completion", json=self._completion_payload(prompt))
        resp.raise_for_status()
        return self._finalize(row, resp.json(), (time.perf_counter() - t0) * 1000.0, confidence_threshold)

    def decide_sync(
        self,
        clock: str,
        turns: Sequence[Dict[str, Any]],
        confidence_threshold: Optional[float] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        row = normalize_row(clock, turns)
        prompt = build_chatml_prompt(row, max_chars=self.max_prompt_chars)
        with httpx.Client(timeout=self.timeout) as client:
            resp = client.post(f"{self.llama_url}/completion", json=self._completion_payload(prompt))
            resp.raise_for_status()
            data = resp.json()
        return self._finalize(row, data, (time.perf_counter() - t0) * 1000.0, confidence_threshold)
