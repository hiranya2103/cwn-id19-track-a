"""M3 · measure baseline.pt and best.pt on the Validation Set and pick conf_threshold (validation only).

Run on the rented GPU machine during phase `eval` (after train.py):
    python ai/train/val_eval.py                      # local inference, both models (default)
    python ai/train/val_eval.py --score-only         # recompute metrics from val_predictions.jsonl
    # optional: re-measure one model through NGINX (served model must be that checkpoint, same conf_threshold)
    AI_API_KEY=... python ai/train/val_eval.py --endpoint http://127.0.0.1:8080/v1/detect --model baseline
    AI_API_KEY=... python ai/train/val_eval.py --endpoint http://127.0.0.1:8080/v1/detect --model trained

Local mode
1. Predicts every Validation Set image (ids from split.json, sha256 checked) with both checkpoints at the
   training image_size, keeping every box with conf >= 0.10 (README raw schema).
2. Scans conf_threshold 0.10…0.90 (step 0.01) on the TRAINED model's validation predictions and keeps the best
   status_agreement (ties: lower wape_total, then the value closest to 0.50). The baseline uses the same value.
   Writes val_conf_scan.csv and puts the value in train-config.json (`conf_threshold`).
3. Writes val_predictions.jsonl: 1 line per (model, id) with raw · answer · truth (README schema). Local lines
   have request_id/x_upstream = null because no HTTP request was made (no header to copy, none invented).
4. Writes val_metrics.json: status_agreement · wape_cola · wape_fanta · wape_sprite · wape_total per model
   (problem file §6, rounded half-up to 1 decimal) — the numbers COMPARE.md must quote.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    ANSWER_FIELDS, ANSWER_KEY, CANON, CONF_MAX, CONF_MIN, DEFAULT_RESULTS_DIR, RAW_MIN_CONF, TAG, answer_from_raw,
    canon_name, list_images, read_json, score, sha256_file, utc_iso, write_json,
)

MODELS = {"baseline": "baseline.pt", "trained": "best.pt"}


# ---------------------------------------------------------------------------------------------- data
def load_val(out: Path, prepared: Path | None) -> tuple[list[str], dict[str, Path], dict[str, dict]]:
    split = read_json(out / "split.json")
    if not split:
        raise SystemExit(f"{out / 'split.json'} not found · run download.py / train.py first")
    if prepared is None:
        prepared = Path(yaml.safe_load((out / "data.yaml").read_text())["path"])
    img_dir, lbl_dir = prepared / "valid" / "images", prepared / "valid" / "labels"
    by_stem = {p.stem: p for p in list_images(img_dir)}
    ids, paths, truth = [], {}, {}
    for item in split["val"]:
        i = item["id"]
        p = by_stem.get(i)
        if p is None:
            raise SystemExit(f"validation image {i} not found in {img_dir}")
        if sha256_file(p) != item["sha256"]:
            raise SystemExit(f"sha256 of {p} differs from split.json")
        counts = dict.fromkeys(ANSWER_FIELDS, 0)
        lbl = lbl_dir / f"{i}.txt"
        if lbl.exists():
            for line in lbl.read_text().splitlines():
                if line.strip():
                    counts[ANSWER_KEY[CANON[int(float(line.split()[0]))]]] += 1  # prepared labels are canonical
        ids.append(i)
        paths[i] = p
        truth[i] = counts
    return ids, paths, truth


# ---------------------------------------------------------------------------------------------- inference
def predict_local(weights: Path, ids: list[str], paths: dict[str, Path], cfg: dict, device: str) -> dict:
    from ultralytics import YOLO

    model = YOLO(str(weights))
    imgsz, iou, max_det = int(cfg["image_size"]), float(cfg.get("nms_iou", 0.7)), int(cfg.get("max_det", 300))
    kw = dict(imgsz=imgsz, conf=RAW_MIN_CONF - 0.001, iou=iou, max_det=max_det, device=device, verbose=False)
    for _ in range(2):  # warm-up so the first timings are not dominated by CUDA init
        model.predict(str(paths[ids[0]]), **kw)
    out = {}
    for i in ids:
        t_send = time.time()
        r = model.predict(str(paths[i]), **kw)[0]
        t_recv = time.time()
        boxes = []
        for c, cf, xy in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist(), r.boxes.xyxy.tolist()):
            conf = round(float(cf), 4)
            name = canon_name(model.names[int(c)])
            if name is None or conf < RAW_MIN_CONF:
                continue
            boxes.append({"cls": name, "conf": conf, "xyxy": [round(float(v), 1) for v in xy]})
        boxes.sort(key=lambda b: -b["conf"])
        out[i] = {"t_send": utc_iso(t_send), "t_recv": utc_iso(t_recv), "status": 200, "request_id": None,
                  "x_upstream": None, "boxes": boxes, "imgsz": imgsz, "error": None}
    return out


def predict_http(endpoint: str, ids: list[str], paths: dict[str, Path], concurrency: int) -> dict:
    import requests

    key = os.environ.get("AI_API_KEY", "")
    if not key:
        raise SystemExit("AI_API_KEY is not set")
    headers = {"Authorization": f"Bearer {key}"}

    def one(i: str) -> tuple[str, dict]:
        p = paths[i]
        t_send = time.time()
        rec = {"request_id": None, "x_upstream": None, "status": 0, "raw": None, "error": None}
        try:
            with open(p, "rb") as f:
                mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
                resp = requests.post(endpoint, headers=headers, files={"file": (p.name, f, mime)}, timeout=60)
            rec["status"] = resp.status_code
            rec["request_id"] = resp.headers.get("X-Request-Id")
            rec["x_upstream"] = resp.headers.get("X-Upstream")
            if resp.status_code == 200:
                rec["raw"] = resp.json()
            else:
                rec["error"] = f"HTTP {resp.status_code}: {resp.text[:200]}"
        except Exception as e:  # noqa: BLE001
            rec["error"] = f"{type(e).__name__}: {e}"[:300]
        rec["t_send"], rec["t_recv"] = utc_iso(t_send), utc_iso(time.time())
        return i, rec

    with ThreadPoolExecutor(max_workers=concurrency) as ex:
        return dict(ex.map(one, ids))


# ---------------------------------------------------------------------------------------------- selection
def raw_of(pred: dict, thr: float) -> dict:
    return {"boxes": pred["boxes"], "conf_threshold": thr, "imgsz": pred["imgsz"]}


def scan(preds: dict, ids: list[str], truth: dict) -> list[tuple[float, dict]]:
    rows = []
    for t in range(round(CONF_MIN * 100), round(CONF_MAX * 100) + 1):
        thr = t / 100
        rows.append((thr, score([(answer_from_raw(raw_of(preds[i], thr)), truth[i]) for i in ids])))
    return rows


def choose(rows: list[tuple[float, dict]]) -> float:
    def key(r):
        thr, s = r
        wape = s["wape_total"] if s["wape_total"] is not None else 1e9
        return (-(s["status_agreement"] or 0), wape, abs(thr - 0.5))

    return min(rows, key=key)[0]


# ---------------------------------------------------------------------------------------------- output
def line(model: str, i: str, rec: dict, raw: dict | None, truth: dict) -> dict:
    return {"tag": TAG, "id": i, "model": model, "request_id": rec.get("request_id"),
            "x_upstream": rec.get("x_upstream"), "t_send": rec["t_send"], "t_recv": rec["t_recv"],
            "status": rec["status"], "raw": raw, "answer": answer_from_raw(raw) if rec["status"] == 200 else None,
            "truth": truth, "error": rec.get("error")}


def write_predictions(path: Path, lines: list[dict], replace_models: set[str], ids: list[str]) -> None:
    keep = []
    if path.exists():
        keep = [json.loads(s) for s in path.read_text(encoding="utf-8").splitlines() if s.strip()]
        keep = [x for x in keep if x.get("model") not in replace_models]
    order = {i: n for n, i in enumerate(ids)}
    allx = sorted(keep + lines, key=lambda x: (list(MODELS).index(x["model"]), order.get(x["id"], 1 << 30)))
    tmp = path.with_suffix(".jsonl.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        for x in allx:
            f.write(json.dumps(x, ensure_ascii=False, separators=(", ", ": ")) + "\n")
    os.replace(tmp, path)


def score_file(path: Path, ids: list[str]) -> dict:
    """Recompute §6 metrics from val_predictions.jsonl only (what a grader does)."""
    rows = [json.loads(s) for s in path.read_text(encoding="utf-8").splitlines() if s.strip()]
    res = {}
    for model in MODELS:
        mine = {x["id"]: x for x in rows if x["model"] == model}
        if not mine:
            continue
        missing = [i for i in ids if i not in mine]
        dup = len([x for x in rows if x["model"] == model]) - len(mine)
        thr = sorted({(x.get("raw") or {}).get("conf_threshold") for x in mine.values()} - {None})
        s = score([(mine[i].get("answer"), mine[i]["truth"]) for i in ids if i in mine])
        s.update({"conf_threshold": thr[0] if len(thr) == 1 else thr, "missing_ids": len(missing),
                  "duplicate_ids": dup, "errors": sum(1 for x in mine.values() if x.get("answer") is None)})
        res[model] = s
    if "trained" in res and "baseline" in res and None not in (res["trained"]["status_agreement"],
                                                               res["baseline"]["status_agreement"]):
        res["delta_status_agreement"] = round(res["trained"]["status_agreement"]
                                              - res["baseline"]["status_agreement"], 1)
    return res


def print_metrics(res: dict) -> None:
    print("model     status_agreement  wape_cola  wape_fanta  wape_sprite  wape_total  n    conf_threshold")
    for m in MODELS:
        if m in res:
            s = res[m]
            print(f"{m:<9} {s['status_agreement']!s:>16}  {s['wape_cola']!s:>9}  {s['wape_fanta']!s:>10}  "
                  f"{s['wape_sprite']!s:>11}  {s['wape_total']!s:>10}  {s['n']:<4} {s['conf_threshold']}")
    if "delta_status_agreement" in res:
        print(f"trained − baseline = {res['delta_status_agreement']} points (target >= 5.0 on the hidden set)")


# ---------------------------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_RESULTS_DIR, help="results/train directory")
    ap.add_argument("--prepared", type=Path, default=None, help="prepared dataset dir (default: path in data.yaml)")
    ap.add_argument("--data", type=Path, default=None, help="ignored (kept for symmetry with train.py)")
    ap.add_argument("--device", default=None)
    ap.add_argument("--conf", type=float, default=None, help="force conf_threshold instead of selecting it")
    ap.add_argument("--endpoint", default=None, help="HTTP mode: POST {endpoint} with file=<image>")
    ap.add_argument("--model", choices=list(MODELS), default=None, help="HTTP mode: which model is being served")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--score-only", action="store_true")
    a = ap.parse_args()
    out = a.out.expanduser().resolve()
    pred_path, cfg_path = out / "val_predictions.jsonl", out / "train-config.json"
    cfg = read_json(cfg_path)
    if not cfg:
        raise SystemExit(f"{cfg_path} not found · run train.py first")
    ids, paths, truth = load_val(out, a.prepared)
    print(f"[val] {len(ids)} validation images · tag {TAG} · out {out}", flush=True)

    if a.endpoint:
        if not a.model:
            raise SystemExit("--endpoint needs --model baseline|trained (the checkpoint the server has loaded)")
        recs = predict_http(a.endpoint, ids, paths, a.concurrency)
        thr_cfg = cfg.get("conf_threshold")
        lines = []
        for i in ids:
            rec = recs[i]
            raw = rec.pop("raw")
            if raw is not None and raw.get("conf_threshold") != thr_cfg:
                print(f"[warn] {i}: server conf_threshold {raw.get('conf_threshold')} != train-config {thr_cfg}")
            lines.append(line(a.model, i, rec, raw, truth[i]))
        write_predictions(pred_path, lines, {a.model}, ids)
        print(f"[http] {a.model}: {sum(1 for x in lines if x['status'] == 200)}/{len(lines)} OK -> {pred_path}")
    elif not a.score_only:
        import torch

        device = a.device or ("0" if torch.cuda.is_available() else "cpu")
        preds = {}
        for model, fname in MODELS.items():
            w = out / "weights" / fname
            if not w.exists():
                raise SystemExit(f"{w} not found")
            t = time.time()
            preds[model] = predict_local(w, ids, paths, cfg, device)
            print(f"[predict] {model} ({fname}) {len(ids)} images in {time.time() - t:.1f}s", flush=True)

        scans = {m: scan(preds[m], ids, truth) for m in MODELS}
        thr = a.conf if a.conf is not None else choose(scans["trained"])
        if not CONF_MIN <= thr <= CONF_MAX:
            raise SystemExit(f"conf_threshold {thr} outside {CONF_MIN}–{CONF_MAX}")
        with open(out / "val_conf_scan.csv", "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f, lineterminator="\n")
            w.writerow(["tag", "conf_threshold", "trained_status_agreement", "trained_wape_total",
                        "baseline_status_agreement", "baseline_wape_total"])
            for (t_, st), (_, sb) in zip(scans["trained"], scans["baseline"]):
                w.writerow([TAG, f"{t_:.2f}", st["status_agreement"], st["wape_total"],
                            sb["status_agreement"], sb["wape_total"]])
        cfg.update({"conf_threshold": thr,
                    "conf_threshold_status": ("forced by --conf" if a.conf is not None else
                                              "selected on the Validation Set (max status_agreement of best.pt) "
                                              "by val_eval.py · see val_conf_scan.csv"),
                    "conf_threshold_selected_utc": utc_iso()})
        write_json(cfg_path, cfg)
        print(f"[select] conf_threshold = {thr:.2f}", flush=True)

        lines = [line(m, i, preds[m][i], raw_of(preds[m][i], thr), truth[i]) for m in MODELS for i in ids]
        write_predictions(pred_path, lines, set(MODELS), ids)

    if not pred_path.exists():
        raise SystemExit(f"{pred_path} not found")
    res = score_file(pred_path, ids)
    res.update({"tag": TAG, "split": "validation", "n_ids": len(ids), "computed_utc": utc_iso(),
                "source": "val_predictions.jsonl"})
    write_json(out / "val_metrics.json", res)
    print_metrics(res)


if __name__ == "__main__":
    main()
