"""M1 · download soda-bottles v4 (Roboflow 100, YOLO format) and prepare the train/val split.

Run on the rented GPU machine during phase `setup`:
    export ROBOFLOW_API_KEY=...            # read from the environment only, never written to disk
    python ai/train/download.py            # -> ~/hw/data/soda-bottles-4/{raw,prepared} + ~/hw/results/train/split.json

Offline (no key) for dry runs:
    python ai/train/download.py --synthetic --data /tmp/dry/data --out /tmp/dry/results/train

What it does
1. Downloads the dataset into <data>/raw (Roboflow export) and DELETES <data>/raw/test right away:
   the Test Set (216 images) must never be used for training, checkpoint or conf_threshold selection.
2. Builds <data>/prepared/{train,valid}/{images,labels}: images are hard links (same bytes) and labels are
   re-indexed by CLASS NAME to 0 coca-cola · 1 fanta · 2 sprite (problem file §2: trust names, not indices).
   Boxes of any other class (e.g. a Roboflow super-class) are dropped and counted.
3. Writes <out>/split.json = {"train": [{"id", "sha256"}], "val": [...]} (id = image file stem) and
   <out>/data.yaml (the yaml the model is trained with) · checks 1,547 / 486 images.
4. Writes <out>/DATA-CARD.md (counts and distribution) unless it already exists.
"""
from __future__ import annotations

import argparse
import math
import os
import shutil
import sys
from collections import Counter
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    ANSWER_FIELDS, ANSWER_KEY, CANON, DEFAULT_DATA_DIR, DEFAULT_RESULTS_DIR, EXPECTED_COUNTS, RF_PROJECT,
    RF_SPLIT_DIR, RF_VERSION, RF_WORKSPACE, SEED, TAG, canon_name, link_or_copy, list_images, sha256_file,
    status, write_json,
)


# ---------------------------------------------------------------------------------------------- download
def download(raw_dir: Path) -> None:
    key = os.environ.pop("ROBOFLOW_API_KEY", None)
    if not key:
        raise SystemExit("ROBOFLOW_API_KEY is not set (export it in the shell, never put it in a file)")
    from roboflow import Roboflow  # pip install roboflow

    raw_dir.parent.mkdir(parents=True, exist_ok=True)
    version = Roboflow(api_key=key).workspace(RF_WORKSPACE).project(RF_PROJECT).version(RF_VERSION)
    for fmt in ("yolov11", "yolov8"):  # identical YOLO txt layout · older roboflow packages only know yolov8
        try:
            version.download(fmt, location=str(raw_dir), overwrite=True)
            break
        except Exception as e:  # noqa: BLE001
            print(f"[download] format {fmt} failed: {e}", flush=True)
    else:
        raise SystemExit("[download] Roboflow download failed")
    remove_test(raw_dir)


def remove_test(raw_dir: Path) -> int:
    test = raw_dir / "test"
    n = len(list_images(test / "images")) if test.exists() else 0
    if test.exists():
        shutil.rmtree(test)
    print(f"[download] removed Test Set: {n} images (never used)", flush=True)
    return n


def make_synthetic(raw_dir: Path, n_train: int = 24, n_val: int = 12, size=(640, 360)) -> None:
    """Fake Roboflow-style export for offline dry runs: gray shelves with coloured 'bottles'.
    Uses a super-class at index 0 ('soda-bottles') like many Roboflow 100 exports, to exercise the re-index."""
    import numpy as np
    from PIL import Image, ImageDraw

    rng = np.random.default_rng(SEED)
    names = ["soda-bottles", "coca-cola", "fanta", "sprite"]
    colours = {1: (200, 20, 30), 2: (245, 130, 20), 3: (30, 170, 60)}
    w, h = size
    for split, n in (("train", n_train), ("valid", n_val)):
        (raw_dir / split / "images").mkdir(parents=True, exist_ok=True)
        (raw_dir / split / "labels").mkdir(parents=True, exist_ok=True)
        for i in range(n):
            img = Image.new("RGB", size, (120, 120, 125))
            d = ImageDraw.Draw(img)
            rows = []
            slots = [(c, r) for r in range(3) for c in range(16)]
            rng.shuffle(slots)
            k = int(rng.integers(3, 40))
            for c, r in slots[:k]:
                cls = int(rng.integers(1, 4))
                x0, y0 = 10 + c * 38, 15 + r * 115
                x1, y1 = x0 + 28, y0 + 95
                d.rectangle([x0, y0, x1, y1], fill=colours[cls])
                rows.append(f"{cls} {(x0 + x1) / 2 / w:.6f} {(y0 + y1) / 2 / h:.6f} {(x1 - x0) / w:.6f} {(y1 - y0) / h:.6f}")
            stem = f"syn_{split}_{i:04d}_jpg.rf.{i:08x}"
            img.save(raw_dir / split / "images" / f"{stem}.jpg", quality=90)
            (raw_dir / split / "labels" / f"{stem}.txt").write_text("\n".join(rows) + "\n")
    (raw_dir / "data.yaml").write_text(yaml.safe_dump(
        {"train": "../train/images", "val": "../valid/images", "nc": len(names), "names": names,
         "roboflow": {"workspace": "synthetic", "project": "dry-run", "version": 0}}, sort_keys=False))
    print(f"[synthetic] {n_train} train + {n_val} val images -> {raw_dir}", flush=True)


# ---------------------------------------------------------------------------------------------- prepare
def read_names(raw_dir: Path) -> list[str]:
    names = yaml.safe_load((raw_dir / "data.yaml").read_text())["names"]
    if isinstance(names, dict):
        names = [names[k] for k in sorted(names, key=int)]
    return [str(n) for n in names]


def subset(images: list[Path], fraction: float | None) -> list[Path]:
    """Deterministic subset for dry runs (ordered by sha256 of SEED:id, not by file order)."""
    if not fraction or fraction >= 1:
        return images
    import hashlib

    k = max(2, math.ceil(len(images) * fraction))
    return sorted(images, key=lambda p: hashlib.sha256(f"{SEED}:{p.stem}".encode()).hexdigest())[:k]


def prepare(raw_dir: Path, prep_dir: Path, fraction: float | None = None) -> dict:
    """Hard-link images and re-index labels by class name into prep_dir. Returns stats."""
    src_names = read_names(raw_dir)
    remap = {i: CANON.index(c) for i, n in enumerate(src_names) if (c := canon_name(n)) is not None}
    missing = [c for c in CANON if c not in {CANON[v] for v in remap.values()}]
    if missing:
        raise SystemExit(f"[prepare] classes {missing} not found in data.yaml names {src_names}")
    if prep_dir.exists():
        shutil.rmtree(prep_dir)
    stats = {"source_names": src_names, "remap": {src_names[k]: CANON[v] for k, v in remap.items()}, "splits": {}}
    for split, rf in RF_SPLIT_DIR.items():
        images = subset(list_images(raw_dir / rf / "images"), fraction)
        dropped, inst, per_img = Counter(), Counter(), []
        for p in images:
            link_or_copy(p, prep_dir / rf / "images" / p.name)
            src_lbl = raw_dir / rf / "labels" / f"{p.stem}.txt"
            out, counts = [], Counter()
            if src_lbl.exists():
                for line in src_lbl.read_text().splitlines():
                    parts = line.split()
                    if len(parts) < 5:
                        continue
                    cid = int(float(parts[0]))
                    if cid not in remap:
                        dropped[src_names[cid] if cid < len(src_names) else str(cid)] += 1
                        continue
                    out.append(" ".join([str(remap[cid])] + parts[1:]))
                    counts[CANON[remap[cid]]] += 1
            lbl = prep_dir / rf / "labels" / f"{p.stem}.txt"
            lbl.parent.mkdir(parents=True, exist_ok=True)
            lbl.write_text("\n".join(out) + ("\n" if out else ""))
            inst.update(counts)
            per_img.append(counts)
        stats["splits"][split] = summarize(per_img, inst, dropped)
    data_yaml = {"path": str(prep_dir.resolve()), "train": "train/images", "val": "valid/images",
                 "nc": len(CANON), "names": list(CANON)}
    (prep_dir / "data.yaml").write_text(
        f"# CoolerCheck · {TAG} · prepared from Roboflow {RF_WORKSPACE}/{RF_PROJECT} v{RF_VERSION}\n"
        f"# source names (re-indexed by name): {src_names}\n"
        "# Test Set removed after download and never used\n" + yaml.safe_dump(data_yaml, sort_keys=False))
    write_json(prep_dir / "prepare_stats.json", stats)
    return stats


def summarize(per_img: list[Counter], inst: Counter, dropped: Counter) -> dict:
    n = len(per_img)
    totals = [sum(c.values()) for c in per_img]
    st = Counter(status(*(c[k] for k in CANON)) for c in per_img)
    return {
        "images": n,
        "instances": {ANSWER_KEY[k]: inst[k] for k in CANON},
        "mean_bottles_per_image": round(sum(totals) / n, 2) if n else 0,
        "max_bottles_per_image": max(totals) if totals else 0,
        "truth_status": {k: st.get(k, 0) for k in ("OK", "WARN", "ALERT", "INVALID")},
        "dropped_boxes": dict(dropped),
    }


# ---------------------------------------------------------------------------------------------- outputs
def build_split(prep_dir: Path) -> dict:
    """split.json: exactly {"train": [...], "val": [...]} of {"id", "sha256"} (sha256 of the image file)."""
    split = {}
    for key, rf in RF_SPLIT_DIR.items():
        split[key] = [{"id": p.stem, "sha256": sha256_file(p)} for p in list_images(prep_dir / rf / "images")]
    overlap = {x["sha256"] for x in split["train"]} & {x["sha256"] for x in split["val"]}
    if overlap:
        print(f"[split] WARNING {len(overlap)} identical images in train and val", flush=True)
    return split


def check_counts(split: dict, strict: bool) -> None:
    for key, want in EXPECTED_COUNTS.items():
        got = len(split[key])
        if got != want:
            msg = f"[split] {key}: {got} images, problem file says {want}"
            if strict:
                raise SystemExit(msg)
            print(msg + " (dry run / synthetic: allowed)", flush=True)


def write_outputs(prep_dir: Path, out_dir: Path, stats: dict, strict: bool) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    split = build_split(prep_dir)
    check_counts(split, strict)
    write_json(out_dir / "split.json", split)
    shutil.copyfile(prep_dir / "data.yaml", out_dir / "data.yaml")
    card = out_dir / "DATA-CARD.md"
    if not card.exists():
        card.write_text(data_card(stats, split), encoding="utf-8")
    print(f"[split] train {len(split['train'])} · val {len(split['val'])} -> {out_dir / 'split.json'}", flush=True)
    return split


def data_card(stats: dict, split: dict) -> str:
    rows = []
    for key, s in stats["splits"].items():
        inst = s["instances"]
        st = s["truth_status"]
        rows.append(f"| {key} | {s['images']} | {inst['cola']} | {inst['fanta']} | {inst['sprite']} | "
                    f"{s['mean_bottles_per_image']} | {s['max_bottles_per_image']} | "
                    f"{st['OK']} | {st['WARN']} | {st['ALERT']} | {st['INVALID']} |")
    return (
        f"# DATA-CARD · CoolerCheck · {TAG}\n\n"
        f"- Dataset: Roboflow 100 `{RF_WORKSPACE}/{RF_PROJECT}` v{RF_VERSION} (YOLO format · CC BY 4.0)\n"
        f"- Used: Training Set {len(split['train'])} images · Validation Set {len(split['val'])} images · "
        "Test Set deleted right after download (never used)\n"
        f"- Class names in the download: {stats['source_names']} → re-indexed by name to "
        "0 `coca-cola` · 1 `fanta` · 2 `sprite`\n"
        f"- Seed {SEED} · `split.json` lists `id` (file stem) + sha256 of every image\n\n"
        "| split | images | cola | fanta | sprite | mean bottles/img | max | OK | WARN | ALERT | INVALID |\n"
        "|---|---|---|---|---|---|---|---|---|---|---|\n" + "\n".join(rows) + "\n\n"
        "Status columns apply R1–R4 + G7 to the ground-truth counts of each image.\n"
    )


def ensure_dataset(data_dir: Path, out_dir: Path, fraction: float | None = None, synthetic: bool = False,
                   strict: bool = True) -> Path:
    """Used by train.py: make sure <data>/prepared exists and split.json/data.yaml are in out_dir.
    Returns the prepared data.yaml path."""
    raw = data_dir / "raw"
    if not (raw / "data.yaml").exists():
        if not synthetic:
            raise SystemExit(f"[data] {raw} not found · run `python ai/train/download.py` first")
        make_synthetic(raw)
    prep = data_dir / ("prepared" if not fraction or fraction >= 1 else f"prepared-f{fraction:g}")
    if not (prep / "data.yaml").exists():
        stats = prepare(raw, prep, fraction)
    else:
        from common import read_json
        stats = read_json(prep / "prepare_stats.json", {})
    if not (out_dir / "split.json").exists() or not (out_dir / "data.yaml").exists():
        write_outputs(prep, out_dir, stats, strict)
    return prep / "data.yaml"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=DEFAULT_DATA_DIR, help="dataset root (raw/ + prepared/)")
    ap.add_argument("--out", type=Path, default=DEFAULT_RESULTS_DIR, help="results/train directory")
    ap.add_argument("--synthetic", action="store_true", help="offline fake dataset for dry runs (no key)")
    ap.add_argument("--skip-download", action="store_true", help="raw/ already downloaded: only prepare + split")
    a = ap.parse_args()

    raw = a.data / "raw"
    if a.synthetic:
        if raw.exists():
            shutil.rmtree(raw)
        make_synthetic(raw)
    elif not a.skip_download:
        download(raw)
    elif (raw / "test").exists():
        remove_test(raw)
    stats = prepare(raw, a.data / "prepared")
    for k, s in stats["splits"].items():
        print(f"[prepare] {k}: {s['images']} images · instances {s['instances']} · "
              f"mean {s['mean_bottles_per_image']} · status {s['truth_status']} · dropped {s['dropped_boxes']}")
    write_outputs(a.data / "prepared", a.out, stats, strict=not a.synthetic)


if __name__ == "__main__":
    main()
