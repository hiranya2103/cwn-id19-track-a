#!/usr/bin/env python3
"""CoolerCheck · loadgen_raw.jsonl -> summary.json (README "การวัด Serving" · track A · tag hw-19a-c1ox9l)

Uses ONLY loadgen_raw.jsonl (+ failover_timeline.json for the stop time), with the same definitions as
hw_checker, so every number can be recomputed from the raw file:

  level          = records with the same (config, n, run); its start = `level_start`
  counted        = records whose t_start is in [level_start + 10 s, level_start + 70 s)
                   (a request that starts inside the window and ends after it is still counted)
  error          = status != 200 (HTTP error, timeout and connection failure are written with status 0)
  error_rate_pct = counted errors / counted requests x 100
  latency_ms     = t_end - t_start (both UTC strings with milliseconds)
  p95 / p5       = nearest rank on the counted successful requests: xs sorted, xs[ceil(q x len(xs)) - 1]
  throughput_rps = counted successful requests / 60
  pass           = p95_ms <= 1000 and error_rate_pct < 1 (compared as integers: errors x 100 < requests)
  capacity       = largest n with a passing level in run 1 (hw_checker uses the first run) · none passes = 0
  failover       = errors of the requests whose t_start (relative to t0) is in [0, 30) · [30, 40) · [40, 90);
                   a request that started before 30 s and had not finished when the upstream was stopped
                   (stop_utc of failover_timeline.json) belongs to [30, 40) · pass = errors_40_90 == 0

    python summarize.py                                   # default files in $SERVING_DIR (~/hw/results/serving)
    python summarize.py --raw loadgen_raw.jsonl --out summary.json --timeline failover_timeline.json
    python summarize.py --check summary.json              # recompute and compare with an existing summary.json

Only the Python standard library is needed. loadgen.py and failover.py import this file, so the stop rule of
the ladder and summary.json can never disagree.
"""
import argparse
import json
import math
import os
import sys
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

HW_DIR = os.environ.get("HW_DIR", os.path.join(os.path.expanduser("~"), "hw"))
SERVING_DIR = os.environ.get("SERVING_DIR", os.path.join(HW_DIR, "results", "serving"))
TAG = os.environ.get("STUDENT_TAG", "hw-19a-c1ox9l")

SLO_P95_MS = 1000            # problem 10 section 8: p95 of latency_ms <= 1,000 ms
SLO_ERROR_PCT = 1            # ... and error rate < 1 %
WARMUP_S = 10                # README: warm-up 10 s (not counted) + 60 s measured
MEASURE_S = 60
FAILOVER_WINDOWS = ((0, 30), (30, 40), (40, 90))
FAILOVER_STOP_S = 30
CONFIGS = ("c1", "c2", "c3")

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


# ---------------------------------------------------------------- time
def utc_ms(text):
    """'2026-12-20T08:15:30.123Z' -> integer epoch milliseconds (None stays None). Exact, no float."""
    if text is None:
        return None
    s = str(text).strip()
    if s.endswith("Z") or s.endswith("z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return (dt - _EPOCH) // timedelta(milliseconds=1)


def iso_ms(ms):
    """integer epoch milliseconds -> '2026-12-20T08:15:30.123Z' (exact, no float)."""
    if ms is None:
        return None
    sec, rem = divmod(int(ms), 1000)
    return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S") + f".{rem:03d}Z"


# ---------------------------------------------------------------- statistics
def nearest_rank(sorted_values, q):
    """README: xs sorted ascending, p(q) = xs[ceil(q x len(xs)) - 1] · None when there is no value."""
    if not sorted_values:
        return None
    k = max(1, math.ceil(q * len(sorted_values)))
    return sorted_values[k - 1]


def is_error(rec):
    return rec.get("status") != 200 or rec.get("error") not in (None, "")


def latency_ms(rec):
    """t_end - t_start in ms from the UTC strings (what hw_checker can recompute)."""
    a, b = utc_ms(rec.get("t_start")), utc_ms(rec.get("t_end"))
    return None if a is None or b is None else b - a


def level_stats(records, level_start_ms=None, warmup_s=WARMUP_S, measure_s=MEASURE_S,
                slo_p95_ms=SLO_P95_MS, slo_error_pct=SLO_ERROR_PCT):
    """Numbers of ONE level (records of one (config, n, run)). Same definitions as hw_checker."""
    if level_start_ms is None:
        level_start_ms = utc_ms(records[0]["level_start"]) if records else 0
    lo = level_start_ms + warmup_s * 1000
    hi = level_start_ms + (warmup_s + measure_s) * 1000
    counted = [r for r in records if lo <= utc_ms(r["t_start"]) < hi]
    errors = [r for r in counted if is_error(r)]
    lats = sorted(latency_ms(r) for r in counted if not is_error(r))
    ok = len(lats)
    n_req = len(counted)
    p95 = nearest_rank(lats, 0.95)
    # integer comparison (README: compare percentages as integers): errors / requests x 100 < 1  <=>  errors x 100 < requests
    err_ok = n_req > 0 and len(errors) * 100 < slo_error_pct * n_req
    passed = bool(ok) and p95 is not None and p95 <= slo_p95_ms and err_ok
    kinds = {}
    for r in errors:
        k = str(r.get("error") or f"http_{r.get('status')}").split(":")[0]
        kinds[k] = kinds.get(k, 0) + 1
    return {
        "requests": n_req,
        "ok": ok,
        "errors": len(errors),
        "error_rate_pct": round(100.0 * len(errors) / n_req, 4) if n_req else None,
        "throughput_rps": round(ok / measure_s, 4),
        "p50_ms": nearest_rank(lats, 0.50),
        "p95_ms": p95,
        "p99_ms": nearest_rank(lats, 0.99),
        "max_ms": lats[-1] if lats else None,
        "pass": passed,
        "error_kinds": dict(sorted(kinds.items())),
        "sent_total": len(records),
    }


def failover_stats(records, t0_ms=None, stop_ms=None, windows=FAILOVER_WINDOWS):
    """Errors of the failover run in the 3 windows (seconds after t0, by t_start)."""
    if t0_ms is None:
        t0_ms = utc_ms(records[0]["level_start"]) if records else 0
    if stop_ms is None:
        stop_ms = t0_ms + FAILOVER_STOP_S * 1000
    stop_rel = windows[1][0] * 1000                       # 30 s: the planned stop second
    buckets = OrderedDict((f"{a}_{b}", {"requests": 0, "errors": 0}) for a, b in windows)
    outside = 0
    for r in records:
        ts = utc_ms(r["t_start"])
        rel = ts - t0_ms
        te = utc_ms(r.get("t_end"))
        key = None
        if 0 <= rel < stop_rel and (te is None or te > stop_ms):
            key = f"{windows[1][0]}_{windows[1][1]}"         # started before 30 s, still running at the stop
        else:
            for a, b in windows:
                if a * 1000 <= rel < b * 1000:
                    key = f"{a}_{b}"
                    break
        if key is None:
            outside += 1
            continue
        buckets[key]["requests"] += 1
        if is_error(r):
            buckets[key]["errors"] += 1
    out = OrderedDict()
    for k, v in buckets.items():
        out[f"errors_{k}"] = v["errors"]
    for k, v in buckets.items():
        out[f"requests_{k}"] = v["requests"]
    out["requests_outside"] = outside
    out["pass"] = buckets[f"{windows[2][0]}_{windows[2][1]}"]["errors"] == 0
    return out


# ---------------------------------------------------------------- files
def read_raw(path):
    """All records of loadgen_raw.jsonl (a .gz file is read too)."""
    if not os.path.exists(path) and os.path.exists(path + ".gz"):
        path = path + ".gz"
    opener = open
    if path.endswith(".gz"):
        import gzip
        opener = gzip.open
    recs = []
    with opener(path, "rt", encoding="utf-8") as fh:
        for no, line in enumerate(fh, 1):
            line = line.strip()
            if not line:
                continue
            try:
                recs.append(json.loads(line))
            except ValueError as exc:
                raise SystemExit(f"{path}:{no}: not JSON ({exc})")
    return recs


def group_levels(records, config):
    """{(n, run): [records]} of one config, ordered by level start."""
    groups = {}
    for r in records:
        if r.get("config") != config:
            continue
        groups.setdefault((int(r["n"]), int(r["run"])), []).append(r)
    return OrderedDict(sorted(groups.items(), key=lambda kv: (utc_ms(kv[1][0]["level_start"]), kv[0])))


def config_summary(records, config, **kw):
    levels = []
    for (n, run), recs in group_levels(records, config).items():
        st = level_stats(recs, **kw)
        levels.append(OrderedDict([
            ("n", n), ("run", run), ("level_start", recs[0]["level_start"]),
            ("requests", st["requests"]), ("errors", st["errors"]), ("error_rate_pct", st["error_rate_pct"]),
            ("throughput_rps", st["throughput_rps"]), ("p50_ms", st["p50_ms"]), ("p95_ms", st["p95_ms"]),
            ("p99_ms", st["p99_ms"]), ("max_ms", st["max_ms"]), ("pass", st["pass"]),
            ("error_kinds", st["error_kinds"]), ("sent_total", st["sent_total"]),
        ]))
    if not levels:
        return OrderedDict([("capacity", None), ("levels", [])])
    capacity = max((lv["n"] for lv in levels if lv["run"] == 1 and lv["pass"]), default=0)
    return OrderedDict([("capacity", capacity), ("levels", levels)])


def capacity_of(records, config, **kw):
    return config_summary(records, config, **kw)["capacity"]


def load_timeline(path):
    if path and os.path.isfile(path):
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    return None


def failover_summary(records, timeline=None):
    runs = {}
    for r in records:
        if r.get("config") == "failover":
            runs.setdefault(int(r["run"]), []).append(r)
    if not runs:
        return None
    first = min(runs)                                     # hw_checker uses the first run
    recs = runs[first]
    t0_ms = utc_ms(recs[0]["level_start"])
    stop_ms = None
    if timeline and timeline.get("stop_utc") and utc_ms(timeline.get("t0_utc")) == t0_ms:
        stop_ms = utc_ms(timeline["stop_utc"])
    st = failover_stats(recs, t0_ms, stop_ms)
    out = OrderedDict([("n_users", int(recs[0]["n"])), ("run", first)])
    out.update(st)
    out["t0_utc"] = iso_ms(t0_ms)
    out["stop_utc"] = iso_ms(stop_ms) if stop_ms is not None else None
    out["runs_recorded"] = sorted(runs)
    return out


def build_summary(records, timeline=None, tag=TAG, warmup_s=WARMUP_S, measure_s=MEASURE_S,
                  slo_p95_ms=SLO_P95_MS, slo_error_pct=SLO_ERROR_PCT):
    kw = dict(warmup_s=warmup_s, measure_s=measure_s, slo_p95_ms=slo_p95_ms, slo_error_pct=slo_error_pct)
    tags = sorted({str(r.get("tag")) for r in records})
    doc = OrderedDict()
    doc["tag"] = tags[0] if len(tags) == 1 else tag
    doc["slo"] = OrderedDict([("p95_ms", slo_p95_ms), ("error_rate_pct_below", slo_error_pct),
                              ("rule", f"p95 of latency_ms <= {slo_p95_ms} ms and error rate < {slo_error_pct} %")])
    doc["protocol"] = OrderedDict([
        ("source", "loadgen_raw.jsonl"), ("warmup_s", warmup_s), ("measure_s", measure_s),
        ("counted", "t_start in [level_start + warmup, level_start + warmup + measure)"),
        ("percentile", "nearest-rank: xs[ceil(q*len(xs)) - 1] on counted successful requests"),
        ("throughput", f"counted successful requests / {measure_s}"),
        ("capacity", "largest n that passes in run 1; 0 if none"),
    ])
    for c in CONFIGS:
        doc[c] = config_summary(records, c, **kw)
    doc["failover"] = failover_summary(records, timeline)
    doc["generated_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    return doc


def write_json(path, doc):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(doc, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    os.replace(tmp, path)


def compare(old, new):
    """Differences between a reported summary.json and the recomputed one (README: <= 1 %, capacity and
    error counts exactly equal). Returns a list of problems."""
    bad = []
    for c in CONFIGS:
        a, b = old.get(c) or {}, new.get(c) or {}
        if a.get("capacity") != b.get("capacity"):
            bad.append(f"{c}.capacity {a.get('capacity')} != {b.get('capacity')}")
        la = {(x["n"], x["run"]): x for x in a.get("levels", [])}
        for x in b.get("levels", []):
            y = la.get((x["n"], x["run"]))
            if y is None:
                bad.append(f"{c} n={x['n']} run={x['run']} missing")
                continue
            for k in ("requests", "errors", "pass"):
                if y.get(k) != x.get(k):
                    bad.append(f"{c} n={x['n']} run={x['run']} {k} {y.get(k)} != {x.get(k)}")
            for k in ("error_rate_pct", "throughput_rps", "p95_ms"):
                u, v = y.get(k), x.get(k)
                if (u is None) != (v is None) or (v is not None and abs(u - v) > 0.01 * abs(v) + 1e-9):
                    bad.append(f"{c} n={x['n']} run={x['run']} {k} {u} vs {v}")
    fa, fb = old.get("failover") or {}, new.get("failover") or {}
    for k in ("n_users", "errors_0_30", "errors_30_40", "errors_40_90", "pass"):
        if fa.get(k) != fb.get(k):
            bad.append(f"failover.{k} {fa.get(k)} != {fb.get(k)}")
    return bad


def print_summary(doc, out=sys.stdout):
    for c in CONFIGS:
        s = doc[c]
        if not s["levels"]:
            print(f"{c}: not measured", file=out)
            continue
        print(f"{c}: capacity {s['capacity']}", file=out)
        for lv in s["levels"]:
            print(f"   n={lv['n']:<4d} run={lv['run']}  {'PASS' if lv['pass'] else 'FAIL'}  requests={lv['requests']:<6d} "
                  f"errors={lv['errors']:<5d} ({lv['error_rate_pct']}%)  p95={lv['p95_ms']} ms  "
                  f"thr={lv['throughput_rps']} rps", file=out)
    f = doc.get("failover")
    if f:
        print(f"failover: n_users={f['n_users']} errors [0,30)={f['errors_0_30']} [30,40)={f['errors_30_40']} "
              f"[40,90)={f['errors_40_90']}  {'PASS' if f['pass'] else 'FAIL'}", file=out)
    else:
        print("failover: not measured", file=out)


def main(argv=None):
    ap = argparse.ArgumentParser(description="loadgen_raw.jsonl -> summary.json (nearest-rank, README definitions)")
    ap.add_argument("--raw", default=os.path.join(SERVING_DIR, "loadgen_raw.jsonl"))
    ap.add_argument("--out", default=os.path.join(SERVING_DIR, "summary.json"))
    ap.add_argument("--timeline", default=None, help="failover_timeline.json (default: next to --raw)")
    ap.add_argument("--check", metavar="SUMMARY", help="recompute and compare with this summary.json; write nothing")
    ap.add_argument("--warmup", type=int, default=WARMUP_S, help="seconds (protocol: 10 - change only for tests)")
    ap.add_argument("--measure", type=int, default=MEASURE_S, help="seconds (protocol: 60 - change only for tests)")
    ap.add_argument("--slo-p95-ms", type=int, default=SLO_P95_MS)
    a = ap.parse_args(argv)
    timeline_path = a.timeline or os.path.join(os.path.dirname(os.path.abspath(a.raw)), "failover_timeline.json")
    records = read_raw(a.raw)
    doc = build_summary(records, load_timeline(timeline_path), warmup_s=a.warmup, measure_s=a.measure,
                        slo_p95_ms=a.slo_p95_ms)
    if (a.warmup, a.measure) != (WARMUP_S, MEASURE_S):
        print(f"WARNING: warm-up/measure {a.warmup}/{a.measure} s is not the protocol (10/60 s)", file=sys.stderr)
    print_summary(doc)
    if a.check:
        with open(a.check, encoding="utf-8") as fh:
            old = json.load(fh)
        bad = compare(old, doc)
        if bad:
            print(f"CHECK FAIL: {len(bad)} difference(s)")
            for b in bad:
                print("  " + b)
            return 1
        print(f"CHECK OK: {a.check} matches the values recomputed from {a.raw}")
        return 0
    write_json(a.out, doc)
    print(f"wrote {a.out}  ({len(records)} records)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
