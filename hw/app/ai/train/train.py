"""M2 · fine-tune yolo11s.pt (COCO) on soda-bottles v4 → best.pt + baseline.pt (end of epoch 3).

Run on the rented GPU machine during phase `train` (after `download.py` in phase `setup`):
    python ai/train/train.py                       # GPU 0 · defaults below · ~30–45 min on one 24 GB GPU
    python ai/train/train.py --dry-run             # 1 epoch · small fraction · CPU · separate output dir

Every file is written to ~/hw/results/train/ WHILE training runs (the recorder hashes it live):
    train-log.csv     1 row per optimizer step: tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb
    val-log.csv       1 row per epoch:          tag,ts_utc,epoch,step,val_loss,val_metric (val_metric = mAP50)
    weights/baseline.pt  copied right after Ultralytics saved last.pt of epoch 3 (epoch index 2) · unchanged copy
    weights/best.pt      selected on the Validation Set (Ultralytics fitness = 0.1·mAP50 + 0.9·mAP50-95)
    train-config.json · model-card.json · curves.png · data.yaml · split.json (if download.py did not write it)
    (train-config.json carries both `image_size` (README schema) and `imgsz` (read by ai/serve/server.py))

Rules followed (problem file §3 · README §M2): seed 1606438874 for every library · epochs >= 10 · no `time=`
(Ultralytics ignores `epochs` when `time` is set) · Test Set never used · 1 GPU.
`conf_threshold` is chosen later on the Validation Set by `val_eval.py` (it updates train-config.json).

Columns
- step        global optimizer step, starting at 1 (gradient accumulation: nbs 64 / batch → several batches per step)
- epoch       1-based epoch
- train_loss  box + cls + dfl loss, mean over the batches that went into this optimizer step
- lr          learning rate of the weight param group after the step
- gpu_mem_mb  memory used on the training GPU (MiB, total − free, comparable to nvidia-smi) · 0 on CPU
- val_loss    box + cls + dfl loss on the Validation Set at the end of the epoch
"""
from __future__ import annotations

import argparse
import csv
import os
import random
import shutil
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    BASE_MODEL, DEFAULT_DATA_DIR, DEFAULT_RESULTS_DIR, DEFAULT_RUNS_DIR, HOME, SEED, TAG, check_seed, read_json,
    sha256_file, utc_iso, write_json,
)
from download import ensure_dataset  # noqa: E402

T0 = time.time()  # script start: the `train` phase budget (60 min, plan 45) counts from here

# Defaults chosen for 1920×1080 fridge photos with ~20–40 small bottles per image (recorded in train-config.json)
EPOCHS, IMGSZ, BATCH, LR0, WORKERS = 40, 1024, 16, 0.0014, 8
BASELINE_EPOCH = 3  # 1-based · Ultralytics epoch index 2
MIN_EPOCHS = 10


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=None, help=f"dataset root (default {DEFAULT_DATA_DIR})")
    ap.add_argument("--out", type=Path, default=None, help=f"results/train dir (default {DEFAULT_RESULTS_DIR})")
    ap.add_argument("--runs", type=Path, default=None, help=f"Ultralytics run dir (default {DEFAULT_RUNS_DIR})")
    ap.add_argument("--model", default=BASE_MODEL, help="COCO-pretrained start weights")
    ap.add_argument("--epochs", type=int, default=EPOCHS)
    ap.add_argument("--imgsz", type=int, default=IMGSZ)
    ap.add_argument("--batch", type=int, default=BATCH)
    ap.add_argument("--lr0", type=float, default=LR0)
    ap.add_argument("--workers", type=int, default=WORKERS)
    ap.add_argument("--nbs", type=int, default=64, help="nominal batch size (Ultralytics accumulates to it)")
    ap.add_argument("--device", default=None, help="'0' (default when CUDA exists) or 'cpu'")
    ap.add_argument("--cache", default="ram", help="ram | disk | none")
    ap.add_argument("--max-train-minutes", type=float, default=55.0,
                    help="safety stop: after >= 10 epochs, stop when the next epoch + final val would pass this")
    ap.add_argument("--dry-run", action="store_true", help="1 epoch · small fraction · CPU · dry-run dirs")
    ap.add_argument("--fraction", type=float, default=None, help="fraction of train AND val images (dry run 0.02)")
    a = ap.parse_args()

    if a.dry_run:
        dry = Path(os.environ.get("DRYRUN_DIR", HOME / "hw" / "dryrun"))
        a.out = a.out or dry / "results" / "train"
        a.runs = a.runs or dry / "runs"
        if a.data is None:  # real data when downloaded, otherwise a synthetic stand-in
            a.data = DEFAULT_DATA_DIR if (DEFAULT_DATA_DIR / "raw" / "data.yaml").exists() else dry / "data"
        synthetic = not (a.data / "raw" / "data.yaml").exists() or a.data == dry / "data"
        a.epochs, a.batch, a.workers = 1, 4, 0
        a.imgsz = min(a.imgsz, 320)
        a.device = a.device or "cpu"
        a.cache = "none"
        # real data: 2 % (≈31 train / 10 val) · synthetic stand-in (24 / 12 images): half, so there are several steps
        a.fraction = a.fraction or (0.5 if synthetic else 0.02)
        a.nbs = a.batch  # accumulate 1 → one optimizer step per batch, so the 1-epoch log has several rows
    else:
        if a.epochs < MIN_EPOCHS:
            raise SystemExit(f"epochs must be >= {MIN_EPOCHS} (problem file §3)")
        if a.fraction not in (None, 1, 1.0):
            raise SystemExit("--fraction is for --dry-run only (the full Training Set must be used)")
    a.data = (a.data or DEFAULT_DATA_DIR).expanduser().resolve()
    a.out = (a.out or DEFAULT_RESULTS_DIR).expanduser().resolve()
    a.runs = (a.runs or DEFAULT_RUNS_DIR).expanduser().resolve()
    if a.dry_run and a.out == DEFAULT_RESULTS_DIR.expanduser().resolve():
        raise SystemExit(f"--dry-run must not write into the real results dir {a.out}")
    return a


DRY_OUTPUTS = ("split.json", "data.yaml", "DATA-CARD.md", "train-config.json", "train-log.csv", "val-log.csv",
               "model-card.json", "curves.png", "val_predictions.jsonl", "val_metrics.json", "val_conf_scan.csv",
               "weights/best.pt", "weights/baseline.pt")


def clean_dry_run(out: Path) -> None:
    """Dry runs start from an empty results dir so a stale split.json (other fraction) cannot leak in."""
    for name in DRY_OUTPUTS:
        (out / name).unlink(missing_ok=True)


def seed_everything(seed: int) -> None:
    import numpy as np
    import torch

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
    os.environ["PYTHONHASHSEED"] = str(seed)


def loss_sum(items) -> float:
    """Ultralytics 8.4 returns a dict of tensors, 8.3 a tensor (box, cls, dfl)."""
    if items is None:
        return float("nan")
    vals = items.values() if isinstance(items, dict) else items
    return float(sum(float(v) for v in vals))


class EvidenceLogger:
    """Ultralytics callbacks that write train-log.csv / val-log.csv live and copy baseline.pt."""

    def __init__(self, out: Path, baseline_index: int, max_minutes: float, dry_run: bool):
        self.out, self.wdir = out, out / "weights"
        self.baseline_index, self.max_minutes, self.dry_run = baseline_index, max_minutes, dry_run
        self.step, self.pending, self.buf = 0, False, []
        self.started_epoch, self.logged_epochs = None, set()
        self.best_epoch, self.baseline = None, None
        self.stopped_early, self.epoch_times = False, []
        self.train_start = None
        self.lr0_actual = None
        self.tf = self.vf = None

    # -- files -------------------------------------------------------------------------------------
    def open(self) -> None:
        self.wdir.mkdir(parents=True, exist_ok=True)
        self.tf = open(self.out / "train-log.csv", "w", newline="", encoding="utf-8")
        self.vf = open(self.out / "val-log.csv", "w", newline="", encoding="utf-8")
        self.tw, self.vw = csv.writer(self.tf, lineterminator="\n"), csv.writer(self.vf, lineterminator="\n")
        self.tw.writerow(["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"])
        self.vw.writerow(["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"])
        self.tf.flush()
        self.vf.flush()

    def close(self) -> None:
        for f in (self.tf, self.vf):
            if f and not f.closed:
                f.close()

    # -- helpers -----------------------------------------------------------------------------------
    @staticmethod
    def weight_lr(trainer) -> float:
        groups = trainer.optimizer.param_groups
        for g in groups:
            if g.get("param_group") == "weight":
                return float(g["lr"])
        return float(max(groups, key=lambda g: g.get("weight_decay", 0.0))["lr"])

    @staticmethod
    def gpu_mem_mb(trainer) -> int:
        import torch

        dev = getattr(trainer, "device", None)
        if dev is None or getattr(dev, "type", "cpu") != "cuda" or not torch.cuda.is_available():
            return 0
        free, total = torch.cuda.mem_get_info(dev)
        return int(round((total - free) / 2**20))

    # -- callbacks ---------------------------------------------------------------------------------
    def on_train_start(self, trainer) -> None:
        self.train_start = time.time()
        self.lr0_actual = float(trainer.optimizer.param_groups[0].get("initial_lr", trainer.args.lr0))
        original = trainer.optimizer_step

        def optimizer_step_logged():
            original()
            self.step += 1
            self.pending = True  # the row is written in on_train_batch_end of this same batch

        trainer.optimizer_step = optimizer_step_logged  # instance attribute shadows the method

    def on_train_epoch_start(self, trainer) -> None:
        self.started_epoch = trainer.epoch
        self.epoch_start = time.time()

    def on_train_batch_end(self, trainer) -> None:
        self.buf.append(loss_sum(trainer.loss_items))
        if not self.pending:
            return
        loss = sum(self.buf) / len(self.buf)
        self.tw.writerow([TAG, utc_iso(), self.step, trainer.epoch + 1, f"{loss:.5f}",
                          f"{self.weight_lr(trainer):.8f}", self.gpu_mem_mb(trainer)])
        self.tf.flush()
        self.buf, self.pending = [], False

    def on_model_save(self, trainer) -> None:
        if trainer.epoch != self.baseline_index or self.baseline is not None:
            return
        dst = self.wdir / "baseline.pt"
        tmp = dst.with_suffix(".pt.tmp")
        shutil.copyfile(trainer.last, tmp)  # last.pt was written by save_model() just before this callback
        os.replace(tmp, dst)
        self.baseline = {"epoch": trainer.epoch + 1, "copied_utc": utc_iso(), "source": str(trainer.last)}
        print(f"[baseline] epoch {trainer.epoch + 1} checkpoint -> {dst}", flush=True)

    def on_fit_epoch_end(self, trainer) -> None:
        e = trainer.epoch
        # final_eval() calls this again with epoch+1 for best.pt — that is not a training epoch
        if e != self.started_epoch or e in self.logged_epochs:
            return
        self.logged_epochs.add(e)
        m = trainer.metrics or {}
        val_loss = sum(float(v) for k, v in m.items() if k.startswith("val/"))
        val_metric = float(m.get("metrics/mAP50(B)", 0.0))
        self.vw.writerow([TAG, utc_iso(), e + 1, self.step, f"{val_loss:.5f}", f"{val_metric:.5f}"])
        self.vf.flush()
        if trainer.fitness is not None and trainer.fitness == trainer.best_fitness:
            self.best_epoch = e + 1
        self.epoch_times.append(time.time() - self.epoch_start)
        elapsed = time.time() - T0
        print(f"[progress] epoch {e + 1}/{trainer.epochs} step {self.step} val_loss={val_loss:.4f} "
              f"mAP50={val_metric:.4f} mAP50-95={float(m.get('metrics/mAP50-95(B)', 0)):.4f} "
              f"best_epoch={self.best_epoch} elapsed={elapsed:.0f}s", flush=True)
        # Safety stop without `time=`: only after MIN_EPOCHS, only if the next epoch would blow the budget
        done = e + 1
        if not self.dry_run and done >= MIN_EPOCHS and done < trainer.epochs:
            per_epoch = max(self.epoch_times[-3:])
            if elapsed + per_epoch * 1.5 > self.max_minutes * 60:
                trainer.stop = True
                self.stopped_early = True
                print(f"[guard] stop after epoch {done}: {elapsed / 60:.1f} min used, next epoch "
                      f"~{per_epoch / 60:.1f} min would pass {self.max_minutes} min", flush=True)


# ---------------------------------------------------------------------------------------------- curves.png
def plot_curves(out: Path, baseline_epoch: int | None, best_epoch: int | None) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    tr = list(csv.DictReader(open(out / "train-log.csv", encoding="utf-8")))
    va = list(csv.DictReader(open(out / "val-log.csv", encoding="utf-8")))
    s_step = [int(r["step"]) for r in tr]
    s_loss = [float(r["train_loss"]) for r in tr]
    s_lr = [float(r["lr"]) for r in tr]
    v_ep = [int(r["epoch"]) for r in va]
    v_step = [int(r["step"]) for r in va]
    v_loss = [float(r["val_loss"]) for r in va]
    v_map = [float(r["val_metric"]) for r in va]

    blue, orange = "#2a78d6", "#eb6834"  # categorical slots 1–2 (validated pair)
    ink, ink2, grid, surface = "#0b0b0b", "#52514e", "#e4e3df", "#fcfcfb"
    plt.rcParams.update({"font.size": 9, "axes.edgecolor": grid, "axes.labelcolor": ink2, "xtick.color": ink2,
                         "ytick.color": ink2, "axes.titlecolor": ink, "axes.titleweight": "bold"})
    fig, ax = plt.subplots(1, 3, figsize=(14, 4.2), dpi=110, facecolor=surface)
    for a in ax:
        a.set_facecolor(surface)
        a.grid(True, color=grid, linewidth=0.6)
        a.spines[["top", "right"]].set_visible(False)

    # 1 · train loss per optimizer step + val loss at each epoch end (same unit → one axis)
    ax[0].plot(s_step, s_loss, color=blue, linewidth=1.0, alpha=0.85, label="train loss (per step)")
    ax[0].plot(v_step, v_loss, color=orange, linewidth=2, marker="o", markersize=4,
               markeredgecolor=surface, markeredgewidth=1, label="val loss (per epoch)")
    ax[0].set(title="Loss (box + cls + dfl)", xlabel="optimizer step", ylabel="loss")
    ax[0].legend(frameon=False, labelcolor=ink2)

    # 2 · mAP50 on the Validation Set per epoch
    ax[1].plot(v_ep, v_map, color=blue, linewidth=2, marker="o", markersize=4,
               markeredgecolor=surface, markeredgewidth=1)
    ax[1].set(title="Validation mAP50 per epoch", xlabel="epoch", ylabel="mAP50", ylim=(0, 1))
    marks = [(baseline_epoch, "baseline", -14), (best_epoch, "best", 8)]
    if baseline_epoch == best_epoch:  # one label when they coincide (dry run) instead of two overlapping ones
        marks = [(best_epoch, "baseline = best", 8)]
    for ep, txt, dy in marks:
        if ep and ep in v_ep:
            y = v_map[v_ep.index(ep)]
            ax[1].axvline(ep, color=ink2, linewidth=0.8, linestyle=":")
            ax[1].annotate(f"{txt} e{ep}: {y:.3f}", (ep, y), xytext=(4, dy), textcoords="offset points",
                           color=ink, fontsize=8)

    # 3 · learning rate per step
    ax[2].plot(s_step, s_lr, color=blue, linewidth=1.5)
    ax[2].set(title="Learning rate (weight group)", xlabel="optimizer step", ylabel="lr")
    ax[2].ticklabel_format(axis="y", style="sci", scilimits=(-3, -3))

    fig.suptitle(f"CoolerCheck · {TAG} · yolo11s fine-tune · seed {SEED}", color=ink, fontsize=10, x=0.01, ha="left")
    fig.tight_layout()
    fig.savefig(out / "curves.png", facecolor=surface)
    plt.close(fig)


# ---------------------------------------------------------------------------------------------- main
def main() -> None:
    a = parse_args()
    check_seed()
    a.out.mkdir(parents=True, exist_ok=True)
    a.runs.mkdir(parents=True, exist_ok=True)
    if a.dry_run:
        clean_dry_run(a.out)
    print(f"[setup] tag {TAG} · seed {SEED} · out {a.out} · data {a.data} · dry_run {a.dry_run}", flush=True)

    # 1) dataset: prepared train/valid (Test Set absent) + split.json + data.yaml in results/train
    data_yaml = ensure_dataset(a.data, a.out, fraction=a.fraction if a.dry_run else None,
                               synthetic=a.dry_run, strict=not a.dry_run)

    import torch
    import ultralytics
    from ultralytics import YOLO, settings

    try:
        settings.update({"sync": False})  # no analytics from the rented machine
    except Exception:  # noqa: BLE001
        pass
    seed_everything(SEED)
    device = a.device or ("0" if torch.cuda.is_available() else "cpu")
    os.chdir(a.runs)  # yolo11s.pt and the AMP-check weights download here, not into the repo
    model = YOLO(a.model)
    base_sha = sha256_file(Path(model.ckpt_path)) if getattr(model, "ckpt_path", None) else None
    name = "dryrun" if a.dry_run else "coolercheck_yolo11s"

    baseline_index = min(BASELINE_EPOCH, a.epochs) - 1  # dry run (1 epoch) copies epoch 1 so every file exists
    cfg = {
        "tag": TAG, "base_model": BASE_MODEL, "base_model_sha256": base_sha, "method": "finetune", "seed": SEED,
        "epochs": a.epochs, "batch_size": a.batch, "learning_rate": a.lr0, "optimizer": "AdamW", "lrf": 0.01,
        "image_size": a.imgsz, "imgsz": a.imgsz, "nbs": a.nbs, "gpus": 1, "device": device,
        "conf_threshold": 0.25, "conf_threshold_status": "default · val_eval.py selects it on the Validation Set",
        "selected_checkpoint": "best.pt",
        "selected_by": "Ultralytics fitness on the Validation Set (0.1·mAP50 + 0.9·mAP50-95) · Test Set never used",
        "baseline_checkpoint": "baseline.pt", "baseline_epoch": baseline_index + 1,
        "nms_iou": 0.7, "max_det": 300, "raw_min_conf": 0.10,
        "classes": {"0": "coca-cola", "1": "fanta", "2": "sprite"},
        "data": {"train_images": len(read_json(a.out / "split.json")["train"]),
                 "val_images": len(read_json(a.out / "split.json")["val"]), "data_yaml": "data.yaml"},
        "cache": a.cache, "workers": a.workers, "deterministic": True, "time_arg": None,
        "max_train_minutes_guard": a.max_train_minutes,
        "ultralytics": ultralytics.__version__, "torch": torch.__version__,
        "dry_run": a.dry_run, "started_utc": utc_iso(T0),
    }
    write_json(a.out / "train-config.json", cfg)

    log = EvidenceLogger(a.out, baseline_index, a.max_train_minutes, a.dry_run)
    log.open()
    for event in ("on_train_start", "on_train_epoch_start", "on_train_batch_end", "on_model_save",
                  "on_fit_epoch_end"):
        model.add_callback(event, getattr(log, event))

    # 2) train · NO `time=` · fresh run every time (exist_ok overwrites the run dir)
    t_train = time.time()
    try:
        model.train(
            data=str(data_yaml), epochs=a.epochs, imgsz=a.imgsz, batch=a.batch, device=device, workers=a.workers,
            seed=SEED, deterministic=True, optimizer="AdamW", lr0=a.lr0, lrf=0.01, cos_lr=False, nbs=a.nbs,
            warmup_epochs=1 if a.dry_run else 3, close_mosaic=0 if a.dry_run else 10, patience=100,
            cache=False if a.cache == "none" else a.cache, fraction=1.0, val=True, save=True,
            project=str(a.runs), name=name, exist_ok=True, plots=not a.dry_run, verbose=True,
        )
    finally:
        log.close()
    train_seconds = round(time.time() - t_train, 1)
    trainer = model.trainer

    # 3) release assets in results/train/weights (sha256 must reach the heartbeat before teardown)
    wdir = a.out / "weights"
    best_src = trainer.best if Path(trainer.best).exists() else trainer.last
    shutil.copyfile(best_src, wdir / "best.pt")
    if log.baseline is None:
        raise SystemExit("baseline.pt was not copied — training ended before the baseline epoch")
    files = [{"name": n, "sha256": sha256_file(wdir / n), "bytes": (wdir / n).stat().st_size}
             for n in ("best.pt", "baseline.pt")]

    epochs_done = len(log.logged_epochs)
    write_json(a.out / "model-card.json", {
        "tag": TAG, "base_model": BASE_MODEL, "train_seconds": train_seconds, "best_epoch": log.best_epoch,
        "files": files,
        "baseline_epoch": log.baseline["epoch"], "epochs_completed": epochs_done, "image_size": a.imgsz,
        "classes": ["coca-cola", "fanta", "sprite"], "seed": SEED,
    })
    cfg.update({"epochs_completed": epochs_done, "stopped_early_by_guard": log.stopped_early,
                "best_epoch": log.best_epoch, "actual_lr0": log.lr0_actual, "train_seconds": train_seconds,
                "optimizer_steps": log.step, "finished_utc": utc_iso()})
    write_json(a.out / "train-config.json", cfg)
    plot_curves(a.out, log.baseline["epoch"], log.best_epoch)

    print(f"[done] {epochs_done} epochs · {log.step} optimizer steps · best epoch {log.best_epoch} · "
          f"train {train_seconds / 60:.1f} min · total {(time.time() - T0) / 60:.1f} min", flush=True)
    for f in files:
        print(f"[asset] {f['name']} {f['bytes']} bytes sha256 {f['sha256']}", flush=True)
    print(f"[next] python ai/train/val_eval.py --out {a.out}" + (" --data " + str(a.data) if a.dry_run else ""),
          flush=True)


if __name__ == "__main__":
    main()
