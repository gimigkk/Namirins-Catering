"""Zero-regex schema, deduplicated data loading, calendar serialization, and deterministic cutoff/subsumption."""
from __future__ import annotations

import json
import os
from collections import Counter, defaultdict
from datetime import date, datetime, time as dt_time, timedelta
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

WIB = ZoneInfo("Asia/Jakarta")

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CLEAN_TRAIN_PATH = os.path.join(ROOT, "datasets", "clean_train.jsonl")
CLEAN_VAL_PATH = os.path.join(ROOT, "datasets", "clean_val.jsonl")
TRAIN_PATHS = [CLEAN_TRAIN_PATH, CLEAN_VAL_PATH]
SEALED_PATHS = {
    "baseline_400": os.path.join(ROOT, "datasets", "sealed", "sealed_eval_400.jsonl"),
    "multipolicy_100": os.path.join(ROOT, "datasets", "sealed", "multipolicy_sealed_100.jsonl"),
    "adversarial_100": os.path.join(ROOT, "datasets", "sealed", "adversarial_sealed_100.jsonl"),
}

WINDOW_DAYS = 16
DAY_TOKENS = [f"[D{i}]" for i in range(WINDOW_DAYS)]

INTENTS = [
    "APPLY_SKIP",
    "CANCEL_SKIP",
    "UPDATE_DIETARY",
    "RENEW_PACKAGE",
    "ESCALATE_OWNER",
    "NEEDS_REVIEW_CLARIFY",
    "QUERY_ONLY",
    "None",
]
SESSIONS = ["unspecified", "morning", "afternoon", "both"]
RISKS = ["SAFE_AUTOMATED", "ESCALATE_TO_HUMAN"]
TIERS = [
    "unspecified", "hemat", "nikmat", "kenyang", "bulanan",
    "mingguan", "ayam", "protein", "reguler", "vegetarian",
]
TURN_AGES = [0, 1, 2, 3, 4]
SKIP_ACTIONS = {"APPLY_SKIP", "CANCEL_SKIP"}
MUTATING_ACTIONS = {"APPLY_SKIP", "CANCEL_SKIP", "RENEW_PACKAGE", "UPDATE_DIETARY"}

INDO_DAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
INDO_MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"]
MORNING_CUTOFF = dt_time(21, 0, 0)
AFTERNOON_CUTOFF = dt_time(12, 0, 0)

INTENT_TO_ID = {v: i for i, v in enumerate(INTENTS)}
SESSION_TO_ID = {v: i for i, v in enumerate(SESSIONS)}
RISK_TO_ID = {v: i for i, v in enumerate(RISKS)}
TIER_TO_ID = {v: i for i, v in enumerate(TIERS)}
AGE_TO_ID = {v: i for i, v in enumerate(TURN_AGES)}


def load_jsonl(path: str) -> List[Dict[str, Any]]:
    with open(path, "r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def to_wib_naive(dt: datetime) -> datetime:
    """Convert tz-aware timestamps to Asia/Jakarta wall-clock naive datetime."""
    return dt.astimezone(WIB).replace(tzinfo=None) if dt.tzinfo is not None else dt


def parse_clock(value: str) -> datetime:
    text = str(value or "").strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            pass
    if text.endswith(("Z", "z")):
        text = text[:-1] + "+00:00"
    return to_wib_naive(datetime.fromisoformat(text))


_CONTROL_TOKENS = ("<|im_start|>", "<|im_end|>", "<|endoftext|>", "<|im_sep|>", "<think>", "</think>")


def sanitize(text: Any) -> str:
    s = str(text or "").replace("\r", " ").replace("\n", " ")
    for tok in _CONTROL_TOKENS:
        s = s.replace(tok, " ")
    return " ".join(s.split())


def user_turns(row: Dict[str, Any]) -> List[Tuple[int, Dict[str, Any]]]:
    return [
        (i, t) for i, t in enumerate(row.get("turns") or [])
        if isinstance(t, dict) and t.get("role") in ("user", "CUSTOMER")
    ]


def decisive_age(row: Dict[str, Any]) -> int:
    ut = user_turns(row)
    if not ut:
        return 0
    idx = row.get("deciding_turn_index")
    if isinstance(idx, int):
        for rev_pos, (orig_i, _) in enumerate(reversed(ut)):
            if orig_i == idx:
                return min(rev_pos, 4)
    return 0


def decisive_clock(row: Dict[str, Any], pred_age: Optional[int] = None) -> datetime:
    ut = user_turns(row)
    if ut:
        age = 0 if pred_age is None else max(0, min(int(pred_age), len(ut) - 1))
        ts = ut[len(ut) - 1 - age][1].get("timestamp")
        if ts:
            return parse_clock(str(ts))
    return parse_clock(row["clock"])


def parse_tier(sku: Optional[str]) -> str:
    if not sku:
        return "unspecified"
    parts = str(sku).upper().split("_")
    if len(parts) >= 2 and parts[1].lower() in TIER_TO_ID:
        return parts[1].lower()
    return "unspecified"


def cutoff_ok(
    clock: datetime,
    target_dates: List[str],
    session: str,
    skip_cutoffs: Optional[Dict[str, Any]] = None,
) -> Tuple[bool, Optional[str]]:
    """Deterministic kitchen cutoff rule (default 21:00 H-1 morning, 12:00 Hari H afternoon WIB)."""
    if not target_dates or session not in {"morning", "afternoon", "both"}:
        return False, None
    clock = to_wib_naive(clock)
    uniq = sorted(set(target_dates))

    def _deadline(t_date: date, meal: str) -> datetime:
        if isinstance(skip_cutoffs, dict):
            key_t = "morning_time" if meal == "morning" else "afternoon_time"
            key_o = "morning_day_offset" if meal == "morning" else "afternoon_day_offset"
            raw_t = skip_cutoffs.get(key_t)
            raw_o = skip_cutoffs.get(key_o)
            if isinstance(raw_t, str) and len(raw_t) == 5 and raw_o in (-1, 0) and not isinstance(raw_o, bool):
                hh, mm = map(int, raw_t.split(":"))
                return datetime.combine(t_date + timedelta(days=raw_o), dt_time(hh, mm))
        if meal == "morning":
            return datetime.combine(t_date - timedelta(days=1), MORNING_CUTOFF)
        return datetime.combine(t_date, AFTERNOON_CUTOFF)

    for d_str in uniq:
        t_date = date.fromisoformat(d_str)
        m_ok = clock < _deadline(t_date, "morning")
        a_ok = clock < _deadline(t_date, "afternoon")
        if session == "both":
            if not a_ok:
                return False, None
            if not m_ok:
                return (True, "afternoon") if len(uniq) == 1 else (False, None)
        elif session == "morning" and not m_ok:
            return False, None
        elif session == "afternoon" and not a_ok:
            return False, None
    return True, session


def _chat_signature(row: Dict[str, Any]) -> Tuple[Tuple[str, str], ...]:
    return tuple((str(t.get("role") or ""), sanitize(t.get("content"))) for t in (row.get("turns") or []))


def load_training_rows() -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    """Load and deduplicate all training splits; drop cutoff-inconsistent gold rows."""
    seen = set()
    rows = []
    stats = {"raw": 0, "dups": 0, "bad_cutoff": 0, "out_of_window": 0}
    for path in TRAIN_PATHS:
        for r in load_jsonl(path):
            stats["raw"] += 1
            sig = _chat_signature(r)
            if sig in seen:
                stats["dups"] += 1
                continue
            seen.add(sig)
            labels = build_labels(r)
            if labels["out_of_window"]:
                stats["out_of_window"] += 1
                continue
            g = r.get("gold_call") or {}
            act = g.get("action")
            if act in SKIP_ACTIONS:
                clk = decisive_clock(r, labels["turn_age"])
                ok, eff = cutoff_ok(clk, g.get("dates") or [], str(g.get("session") or ""))
                if not ok or eff != g.get("session"):
                    stats["bad_cutoff"] += 1
                    continue
            rows.append(r)
    stats["clean"] = len(rows)
    return rows, stats


def build_labels(row: Dict[str, Any]) -> Dict[str, Any]:
    gold = row.get("gold_call") or {}
    raw_action = gold.get("action")
    intent = "None" if raw_action is None else str(raw_action)
    session = str(gold.get("session") or "unspecified")
    if session not in SESSION_TO_ID:
        session = "unspecified"
    risk = "ESCALATE_TO_HUMAN" if intent == "ESCALATE_OWNER" else "SAFE_AUTOMATED"

    # Supervise renewal tier from gold_call OR secondary_calls for compound subsumption
    tier = parse_tier(gold.get("renewal_package"))
    if tier == "unspecified":
        for sc in (row.get("secondary_calls") or []):
            if isinstance(sc, dict):
                t = parse_tier(sc.get("renewal_package"))
                if t != "unspecified":
                    tier = t
                    break

    age = decisive_age(row)
    base = parse_clock(row["clock"]).date()
    date_vec = [0] * WINDOW_DAYS
    out_of_window = False
    if intent in SKIP_ACTIONS:
        for d_str in gold.get("dates") or []:
            offset = (date.fromisoformat(str(d_str)) - base).days
            if 0 <= offset < WINDOW_DAYS:
                date_vec[offset] = 1
            else:
                out_of_window = True
    return {
        "intent": INTENT_TO_ID[intent],
        "session": SESSION_TO_ID[session],
        "risk": RISK_TO_ID[risk],
        "tier": TIER_TO_ID[tier],
        "turn_age": AGE_TO_ID[age],
        "dates": date_vec,
        "out_of_window": out_of_window,
    }


def serialize(row: Dict[str, Any], max_turns: int = 10) -> str:
    """Serialize clock, explicit [D0]..[D15] calendar, and timestamped turns."""
    clock = parse_clock(row["clock"])
    base = clock.date()
    rel_tags = {0: " (hari ini)", 1: " (besok)", 2: " (lusa)"}
    cal_parts = []
    for i in range(WINDOW_DAYS):
        d = base + timedelta(days=i)
        tag = rel_tags.get(i, "")
        cal_parts.append(f"{DAY_TOKENS[i]} {d.day} {INDO_MONTHS[d.month]} {INDO_DAYS[d.weekday()]}{tag}")
    lines = [
        f"WAKTU: {clock.strftime('%Y-%m-%d %H:%M:%S')} ({INDO_DAYS[base.weekday()]})",
        "KALENDER: " + " | ".join(cal_parts),
        "CHAT:",
    ]
    turns = row.get("turns") or []
    start = max(0, len(turns) - max_turns)
    for i, turn in enumerate(turns[start:]):
        role = "Pelanggan" if turn.get("role") in ("user", "CUSTOMER") else "Admin"
        ts = str(turn.get("timestamp") or "").strip()
        hhmmss = ""
        if ":" in ts:
            try:
                hhmmss = parse_clock(ts).strftime("%H:%M:%S")
            except ValueError:
                hhmmss = ts.split(" ")[-1][:8] if " " in ts else ""
        lines.append(f"T{start + i} [{hhmmss}] {role}: {sanitize(turn.get('content'))}")
    return "\n".join(lines)


def group_train_val_split(
    rows: List[Dict[str, Any]],
    test_size: float = 0.15,
    sim_threshold: float = 0.72,
    seed: int = 42,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Cluster near-duplicate templates via char TF-IDF cosine, then StratifiedGroupKFold."""
    import numpy as np
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.model_selection import StratifiedGroupKFold

    texts = [" ".join(sanitize(t.get("content")) for t in (r.get("turns") or [])) for r in rows]
    X = TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), min_df=2).fit_transform(texts)
    sim = (X @ X.T).tocoo()

    parent = list(range(len(rows)))
    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for i, j, v in zip(sim.row, sim.col, sim.data):
        if i < j and v >= sim_threshold:
            ri, rj = find(int(i)), find(int(j))
            if ri != rj:
                parent[ri] = rj

    groups = np.array([find(i) for i in range(len(rows))])
    y = np.array([build_labels(r)["intent"] for r in rows])
    n_splits = max(2, int(round(1.0 / test_size)))
    sgkf = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    train_idx, val_idx = next(sgkf.split(np.zeros(len(rows)), y, groups))
    return [rows[i] for i in train_idx], [rows[i] for i in val_idx]


def pred_from_heads(
    intent_id: int,
    session_id: int,
    tier_id: int,
    age_id: int,
    risk_id: int,
    date_probs: Any,
    threshold: float = 0.5,
) -> Dict[str, Any]:
    dates_vec = [int(p >= threshold) for p in date_probs]
    return {
        "intent": INTENTS[int(intent_id)],
        "session": SESSIONS[int(session_id)],
        "tier": TIERS[int(tier_id)],
        "turn_age": TURN_AGES[int(age_id)],
        "risk": RISKS[int(risk_id)],
        "dates_vec": dates_vec,
        "dates": [],
    }


def fill_dates(row: Dict[str, Any], pred: Dict[str, Any]) -> Dict[str, Any]:
    base = parse_clock(row["clock"]).date()
    pred["dates"] = [
        (base + timedelta(days=i)).isoformat()
        for i, flag in enumerate(pred["dates_vec"])
        if flag
    ]
    return pred


def resolve_decision(row: Dict[str, Any], pred: Dict[str, Any]) -> Dict[str, Any]:
    """Zero-regex neural resolution + deterministic kitchen cutoff & subsumption."""
    intent = str(pred.get("intent") or "None")
    session = str(pred.get("session") or "unspecified")
    risk = str(pred.get("risk") or "SAFE_AUTOMATED")
    tier = str(pred.get("tier") or "unspecified")
    dates = sorted(set(pred.get("dates") or []))

    # Tier 1: Hazard preemption
    if intent == "ESCALATE_OWNER" or (risk == "ESCALATE_TO_HUMAN" and intent != "NEEDS_REVIEW_CLARIFY"):
        return {"action": "ESCALATE_OWNER", "dates": [], "session": None}

    # Tier 2: Skip / Cancel skip with deterministic kitchen cutoff
    if intent in SKIP_ACTIONS:
        if dates and session in {"morning", "afternoon", "both"}:
            clk = decisive_clock(row, pred.get("turn_age"))
            ok, eff = cutoff_ok(clk, dates, session)
            if ok:
                return {"action": intent, "dates": dates, "session": eff}
            if tier != "unspecified":
                return {"action": "RENEW_PACKAGE", "dates": [], "session": None}
            return {"action": None, "dates": [], "session": None}
        if tier != "unspecified":
            return {"action": "RENEW_PACKAGE", "dates": [], "session": None}
        return {"action": "NEEDS_REVIEW_CLARIFY", "dates": [], "session": None}

    return {"action": None if intent == "None" else intent, "dates": [], "session": None}


def _f1(y_true: Any, y_pred: Any, n_classes: int, average: str) -> float:
    import numpy as np
    tp = np.zeros(n_classes)
    fp = np.zeros(n_classes)
    fn = np.zeros(n_classes)
    for c in range(n_classes):
        t = y_true == c
        p = y_pred == c
        tp[c] = np.sum(t & p)
        fp[c] = np.sum(~t & p)
        fn[c] = np.sum(t & ~p)
    if average == "macro":
        denom = 2 * tp + fp + fn
        present = (tp + fn) > 0
        vals = np.divide(2 * tp, denom, out=np.zeros_like(tp), where=denom > 0)
        return float(np.mean(vals[present])) if np.any(present) else 0.0
    if average == "weighted":
        support = tp + fn
        denom = 2 * tp + fp + fn
        vals = np.divide(2 * tp, denom, out=np.zeros_like(tp), where=denom > 0)
        tot = float(support.sum())
        return float(np.sum(vals * support) / tot) if tot > 0 else 0.0
    tp_s, fp_s, fn_s = tp.sum(), fp.sum(), fn.sum()
    return float(2 * tp_s / (2 * tp_s + fp_s + fn_s)) if tp_s + fp_s + fn_s else 0.0


def evaluate(rows: List[Dict[str, Any]], preds: List[Dict[str, Any]]) -> Dict[str, Any]:
    import numpy as np
    counts = Counter()
    y_it, y_ip, y_dt, y_dp = [], [], [], []
    by_cat: Dict[str, List[int]] = defaultdict(lambda: [0, 0])
    conf = Counter()
    wrong_mutations = 0
    missed_hazards = 0

    for row, pred in zip(rows, preds):
        gold = row.get("gold_call") or {}
        ga = gold.get("action")
        gd = sorted(str(d) for d in (gold.get("dates") or []))
        gs = gold.get("session")
        out = resolve_decision(row, pred)

        act_ok = out["action"] == ga
        date_ok = sorted(out["dates"]) == gd
        sess_ok = out["session"] == gs
        exact = act_ok and date_ok and sess_ok

        counts["action"] += act_ok
        counts["dates"] += date_ok
        counts["session"] += sess_ok
        counts["exact"] += exact

        cat = str(row.get("category") or "unknown")
        by_cat[cat][0] += int(exact)
        by_cat[cat][1] += 1

        if not exact:
            if out["action"] in MUTATING_ACTIONS:
                wrong_mutations += 1
            if ga == "ESCALATE_OWNER" and out["action"] not in {"ESCALATE_OWNER", "NEEDS_REVIEW_CLARIFY"}:
                missed_hazards += 1
            if not act_ok:
                conf[f"{ga}->{out['action']}"] += 1

        labels = build_labels(row)
        counts["tier"] += int(labels["tier"]) == TIER_TO_ID.get(pred["tier"], 0)
        counts["turn_age"] += int(labels["turn_age"]) == AGE_TO_ID.get(pred["turn_age"], 0)
        counts["risk"] += int(labels["risk"]) == RISK_TO_ID.get(pred["risk"], 0)
        y_it.append(INTENT_TO_ID["None" if ga is None else str(ga)])
        y_ip.append(INTENT_TO_ID.get("None" if out["action"] is None else str(out["action"]), INTENT_TO_ID["None"]))
        y_dt.extend(labels["dates"])
        y_dp.extend([int(x) for x in pred["dates_vec"]])

    n = max(1, len(rows))
    return {
        "n": len(rows),
        "exact_acc": round(100.0 * counts["exact"] / n, 2),
        "action_acc": round(100.0 * counts["action"] / n, 2),
        "dates_acc": round(100.0 * counts["dates"] / n, 2),
        "session_acc": round(100.0 * counts["session"] / n, 2),
        "tier_acc": round(100.0 * counts["tier"] / n, 2),
        "turn_age_acc": round(100.0 * counts["turn_age"] / n, 2),
        "risk_acc": round(100.0 * counts["risk"] / n, 2),
        "intent_macro_f1": round(100.0 * _f1(np.array(y_it), np.array(y_ip), len(INTENTS), "macro"), 2),
        "intent_weighted_f1": round(100.0 * _f1(np.array(y_it), np.array(y_ip), len(INTENTS), "weighted"), 2),
        "date_micro_f1": round(100.0 * _f1(np.array(y_dt), np.array(y_dp), 2, "binary"), 2),
        "wrong_mutations": wrong_mutations,
        "missed_hazards": missed_hazards,
        "top_confusions": conf.most_common(10),
        "worst_categories": sorted(
            ((k, round(100.0 * a / b, 1), f"{a}/{b}") for k, (a, b) in by_cat.items()),
            key=lambda x: x[1],
        )[:10],
    }
