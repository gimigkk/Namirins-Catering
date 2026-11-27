"""Zero-regex compact-JSON SLM fine-tuner + sealed evaluator (Qwen2.5-0.5B / Qwen3-0.6B / Qwen3.5-0.8B)."""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import time
from typing import Any, Dict, List, Tuple

import numpy as np
import torch
from peft import LoraConfig, PeftModel, get_peft_model
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModelForCausalLM, AutoTokenizer, get_cosine_schedule_with_warmup

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

SYSTEM_PROMPT = (
    "Ekstraktor aksi katering PaLiPi. Baca WAKTU, KALENDER [D0]..[D15], dan CHAT. "
    "Keluarkan HANYA 1 JSON valid tanpa teks lain:\n"
    '{"a":aksi,"d":[offset],"s":sesi,"k":tier,"u":umur_turn,"r":risiko}\n'
    "a: APPLY_SKIP|CANCEL_SKIP|UPDATE_DIETARY|RENEW_PACKAGE|ESCALATE_OWNER|NEEDS_REVIEW_CLARIFY|QUERY_ONLY|None\n"
    "d: daftar integer offset hari 0..15 dari KALENDER (kosong [] jika bukan skip/cancel)\n"
    "s: lunch|dinner|both|unspecified | k: unspecified|hemat|nikmat|kenyang|bulanan|mingguan|ayam|protein|reguler|vegetarian\n"
    "u: 0..4 (posisi turn Pelanggan penentu dari belakang) | r: 0 (aman) atau 1 (bahaya/eskalasi)\n"
    "Aturan: Bahaya/komplain serius -> ESCALATE_OWNER (r=1) selalu menang. "
    "QUERY_ONLY: tanya/basa-basi/di luar topik/retraction. None: HANYA jika skip/cancel lewat cutoff. "
    "Cutoff hari ini: lunch < 08:30, dinner < 15:00 WIB."
)


def row_to_target_json(row: Dict[str, Any]) -> str:
    lb = C.build_labels(row)
    offsets = [i for i, v in enumerate(lb["dates"]) if v]
    obj = {
        "a": C.INTENTS[lb["intent"]],
        "d": offsets,
        "s": C.SESSIONS[lb["session"]],
        "k": C.TIERS[lb["tier"]],
        "u": C.TURN_AGES[lb["turn_age"]],
        "r": int(lb["risk"]),
    }
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def parse_json_pred(text: str, row: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """Zero-regex strict JSON parser -> common.resolve_decision schema."""
    raw = text.strip()
    start = raw.find("{")
    end = raw.rfind("}")
    obj = None
    if start != -1 and end != -1 and end > start:
        try:
            obj = json.loads(raw[start : end + 1])
        except Exception:
            obj = None
    if not isinstance(obj, dict):
        pred = {
            "intent": "None",
            "session": "unspecified",
            "tier": "unspecified",
            "turn_age": 0,
            "risk": "SAFE_AUTOMATED",
            "dates_vec": [0] * C.WINDOW_DAYS,
            "dates": [],
        }
        return C.fill_dates(row, pred), False

    intent = str(obj.get("a") or "None")
    if intent not in C.INTENT_TO_ID:
        intent = "None"
    session = str(obj.get("s") or "unspecified")
    if session not in C.SESSION_TO_ID:
        session = "unspecified"
    tier = str(obj.get("k") or "unspecified")
    if tier not in C.TIER_TO_ID:
        tier = "unspecified"
    try:
        u = max(0, min(4, int(obj.get("u", 0))))
    except Exception:
        u = 0
    try:
        r_int = 1 if int(obj.get("r", 0)) == 1 else 0
    except Exception:
        r_int = 0
    dates_vec = [0] * C.WINDOW_DAYS
    d_val = obj.get("d")
    if isinstance(d_val, list):
        for x in d_val:
            try:
                xi = int(x)
                if 0 <= xi < C.WINDOW_DAYS:
                    dates_vec[xi] = 1
            except Exception:
                pass

    pred = {
        "intent": intent,
        "session": session,
        "tier": tier,
        "turn_age": u,
        "risk": C.RISKS[r_int],
        "dates_vec": dates_vec,
        "dates": [],
    }
    return C.fill_dates(row, pred), True


def format_prompt(tokenizer: Any, row: Dict[str, Any], max_turns: int = 12, max_prompt_tokens: int = 1440) -> str:
    """Format chat prompt; if over max_prompt_tokens, drop oldest turns (never chop calendar or assistant header)."""
    n_turns = min(max_turns, max(1, len(row.get("turns") or [])))
    kwargs = {"tokenize": False, "add_generation_prompt": True}
    for mt in range(n_turns, 0, -1):
        msgs = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": C.serialize(row, max_turns=mt)},
        ]
        try:
            prompt = tokenizer.apply_chat_template(msgs, enable_thinking=False, **kwargs)
        except TypeError:
            prompt = tokenizer.apply_chat_template(msgs, **kwargs)
        if mt == 1 or len(tokenizer.encode(prompt, add_special_tokens=False)) <= max_prompt_tokens:
            return prompt
    return prompt


class SFTDataset(Dataset):
    def __init__(self, rows: List[Dict[str, Any]], tokenizer: Any, max_len: int = 1536):
        self.samples: List[Tuple[List[int], List[int]]] = []
        eos = tokenizer.eos_token or ""
        for r in rows:
            target = row_to_target_json(r) + eos
            t_ids = tokenizer.encode(target, add_special_tokens=False)
            prompt = format_prompt(tokenizer, r, max_prompt_tokens=max_len - len(t_ids))
            p_ids = tokenizer.encode(prompt, add_special_tokens=False)
            if len(p_ids) + len(t_ids) > max_len:
                p_ids = p_ids[-(max_len - len(t_ids)) :]
            input_ids = p_ids + t_ids
            labels = [-100] * len(p_ids) + t_ids
            self.samples.append((input_ids, labels))

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> Tuple[List[int], List[int]]:
        return self.samples[idx]


class TokenBudgetBatchSampler:
    """Pack similar-length samples up to max_tokens_per_batch (padded) -> maximizes VRAM throughput with zero OOM."""
    def __init__(self, lengths: List[int], max_tokens: int = 2400, max_bs: int = 8, seed: int = 42):
        self.lengths = lengths
        self.max_tokens = max_tokens
        self.max_bs = max_bs
        self.seed = seed
        self.epoch = 0
        self._cached_len = len(self._build_batches(0))

    def _build_batches(self, ep: int) -> List[List[int]]:
        rng = random.Random(self.seed + ep)
        order = sorted(range(len(self.lengths)), key=lambda i: self.lengths[i] + rng.randint(-12, 12))
        batches: List[List[int]] = []
        cur: List[int] = []
        cur_max = 0
        for idx in order:
            l = self.lengths[idx]
            new_max = max(cur_max, l)
            padded_max = ((new_max + 7) // 8) * 8
            if cur and (len(cur) + 1 > self.max_bs or (len(cur) + 1) * padded_max > self.max_tokens):
                batches.append(cur)
                cur = [idx]
                cur_max = l
            else:
                cur.append(idx)
                cur_max = new_max
        if cur:
            batches.append(cur)
        rng.shuffle(batches)
        return batches

    def __iter__(self):
        batches = self._build_batches(self.epoch)
        self.epoch += 1
        self._cached_len = len(batches)
        for b in batches:
            yield b

    def __len__(self) -> int:
        return self._cached_len


def make_collate(pad_id: int):
    def collate(batch: List[Tuple[List[int], List[int]]]) -> Dict[str, torch.Tensor]:
        max_l = max(len(x[0]) for x in batch)
        # Round up to multiple of 8 for Tensor Core efficiency
        max_l = ((max_l + 7) // 8) * 8
        ids, attn, labs = [], [], []
        for inp, lab in batch:
            pad = max_l - len(inp)
            ids.append(inp + [pad_id] * pad)
            attn.append([1] * len(inp) + [0] * pad)
            labs.append(lab + [-100] * pad)
        return {
            "input_ids": torch.tensor(ids, dtype=torch.long),
            "attention_mask": torch.tensor(attn, dtype=torch.long),
            "labels": torch.tensor(labs, dtype=torch.long),
        }
    return collate


@torch.inference_mode()
def predict_rows(
    model: Any,
    tokenizer: Any,
    rows: List[Dict[str, Any]],
    batch_size: int = 32,
    max_new_tokens: int = 96,
    autocast_dtype: Optional[torch.dtype] = None,
) -> Tuple[List[Dict[str, Any]], float, float]:
    model.eval()
    orig_pad_side = tokenizer.padding_side
    orig_trunc_side = tokenizer.truncation_side
    tokenizer.padding_side = "left"
    tokenizer.truncation_side = "left"
    prompts = [format_prompt(tokenizer, r, max_prompt_tokens=1440) for r in rows]
    order = sorted(range(len(prompts)), key=lambda i: len(prompts[i]))
    preds: List[Optional[Dict[str, Any]]] = [None] * len(rows)
    valid_json = 0
    t0 = time.time()
    dtype = autocast_dtype or next(model.parameters()).dtype

    for i in range(0, len(order), batch_size):
        idxs = order[i : i + batch_size]
        b_prompts = [prompts[k] for k in idxs]
        enc = tokenizer(
            b_prompts,
            return_tensors="pt",
            padding=True,
            truncation=True,
            max_length=1440,
        ).to(model.device)
        in_len = enc["input_ids"].shape[1]
        with torch.amp.autocast("cuda", dtype=dtype):
            out = model.generate(
                **enc,
                max_new_tokens=max_new_tokens,
                do_sample=False,
                temperature=None,
                top_p=None,
                top_k=None,
                use_cache=True,
                pad_token_id=tokenizer.pad_token_id,
                eos_token_id=tokenizer.eos_token_id,
            )
        gen_texts = tokenizer.batch_decode(out[:, in_len:], skip_special_tokens=True)
        for k, txt in zip(idxs, gen_texts):
            p, ok = parse_json_pred(txt, rows[k])
            preds[k] = p
            valid_json += int(ok)

    elapsed = time.time() - t0
    tokenizer.padding_side = orig_pad_side
    tokenizer.truncation_side = orig_trunc_side
    return preds, round(100.0 * valid_json / max(1, len(rows)), 2), round(1000.0 * elapsed / max(1, len(rows)), 2)


def load_dataset_split(mode: str, seed: int) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    if mode == "clean":
        tr = C.load_jsonl(C.CLEAN_TRAIN_PATH)
        va = C.load_jsonl(C.CLEAN_VAL_PATH)
        return tr, va
    if mode == "raw":
        rows, _ = C.load_training_rows()
        return C.group_train_val_split(rows, test_size=0.15, sim_threshold=0.72, seed=seed)
    raise ValueError(f"Unknown dataset mode: {mode}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="Qwen/Qwen2.5-0.5B-Instruct")
    ap.add_argument("--dataset", choices=["clean", "raw"], default="clean")
    ap.add_argument("--run-name", default="qwen25_05b_clean")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch-size", type=int, default=2)
    ap.add_argument("--grad-accum", type=int, default=8)
    ap.add_argument("--eval-batch-size", type=int, default=32)
    ap.add_argument("--lr", type=float, default=2e-4)
    ap.add_argument("--lora-r", type=int, default=32)
    ap.add_argument("--lora-alpha", type=int, default=64)
    ap.add_argument("--lora-dropout", type=float, default=0.1)
    ap.add_argument("--weight-decay", type=float, default=0.02)
    ap.add_argument("--max-len", type=int, default=1536)
    ap.add_argument("--neftune-alpha", type=float, default=5.0)
    ap.add_argument("--label-smoothing", type=float, default=0.03)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--local-only", action="store_true", default=False)
    ap.add_argument("--max-tokens", type=int, default=2400)
    ap.add_argument("--grad-ckpt", action="store_true")
    ap.add_argument("--smoke", action="store_true")
    args = ap.parse_args()

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.cuda.manual_seed_all(args.seed)
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.backends.cudnn.allow_tf32 = True

    train_rows, val_rows = load_dataset_split(args.dataset, args.seed)
    if args.smoke:
        train_rows = train_rows[:16]
        val_rows = val_rows[:16]
        args.epochs = 1
    print(f"[{args.run_name}] model={args.model} dataset={args.dataset} train={len(train_rows)} val={len(val_rows)}", flush=True)

    tokenizer = AutoTokenizer.from_pretrained(args.model, local_files_only=args.local_only)
    if tokenizer.pad_token_id is None:
        tokenizer.pad_token = tokenizer.eos_token

    use_bf16 = torch.cuda.get_device_capability(0)[0] >= 8
    model_dtype = torch.bfloat16 if use_bf16 else torch.float16
    print(f"Using dtype={model_dtype} on {torch.cuda.get_device_name(0)}", flush=True)
    base_model = AutoModelForCausalLM.from_pretrained(
        args.model,
        dtype=model_dtype,
        attn_implementation="sdpa",
        local_files_only=args.local_only,
    )
    base_model = base_model.to("cuda")
    base_model.config.use_cache = False
    if args.grad_ckpt:
        base_model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
        base_model.enable_input_require_grads()

    lora_cfg = LoraConfig(
        r=args.lora_r,
        lora_alpha=args.lora_alpha,
        lora_dropout=args.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    )
    model = get_peft_model(base_model, lora_cfg)
    model.print_trainable_parameters()
    if args.neftune_alpha > 0:
        _neft_alpha = float(args.neftune_alpha)
        def _neft_hook(mod, inp, out):
            if mod.training:
                dims = float(out.shape[1] * out.shape[2])
                mag = _neft_alpha / math.sqrt(max(1.0, dims))
                return out + torch.empty_like(out).uniform_(-mag, mag)
            return out
        model.get_input_embeddings().register_forward_hook(_neft_hook)
        print(f"Enabled NEFTune embedding noise (alpha={_neft_alpha})", flush=True)

    train_ds = SFTDataset(train_rows, tokenizer, max_len=args.max_len)
    lengths = [len(s[0]) for s in train_ds.samples]
    batch_sampler = TokenBudgetBatchSampler(lengths, max_tokens=args.max_tokens, max_bs=args.batch_size, seed=args.seed)
    loader = DataLoader(
        train_ds,
        batch_sampler=batch_sampler,
        collate_fn=make_collate(tokenizer.pad_token_id),
        num_workers=0,
        pin_memory=True,
    )

    steps_per_ep = math.ceil(len(loader) / args.grad_accum)
    total_steps = max(1, steps_per_ep * args.epochs)
    trainable_params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(trainable_params, lr=args.lr, weight_decay=args.weight_decay, fused=True)
    total_vram_gb = torch.cuda.get_device_properties(0).total_memory / 1e9
    scaler = torch.amp.GradScaler("cuda", enabled=not use_bf16)
    sched = get_cosine_schedule_with_warmup(opt, num_warmup_steps=max(1, int(0.05 * total_steps)), num_training_steps=total_steps)

    ckpt_dir = os.path.join(C.ROOT, "models", args.run_name)
    os.makedirs(ckpt_dir, exist_ok=True)

    best_val_exact = -1.0
    history = []
    t_start = time.time()

    for ep in range(1, args.epochs + 1):
        model.train()
        model.config.use_cache = False
        ep_loss = 0.0
        n_batches = 0
        n_samples = 0
        opt.zero_grad(set_to_none=True)
        t_ep = time.time()

        for step, batch in enumerate(loader, 1):
            bs_cur = batch["input_ids"].shape[0]
            batch = {k: v.to(model.device, non_blocking=True) for k, v in batch.items()}
            with torch.amp.autocast("cuda", dtype=model_dtype):
                # Right-padded causal SFT: attention_mask=None is mathematically identical on all
                # non-pad positions (labels[pad]==-100) and unlocks fused causal SDPA + native GQA.
                out_h = model.base_model.model.model(
                    input_ids=batch["input_ids"],
                    attention_mask=None,
                    use_cache=False,
                ).last_hidden_state
                shift_h = out_h[:, :-1, :]
                shift_l = batch["labels"][:, 1:]
                m = shift_l != -100
                logits = model.base_model.model.lm_head(shift_h[m])
                loss = torch.nn.functional.cross_entropy(logits.float(), shift_l[m], label_smoothing=args.label_smoothing) / args.grad_accum
            scaler.scale(loss).backward()
            ep_loss += float(loss.item()) * args.grad_accum
            n_batches += 1
            n_samples += bs_cur

            if step % args.grad_accum == 0 or step == len(loader):
                scaler.unscale_(opt)
                torch.nn.utils.clip_grad_norm_(trainable_params, 1.0)
                scaler.step(opt)
                scaler.update()
                sched.step()
                opt.zero_grad(set_to_none=True)

            if step % 25 == 0 or step == len(loader):
                el = time.time() - t_ep
                eta = el * (len(loader) - step) / max(1, step)
                vram = torch.cuda.max_memory_allocated() / 1e9
                print(
                    f"  ep {ep}/{args.epochs} step {step}/{len(loader)} "
                    f"loss={ep_loss/n_batches:.4f} {n_samples/max(0.1, el):.1f}samp/s "
                    f"elapsed={el:.1f}s eta={eta:.0f}s vram={vram:.2f}/{total_vram_gb:.1f}GB",
                    flush=True,
                )

        # Validation exact generation
        torch.cuda.empty_cache()
        if args.grad_ckpt:
            model.gradient_checkpointing_disable()
        model.config.use_cache = True
        val_preds, val_json_ok, val_ms = predict_rows(model, tokenizer, val_rows, batch_size=args.eval_batch_size, autocast_dtype=model_dtype)
        val_metrics = C.evaluate(val_rows, val_preds)
        model.config.use_cache = False
        if args.grad_ckpt:
            model.gradient_checkpointing_enable()

        ep_rec = {
            "epoch": ep,
            "train_loss": round(ep_loss / max(1, n_batches), 4),
            "val_exact": val_metrics["exact_acc"],
            "val_action": val_metrics["action_acc"],
            "val_macro_f1": val_metrics["intent_macro_f1"],
            "val_weighted_f1": val_metrics["intent_weighted_f1"],
            "val_date_f1": val_metrics["date_micro_f1"],
            "val_dates": val_metrics["dates_acc"],
            "val_json_ok": val_json_ok,
            "val_wrong_mut": val_metrics["wrong_mutations"],
            "val_missed_haz": val_metrics["missed_hazards"],
            "epoch_sec": round(time.time() - t_ep, 1),
        }
        history.append(ep_rec)
        print(f"  [VAL ep {ep}] {json.dumps(ep_rec)}", flush=True)

        if val_metrics["exact_acc"] >= best_val_exact:
            best_val_exact = val_metrics["exact_acc"]
            model.save_pretrained(ckpt_dir)
            tokenizer.save_pretrained(ckpt_dir)

    if args.smoke:
        print("SMOKE TEST PASSED cleanly!")
        return

    # Load best checkpoint and evaluate all 600 sealed rows
    del model
    torch.cuda.empty_cache()
    base_eval = AutoModelForCausalLM.from_pretrained(
        args.model, dtype=model_dtype, attn_implementation="sdpa", local_files_only=args.local_only
    )
    base_eval = base_eval.to("cuda")
    eval_model = PeftModel.from_pretrained(base_eval, ckpt_dir).merge_and_unload()
    eval_model.config.use_cache = True
    eval_model.eval()

    sealed_results = {}
    all_s_rows, all_s_preds = [], []
    tot_exact, tot_n, tot_wm, tot_mh = 0, 0, 0, 0
    for name, path in C.SEALED_PATHS.items():
        s_rows = C.load_jsonl(path)
        s_preds, j_ok, ms = predict_rows(eval_model, tokenizer, s_rows, batch_size=args.eval_batch_size, autocast_dtype=model_dtype)
        all_s_rows.extend(s_rows)
        all_s_preds.extend(s_preds)
        m = C.evaluate(s_rows, s_preds)
        m["json_valid_pct"] = j_ok
        m["ms_per_sample_gpu_b32"] = ms
        sealed_results[name] = m
        tot_exact += round(m["exact_acc"] * m["n"] / 100.0)
        tot_n += m["n"]
        tot_wm += m["wrong_mutations"]
        tot_mh += m["missed_hazards"]
        print(f"  [SEALED {name}] exact={m['exact_acc']}% act={m['action_acc']}% macroF1={m['intent_macro_f1']}% "
              f"wF1={m['intent_weighted_f1']}% dateF1={m['date_micro_f1']}% dates={m['dates_acc']}% "
              f"sess={m['session_acc']}% wm={m['wrong_mutations']} mh={m['missed_hazards']} json={j_ok}%", flush=True)

    comb = C.evaluate(all_s_rows, all_s_preds)
    weighted_exact = comb["exact_acc"]
    print(f"  [SEALED COMBINED 600] exact={comb['exact_acc']}% act={comb['action_acc']}% "
          f"macroF1={comb['intent_macro_f1']}% wF1={comb['intent_weighted_f1']}% "
          f"dateF1={comb['date_micro_f1']}% wm={comb['wrong_mutations']} mh={comb['missed_hazards']}", flush=True)
    report = {
        "run_name": args.run_name,
        "model": args.model,
        "dataset": args.dataset,
        "train_n": len(train_rows),
        "val_n": len(val_rows),
        "train_total_sec": round(time.time() - t_start, 1),
        "best_val_exact": best_val_exact,
        "history": history,
        "sealed_weighted_exact": weighted_exact,
        "sealed_combined_600": comb,
        "sealed_total_wrong_mutations": tot_wm,
        "sealed_total_missed_hazards": tot_mh,
        "sealed": sealed_results,
    }
    rep_path = os.path.join(C.ROOT, "reports", f"{args.run_name}.json")
    os.makedirs(os.path.dirname(rep_path), exist_ok=True)
    with open(rep_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print(f"\n=== DONE {args.run_name} | weighted_exact={weighted_exact}% | wm={tot_wm} | mh={tot_mh} | report={rep_path} ===", flush=True)


if __name__ == "__main__":
    main()
