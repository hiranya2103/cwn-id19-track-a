"""Shared constants and helpers for ai/train (download.py · train.py · val_eval.py).

CoolerCheck · problem 10 · track A · tag hw-19a-c1ox9l.
Nothing here touches the network or a GPU; it is safe to import anywhere.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

# ---------------------------------------------------------------------------------------------- identity
TAG = os.environ.get("STUDENT_TAG", "hw-19a-c1ox9l")
SEED = 1606438874  # = int(sha256(NONCE)[:8], 16) · checked against $NONCE when it is set (check_seed)
BASE_MODEL = "yolo11s.pt"

# ---------------------------------------------------------------------------------------------- dataset
RF_WORKSPACE, RF_PROJECT, RF_VERSION = "roboflow-100", "soda-bottles", 4
EXPECTED_COUNTS = {"train": 1547, "val": 486}  # problem file §2 · the Test Set (216) is never used
# Roboflow folder name per split · "test" is deliberately absent
RF_SPLIT_DIR = {"train": "train", "val": "valid"}

# Canonical classes (problem file §2). Index = class id in the prepared dataset and in the trained model.
CANON = ["coca-cola", "fanta", "sprite"]
ANSWER_KEY = {"coca-cola": "cola", "fanta": "fanta", "sprite": "sprite"}
ANSWER_FIELDS = ["cola", "fanta", "sprite"]
IMG_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

HOME = Path.home()
DEFAULT_DATA_DIR = Path(os.environ.get("DATA_DIR", HOME / "hw" / "data" / "soda-bottles-4"))
DEFAULT_RESULTS_DIR = Path(os.environ.get("RESULTS_DIR", HOME / "hw" / "results" / "train"))
DEFAULT_RUNS_DIR = Path(os.environ.get("RUNS_DIR", HOME / "hw" / "runs"))

# Raw boxes: every box with conf >= RAW_MIN_CONF (README schema) · conf_threshold allowed range
RAW_MIN_CONF = 0.10
CONF_MIN, CONF_MAX = 0.10, 0.90


def check_seed() -> None:
    """If NONCE is in the environment, make sure SEED and TAG follow the README formula."""
    nonce = os.environ.get("NONCE", "").strip()
    if not nonce:
        return
    seed = int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)
    if seed != SEED:
        raise SystemExit(f"[seed] SEED {SEED} != sha256(NONCE)[:8] = {seed} · wrong NONCE?")
    if not TAG.endswith(nonce[:6]):
        raise SystemExit(f"[seed] TAG {TAG} does not end with nonce6 {nonce[:6]}")


def canon_name(name: str) -> str | None:
    """Map a dataset class name to a canonical class (match by name, never by index)."""
    k = "".join(ch for ch in str(name).lower() if ch.isalnum())
    if k in {"cocacola", "coca", "coke", "cola"}:
        return "coca-cola"
    if k == "fanta":
        return "fanta"
    if k == "sprite":
        return "sprite"
    return None


# ---------------------------------------------------------------------------------------------- io helpers
def utc_iso(ts: float | None = None) -> str:
    """UTC ISO 8601 with milliseconds and Z, e.g. 2026-12-20T08:15:30.123Z"""
    d = datetime.now(timezone.utc) if ts is None else datetime.fromtimestamp(ts, timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(chunk), b""):
            h.update(b)
    return h.hexdigest()


def write_json(path: Path, obj) -> None:
    """Atomic JSON write (the recorder hashes files while we run)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def read_json(path: Path, default=None):
    return json.loads(Path(path).read_text(encoding="utf-8")) if Path(path).exists() else default


def link_or_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        dst.unlink()
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def list_images(folder: Path) -> list[Path]:
    return sorted(p for p in Path(folder).iterdir() if p.suffix.lower() in IMG_EXT) if Path(folder).is_dir() else []


# ---------------------------------------------------------------------------------------------- rules (REQUIREMENTS §2.2)
def status(cola: int, fanta: int, sprite: int) -> str:
    """R1–R4 with G7 priority INVALID > ALERT > WARN > OK (reference function from REQUIREMENTS.md)."""
    t, n = cola + fanta + sprite, min(cola, fanta, sprite)
    if t == 0 or t > 45:
        return "INVALID"  # R4
    if t < 10 or n == 0:
        return "ALERT"  # R1 · R2
    if t <= 19 or n <= 2:
        return "WARN"  # R1 · R3
    return "OK"


def answer_from_raw(raw: dict | None) -> dict | None:
    """Count boxes with conf >= raw.conf_threshold per class (coca-cola -> cola). None when raw is unusable."""
    if not isinstance(raw, dict) or not isinstance(raw.get("boxes"), list) or raw.get("conf_threshold") is None:
        return None
    thr_pct = round(float(raw["conf_threshold"]) * 10000)  # compare on integers (README: no float edge errors)
    out = dict.fromkeys(ANSWER_FIELDS, 0)
    for b in raw["boxes"]:
        key = ANSWER_KEY.get(b.get("cls"))
        if key is not None and round(float(b["conf"]) * 10000) >= thr_pct:
            out[key] += 1
    return out


def round1(num: int, den: int) -> float | None:
    """num / den × 100 rounded half-up to 1 decimal · None (NA) when den == 0."""
    if den == 0:
        return None
    q = (Decimal(num) * 100 / Decimal(den)).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
    return float(q)


def score(rows: list[tuple[dict | None, dict]]) -> dict:
    """Problem file §6 metrics on (answer, truth) pairs · answer None counts as wrong with 0 for every class."""
    m = len(rows)
    agree = 0
    err = dict.fromkeys(ANSWER_FIELDS + ["total"], 0)
    tot = dict.fromkeys(ANSWER_FIELDS + ["total"], 0)
    for ans, truth in rows:
        a = ans if ans is not None else dict.fromkeys(ANSWER_FIELDS, 0)
        if ans is not None and status(*(a[k] for k in ANSWER_FIELDS)) == status(*(truth[k] for k in ANSWER_FIELDS)):
            agree += 1
        for k in ANSWER_FIELDS:
            err[k] += abs(a[k] - truth[k])
            tot[k] += truth[k]
        err["total"] += abs(sum(a[k] for k in ANSWER_FIELDS) - sum(truth[k] for k in ANSWER_FIELDS))
        tot["total"] += sum(truth[k] for k in ANSWER_FIELDS)
    out = {"n": m, "n_agree": agree, "status_agreement": round1(agree, m)}
    for k in ANSWER_FIELDS + ["total"]:
        out[f"wape_{k}"] = round1(err[k], tot[k])
    return out
