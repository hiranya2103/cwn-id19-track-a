#!/usr/bin/env python3
"""CoolerCheck · measure the hidden evaluation set (README "การวัดคุณภาพบนชุดวัดผลลับ" · track A · hw-19a-c1ox9l)

Run ON the rented machine in phase `eval`, through NGINX of layout c3 (http://127.0.0.1:8080, never an upstream):

    MODEL_PATH=/root/hw/results/train/weights/baseline.pt bash ai/serve/cluster.sh up c3
    python ai/eval/hidden_eval.py --model baseline       # -> results/quality/baseline_predictions.jsonl
    bash ai/serve/cluster.sh up c3                       # best.pt (default MODEL_PATH)
    python ai/eval/hidden_eval.py --model trained        # -> results/quality/predictions.jsonl

Protocol:
  - every id of hidden_eval/manifest.csv, sent in ORDER = sorted(ids, key=sha256(f"{NONCE}:{id}")) - the same
    function as loadgen.py - with 4 requests at the same time (4 workers take the next id of ORDER)
  - 1 request per id. Nothing is ever sent again: a failed id (HTTP not 200 · over 60 s · answer that cannot be
    read) is written with `error` and `answer` = null. The output file is refused if it already exists
    (--resume continues a file that was cut, sending only the ids that are not in it yet).
  - the image is sent as the original file (multipart field `file`, no resize); prompt/imgsz/conf_threshold come
    from the server (train-config.json), so both runs use the same values; the script checks that every answer
    has the same conf_threshold and imgsz.
  - answer = boxes with conf >= raw.conf_threshold per class (coca-cola -> cola), the same function
    (ai/train/common.py answer_from_raw) as val_predictions.jsonl.

One line per id (README "schema ของ predictions.jsonl"):
  tag id model request_id x_upstream t_send t_recv status raw answer error
request_id / x_upstream are copied from the X-Request-Id / X-Upstream headers NGINX sends back (null if absent).
Lines are written as soon as each answer arrives (fsync), then the file is rewritten in ORDER at the end.

Inputs (flags or environment; the API key is never printed or written): NONCE · AI_API_KEY (or $HW_ENV)
· HW_DIR (default ~/hw: hidden_eval/ + hidden_eval/manifest.csv -> results/quality/) · STUDENT_TAG.
Only the Python standard library is needed.
"""
import argparse
import asyncio
import json
import os
import sys
import time
import urllib.error
import urllib.request
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
AI = os.path.dirname(HERE)
for _p in (os.path.join(AI, "loadgen"), os.path.join(AI, "train")):
    if _p not in sys.path:
        sys.path.insert(0, _p)
import loadgen as L  # noqa: E402  (ai/loadgen/loadgen.py: ORDER, manifest, key, HTTP)
import summarize as S  # noqa: E402  (ai/loadgen/summarize.py: UTC ms strings)

try:                                                   # the same answer function as val_predictions.jsonl
    from common import answer_from_raw  # noqa: E402  (ai/train/common.py)
except Exception:                                      # pragma: no cover - same code, kept in sync
    _KEY = {"coca-cola": "cola", "fanta": "fanta", "sprite": "sprite"}

    def answer_from_raw(raw):
        if not isinstance(raw, dict) or not isinstance(raw.get("boxes"), list) or raw.get("conf_threshold") is None:
            return None
        thr = round(float(raw["conf_threshold"]) * 10000)
        out = {"cola": 0, "fanta": 0, "sprite": 0}
        for b in raw["boxes"]:
            k = _KEY.get(b.get("cls"))
            if k is not None and round(float(b["conf"]) * 10000) >= thr:
                out[k] += 1
        return out

QUALITY_DIR = os.environ.get("QUALITY_DIR", os.path.join(L.HW_DIR, "results", "quality"))
OUT_NAME = {"baseline": "baseline_predictions.jsonl", "trained": "predictions.jsonl"}
MODEL_FILE = {"baseline": "baseline.pt", "trained": "best.pt"}
CONCURRENCY = 4
FIELDS = ("tag", "id", "model", "request_id", "x_upstream", "t_send", "t_recv", "status", "raw", "answer", "error")


# ---------------------------------------------------------------- answer checking
def check_raw(raw):
    """README track A raw: boxes [{cls, conf, xyxy}] (conf >= 0.10) · conf_threshold 0.10-0.90 · imgsz.
    -> None when usable, else the reason (the line then gets error + answer null)."""
    if not isinstance(raw, dict):
        return "answer is not a JSON object"
    boxes, thr, imgsz = raw.get("boxes"), raw.get("conf_threshold"), raw.get("imgsz")
    if not isinstance(boxes, list):
        return "no boxes list"
    if not isinstance(thr, (int, float)) or isinstance(thr, bool) or not 0.10 <= thr <= 0.90:
        return f"conf_threshold {thr!r} is not 0.10-0.90"
    if not isinstance(imgsz, int) or isinstance(imgsz, bool) or imgsz <= 0:
        return f"imgsz {imgsz!r} is not a positive integer"
    for k, b in enumerate(boxes):
        if not isinstance(b, dict) or not isinstance(b.get("cls"), str):
            return f"box {k}: no cls"
        c = b.get("conf")
        if not isinstance(c, (int, float)) or isinstance(c, bool) or not 0 <= c <= 1:
            return f"box {k}: conf {c!r} is not 0-1"
        xy = b.get("xyxy")
        if not isinstance(xy, list) or len(xy) != 4 or not all(isinstance(v, (int, float)) for v in xy):
            return f"box {k}: xyxy is not 4 numbers"
    return None


def make_line(tag, model, item_id, rid, ups, t_send, t_recv, status, body, err):
    raw, answer = None, None
    if err is None and status == 200:
        try:
            raw = json.loads(body.decode("utf-8"))
        except (ValueError, UnicodeDecodeError, AttributeError) as exc:
            err = f"bad_answer: not JSON ({type(exc).__name__})"
        else:
            why = check_raw(raw)
            if why:
                err = f"bad_answer: {why}"
            else:
                answer = answer_from_raw(raw)
                if answer is None:
                    err = "bad_answer: cannot count the boxes"
    elif err is None:
        err = f"http_{status}"
        try:                                       # keep the error body when it is JSON (e.g. {"detail": ...})
            j = json.loads((body or b"").decode("utf-8"))
            if isinstance(j, dict) and j.get("detail"):
                err += f": {str(j['detail'])[:200]}"
        except (ValueError, UnicodeDecodeError):
            pass
    if not isinstance(raw, dict):
        raw = None
    return {"tag": tag, "id": item_id, "model": model, "request_id": rid, "x_upstream": ups,
            "t_send": S.iso_ms(t_send), "t_recv": S.iso_ms(t_recv), "status": status,
            "raw": raw, "answer": answer, "error": err}


# ---------------------------------------------------------------- sending
async def _worker(t, todo, model, timeout, write):
    conn = [None, None]
    while todo:
        idx = todo.pop(0)
        h = {"t_first": None, "request_id": None, "x_upstream": None, "connected": conn[1] is not None}
        status, err, body = 0, None, None
        t_send = t.clock.ms()
        try:
            status, closes, body = await asyncio.wait_for(
                L._exchange(conn, t.reqs[idx], h, t.host, t.port, want_body=True), timeout)
            if closes:
                L._drop(conn)
        except asyncio.TimeoutError:
            status, err = 0, f"timeout: no complete answer in {timeout:g} s"
            L._drop(conn)
        except (OSError, EOFError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError,
                IndexError) as exc:
            status = 0
            err = ("connection_error: " if h["connected"] else "connect_error: ") + f"{type(exc).__name__}: {exc}"[:300]
            L._drop(conn)
        t_recv = t.clock.ms()
        write(make_line(t.tag, model, t.ids[idx], h["request_id"], h["x_upstream"], t_send, t_recv, status, body, err))
    L._drop(conn)


def send_all(t, indexes, model, concurrency, timeout, write):
    todo = list(indexes)                             # in ORDER; the workers take the next one (asyncio: no lock)

    async def main():
        await asyncio.gather(*(_worker(t, todo, model, timeout, write) for _ in range(min(concurrency, len(todo)))))
    L._run_async(main)


# ---------------------------------------------------------------- files
def read_lines(path):
    out = []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for no, line in enumerate(fh, 1):
                line = line.strip()
                if not line:
                    continue
                try:
                    out.append(json.loads(line))
                except ValueError:
                    raise SystemExit(f"{path}:{no}: not JSON - fix or move the file before --resume")
    return out


def rewrite_in_order(path, lines, ids):
    """Rewrite the file with one line per id, in ORDER (atomic)."""
    by_id = {d["id"]: d for d in lines}
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as fh:
        for i in ids:
            if i in by_id:
                fh.write(json.dumps(by_id[i], ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def served_model(urls):
    """'model' of /health of the detector processes (informative check that the right checkpoint is served).
    Only GET /health - the predictions themselves always go through NGINX."""
    seen = {}
    for u in urls:
        try:
            with urllib.request.urlopen(u, timeout=2) as r:
                seen[u] = json.loads(r.read().decode()).get("model")
        except Exception:
            continue
    return seen


def require_gateway(url, key, tries=8):
    """Stop before the first image when NGINX / key / detectors are not right: every id may be sent once only, so a
    dead gateway would turn the whole set into errors for good. GET /v1/detect (no image) -> 405 from a live detector."""
    req = urllib.request.Request(url.rstrip("/") + L.DETECT_PATH, headers={"Authorization": f"Bearer {key}"})
    for _ in range(tries):                           # least_conn: several tries reach several detectors
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                code = r.status
        except urllib.error.HTTPError as exc:
            code = exc.code
        except OSError as exc:
            raise SystemExit(f"gateway check failed: {url}: {exc} - no image was sent (run cluster.sh up c3 first)")
        if code != 405:
            raise SystemExit(f"gateway check failed: HTTP {code} (401 = wrong AI_API_KEY, 502 = detectors down) "
                             "- no image was sent")


def verify(lines, ids, model, tag):
    """-> list of problems of the finished file (README: 1 line per id of manifest.csv, no duplicate)."""
    bad = []
    got = [d.get("id") for d in lines]
    dup = [i for i, c in Counter(got).items() if c > 1]
    missing = sorted(set(ids) - set(got))
    extra = sorted(set(got) - set(ids))
    if dup:
        bad.append(f"duplicate ids: {dup[:5]}")
    if missing:
        bad.append(f"{len(missing)} ids of manifest.csv missing: {missing[:5]}")
    if extra:
        bad.append(f"{len(extra)} ids not in manifest.csv: {extra[:5]}")
    for d in lines:
        if set(d) != set(FIELDS):
            bad.append(f"{d.get('id')}: fields {sorted(d)}")
            break
        if d["model"] != model or d["tag"] != tag:
            bad.append(f"{d['id']}: model/tag {d['model']}/{d['tag']}")
            break
        if (d["answer"] is None) != (d["error"] is not None):
            bad.append(f"{d['id']}: answer and error do not agree")
            break
    return bad


def main(argv=None):
    ap = argparse.ArgumentParser(description="CoolerCheck hidden evaluation set -> predictions.jsonl (see top of file)")
    ap.add_argument("--model", required=True, choices=["baseline", "trained"],
                    help="which checkpoint the c3 servers run now: baseline.pt or best.pt")
    ap.add_argument("--url", default=L.DEFAULT_URL, help="NGINX of layout c3 (protocol: http://127.0.0.1:8080)")
    ap.add_argument("--manifest", default=os.path.join(L.HW_DIR, "hidden_eval", "manifest.csv"))
    ap.add_argument("--images", default=os.path.join(L.HW_DIR, "hidden_eval"), help="folder of the hidden_eval images")
    ap.add_argument("--nonce", default=os.environ.get("NONCE", ""), help="default $NONCE")
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", L.DEFAULT_TAG))
    ap.add_argument("--out", default=None, help="default results/quality/baseline_predictions.jsonl | predictions.jsonl")
    ap.add_argument("--concurrency", type=int, default=CONCURRENCY, help="protocol: 4")
    ap.add_argument("--timeout", type=float, default=L.TIMEOUT_S, help="seconds per request (protocol: 60)")
    ap.add_argument("--resume", action="store_true", help="continue a cut file: send only the ids not in it yet")
    ap.add_argument("--no-verify", action="store_true", help="skip the sha256 check of the images")
    ap.add_argument("--health-urls", default="http://127.0.0.1:8101/health,http://127.0.0.1:8201/health",
                    help="GET /health of these to check the served checkpoint ('' = no check)")
    ap.add_argument("--no-model-check", action="store_true", help="do not stop when /health shows another model")
    a = ap.parse_args(argv)

    out = a.out or os.path.join(QUALITY_DIR, OUT_NAME[a.model])
    off = []
    if a.concurrency != CONCURRENCY:
        off.append(f"concurrency {a.concurrency}")
    if a.timeout != L.TIMEOUT_S:
        off.append(f"timeout {a.timeout:g} s")
    if a.url != L.DEFAULT_URL:
        off.append(f"url {a.url}")
    if a.concurrency < 1:
        ap.error("--concurrency must be >= 1")

    have = read_lines(out)
    if have and not a.resume:
        raise SystemExit(f"{out} already has {len(have)} lines. Every id is sent once only: use --resume to finish a "
                         f"cut file, or move the file away if this is really a new measurement.")

    L.check_nonce(a.nonce, a.tag)
    L.raise_nofile()
    items = L.load_items(a.manifest, a.images, a.nonce, verify=not a.no_verify)
    t = L.Target(a.url, items, L.read_key(), a.timeout, a.tag)
    ids = t.ids                                        # ORDER

    seen = served_model([u for u in a.health_urls.split(",") if u.strip()])
    want = MODEL_FILE[a.model]
    wrong = {u: m for u, m in seen.items() if m and m != want}
    if seen:
        L.say(f"[eval] /health model: {seen}")
    if wrong and not a.no_model_check:
        raise SystemExit(f"--model {a.model} expects {want} but the servers run {wrong}. Restart c3 with the right "
                         f"MODEL_PATH (or --no-model-check).")

    done = {d.get("id") for d in have}
    if have:
        bad_old = [d.get("id") for d in have if d.get("model") != a.model or d.get("id") not in set(ids)]
        if bad_old:
            raise SystemExit(f"{out}: lines of another model or not in manifest.csv: {bad_old[:5]}")
    todo = [k for k, i in enumerate(ids) if i not in done]
    L.say(f"[eval] model={a.model} -> {t.url}  items={len(ids)} (ORDER starts {ids[0]})  "
          f"to send={len(todo)}  concurrency={a.concurrency}  out={out}")
    if off:
        L.say(f"[eval] WARNING: not the README protocol ({'; '.join(off)}) - test run only")

    if todo:
        require_gateway(a.url, L.read_key())
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    lines = list(have)
    t0 = time.monotonic()
    fh = open(out, "a", encoding="utf-8", newline="\n")

    def write(d):                                      # called on the event loop thread only
        fh.write(json.dumps(d, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
        lines.append(d)
        n = len(lines) - len(have)
        if n % 50 == 0 or n == len(todo):
            L.say(f"[eval] {n}/{len(todo)} sent · errors {sum(1 for x in lines if x['error'])} · "
                  f"{time.monotonic() - t0:.0f} s")

    try:
        if todo:
            send_all(t, todo, a.model, a.concurrency, a.timeout, write)
    finally:
        fh.close()
    rewrite_in_order(out, lines, ids)

    final = read_lines(out)
    errs = [d for d in final if d["error"]]
    thr = sorted({(d["raw"] or {}).get("conf_threshold") for d in final if d["raw"]} - {None})
    imgsz = sorted({(d["raw"] or {}).get("imgsz") for d in final if d["raw"]} - {None})
    ports = Counter(p for d in final for p in [(d.get("x_upstream") or "").rsplit(":", 1)[-1]] if p)
    L.say(f"[eval] wrote {out}: {len(final)} lines · ok {len(final) - len(errs)} · errors {len(errs)} "
          f"{dict(Counter(e['error'].split(':')[0] for e in errs))}")
    L.say(f"[eval] conf_threshold {thr} · imgsz {imgsz} · upstream ports {dict(sorted(ports.items()))} · "
          f"no request_id: {sum(1 for d in final if not d['request_id'])}")
    problems = verify(final, ids, a.model, t.tag)
    if len(thr) > 1 or len(imgsz) > 1:
        problems.append(f"answers do not share one conf_threshold/imgsz: {thr} / {imgsz}")
    if problems:
        for p in problems:
            L.say(f"[eval] PROBLEM: {p}")
        return 1
    L.say(f"[eval] OK: 1 line per id of manifest.csv ({len(ids)}), in ORDER, no duplicate")
    return 0


if __name__ == "__main__":
    sys.exit(main())
