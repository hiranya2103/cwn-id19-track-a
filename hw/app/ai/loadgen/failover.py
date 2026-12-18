#!/usr/bin/env python3
"""CoolerCheck · failover test of layout c3 (README "การวัด Serving" -> Failover · track A · tag hw-19a-c1ox9l)

Run ON the rented machine after the c3 ladder (loadgen.py --config c3), with c3 still up:

    python ai/loadgen/failover.py

What it does (protocol is fixed by the README):
  users      N_f = max(1, floor(capacity of c3 x 0.5)) - capacity read from loadgen_raw.jsonl (run 1, same
             code as summary.json) · closed loop, think time 0, user u request j -> ORDER[(u + j) % len(ORDER)]
  duration   90 s, no warm-up · second 0 = first request (t0 = level_start of the records)
  stop       at second 30 it runs `cluster.sh stop-gpu1` (kill -9 of every GPU 1 process, ports 82xx) and does
             NOT restart them before second 90
  restart    after the 90 s (and after the requests on the way have finished) it runs `cluster.sh up c3`
             so the system is whole again (--no-restart to skip)
  records    every request -> loadgen_raw.jsonl with config "failover", n = N_f (same fields as loadgen.py)
  timeline   failover_timeline.json: tag t0_utc stop_utc restart_utc stopped_upstreams n_users (+ details)
             stop_utc = the moment the stop command was started (the kill follows within milliseconds)
  counting   errors by t_start in [0, 30) · [30, 40) · [40, 90) s; a request that started before 30 s and had
             not finished at stop_utc belongs to [30, 40) · PASS = 0 errors in [40, 90)
  summary    summary.json is rebuilt from the whole raw file (summarize.py)

Inputs are the same as loadgen.py (NONCE, AI_API_KEY or $HW_ENV, HW_DIR, STUDENT_TAG).
Test switches (not the protocol): --n · --duration · --stop-at · --stop-cmd · --restart-cmd.
"""
import argparse
import json
import math
import os
import re
import shlex
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import loadgen as L  # noqa: E402  (same folder)
import summarize as S  # noqa: E402

CLUSTER_SH = os.path.normpath(os.path.join(HERE, "..", "serve", "cluster.sh"))
DURATION_S = 90
STOP_AT_S = S.FAILOVER_STOP_S             # 30
GPU1_UPSTREAMS = [f"127.0.0.1:{p}" for p in (8201, 8202, 8203, 8204)]
CMD_TIMEOUT_S = 25                        # the stop command must finish well before second 40


def run_cmd(cmd, timeout):
    """-> (returncode or None, combined output). Never raises."""
    # output goes to a file, not a pipe: daemons started by cmd (nginx, detectors) inherit it and would keep a
    # pipe open, so run() would wait until the timeout although cmd itself has finished
    with tempfile.TemporaryFile(mode="w+", encoding="utf-8", errors="replace") as fh:
        try:
            rc, note = subprocess.run(cmd, shell=True, stdout=fh, stderr=subprocess.STDOUT,
                                      stdin=subprocess.DEVNULL, timeout=timeout).returncode, ""
        except subprocess.TimeoutExpired:
            rc, note = None, f"\n(timeout after {timeout} s)"
        except OSError as exc:
            return None, f"{type(exc).__name__}: {exc}"
        fh.seek(0)
        return rc, fh.read() + note


def stopped_from_output(text, fallback):
    """cluster.sh prints 'STOP-GPU1 kill -9 ports 8201 8202 ... at <time>' -> ['127.0.0.1:8201', ...]"""
    m = re.search(r"STOP-GPU1 kill -9 ports ([\d ]+?) at", text or "")
    if m:
        return [f"127.0.0.1:{p}" for p in m.group(1).split()]
    return list(fallback)


def make_stop_event(t, cmd, upstreams):
    """The function run_level calls at second 30 (in a thread). Times are taken with the run's clock."""
    def stop():
        m0 = time.monotonic_ns()
        rc, out = run_cmd(cmd, CMD_TIMEOUT_S)
        m1 = time.monotonic_ns()
        return {"stop_ms": t.clock.ms(m0), "stop_returned_ms": t.clock.ms(m1), "stop_rc": rc,
                "stop_output": (out or "").strip()[-2000:], "stopped_upstreams": stopped_from_output(out, upstreams)}
    return stop


def c3_capacity(raw_path):
    if not os.path.exists(raw_path) and not os.path.exists(raw_path + ".gz"):
        return None
    return S.capacity_of(S.read_raw(raw_path), "c3")


def seen_ports(lines):
    return sorted({p for d in lines for p in re.findall(r":(\d+)", d.get("x_upstream") or "")})


def main(argv=None):
    ap = argparse.ArgumentParser(description="CoolerCheck failover test of c3 (see the top of this file)")
    L.add_common_args(ap)
    ap.add_argument("--timeline", default=None, help="default: failover_timeline.json next to --out")
    ap.add_argument("--n", type=int, default=0, help="users (default: max(1, floor(capacity of c3 x 0.5)))")
    ap.add_argument("--duration", type=int, default=DURATION_S, help="seconds (protocol: 90)")
    ap.add_argument("--stop-at", type=float, default=STOP_AT_S, help="second of the stop (protocol: 30)")
    ap.add_argument("--stop-cmd", default=f"bash {shlex.quote(CLUSTER_SH)} stop-gpu1",
                    help="command that stops every GPU 1 process")
    ap.add_argument("--restart-cmd", default=f"bash {shlex.quote(CLUSTER_SH)} up c3",
                    help="command run after the 90 s to bring GPU 1 back")
    ap.add_argument("--no-restart", action="store_true", help="leave GPU 1 stopped (restart_utc = null)")
    ap.add_argument("--stopped-upstreams", default=",".join(GPU1_UPSTREAMS),
                    help="written to the timeline when the stop command does not list them itself")
    a = ap.parse_args(argv)

    tl_path = a.timeline or os.path.join(os.path.dirname(os.path.abspath(a.out)), "failover_timeline.json")
    cap = c3_capacity(a.out)
    if a.n:
        n_f = a.n
    elif cap is None:
        raise SystemExit(f"{a.out} has no c3 level - run `loadgen.py --config c3` first (or give --n for a test)")
    else:
        n_f = max(1, math.floor(cap * 0.5))
    off = []
    if a.n and (cap is None or a.n != max(1, math.floor(cap * 0.5))):
        off.append(f"--n {a.n} (protocol: max(1, floor({cap} x 0.5)))")
    if a.duration != DURATION_S:
        off.append(f"duration {a.duration} s")
    if a.stop_at != STOP_AT_S:
        off.append(f"stop at {a.stop_at:g} s")
    if a.timeout != L.TIMEOUT_S:
        off.append(f"timeout {a.timeout:g} s")
    if a.url != L.DEFAULT_URL:
        off.append(f"url {a.url}")
    if not 0 < a.stop_at < a.duration:
        ap.error("--stop-at must be inside the run")

    runs = L.existing_runs(a.out)
    prev = [r for (c, _), r in runs.items() if c == "failover"]
    if prev and not a.allow_rerun:
        raise SystemExit(f"{a.out} already has a failover run. hw_checker uses the first one; "
                         f"add --allow-rerun to append run {max(prev) + 1}.")
    run = max(prev, default=0) + 1

    t = L.prepare(a)
    upstreams = [u.strip() for u in a.stopped_upstreams.split(",") if u.strip()]
    L.say(f"[failover] c3 capacity = {cap} -> N_f = {n_f} users · {a.duration} s · stop at {a.stop_at:g} s "
          f"with: {a.stop_cmd}")
    L.say(f"[failover] -> {t.url}  items={len(t.items)}  run={run}  raw -> {a.out}")
    if off:
        L.say(f"[failover] WARNING: not the README protocol ({'; '.join(off)}) - test run only")

    with L._Interrupt() as intr:
        level = L.run_level(t, n_f, a.duration, a.procs,
                            event=(a.stop_at, make_stop_event(t, a.stop_cmd, upstreams)), interrupt=intr)
    lines = L.to_lines(t, "failover", n_f, run, level)
    L.append_lines(a.out, lines)
    end_ms = t.clock.ms()

    ev = level["event"] or {}
    if "stop_ms" not in ev:
        L.say(f"[failover] WARNING: the stop command did not run: {ev.get('error', 'run ended before it')}")
    elif ev.get("stop_rc") != 0:
        L.say(f"[failover] WARNING: stop command exit code {ev.get('stop_rc')}: {ev.get('stop_output')}")

    restart_ms, restart_rc, restart_out = None, None, None
    if not a.no_restart and "stop_ms" in ev:
        restart_ms = t.clock.ms()
        L.say(f"[failover] restarting: {a.restart_cmd}")
        restart_rc, restart_out = run_cmd(a.restart_cmd, 900)
        if restart_rc != 0:
            L.say(f"[failover] WARNING: restart exit code {restart_rc}: {(restart_out or '').strip()[-500:]}")

    t0 = level["level_start_ms"]
    stop_ms = ev.get("stop_ms")
    timeline = {
        "tag": t.tag,
        "t0_utc": S.iso_ms(t0),
        "stop_utc": S.iso_ms(stop_ms),
        "restart_utc": S.iso_ms(restart_ms),
        "stopped_upstreams": ev.get("stopped_upstreams", []) if stop_ms is not None else [],
        "n_users": n_f,
        "run": run,
        "c3_capacity": cap,
        "duration_s": a.duration,
        "planned_stop_s": a.stop_at,
        "stop_offset_s": round((stop_ms - t0) / 1000, 3) if stop_ms is not None else None,
        "stop_returned_utc": S.iso_ms(ev.get("stop_returned_ms")),
        "stop_cmd": a.stop_cmd,
        "stop_rc": ev.get("stop_rc"),
        "stop_output": ev.get("stop_output"),
        "end_utc": S.iso_ms(end_ms),
        "restart_cmd": None if a.no_restart else a.restart_cmd,
        "restart_rc": restart_rc,
        "requests": len(lines),
        "upstream_ports_seen": seen_ports(lines),
    }
    if run == 1 or not os.path.exists(tl_path):
        S.write_json(tl_path, timeline)
        L.say(f"[failover] timeline -> {tl_path}")
    else:                                        # summary.json / hw_checker use run 1: keep its timeline
        alt = tl_path.replace(".json", f"_run{run}.json")
        S.write_json(alt, timeline)
        L.say(f"[failover] run {run}: timeline -> {alt} ({tl_path} stays the one of run 1)")

    st = S.failover_stats(lines, t0, stop_ms)
    L.say(f"[failover] N_f={n_f} requests={len(lines)}  errors [0,30)={st['errors_0_30']}/{st['requests_0_30']}  "
          f"[30,40)={st['errors_30_40']}/{st['requests_30_40']}  [40,90)={st['errors_40_90']}/{st['requests_40_90']}  "
          f"-> {'PASS' if st['pass'] else 'FAIL'}")
    if stop_ms is not None:
        L.say(f"[failover] stop at +{timeline['stop_offset_s']} s ({timeline['stop_utc']}) "
              f"stopped {timeline['stopped_upstreams']}")
    if level["worker_errors"]:
        L.say(f"[failover] WARNING: worker problems: {level['worker_errors']}")

    doc = S.build_summary(S.read_raw(a.out), S.load_timeline(tl_path), tag=t.tag)
    S.write_json(a.summary, doc)
    L.say(f"[failover] summary -> {a.summary}  (failover pass = {doc['failover']['pass'] if doc['failover'] else None})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
