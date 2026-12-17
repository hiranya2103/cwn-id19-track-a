#!/usr/bin/env python3
"""CoolerCheck · closed-loop load generator (README "การวัด Serving" · track A · tag hw-19a-c1ox9l)

Run ON the rented machine, always against NGINX http://127.0.0.1:8080 (so every request has a request_id
in nginx_access.log). One config per call; start the layout first with ai/serve/cluster.sh:

    bash ai/serve/cluster.sh up c1 && python ai/loadgen/loadgen.py --config c1
    bash ai/serve/cluster.sh up c2 && python ai/loadgen/loadgen.py --config c2
    bash ai/serve/cluster.sh up c3 && python ai/loadgen/loadgen.py --config c3
    python ai/loadgen/failover.py                       # after c3 (uses the c3 capacity)
    python ai/loadgen/loadgen.py --print-order 10       # first 10 ids of ORDER (step C1), sends nothing

Protocol (fixed by the README · do not change for the real run):
  data        images of hidden_eval/ in ORDER (sha256 of f"{NONCE}:{id}"), sent as the original file (no resize)
  users       closed loop, think time 0: send -> wait for the whole answer -> send the next one at once
              user u (from 0) sends its request j (from 0, per level) with ORDER[(u + j) % len(ORDER)]
  levels      N = 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 in this order
  one level   warm-up 10 s (not counted) + 60 s measured; users start no new request after 70 s,
              requests already sent are followed to their end (counted when they STARTED in the window)
  stop        after 2 levels in a row that do not pass the SLO, or after the last level
  SLO         p95 of latency_ms <= 1000 ms and error rate < 1 %   (problem 10 section 8)
  timeout     60 s per request · error = HTTP not 200, timeout, connection failure (status 0)

Output: one line per request - every request this script sends, warm-up and errors included - appended to
$SERVING_DIR/loadgen_raw.jsonl (never truncated). Fields (README "รูปแบบของไฟล์ผล"):
  tag config n run user item_id request_id x_upstream status error level_start t_start t_first t_end
  + j (request number of the user in this level) and latency_ms (= t_end - t_start, from the same strings)
  request_id / x_upstream are copied from the X-Request-Id / X-Upstream headers NGINX sends back (null
  when no header came back) - never made up here. Times are UTC with milliseconds, e.g. 2026-12-20T08:15:30.123Z.
  `run` = 1 + the runs of the same (config, n) already in the file; hw_checker uses run 1, so a config that
  already has records is refused unless --allow-rerun is given.
After the ladder, summary.json is rebuilt from the whole raw file with summarize.py (same code decides PASS
here, so the printed result and summary.json cannot differ).

Inputs (flags or environment; the API key is never printed or written anywhere):
  NONCE            12 characters a-z 0-9 (checked against the tag and SEED 1606438874)
  AI_API_KEY       or API_KEY, else read from $HW_ENV (default ~/hw/.env)
  STUDENT_TAG      default hw-19a-c1ox9l
  HW_DIR           default ~/hw  ->  hidden_eval/ + hidden_eval/manifest.csv · results/serving/

Only the Python standard library is needed (uvloop is used when installed). Each level forks worker
processes (1 per 32 users, at most min(16, CPUs)); each runs its users on one asyncio loop with one
keep-alive connection per user.
"""
import argparse
import asyncio
import csv
import hashlib
import json
import math
import multiprocessing as mp
import os
import re
import resource
import signal
import sys
import threading
import time
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import summarize as S  # noqa: E402  (same folder)

HW_DIR = S.HW_DIR
SERVING_DIR = S.SERVING_DIR
HW_ENV = os.environ.get("HW_ENV", os.path.join(HW_DIR, ".env"))
DEFAULT_TAG = "hw-19a-c1ox9l"
DEFAULT_SEED = 1606438874                 # DESIGN.md section 7 · = int(sha256(NONCE)[:8], 16)
DEFAULT_URL = "http://127.0.0.1:8080"
DETECT_PATH = "/v1/detect"
LADDER = [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256]
TIMEOUT_S = 60.0
STOP_AFTER_FAILS = 2
USERS_PER_PROC = 32
BOUNDARY = "----CoolerCheckLoadgen7d41c9a2e8b5f03"
IMAGE_EXT = (".jpg", ".jpeg", ".png")
NS_PER_MS = 1_000_000


def say(*a):
    print(*a, flush=True)


# =====================================================================================
# 1. inputs: nonce, ORDER, images, key
# =====================================================================================
def order_ids(ids, nonce):
    """README: ORDER = sorted(IDS, key=lambda i: sha256(f"{NONCE}:{i}"))"""
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def check_nonce(nonce, tag):
    if not re.fullmatch(r"[a-z0-9]{12}", nonce or ""):
        raise SystemExit("NONCE must be 12 characters a-z 0-9 (set NONCE=... or --nonce)")
    if not tag.endswith("-" + nonce[:6]):
        raise SystemExit(f"tag {tag} does not end with the first 6 characters of NONCE - wrong NONCE or tag?")
    if tag == DEFAULT_TAG:
        seed = int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)
        if seed != DEFAULT_SEED:
            raise SystemExit(f"sha256(NONCE)[:8] = {seed} != SEED {DEFAULT_SEED} of DESIGN.md - wrong NONCE?")


def read_manifest(path):
    """manifest.csv (id, sha256) -> [(id, sha256)]"""
    if not os.path.isfile(path):
        raise SystemExit(f"manifest not found: {path}")
    with open(path, newline="", encoding="utf-8-sig") as fh:
        rows = list(csv.DictReader(fh))
    if not rows or "id" not in rows[0]:
        raise SystemExit(f"{path}: needs a header with column 'id' (and 'sha256')")
    out = [(r["id"].strip(), (r.get("sha256") or "").strip().lower()) for r in rows if (r.get("id") or "").strip()]
    ids = [i for i, _ in out]
    if len(set(ids)) != len(ids):
        raise SystemExit(f"{path}: duplicate id")
    return out


def find_image_files(images_dir, ids):
    """id -> path of the image file whose name (without extension) is the id."""
    if not os.path.isdir(images_dir):
        raise SystemExit(f"image folder not found: {images_dir}")
    index = {}
    for name in os.listdir(images_dir):
        stem, ext = os.path.splitext(name)
        if ext.lower() in IMAGE_EXT:
            index.setdefault(stem, os.path.join(images_dir, name))
    missing = [i for i in ids if i not in index]
    if missing:
        raise SystemExit(f"{len(missing)} id(s) of the manifest have no image in {images_dir}: {missing[:5]}")
    return {i: index[i] for i in ids}


def load_items(manifest, images_dir, nonce, verify=True):
    """Items in ORDER: [{"id", "path", "filename", "data"}]. sha256 of every file is checked against the manifest."""
    rows = read_manifest(manifest)
    sha = dict(rows)
    paths = find_image_files(images_dir, [i for i, _ in rows])
    items = []
    for i in order_ids(list(sha), nonce):
        with open(paths[i], "rb") as fh:
            data = fh.read()
        if verify and sha[i] and hashlib.sha256(data).hexdigest() != sha[i]:
            raise SystemExit(f"sha256 of {paths[i]} does not match manifest.csv (use the files given at T0)")
        items.append({"id": i, "path": paths[i], "filename": os.path.basename(paths[i]), "data": data})
    if not items:
        raise SystemExit(f"{manifest}: no item")
    return items


def read_key():
    """AI_API_KEY / API_KEY from the environment, else from $HW_ENV. Never printed."""
    key = os.environ.get("AI_API_KEY") or os.environ.get("API_KEY") or ""
    if not key and os.path.isfile(HW_ENV):
        with open(HW_ENV, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line.startswith("export "):
                    line = line[7:].strip()
                for name in ("AI_API_KEY=", "API_KEY="):
                    if line.startswith(name):
                        key = line[len(name):].strip().strip('"').strip("'")
                if key:
                    break
    if not key:
        raise SystemExit(f"no API key: set AI_API_KEY (or put AI_API_KEY=... in {HW_ENV})")
    return key


def parse_url(url):
    """http://host:port[/prefix] -> (host, port, host header, path of /v1/detect)"""
    u = urlsplit(url)
    if u.scheme != "http" or not u.hostname:
        raise SystemExit(f"--url must be http://host:port (got {url})")
    port = u.port or 80
    path = u.path.rstrip("/")
    if not path.endswith(DETECT_PATH):
        path += DETECT_PATH
    return u.hostname, port, f"{u.hostname}:{port}", path


def content_type(filename):
    return "image/png" if filename.lower().endswith(".png") else "image/jpeg"


def build_request(host_header, path, key, filename, data):
    """The whole HTTP/1.1 request (bytes) for one image: multipart field `file`, original bytes, real file name."""
    if BOUNDARY.encode() in data:
        raise SystemExit(f"{filename}: contains the multipart boundary (change BOUNDARY)")
    safe = filename.replace('"', "_").replace("\r", "_").replace("\n", "_")
    body = (f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="{safe}"\r\n'
            f"Content-Type: {content_type(filename)}\r\n\r\n").encode() + data + f"\r\n--{BOUNDARY}--\r\n".encode()
    head = (f"POST {path} HTTP/1.1\r\nHost: {host_header}\r\nAuthorization: Bearer {key}\r\n"
            f"User-Agent: coolercheck-loadgen\r\nAccept: application/json\r\n"
            f"Content-Type: multipart/form-data; boundary={BOUNDARY}\r\nContent-Length: {len(body)}\r\n\r\n").encode()
    return head + body


class Clock:
    """Wall clock (UTC ms) derived from ONE anchor + CLOCK_MONOTONIC (the same clock in every forked process),
    so a clock step during a level cannot bend latencies. Integer nanoseconds -> integer milliseconds."""

    def __init__(self):
        self.wall0 = time.time_ns()
        self.mono0 = time.monotonic_ns()

    def ms(self, mono_ns=None):
        if mono_ns is None:
            mono_ns = time.monotonic_ns()
        return (self.wall0 + (mono_ns - self.mono0)) // NS_PER_MS


class Target:
    """Everything a level needs, prepared once (inherited by the forked workers, never pickled)."""

    def __init__(self, url, items, key, timeout_s=TIMEOUT_S, tag=DEFAULT_TAG):
        self.url = url
        self.host, self.port, host_header, self.path = parse_url(url)
        self.items = items
        self.ids = [it["id"] for it in items]
        self.reqs = [build_request(host_header, self.path, key, it["filename"], it["data"]) for it in items]
        self.timeout_s = timeout_s
        self.tag = tag
        self.clock = Clock()


def add_common_args(ap):
    ap.add_argument("--url", default=DEFAULT_URL, help="NGINX (protocol: http://127.0.0.1:8080)")
    ap.add_argument("--manifest", default=os.path.join(HW_DIR, "hidden_eval", "manifest.csv"))
    ap.add_argument("--images", default=os.path.join(HW_DIR, "hidden_eval"), help="folder of the hidden_eval images")
    ap.add_argument("--nonce", default=os.environ.get("NONCE", ""), help="default $NONCE")
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", DEFAULT_TAG))
    ap.add_argument("--out", default=os.path.join(SERVING_DIR, "loadgen_raw.jsonl"), help="appended, never truncated")
    ap.add_argument("--summary", default=os.path.join(SERVING_DIR, "summary.json"))
    ap.add_argument("--timeout", type=float, default=TIMEOUT_S, help="seconds per request (protocol: 60)")
    ap.add_argument("--procs", type=int, default=0, help=f"worker processes (0 = 1 per {USERS_PER_PROC} users)")
    ap.add_argument("--no-verify", action="store_true", help="skip the sha256 check of the images")
    ap.add_argument("--allow-rerun", action="store_true",
                    help="append another run although this config already has records (hw_checker uses run 1)")


def prepare(a):
    check_nonce(a.nonce, a.tag)
    raise_nofile()
    items = load_items(a.manifest, a.images, a.nonce, verify=not a.no_verify)
    return Target(a.url, items, read_key(), a.timeout, a.tag)


def raise_nofile():
    try:                                             # 1 connection per user
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        want = hard if hard != resource.RLIM_INFINITY else 65536
        if soft < want:
            resource.setrlimit(resource.RLIMIT_NOFILE, (want, hard))
    except (ValueError, OSError):
        pass


# =====================================================================================
# 2. the simulated users (inside forked worker processes)
# =====================================================================================
async def _read_response(reader, h, want_body=False):
    """Read one HTTP/1.1 answer. Fills h (t_first, request_id, x_upstream) as soon as they are known.
    -> (status, server_closes_connection, body bytes or None when want_body is False)"""
    first = await reader.read(1)
    if not first:
        raise ConnectionResetError("connection closed before the answer")
    h["t_first"] = time.monotonic_ns()
    head = first + await reader.readuntil(b"\r\n\r\n")
    lines = head.decode("latin-1").split("\r\n")
    status = int(lines[0].split(" ", 2)[1])
    hdr = {}
    for ln in lines[1:]:
        k, sep, v = ln.partition(":")
        if sep:
            hdr[k.strip().lower()] = v.strip()
    h["request_id"] = hdr.get("x-request-id")
    h["x_upstream"] = hdr.get("x-upstream")
    closes = hdr.get("connection", "").lower() == "close"
    parts = []
    if "content-length" in hdr:
        parts.append(await reader.readexactly(int(hdr["content-length"])))
    elif "chunked" in hdr.get("transfer-encoding", "").lower():
        while True:
            size = int((await reader.readline()).split(b";")[0].strip() or b"0", 16)
            if size == 0:
                while (await reader.readline()) not in (b"\r\n", b"\n", b""):
                    pass                             # trailers
                break
            parts.append((await reader.readexactly(size + 2))[:-2])
    else:                                            # body ends when the server closes
        while True:
            chunk = await reader.read(65536)
            if not chunk:
                break
            parts.append(chunk)
        closes = True
    return status, closes, (b"".join(parts) if want_body else None)


async def _exchange(conn, req, h, host, port, want_body=False):
    """Send one request on the user's keep-alive connection (opened when needed).
    -> (status, closes, body or None). Also used by ai/eval/hidden_eval.py (want_body=True)."""
    if conn[1] is None:
        conn[0], conn[1] = await asyncio.open_connection(host, port)
    h["connected"] = True
    conn[1].write(req)
    await conn[1].drain()
    return await _read_response(conn[0], h, want_body)


def _drop(conn):
    if conn[1] is not None:
        try:
            conn[1].transport.abort()
        except Exception:
            pass
    conn[0] = conn[1] = None


async def _user(u, w, stop, out):
    """One closed-loop user. Appends (user, j, item_index, t_start, t_first, t_end, status, request_id,
    x_upstream, error) per request; times are integer epoch ms (t_first/t_end None when they did not happen)."""
    delay = (w["t0_ns"] - time.monotonic_ns()) / 1e9
    if delay > 0:
        await asyncio.sleep(delay)
    clock, end_ms, timeout = w["clock"], w["end_ms"], w["timeout"]
    reqs, n_items, host, port = w["reqs"], len(w["reqs"]), w["host"], w["port"]
    conn = [None, None]
    j = 0
    while not stop.is_set():
        m0 = time.monotonic_ns()
        t_start = clock.ms(m0)
        if t_start >= end_ms:                        # same integer-ms rule as the counting window
            break
        idx = (u + j) % n_items
        h = {"t_first": None, "request_id": None, "x_upstream": None, "connected": conn[1] is not None}
        status, err, t_end = 0, None, None
        try:
            status, closes, _ = await asyncio.wait_for(_exchange(conn, reqs[idx], h, host, port), timeout)
            t_end = clock.ms()
            if closes:
                _drop(conn)
            if status != 200:
                err = f"http_{status}"
        except asyncio.TimeoutError:
            status, err = 0, "timeout"
            _drop(conn)
        except (OSError, EOFError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError,
                IndexError) as exc:
            status = 0
            err = ("connection_error: " if h["connected"] else "connect_error: ") + type(exc).__name__
            _drop(conn)
        tf = clock.ms(h["t_first"]) if h["t_first"] is not None else None
        out.append((u, j, idx, t_start, tf, t_end, status, h["request_id"], h["x_upstream"], err))
        j += 1
        if err and not h["connected"]:
            await asyncio.sleep(0.05)                # NGINX itself unreachable: do not spin thousands of times/s
    _drop(conn)


def _run_async(make_coro):
    try:
        import uvloop                                # optional
    except ImportError:
        uvloop = None
    if uvloop is not None and hasattr(asyncio, "Runner"):
        with asyncio.Runner(loop_factory=uvloop.new_event_loop) as runner:
            return runner.run(make_coro())
    return asyncio.run(make_coro())


def _worker_main(pipe, uids, w):
    """Forked worker: runs its users on one event loop, sends back every record (also on Ctrl-C/errors)."""
    out = []
    try:
        async def main():
            stop = asyncio.Event()
            loop = asyncio.get_running_loop()
            try:                                     # Ctrl-C: no new request, finish the ones on the way
                loop.add_signal_handler(signal.SIGINT, stop.set)
                loop.add_signal_handler(signal.SIGTERM, stop.set)
            except (NotImplementedError, RuntimeError):
                pass
            await asyncio.gather(*(_user(u, w, stop, out) for u in uids))
        _run_async(main)
        pipe.send(("ok", out))
    except BaseException as exc:                     # the parent must never wait forever
        try:
            pipe.send(("error", f"{type(exc).__name__}: {exc}", out))
        except Exception:
            pass
    finally:
        pipe.close()


# =====================================================================================
# 3. one level (also used by failover.py: duration 90 s and an event at 30 s)
# =====================================================================================
class _Interrupt:
    """First Ctrl-C: stop after the requests on the way (they are still written). Second: abort."""

    def __init__(self):
        self.hit = False
        self.old = None

    def __enter__(self):
        def handler(signum, frame):
            if self.hit:
                raise KeyboardInterrupt
            self.hit = True
            say("\n[loadgen] Ctrl-C: no new request; waiting for the requests on the way (Ctrl-C again = abort)")
        try:
            self.old = signal.signal(signal.SIGINT, handler)
        except ValueError:                           # not the main thread
            self.old = None
        return self

    def __exit__(self, *exc):
        if self.old is not None:
            signal.signal(signal.SIGINT, self.old)
        return False


def run_level(t, n_users, duration_s, procs=0, event=None, interrupt=None):
    """Shoot one level. event = (second, fn) -> fn() runs in a thread at that second after the level start
    and returns a dict. -> dict(level_start_ms, end_ms, records, event, interrupted, worker_errors)"""
    procs = procs or min(max(1, math.ceil(n_users / USERS_PER_PROC)), max(1, min(16, os.cpu_count() or 1)))
    procs = max(1, min(procs, n_users))
    ctx = mp.get_context("fork")
    t0_ns = time.monotonic_ns() + int((0.3 + 0.03 * procs) * 1e9)   # time for the forks to start
    level_start_ms = t.clock.ms(t0_ns)
    end_ms = level_start_ms + int(round(duration_s * 1000))
    w = {"t0_ns": t0_ns, "end_ms": end_ms, "clock": t.clock, "timeout": t.timeout_s,
         "reqs": t.reqs, "host": t.host, "port": t.port}
    workers = []
    for k in range(procs):
        parent, child = ctx.Pipe(duplex=False)
        p = ctx.Process(target=_worker_main, args=(child, list(range(k, n_users, procs)), w), daemon=True)
        p.start()
        child.close()
        workers.append((p, parent))
    ev_box = {}
    ev_thread = None
    if event is not None:                            # thread only after the forks
        at_s, fn = event

        def ev_run():
            time.sleep(max(0.0, (t0_ns + int(at_s * 1e9) - time.monotonic_ns()) / 1e9))
            try:
                ev_box.update(fn() or {})
            except Exception as exc:
                ev_box.update(error=f"{type(exc).__name__}: {exc}")
        ev_thread = threading.Thread(target=ev_run, daemon=True)
        ev_thread.start()
    records, errors = [], []
    deadline = time.monotonic() + (t0_ns - time.monotonic_ns()) / 1e9 + duration_s + t.timeout_s + 60
    interrupted = False
    try:
        for p, parent in workers:
            while not parent.poll(0.5):
                if interrupt is not None and interrupt.hit and not interrupted:
                    interrupted = True
                    for q, _ in workers:             # workers got SIGINT from the terminal too; make sure
                        if q.is_alive():
                            os.kill(q.pid, signal.SIGTERM)
                if time.monotonic() > deadline or not p.is_alive() and not parent.poll(0):
                    break
            if parent.poll(0):
                got = parent.recv()
                records.extend(got[-1])
                if got[0] != "ok":
                    errors.append(got[1])
            else:
                errors.append(f"worker pid {p.pid} sent nothing (exit code {p.exitcode})")
            p.join(5)
    except KeyboardInterrupt:
        for p, _ in workers:
            if p.is_alive():
                p.kill()
        raise
    finally:
        for p, _ in workers:
            if p.is_alive():
                p.kill()
    if ev_thread is not None:
        ev_thread.join(120)
    if interrupt is not None and interrupt.hit:
        interrupted = True
    return {"level_start_ms": level_start_ms, "end_ms": end_ms, "records": records, "event": ev_box or None,
            "interrupted": interrupted, "worker_errors": errors, "procs": procs}


def to_lines(t, config, n, run, level):
    """Worker tuples -> loadgen_raw.jsonl dicts (sorted by t_start)."""
    ls = S.iso_ms(level["level_start_ms"])
    out = []
    for (u, j, idx, ts, tf, te, status, rid, ups, err) in sorted(level["records"], key=lambda r: (r[3], r[0], r[1])):
        out.append({
            "tag": t.tag, "config": config, "n": n, "run": run, "user": u, "j": j, "item_id": t.ids[idx],
            "request_id": rid, "x_upstream": ups, "status": status, "error": err,
            "level_start": ls, "t_start": S.iso_ms(ts), "t_first": S.iso_ms(tf), "t_end": S.iso_ms(te),
            "latency_ms": (te - ts) if te is not None else None,
        })
    return out


def append_lines(path, lines):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "a", encoding="utf-8") as fh:
        for d in lines:
            fh.write(json.dumps(d, ensure_ascii=False, separators=(", ", ": ")) + "\n")
        fh.flush()
        os.fsync(fh.fileno())


def existing_runs(path):
    """{(config, n): highest run} already in loadgen_raw.jsonl"""
    runs = {}
    if not os.path.exists(path):
        return runs
    for r in S.read_raw(path):
        k = (r.get("config"), int(r.get("n", 0)))
        runs[k] = max(runs.get(k, 0), int(r.get("run", 0)))
    return runs


def upstream_ports(lines):
    ports = {}
    for d in lines:
        for p in re.findall(r":(\d+)", d.get("x_upstream") or ""):
            ports[p] = ports.get(p, 0) + 1
    return dict(sorted(ports.items()))


def check_layout(config, ports):
    """c1/c2 = only port 8101 · c3 = both GPU groups (81xx and 82xx). Warn only."""
    seen = set(ports)
    if not seen:
        return "no X-Upstream header came back"
    if config in ("c1", "c2") and seen != {"8101"}:
        return f"{config} should use only port 8101, saw {sorted(seen)} - is the right layout up (cluster.sh up {config})?"
    if config == "c3" and not (any(p.startswith("81") for p in seen) and any(p.startswith("82") for p in seen)):
        return f"c3 should use ports 81xx and 82xx, saw {sorted(seen)} - is cluster.sh up c3 running?"
    return None


def fmt_level(config, n, run, st, ports):
    return (f"[{config}] N={n:<4d} run={run}  {'PASS' if st['pass'] else 'FAIL'}  counted={st['requests']} "
            f"ok={st['ok']} err={st['errors']} ({st['error_rate_pct']}%)  p50={st['p50_ms']} p95={st['p95_ms']} "
            f"p99={st['p99_ms']} max={st['max_ms']} ms  thr={st['throughput_rps']} rps  sent={st['sent_total']}"
            + (f"  errors={st['error_kinds']}" if st["error_kinds"] else "")
            + f"\n          upstream ports (all requests): {ports}")


# =====================================================================================
# 4. command line: the capacity ladder of one config
# =====================================================================================
def main(argv=None):
    ap = argparse.ArgumentParser(description="CoolerCheck closed-loop load generator (see the top of this file)")
    ap.add_argument("--config", choices=["c1", "c2", "c3"], help="layout that is up now (cluster.sh up <config>)")
    add_common_args(ap)
    ap.add_argument("--levels", default=",".join(map(str, LADDER)), help="protocol: " + ",".join(map(str, LADDER)))
    ap.add_argument("--warmup", type=int, default=S.WARMUP_S, help="seconds (protocol: 10)")
    ap.add_argument("--measure", type=int, default=S.MEASURE_S, help="seconds (protocol: 60)")
    ap.add_argument("--stop-after-fails", type=int, default=STOP_AFTER_FAILS, help="protocol: 2")
    ap.add_argument("--pause", type=float, default=5.0, help="seconds of rest between levels")
    ap.add_argument("--print-order", type=int, metavar="K", help="print the first K ids of ORDER and exit")
    a = ap.parse_args(argv)

    if a.print_order:
        check_nonce(a.nonce, a.tag)
        for i in order_ids([i for i, _ in read_manifest(a.manifest)], a.nonce)[:a.print_order]:
            print(i)
        return 0
    if not a.config:
        ap.error("--config c1|c2|c3 is required")
    levels = [int(x) for x in a.levels.split(",") if x.strip()]
    if not levels or any(n < 1 for n in levels):
        ap.error("--levels: positive integers")
    off = []
    if levels != LADDER:
        off.append(f"levels {levels}")
    if (a.warmup, a.measure) != (S.WARMUP_S, S.MEASURE_S):
        off.append(f"warm-up/measure {a.warmup}/{a.measure} s")
    if a.stop_after_fails != STOP_AFTER_FAILS:
        off.append(f"stop after {a.stop_after_fails} fails")
    if a.timeout != TIMEOUT_S:
        off.append(f"timeout {a.timeout:g} s")
    if a.url != DEFAULT_URL:
        off.append(f"url {a.url}")

    runs = existing_runs(a.out)
    if any(c == a.config for c, _ in runs) and not a.allow_rerun:
        raise SystemExit(f"{a.out} already has records of {a.config}. hw_checker uses run 1 of every level; "
                         f"add --allow-rerun to append run 2 (all runs must stay in the file).")
    t = prepare(a)
    say(f"[loadgen] {a.config} -> {t.url}{DETECT_PATH if not t.url.endswith(DETECT_PATH) else ''}  tag={t.tag}  "
        f"items={len(t.items)} (ORDER starts {t.ids[0]})  levels={levels}")
    say(f"[loadgen] level = warm-up {a.warmup} s + measured {a.measure} s · timeout {a.timeout:g} s · "
        f"PASS = p95 <= {S.SLO_P95_MS} ms and errors < {S.SLO_ERROR_PCT} % · stop after {a.stop_after_fails} FAIL in a row")
    say(f"[loadgen] raw -> {a.out}")
    if off:
        say(f"[loadgen] WARNING: not the README protocol ({'; '.join(off)}) - test run only")

    fails, done = 0, []
    with _Interrupt() as intr:
        for i, n in enumerate(levels):
            run = runs.get((a.config, n), 0) + 1
            level = run_level(t, n, a.warmup + a.measure, a.procs, interrupt=intr)
            lines = to_lines(t, a.config, n, run, level)
            append_lines(a.out, lines)
            st = S.level_stats(lines, level["level_start_ms"], a.warmup, a.measure)
            say(fmt_level(a.config, n, run, st, upstream_ports(lines)))
            warn = check_layout(a.config, upstream_ports(lines))
            if warn:
                say(f"          WARNING: {warn}")
            if level["worker_errors"]:
                say(f"          WARNING: worker problems: {level['worker_errors']}")
            done.append((n, run, st["pass"]))
            if level["interrupted"]:
                say("[loadgen] interrupted - the requests sent so far are written; the ladder stops here")
                break
            fails = 0 if st["pass"] else fails + 1
            if fails >= a.stop_after_fails:
                say(f"[loadgen] {fails} levels in a row failed -> stop")
                break
            if i + 1 < len(levels):
                time.sleep(a.pause)

    tl_path = os.path.join(os.path.dirname(os.path.abspath(a.out)), "failover_timeline.json")
    doc = S.build_summary(S.read_raw(a.out), S.load_timeline(tl_path), tag=t.tag,
                          warmup_s=a.warmup, measure_s=a.measure)
    S.write_json(a.summary, doc)
    cap = doc[a.config]["capacity"]
    say(f"[loadgen] summary -> {a.summary}")
    say(f"CAPACITY {a.config}: {cap} users (largest N that passes in run 1)  levels: "
        + " ".join(f"{n}{'' if r == 1 else f'(run {r})'}={'PASS' if p else 'FAIL'}" for n, r, p in done))
    return 0


if __name__ == "__main__":
    sys.exit(main())
