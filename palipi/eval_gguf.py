"""Evaluate quantized GGUF model via llama-server on all 600 sealed rows + real latency."""
from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import statistics
import sys
import time
from typing import Any, Dict, List, Tuple

import httpx

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from palipi import common as C
from palipi import pipeline as P


def infer_one(client: httpx.Client, url: str, row: Dict[str, Any]) -> Tuple[Dict[str, Any], bool, float, float]:
    t0 = time.perf_counter()
    r = client.post(
        f"{url}/completion",
        json={
            "prompt": P.build_chatml_prompt(row),
            "n_predict": 96,
            "temperature": 0.0,
            "top_k": 1,
            "cache_prompt": True,
            "n_probs": 1,
            "stop": ["<|im_end|>", "<|endoftext|>"],
        },
    )
    r.raise_for_status()
    data = r.json()
    ms = (time.perf_counter() - t0) * 1000.0
    pred, ok = P.parse_compact_json(str(data.get("content") or ""), row)
    min_p, _ = P.extract_confidence(data)
    return pred, ok, min_p, ms


def run_split(url: str, rows: List[Dict[str, Any]], workers: int) -> Tuple[List[Dict[str, Any]], float, List[float], List[float]]:
    preds: List[Dict[str, Any]] = [None] * len(rows)  # type: ignore
    ok_cnt = 0
    min_probs = [0.0] * len(rows)
    lat_ms = [0.0] * len(rows)

    with httpx.Client(timeout=60.0) as client:
        if workers <= 1:
            for i, row in enumerate(rows):
                p, ok, mp, ms = infer_one(client, url, row)
                preds[i], min_probs[i], lat_ms[i] = p, mp, ms
                ok_cnt += int(ok)
        else:
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
                futs = {ex.submit(infer_one, client, url, row): i for i, row in enumerate(rows)}
                for fut in concurrent.futures.as_completed(futs):
                    i = futs[fut]
                    p, ok, mp, ms = fut.result()
                    preds[i], min_probs[i], lat_ms[i] = p, mp, ms
                    ok_cnt += int(ok)

    return preds, round(100.0 * ok_cnt / max(1, len(rows)), 2), min_probs, lat_ms


def eval_gated(
    rows: List[Dict[str, Any]],
    preds: List[Dict[str, Any]],
    min_probs: List[float],
    threshold: float,
) -> Dict[str, Any]:
    """Evaluate predictions with the shipped confidence abstention gate enabled."""
    gated_preds: List[Dict[str, Any]] = []
    abstained = 0
    review_cnt = 0
    for row, pred, mp in zip(rows, preds, min_probs):
        out = C.resolve_decision(row, pred)
        if threshold > 0.0 and out["action"] in P.MUTATING_ACTIONS and mp < threshold:
            abstained += 1
            gp = dict(pred)
            gp["intent"] = "NEEDS_REVIEW_CLARIFY"
            gp["dates"] = []
            gp["dates_vec"] = [0] * C.WINDOW_DAYS
            gated_preds.append(gp)
            review_cnt += 1
        else:
            gated_preds.append(pred)
            if out["action"] in {"NEEDS_REVIEW_CLARIFY", "ESCALATE_OWNER"}:
                review_cnt += 1
    m = C.evaluate(rows, gated_preds)
    n = max(1, len(rows))
    return {
        "threshold": threshold,
        "exact_acc": m["exact_acc"],
        "action_acc": m["action_acc"],
        "intent_macro_f1": m["intent_macro_f1"],
        "wrong_mutations": m["wrong_mutations"],
        "missed_hazards": m["missed_hazards"],
        "abstained": abstained,
        "abstain_pct": round(100.0 * abstained / n, 2),
        "review_pct": round(100.0 * review_cnt / n, 2),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:8081")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--latency-n", type=int, default=20)
    ap.add_argument("--threshold", type=float, default=0.55)
    ap.add_argument("--out", default=os.path.join(C.ROOT, "reports", "qwen3_17b_clean_v2_q4km.json"))
    args = ap.parse_args()

    val_rows = C.load_jsonl(C.CLEAN_VAL_PATH)[: args.latency_n + 1]
    _, _, _, seq_lat = run_split(args.url, val_rows, workers=1)
    warm_lat = seq_lat[1:]
    print(
        f"[LATENCY seq n={len(warm_lat)}] cold={seq_lat[0]:.0f}ms | "
        f"p50={statistics.median(warm_lat):.0f}ms | mean={statistics.mean(warm_lat):.0f}ms | "
        f"p95={sorted(warm_lat)[int(0.95 * (len(warm_lat) - 1))]:.0f}ms",
        flush=True,
    )

    sealed_res: Dict[str, Any] = {}
    all_rows, all_preds, all_min_probs = [], [], []
    t_all = time.perf_counter()
    for name, path in C.SEALED_PATHS.items():
        rows = C.load_jsonl(path)
        preds, jpct, min_ps, _ = run_split(args.url, rows, workers=args.workers)
        m = C.evaluate(rows, preds)
        m["json_valid_pct"] = jpct
        m["gated"] = eval_gated(rows, preds, min_ps, args.threshold)
        sealed_res[name] = m
        all_rows.extend(rows)
        all_preds.extend(preds)
        all_min_probs.extend(min_ps)
        print(
            f"  [SEALED {name}] exact={m['exact_acc']}% act={m['action_acc']}% "
            f"macroF1={m['intent_macro_f1']}% wF1={m['intent_weighted_f1']}% "
            f"dateF1={m['date_micro_f1']}% wm={m['wrong_mutations']} mh={m['missed_hazards']} json={jpct}% | "
            f"gated@{args.threshold}: exact={m['gated']['exact_acc']}% wm={m['gated']['wrong_mutations']} "
            f"abstain={m['gated']['abstain_pct']}%",
            flush=True,
        )

    comb = C.evaluate(all_rows, all_preds)
    comb_gated = eval_gated(all_rows, all_preds, all_min_probs, args.threshold)
    print(
        f"  [SEALED COMBINED 600 Q4_K_M] exact={comb['exact_acc']}% act={comb['action_acc']}% "
        f"macroF1={comb['intent_macro_f1']}% wF1={comb['intent_weighted_f1']}% "
        f"dateF1={comb['date_micro_f1']}% wm={comb['wrong_mutations']} mh={comb['missed_hazards']} | "
        f"gated@{args.threshold}: exact={comb_gated['exact_acc']}% wm={comb_gated['wrong_mutations']} "
        f"mh={comb_gated['missed_hazards']} abstain={comb_gated['abstain_pct']}% review={comb_gated['review_pct']}% "
        f"elapsed={time.perf_counter() - t_all:.1f}s",
        flush=True,
    )

    report = {
        "run_name": "qwen3_17b_clean_v2_q4km",
        "model": "palipi-qwen3-1.7b-q4_k_m.gguf",
        "quant": "Q4_K_M",
        "seq_latency_ms": {
            "cold": round(seq_lat[0], 1),
            "p50": round(statistics.median(warm_lat), 1),
            "mean": round(statistics.mean(warm_lat), 1),
            "p95": round(sorted(warm_lat)[int(0.95 * (len(warm_lat) - 1))], 1),
        },
        "sealed_weighted_exact": comb["exact_acc"],
        "sealed_combined_600": {
            "exact_acc": comb["exact_acc"],
            "action_acc": comb["action_acc"],
            "intent_macro_f1": comb["intent_macro_f1"],
            "intent_weighted_f1": comb["intent_weighted_f1"],
            "date_micro_f1": comb["date_micro_f1"],
            "wrong_mutations": comb["wrong_mutations"],
            "missed_hazards": comb["missed_hazards"],
        },
        "sealed_combined_600_gated": comb_gated,
        "sealed_total_wrong_mutations": comb["wrong_mutations"],
        "sealed_total_missed_hazards": comb["missed_hazards"],
        "sealed": sealed_res,
    }
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print("Saved:", args.out, flush=True)


if __name__ == "__main__":
    main()
