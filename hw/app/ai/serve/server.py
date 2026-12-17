"""CoolerCheck detector (GPU mode) - FastAPI + YOLO11s + micro-batching.

Adapted from LAB 6 (lab6_microbatch_lb/server.py). API contract: hw/docs/DESIGN.md section 3.

    POST /v1/detect   multipart field `file` (original JPG/PNG, not resized)
        200 {"boxes": [{"cls": "coca-cola", "conf": 0.9134, "xyxy": [x1, y1, x2, y2]}, ...],
             "conf_threshold": 0.xx, "imgsz": 1280, "server": "gpu0-8101"}
            boxes = EVERY box with conf >= 0.10 (not only >= conf_threshold); the web counts
            boxes with conf >= conf_threshold itself. xyxy = pixels of the original image.
        400 unreadable image · 401 missing/wrong key · 413 too large · 500 inference failed
        503 model not ready / worker dead
    GET /health       200 {"status": "ready", ...} after model load + warm-up (503 otherwise)

One process = one GPU (CUDA_VISIBLE_DEVICES is set by cluster.sh, so the process always uses cuda:0).
ONE worker thread owns the model (load, warm-up, every inference). Requests go into a queue:
    MAX_BATCH=1  : one image per model call            (layout c1)
    MAX_BATCH=N  : take every waiting image (<= N) into one call; if fewer than N,
                   wait at most MAX_WAIT_MS for more   (layouts c2 / c3 · default 32 / 5 ms)

Environment (all optional except the key):
    API_KEY or AI_API_KEY   bearer key (required · never written in any committed file)
    MODEL_PATH              best.pt | baseline.pt            (default best.pt)
    TRAIN_CONFIG            path of train-config.json        (default: next to MODEL_PATH, or ../train/)
    CONF_THRESHOLD · IMGSZ  override train-config.json       (fallback 0.25 · 1280)
    MAX_BATCH · MAX_WAIT_MS micro-batching                   (default 32 · 5)
    PORT · HOST             listen address when run as `python server.py` (default 8101 · 127.0.0.1)
    SERVER_ID               value of "server" in answers     (default gpu<GPU_GROUP>-<PORT>)
    GPU_GROUP               0 | 1 (only used for the default SERVER_ID)
    HALF                    1 = FP16 on CUDA                 (default 1; ignored on CPU)
    DEVICE                  force device, e.g. cpu           (default cuda:0 if available)
    GPU_MEM_FRACTION        per-process share of GPU memory  (0 = no limit; 4 processes per GPU -> 0.22)
    MAX_UPLOAD_MB           413 above this                   (default 20)
    WARMUP_BATCHES          batch sizes warmed at start, e.g. "1,2,4,8,16,32" (default powers of 2 + MAX_BATCH)

Run (one process):  API_KEY=... MODEL_PATH=best.pt PORT=8101 python server.py
"""
import asyncio
import hmac
import json
import logging
import math
import os
import queue
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

log = logging.getLogger("detector")
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"),
                    format="%(asctime)s.%(msecs)03d %(levelname)s %(message)s", datefmt="%Y-%m-%dT%H:%M:%S")

# ---------------------------------------------------------------- config
BOX_MIN_CONF = 0.10                     # contract: every box with conf >= 0.10 is returned
NMS_CONF = 0.09                         # ultralytics keeps conf > thres; filter to >= 0.10 afterwards
TARGET_CLASSES = ("coca-cola", "fanta", "sprite")
CLASS_ALIASES = {"cocacola": "coca-cola", "coca-cola": "coca-cola", "coke": "coca-cola", "cola": "coca-cola",
                 "fanta": "fanta", "sprite": "sprite"}

MODEL_PATH = os.environ.get("MODEL_PATH", "best.pt")
API_KEY = os.environ.get("API_KEY") or os.environ.get("AI_API_KEY") or ""
PORT = int(os.environ.get("PORT", "8101"))
HOST = os.environ.get("HOST", "127.0.0.1")
GPU_GROUP = os.environ.get("GPU_GROUP", "0")
SERVER_ID = os.environ.get("SERVER_ID") or f"gpu{GPU_GROUP}-{PORT}"
MAX_BATCH = int(os.environ.get("MAX_BATCH", "32"))
MAX_WAIT_MS = float(os.environ.get("MAX_WAIT_MS", "5"))
MAX_UPLOAD_BYTES = int(float(os.environ.get("MAX_UPLOAD_MB", "20")) * 1024 * 1024)
GPU_MEM_FRACTION = float(os.environ.get("GPU_MEM_FRACTION", "0") or "0")
HALF = os.environ.get("HALF", "1") not in ("0", "false", "no", "")
DEVICE = os.environ.get("DEVICE", "")


def _find_train_config():
    explicit = os.environ.get("TRAIN_CONFIG")
    if explicit:
        p = Path(explicit)
        if not p.is_file():
            raise SystemExit(f"TRAIN_CONFIG={explicit} does not exist")
        return p
    m = Path(MODEL_PATH).resolve().parent
    for p in (m / "train-config.json", m.parent / "train-config.json", m.parent / "train" / "train-config.json"):
        if p.is_file():
            return p
    return None


def _load_settings():
    cfg_path = _find_train_config()
    cfg = {}
    if cfg_path is not None:
        cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    conf_thr = os.environ.get("CONF_THRESHOLD") or cfg.get("conf_threshold")
    imgsz = os.environ.get("IMGSZ") or cfg.get("imgsz")
    if conf_thr is None:
        conf_thr = 0.25
        log.warning("conf_threshold not in env or train-config.json - using fallback %.2f", conf_thr)
    if imgsz is None:
        imgsz = 1280
        log.warning("imgsz not in env or train-config.json - using fallback %d", imgsz)
    conf_thr, imgsz = round(float(conf_thr), 4), int(imgsz)
    if not 0.10 <= conf_thr <= 0.90:
        raise SystemExit(f"conf_threshold must be 0.10..0.90, got {conf_thr}")
    if imgsz < 32 or imgsz % 32:
        raise SystemExit(f"imgsz must be a positive multiple of 32, got {imgsz}")
    return conf_thr, imgsz, (str(cfg_path) if cfg_path else None)


CONF_THRESHOLD, IMGSZ, TRAIN_CONFIG_PATH = _load_settings()

if not API_KEY:
    raise SystemExit("API_KEY (or AI_API_KEY) is not set")
if not 1 <= MAX_BATCH <= 256:
    raise SystemExit(f"MAX_BATCH must be 1..256, got {MAX_BATCH}")
if MAX_WAIT_MS < 0:
    raise SystemExit(f"MAX_WAIT_MS must be >= 0, got {MAX_WAIT_MS}")
MODE = "single" if MAX_BATCH == 1 else "micro"


def _class_name(raw: str) -> str:
    """Dataset name -> contract name (coca-cola | fanta | sprite); other names pass through unchanged."""
    key = str(raw).strip().lower().replace("_", "-").replace(" ", "-")
    return CLASS_ALIASES.get(key, CLASS_ALIASES.get(key.replace("-", ""), str(raw)))


def _warmup_sizes():
    spec = os.environ.get("WARMUP_BATCHES", "").strip()
    if spec:
        sizes = {int(s) for s in spec.split(",") if s.strip()}
    else:
        sizes = {2 ** k for k in range(int(math.log2(MAX_BATCH)) + 1)} | {MAX_BATCH}
    return sorted(s for s in sizes if 1 <= s <= MAX_BATCH)


# ---------------------------------------------------------------- inference worker
class Job:
    __slots__ = ("image", "loop", "future", "t_enqueue", "request_id")

    def __init__(self, image, loop, request_id):
        self.image = image
        self.loop = loop
        self.future = loop.create_future()
        self.t_enqueue = time.perf_counter()
        self.request_id = request_id


class InferenceWorker(threading.Thread):
    """The only thread that ever touches the model."""

    def __init__(self):
        super().__init__(name="inference-worker", daemon=True)
        self.jobs: "queue.Queue[Job | None]" = queue.Queue()
        self.ready = threading.Event()
        self.error: str | None = None
        self.device = None
        self.half = False
        self.model = None
        self.names: dict[int, str] = {}
        self.warmup_ms: dict[int, float] = {}
        self.precision_kw: dict = {}
        self.calls = 0
        self.images = 0

    def _predict(self, images):
        return self.model.predict(images, imgsz=IMGSZ, conf=NMS_CONF, device=self.device,
                                  max_det=300, verbose=False, **self.precision_kw)

    def _load_and_warmup(self):
        import torch
        from ultralytics import YOLO

        self.device = DEVICE or ("cuda:0" if torch.cuda.is_available() else "cpu")
        self.half = HALF and self.device.startswith("cuda")
        if self.half:                                # ultralytics >= 8.4 renamed half -> quantize (half warns per call)
            from ultralytics.cfg import DEFAULT_CFG_DICT
            self.precision_kw = {"quantize": 16} if "quantize" in DEFAULT_CFG_DICT else {"half": True}
        if self.device.startswith("cuda") and 0 < GPU_MEM_FRACTION < 1:
            torch.cuda.set_per_process_memory_fraction(GPU_MEM_FRACTION, 0)
        self.model = YOLO(MODEL_PATH)
        self.model.to(self.device)
        self.names = {int(k): _class_name(v) for k, v in dict(self.model.names).items()}
        missing = [c for c in TARGET_CLASSES if c not in self.names.values()]
        if missing:
            log.warning("model classes %s do not include %s (ok only for a smoke test with a COCO model)",
                        sorted(set(self.names.values()))[:10], missing)
        dummy = np.random.default_rng(0).integers(0, 255, (1080, 1920, 3), dtype=np.uint8)
        self._predict([dummy])                       # first call builds the predictor (+ CUDA init)
        for n in _warmup_sizes():
            t0 = time.perf_counter()
            self._predict([dummy] * n)
            self.warmup_ms[n] = round((time.perf_counter() - t0) * 1000, 2)
        log.info("ready server=%s device=%s half=%s model=%s imgsz=%d conf_threshold=%.4f max_batch=%d "
                 "max_wait_ms=%s warmup_ms=%s", SERVER_ID, self.device, self.half, MODEL_PATH, IMGSZ,
                 CONF_THRESHOLD, MAX_BATCH, MAX_WAIT_MS, self.warmup_ms)

    def _take_batch(self):
        first = self.jobs.get()                      # block until there is work
        if first is None:
            return None
        batch = [first]
        if MAX_BATCH > 1:
            deadline = time.perf_counter() + MAX_WAIT_MS / 1000.0
            while len(batch) < MAX_BATCH:
                try:                                 # everything already waiting comes out at once,
                    remaining = deadline - time.perf_counter()   # then wait up to the deadline
                    job = self.jobs.get_nowait() if remaining <= 0 else self.jobs.get(timeout=remaining)
                except queue.Empty:
                    break
                if job is None:
                    self.jobs.put(None)
                    break
                batch.append(job)
        return batch

    def _boxes(self, res, w, h):
        b = res.boxes
        if b is None or len(b) == 0:
            return []
        xyxy = b.xyxy.float().cpu().numpy()
        confs = b.conf.float().cpu().numpy()
        clss = b.cls.cpu().numpy().astype(int)
        out = []
        for (x1, y1, x2, y2), p, c in zip(xyxy, confs, clss):
            p = float(p)
            if p < BOX_MIN_CONF:
                continue
            out.append({
                "cls": self.names.get(int(c), str(int(c))),
                "conf": round(p, 4),
                "xyxy": [round(min(max(float(x1), 0.0), w), 1), round(min(max(float(y1), 0.0), h), 1),
                         round(min(max(float(x2), 0.0), w), 1), round(min(max(float(y2), 0.0), h), 1)],
            })
        out.sort(key=lambda d: d["conf"], reverse=True)
        return out

    def run(self):
        try:
            self._load_and_warmup()
        except Exception as exc:                     # reported by lifespan -> process exits
            self.error = f"{type(exc).__name__}: {exc}"
            self.ready.set()
            return
        self.ready.set()
        while True:
            batch = self._take_batch()
            if batch is None:
                return
            t0 = time.perf_counter()
            try:
                results = self._predict([j.image for j in batch])
                model_ms = round((time.perf_counter() - t0) * 1000, 2)
                self.calls += 1
                self.images += len(batch)
                for job, res in zip(batch, results):
                    h, w = job.image.shape[:2]
                    out = {
                        "boxes": self._boxes(res, w, h),
                        "conf_threshold": CONF_THRESHOLD,
                        "imgsz": IMGSZ,
                        "server": SERVER_ID,
                    }
                    meta = {"batch_size": len(batch), "queue_ms": round((t0 - job.t_enqueue) * 1000, 2),
                            "model_ms": model_ms}
                    job.loop.call_soon_threadsafe(_resolve, job.future, (out, meta), None)
            except Exception as exc:
                log.exception("inference failed for batch of %d", len(batch))
                for job in batch:
                    job.loop.call_soon_threadsafe(_resolve, job.future, None, exc)


def _resolve(future, value, exc):
    if future.done():                                # client went away
        return
    if exc is not None:
        future.set_exception(exc)
    else:
        future.set_result(value)


worker = InferenceWorker()


# ---------------------------------------------------------------- HTTP
@asynccontextmanager
async def lifespan(app: FastAPI):
    worker.start()
    await asyncio.to_thread(worker.ready.wait)       # port opens only after warm-up
    if worker.error:
        raise RuntimeError(f"model startup failed: {worker.error}")
    yield
    worker.jobs.put(None)


app = FastAPI(title="CoolerCheck detector", lifespan=lifespan)


def _key_ok(request: Request) -> bool:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return scheme.lower() == "bearer" and hmac.compare_digest(token.strip().encode(), API_KEY.encode())


@app.middleware("http")
async def auth_before_body(request: Request, call_next):
    # NGINX checks the key first; the upstream checks it again (DESIGN.md section 3) before reading the body
    if request.url.path.startswith("/v1/") and not _key_ok(request):
        return JSONResponse({"detail": "missing or invalid API key"}, status_code=401,
                            headers={"WWW-Authenticate": "Bearer"})
    return await call_next(request)


def _worker_ok() -> bool:
    return worker.ready.is_set() and worker.error is None and worker.is_alive()


@app.get("/health")
async def health():
    ok = _worker_ok()
    body = {
        "status": "ready" if ok else "not_ready",
        "server": SERVER_ID,
        "model": os.path.basename(MODEL_PATH),
        "device": worker.device,
        "half": worker.half,
        "mode": MODE,
        "max_batch": MAX_BATCH,
        "max_wait_ms": MAX_WAIT_MS if MAX_BATCH > 1 else 0,
        "imgsz": IMGSZ,
        "conf_threshold": CONF_THRESHOLD,
        "box_min_conf": BOX_MIN_CONF,
        "train_config": TRAIN_CONFIG_PATH,
        "classes": [worker.names[k] for k in sorted(worker.names)],
        "warmup_ms": worker.warmup_ms,
        "queue_len": worker.jobs.qsize(),
        "calls": worker.calls,
        "images": worker.images,
    }
    return JSONResponse(body, status_code=200 if ok else 503)


def _decode(data: bytes):
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


@app.post("/v1/detect")
async def detect(request: Request, file: UploadFile = File(...)):
    if not _worker_ok():
        raise HTTPException(status_code=503, detail="model not ready")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="file too large")
    image = await asyncio.to_thread(_decode, data) if data else None
    if image is None:
        raise HTTPException(status_code=400, detail="file is not a readable image")
    rid = request.headers.get("x-request-id", "")
    job = Job(image, asyncio.get_running_loop(), rid)
    worker.jobs.put(job)
    try:
        out, meta = await job.future
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"inference failed: {type(exc).__name__}")
    log.info("detect rid=%s file=%s boxes=%d batch=%d queue_ms=%s model_ms=%s", rid, file.filename,
             len(out["boxes"]), meta["batch_size"], meta["queue_ms"], meta["model_ms"])
    # timing goes in headers so the body stays exactly the DESIGN.md section 3 schema
    headers = {"X-Batch-Size": str(meta["batch_size"]), "X-Queue-Ms": str(meta["queue_ms"]),
               "X-Model-Ms": str(meta["model_ms"]), "X-Server": SERVER_ID}
    return JSONResponse(out, headers=headers)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="warning", access_log=False)
