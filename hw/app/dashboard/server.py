#!/usr/bin/env python3
"""Live Training Dashboard · data server (stdlib only, read-only on every file it touches).

Three roles, one file:

  remote   run ON THE RENTED MACHINE, bound to 127.0.0.1 only (reach it through an SSH tunnel).
           GET /state -> nvidia-smi of every GPU (cached <= 2 s) · ~/hw/PHASE · nonce · short sha of
           ~/evidence HEAD · train-log.csv / val-log.csv · eval progress of baseline_predictions.jsonl and
           predictions.jsonl. It never writes anything (the recorder hashes ~/hw/results and ~/evidence).
               python3 dashboard/server.py remote --port 8765

  local    run ON OUR MACHINE. Serves index.html and the latest Vast.ai shot made by capture.py
           (dashboard/runtime/vast_latest.jpg), and proxies /state to the tunnel.
               ssh -N -L 8765:127.0.0.1:8765 -p <PORT> root@<HOST> &
               python3 dashboard/server.py local --port 8770 --remote http://127.0.0.1:8765
           then open http://127.0.0.1:8770/

  sample   our machine, no rented machine needed: same page with generated example data
           (2 GPUs, falling loss curves, eval at ~150/200). Used to check the layout and capture.py.
               python3 dashboard/server.py sample --port 8770

Inputs of the remote role (flags or environment): HW_DIR (~/hw) · EVIDENCE_DIR (~/evidence) · NONCE (or the
file ~/hw/NONCE) · STUDENT_TAG (hw-19a-c1ox9l). No key or password is read or served.
"""
import argparse
import csv
import json
import math
import os
import random
import subprocess
import threading
import time
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
RUNTIME = HERE / "runtime"                       # capture.py writes vast_latest.jpg here (gitignored)
DEFAULT_TAG = "hw-19a-c1ox9l"
MAX_TRAIN_POINTS = 600                           # train-log.csv is downsampled to this many points
SMI_QUERY = "index,name,uuid,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu"


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def num(v):
    try:
        f = float(v)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


# ----------------------------------------------------------------------------------------- remote role
class Remote:
    def __init__(self, hw_dir: Path, evidence_dir: Path, nonce: str, tag: str):
        self.hw, self.ev, self.nonce_arg, self.tag = hw_dir, evidence_dir, nonce, tag
        self.lock = threading.Lock()
        self.smi_cache = (0.0, None)
        self.csv_cache = {}                       # path -> (mtime, size, parsed)

    def nonce(self) -> str:
        if self.nonce_arg:
            return self.nonce_arg
        p = self.hw / "NONCE"
        return p.read_text().strip() if p.exists() else ""

    def phase(self) -> str:
        try:
            return (self.hw / "PHASE").read_text().strip() or "?"
        except OSError:
            return "?"

    def evidence_sha(self) -> str:
        try:
            r = subprocess.run(["git", "-C", str(self.ev), "log", "-1", "--format=%h %cI"],
                               capture_output=True, text=True, timeout=3)
            return r.stdout.strip()
        except (OSError, subprocess.SubprocessError):
            return ""

    def gpus(self):
        with self.lock:
            t, cached = self.smi_cache
            if cached is not None and time.time() - t < 2.0:
                return cached
            out = {"at": utc_now(), "gpus": [], "error": None}
            try:
                r = subprocess.run(["nvidia-smi", f"--query-gpu={SMI_QUERY}", "--format=csv,noheader,nounits"],
                                   capture_output=True, text=True, timeout=4)
                for row in csv.reader(r.stdout.strip().splitlines()):
                    row = [c.strip() for c in row]
                    if len(row) < 8:
                        continue
                    out["gpus"].append({"index": int(row[0]), "name": row[1], "uuid": row[2][-8:],
                                        "util": num(row[3]), "mem_used": num(row[4]), "mem_total": num(row[5]),
                                        "power": num(row[6]), "temp": num(row[7])})
                if r.returncode != 0:
                    out["error"] = (r.stderr or "nvidia-smi failed").strip()[:200]
            except (OSError, subprocess.SubprocessError) as e:
                out["error"] = str(e)[:200]
            self.smi_cache = (time.time(), out)
            return out

    def _csv(self, path: Path):
        try:
            st = path.stat()
        except OSError:
            return []
        hit = self.csv_cache.get(path)
        if hit and hit[0] == st.st_mtime and hit[1] == st.st_size:
            return hit[2]
        rows = []
        with open(path, newline="", encoding="utf-8", errors="replace") as fh:
            for r in csv.DictReader(fh):
                rows.append(r)
        self.csv_cache[path] = (st.st_mtime, st.st_size, rows)
        return rows

    def train(self):
        d = self.hw / "results" / "train"
        tr = [(num(r.get("step")), num(r.get("train_loss")), num(r.get("epoch"))) for r in self._csv(d / "train-log.csv")]
        tr = [x for x in tr if x[0] is not None and x[1] is not None]
        if len(tr) > MAX_TRAIN_POINTS:                       # bucket mean keeps the shape of the curve
            k = len(tr) / MAX_TRAIN_POINTS
            buckets = [tr[int(i * k):int((i + 1) * k)] for i in range(MAX_TRAIN_POINTS)]
            tr = [(b[-1][0], sum(x[1] for x in b) / len(b), b[-1][2]) for b in buckets if b]
        va = [(num(r.get("step")), num(r.get("epoch")), num(r.get("val_loss")), num(r.get("val_metric")))
              for r in self._csv(d / "val-log.csv")]
        va = [x for x in va if x[0] is not None]
        epochs = None
        try:
            epochs = json.loads((d / "train-config.json").read_text()).get("epochs")
        except (OSError, ValueError, AttributeError):
            pass
        return {"train": [[s, l, e] for s, l, e in tr], "val": [list(x) for x in va], "epochs": epochs,
                "metric_name": "mAP50 (val)"}

    def eval(self):
        q = self.hw / "results" / "quality"
        total = 0
        for man in (self.hw / "hidden_eval" / "manifest.csv", q / "manifest.csv"):
            if man.exists():
                with open(man, newline="", encoding="utf-8") as fh:
                    total = sum(1 for r in csv.DictReader(fh) if (r.get("id") or "").strip())
                break
        runs = []
        for name, label in (("baseline_predictions.jsonl", "baseline"), ("predictions.jsonl", "trained")):
            p = q / name
            run = {"name": name, "label": label, "exists": p.exists(), "done": 0, "errors": 0, "upstreams": {}}
            if p.exists():
                ids, ups = set(), Counter()
                with open(p, encoding="utf-8", errors="replace") as fh:
                    for line in fh:
                        try:
                            j = json.loads(line)
                        except ValueError:
                            continue                         # a half-written last line
                        if j.get("id") in ids:
                            continue
                        ids.add(j.get("id"))
                        if j.get("error") is not None or j.get("answer") is None:
                            run["errors"] += 1
                        for u in str(j.get("x_upstream") or "none").split(","):
                            ups[u.strip() or "none"] += 1
                run["done"], run["upstreams"] = len(ids), dict(sorted(ups.items()))
            runs.append(run)
        return {"total": total, "runs": runs}

    def state(self):
        return {"source": "remote", "at": utc_now(), "tag": self.tag, "nonce": self.nonce(), "phase": self.phase(),
                "evidence_sha": self.evidence_sha(), "smi": self.gpus(), "train": self.train(), "eval": self.eval()}


# ----------------------------------------------------------------------------------------- sample role
class Sample:
    """Deterministic-looking example data that moves with the wall clock (so a timelapse of it changes)."""

    def __init__(self, tag: str):
        self.tag, self.t0 = tag, time.time()

    def state(self):
        el = time.time() - self.t0
        rnd = random.Random(int(el // 2))
        steps_total, epochs = 2400, 15
        step = min(steps_total, 400 + int(el * 8))
        train = []
        for s in range(1, step + 1, 4):
            loss = 1.15 * math.exp(-s / 700) + 0.55 + 0.05 * math.sin(s / 17) * math.exp(-s / 1500)
            train.append([s, round(loss, 4), 1 + s * epochs // steps_total])
        val = []
        for e in range(1, epochs + 1):
            s = e * steps_total // epochs
            if s > step:
                break
            vl = 1.2 * math.exp(-s / 800) + 0.62 + (0.02 * (e - 10) if e > 10 else 0)
            val.append([s, e, round(vl, 4), round(0.93 - 0.55 * math.exp(-s / 500), 4)])
        gpus = []
        for i, base in ((0, 96), (1, 41)):
            util = max(0, min(100, base + rnd.randint(-4, 3)))
            gpus.append({"index": i, "name": "NVIDIA GeForce RTX 4090", "uuid": f"sample0{i}", "util": util,
                         "mem_used": 17890 + rnd.randint(-300, 300) if i == 0 else 6120 + rnd.randint(-200, 200),
                         "mem_total": 24564, "power": 300 + util, "temp": 55 + util // 6})
        done = min(200, 150 + int(el / 5))
        runs = [{"name": "baseline_predictions.jsonl", "label": "baseline", "exists": True, "done": 200, "errors": 0,
                 "upstreams": {"127.0.0.1:8101": 50, "127.0.0.1:8102": 50, "127.0.0.1:8201": 50, "127.0.0.1:8202": 50}},
                {"name": "predictions.jsonl", "label": "trained", "exists": True, "done": done, "errors": 0,
                 "upstreams": {"127.0.0.1:8101": done - 3 * (done // 4), "127.0.0.1:8102": done // 4,
                               "127.0.0.1:8201": done // 4, "127.0.0.1:8202": done // 4}}]
        return {"source": "sample", "at": utc_now(), "tag": self.tag, "nonce": "samplenonce1",
                "phase": "train" if step < steps_total else "eval", "evidence_sha": "abc1234 (sample)",
                "smi": {"at": utc_now(), "gpus": gpus, "error": None},
                "train": {"train": train, "val": val, "epochs": epochs, "metric_name": "mAP50 (val)"},
                "eval": {"total": 200, "runs": runs}}


# ----------------------------------------------------------------------------------------- HTTP
def make_handler(role, provider, remote_url):
    class H(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):  # quiet: one poll every 2 s would flood the terminal
            pass

        def _send(self, code, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path in ("/state", "/api/state"):
                if provider is not None:
                    data = provider.state()
                else:
                    try:
                        with urllib.request.urlopen(remote_url.rstrip("/") + "/state", timeout=4) as r:
                            data = json.loads(r.read().decode("utf-8"))
                    except Exception as e:  # tunnel down: the page shows it instead of stale numbers
                        data = {"source": "remote", "at": utc_now(), "error": f"tunnel: {e}"[:200]}
                vast = RUNTIME / "vast_latest.json"
                if role != "remote":
                    try:
                        data["vast"] = json.loads(vast.read_text())
                    except (OSError, ValueError):
                        data["vast"] = None
                return self._send(200, json.dumps(data).encode(), "application/json")
            if role == "remote":
                return self._send(404, b"remote role serves /state only", "text/plain")
            if path in ("/", "/index.html"):
                return self._send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
            if path == "/vast_latest.jpg":
                p = RUNTIME / "vast_latest.jpg"
                if p.exists():
                    return self._send(200, p.read_bytes(), "image/jpeg")
            return self._send(404, b"not found", "text/plain")

    return H


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("role", choices=["remote", "local", "sample"])
    ap.add_argument("--host", default="127.0.0.1", help="bind address (keep 127.0.0.1; use an SSH tunnel)")
    ap.add_argument("--port", type=int, default=None, help="remote 8765 · local/sample 8770")
    ap.add_argument("--remote", default="http://127.0.0.1:8765", help="local role: tunnel end of the remote role")
    ap.add_argument("--hw-dir", default=os.environ.get("HW_DIR", str(Path.home() / "hw")))
    ap.add_argument("--evidence-dir", default=os.environ.get("EVIDENCE_DIR", str(Path.home() / "evidence")))
    ap.add_argument("--nonce", default=os.environ.get("NONCE", ""))
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", DEFAULT_TAG))
    a = ap.parse_args()
    port = a.port or (8765 if a.role == "remote" else 8770)
    provider = None
    if a.role == "remote":
        provider = Remote(Path(a.hw_dir).expanduser(), Path(a.evidence_dir).expanduser(), a.nonce, a.tag)
    elif a.role == "sample":
        provider = Sample(a.tag)
    srv = ThreadingHTTPServer((a.host, port), make_handler(a.role, provider, a.remote))
    print(f"[dashboard] role={a.role} http://{a.host}:{port}/" + ("state" if a.role == "remote" else ""), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
