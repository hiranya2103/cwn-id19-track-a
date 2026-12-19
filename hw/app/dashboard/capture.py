#!/usr/bin/env python3
"""Timelapse capture of the Live Training Dashboard (README · ระบบหลักฐาน ขั้นที่ 4) · runs ON OUR MACHINE.

What it does, every 20 s (fixed schedule, no drift) while the phase is `train` or `eval`:
  1. screenshots the dashboard (http://127.0.0.1:8770/ of dashboard/server.py) at 1280 x 720,
     JPEG quality 70  ->  dashboard/runtime/frames/<phase>_0001.jpg, <phase>_0002.jpg, ...
     The cap is 150 KB per frame: a frame over the cap is shot again at a lower quality (65, 60, ... 40)
     and that is written to capture-log.csv — the width always stays 1280.
  2. copies the frame to the rented machine AT ONCE (upload thread, in order):
         ssh: cat > ~/.cc_frames_tmp/<name>  &&  mv -> ~/evidence/evidence/live/timelapse/frames/<name>
     (the rename means the recorder never hashes a half-written frame). One SSH connection is reused
     where the OS supports it (Windows OpenSSH does not: one connection per frame, ~1 s).
     A frame that lands > 60 s after its capture time is flagged LATE in the log (README: outside the chain).
  3. every --vast-every s (default 60, half-way between two frames so a slow page never delays a frame)
     opens https://cloud.vast.ai/instances/ with YOUR storage state, INJECTS CSS + JS THAT BLUR email, balance
     and API keys, checks that no email / key / balance text is left unblurred (else the shot is dropped), and
     writes dashboard/runtime/vast_latest.jpg (panel 1 of the dashboard shows it).

The phase is read from the dashboard's /state (= ~/hw/PHASE on the rented machine through the tunnel);
--phase forces one. Frame numbers continue from the highest number already in the local frames dir.

Commands:
  python3 dashboard/capture.py login                       # once: log in to Vast.ai in a real window -> storage state
  python3 dashboard/capture.py run --ssh root@HOST --ssh-port PORT [--ssh-key ~/.ssh/id_ed25519]
  python3 dashboard/capture.py run --no-upload --no-vast --phase train --count 3     # local check, sample server
  python3 dashboard/capture.py check dashboard/runtime/frames                         # size / width report
Stop with Ctrl+C, `kill <pid>` or `capture.py stop` (the only clean way for a background run on Windows):
the frame being uploaded is finished first.

Needs: pip install playwright && python3 -m playwright install chromium · ssh on PATH (for upload).
The storage state holds your Vast.ai session: it lives OUTSIDE the repository
(default ~/.config/coolercheck/vast_state.json) and the script refuses a path inside app/.
"""
import argparse
import csv
import json
import os
import queue
import re
import shlex
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP_DIR = HERE.parent
RUNTIME = HERE / "runtime"
STOP_FILE = RUNTIME / "STOP"
VIEWPORT = {"width": 1280, "height": 720}
JPEG_QUALITY = 70
MAX_FRAME_BYTES = 150 * 1024
LATE_S = 60
REMOTE_FRAMES = "~/evidence/evidence/live/timelapse/frames"
REMOTE_TMP = "~/.cc_frames_tmp"                       # outside ~/hw/results and ~/evidence (not hashed, not pushed)
VAST_URL = "https://cloud.vast.ai/instances/"
DEFAULT_STATE = Path.home() / ".config" / "coolercheck" / "vast_state.json"
FRAME_RE = re.compile(r"^(train|eval)_(\d{4,})\.jpg$")

# ---------------------------------------------------------------------------------------------- blur
# CSS first (cheap, covers the usual class names), then JS marks text nodes by content: it does not depend on
# Vast.ai's class names staying the same. The per-hour price ("$0.40/hr") must stay readable (README panel 1).
BLUR_CSS = """
.cc-blur, .cc-blur * { filter: blur(7px) !important; }
input[type="password"], input[type="email"],
[class*="email" i], [id*="email" i], [data-testid*="email" i],
[class*="balance" i], [id*="balance" i], [data-testid*="balance" i],
[class*="credit" i]:not(table):not(tbody):not(main):not(body),
[class*="api-key" i], [class*="apikey" i], [class*="api_key" i], [id*="apikey" i], [id*="api-key" i],
[class*="avatar" i], [class*="account-menu" i], [class*="user-menu" i] { filter: blur(7px) !important; }
"""

BLUR_JS = r"""
() => {
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const KEY = /(github_pat_|ghp_|sk-[A-Za-z0-9]|[A-Fa-f0-9]{32,}|[A-Za-z0-9_\-]{40,})/;
  const MONEY = /^\s*-?\$\s?[\d,]+(\.\d+)?\s*$/;          // a bare amount, no "/hr" next to it
  const LABEL = /\b(balance|credit|credits|api key|apikey)\b/i;
  const blurred = el => { for (let e = el; e; e = e.parentElement) {
      if (e.classList && e.classList.contains("cc-blur")) return true;
      const f = getComputedStyle(e).filter; if (f && f.includes("blur")) return true; } return false; };
  const small = el => { const r = el.getBoundingClientRect(); return r.width <= 460 && r.height <= 140; };
  const mark = el => { if (el && !blurred(el)) { el.classList.add("cc-blur"); n++; } };
  let n = 0;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
  for (const t of nodes) {
    const s = t.nodeValue || "", el = t.parentElement; if (!el || !s.trim()) continue;
    const ctx = (el.parentElement ? el.parentElement.textContent : s) || "";
    if (EMAIL.test(s) || KEY.test(s)) mark(el);
    else if (MONEY.test(s) && !/\/\s?h(r|our)?\b/i.test(ctx)) mark(el);
    else if (LABEL.test(s)) {                       // "Balance: $12.34" -> blur the label's small container
      let c = el; while (c.parentElement && small(c.parentElement) && c.parentElement !== document.body) c = c.parentElement;
      mark(c);
    }
  }
  for (const i of document.querySelectorAll("input,textarea"))
    if (EMAIL.test(i.value || "") || KEY.test(i.value || "")) mark(i);
  return n;
}
"""

LEAK_JS = r"""
() => {
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const KEY = /(github_pat_|ghp_|sk-[A-Za-z0-9]|[A-Fa-f0-9]{32,}|[A-Za-z0-9_\-]{40,})/;
  const blurred = el => { for (let e = el; e; e = e.parentElement) {
      const f = getComputedStyle(e).filter; if (f && f.includes("blur")) return true; } return false; };
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const left = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const t = walk.currentNode, el = t.parentElement, s = t.nodeValue || "";
    if (el && (EMAIL.test(s) || KEY.test(s)) && visible(el) && !blurred(el)) left.push(el.tagName);
  }
  for (const i of document.querySelectorAll("input,textarea"))
    if ((EMAIL.test(i.value || "") || KEY.test(i.value || "")) && visible(i) && !blurred(i)) left.push(i.tagName);
  return left.length;
}
"""


def utc_iso(t=None) -> str:
    return datetime.fromtimestamp(time.time() if t is None else t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def log(msg: str) -> None:
    print(f"[capture {utc_iso()}] {msg}", flush=True)


def jpeg_size(data: bytes):
    """(width, height) from the SOF marker of a JPEG, or None."""
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            i += 1
            continue
        m = data[i + 1]
        if m in (0xD8, 0x01) or 0xD0 <= m <= 0xD7:
            i += 2
            continue
        seg = int.from_bytes(data[i + 2:i + 4], "big")
        if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            return int.from_bytes(data[i + 7:i + 9], "big"), int.from_bytes(data[i + 5:i + 7], "big")
        i += 2 + seg
    return None


def inside_app(p: Path) -> bool:
    try:
        p.resolve().relative_to(APP_DIR.resolve().parent)  # the whole hw/ repository, not only app/
        return True
    except ValueError:
        return False


# ---------------------------------------------------------------------------------------------- upload
class Uploader(threading.Thread):
    """Copies frames to the rented machine in capture order. Reuses one SSH master connection."""

    def __init__(self, a, logw):
        super().__init__(daemon=True)
        self.q, self.logw = queue.Queue(), logw
        ctl = Path(tempfile.gettempdir()) / f"cc-capture-{os.getuid() if hasattr(os, 'getuid') else 0}-%C"
        self.opts = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15",
                     "-o", "StrictHostKeyChecking=accept-new"]
        self.exe = "ssh"
        if os.name == "nt":                          # native OpenSSH: no ControlMaster; Git's ssh may be first on PATH
            native = Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32" / "OpenSSH" / "ssh.exe"
            self.exe = str(native) if native.exists() else "ssh"
        else:
            self.opts += ["-o", "ControlMaster=auto", "-o", f"ControlPath={ctl}", "-o", "ControlPersist=600"]
        if a.ssh_key:
            self.opts += ["-i", str(Path(a.ssh_key).expanduser())]
        self.dest, self.port = a.ssh, str(a.ssh_port)
        self.remote_dir = a.remote_dir

    def ssh(self, cmd: str, timeout=30, data: bytes = b""):
        r = subprocess.run([self.exe, *self.opts, "-p", self.port, self.dest, cmd],
                           input=data, capture_output=True, timeout=timeout)
        r.stdout, r.stderr = r.stdout.decode("utf-8", "replace"), r.stderr.decode("utf-8", "replace")
        return r

    def prepare(self) -> None:
        r = self.ssh(f"mkdir -p {self.remote_dir} {REMOTE_TMP} && echo ok")
        if r.returncode != 0 or "ok" not in r.stdout:
            raise SystemExit(f"ssh to {self.dest}:{self.port} failed: {r.stderr.strip()[:300]}")
        log(f"upload target {self.dest}:{self.remote_dir} (port {self.port})")

    def put(self, path: Path, t_cap: float) -> None:
        self.q.put((path, t_cap))

    def run(self) -> None:
        while True:
            item = self.q.get()
            if item is None:
                self.q.task_done()
                return
            path, t_cap = item
            ok, err = False, ""
            for attempt in range(3):
                try:
                    name, data = shlex.quote(path.name), path.read_bytes()
                    # size check: a cut connection must not leave a short frame in the chain
                    r = self.ssh(f"cat > {REMOTE_TMP}/{name} && [ $(stat -c %s {REMOTE_TMP}/{name}) -eq {len(data)} ] "
                                 f"&& mv -f {REMOTE_TMP}/{name} {self.remote_dir}/{name}", timeout=40, data=data)
                    ok, err = r.returncode == 0, r.stderr.strip()[:200]
                except subprocess.TimeoutExpired:
                    ok, err = False, "timeout"
                if ok:
                    break
                time.sleep(2)
            lag = time.time() - t_cap
            state = ("LATE" if lag > LATE_S else "ok") if ok else "FAILED"
            self.logw("upload", path.name, state, f"{lag:.1f}", err)
            if state != "ok":
                log(f"upload {path.name}: {state} lag={lag:.1f}s {err}")
            self.q.task_done()

    def close(self) -> None:
        self.q.put(None)
        self.q.join()


# ---------------------------------------------------------------------------------------------- capture
class Capture:
    def __init__(self, a):
        self.a = a
        self.out = Path(a.out).expanduser()
        self.out.mkdir(parents=True, exist_ok=True)
        RUNTIME.mkdir(parents=True, exist_ok=True)
        STOP_FILE.unlink(missing_ok=True)
        self.log_path = RUNTIME / "capture-log.csv"
        new = not self.log_path.exists()
        self.log_fh = open(self.log_path, "a", newline="", encoding="utf-8")
        self.log_csv = csv.writer(self.log_fh, lineterminator="\n")
        if new:
            self.log_csv.writerow(["ts_utc", "event", "file", "result", "value", "note"])
        self.log_lock = threading.Lock()
        self.stop = threading.Event()
        self.counters = {p: self.highest(p) for p in ("train", "eval")}
        self.up = None if a.no_upload else Uploader(a, self.logw)

    def logw(self, event, file, result, value="", note=""):
        with self.log_lock:
            self.log_csv.writerow([utc_iso(), event, file, result, value, note])
            self.log_fh.flush()

    def highest(self, phase: str) -> int:
        n = 0
        for p in self.out.glob(f"{phase}_*.jpg"):
            m = FRAME_RE.match(p.name)
            if m:
                n = max(n, int(m.group(2)))
        return max(n, (self.a.start_index or 1) - 1)

    def phase(self) -> str:
        if self.a.phase:
            return self.a.phase
        try:
            with urllib.request.urlopen(self.a.dashboard.rstrip("/") + "/state", timeout=4) as r:
                return (json.loads(r.read().decode()).get("phase") or "?").strip()
        except Exception:
            return "?"

    # -- frames
    def shoot_frame(self, page, phase: str, t_cap: float) -> None:
        try:
            page.wait_for_function("document.body.dataset.ready === '1'", timeout=8000)
        except Exception:
            log("dashboard not ready after 8 s; capturing anyway (the page shows what is missing)")
        try:  # panel 1 image fully decoded before the shot
            page.wait_for_function("Array.from(document.images).every(i => i.complete)", timeout=3000)
        except Exception:
            pass
        q, data = JPEG_QUALITY, b""
        while True:
            data = page.screenshot(type="jpeg", quality=q, full_page=False)
            if len(data) <= MAX_FRAME_BYTES or q <= 40:
                break
            q -= 5
        self.counters[phase] += 1
        name = f"{phase}_{self.counters[phase]:04d}.jpg"
        path = self.out / name
        tmp = path.with_suffix(".part")
        tmp.write_bytes(data)
        os.replace(tmp, path)
        wh = jpeg_size(data)
        note = "" if q == JPEG_QUALITY else f"over {MAX_FRAME_BYTES} B at q{JPEG_QUALITY}, saved at q{q}"
        if len(data) > MAX_FRAME_BYTES:
            note = f"STILL OVER CAP at q{q}"
        if not wh or wh[0] != VIEWPORT["width"]:
            note += f" WIDTH {wh}"
        self.logw("frame", name, f"q{q}", str(len(data)), note.strip())
        log(f"{name} {len(data) / 1024:.1f} KB q{q} {wh[0] if wh else '?'}x{wh[1] if wh else '?'} {note}".rstrip())
        if self.up:
            self.up.put(path, t_cap)

    # -- vast.ai panel
    def shoot_vast(self, vpage) -> None:
        t = time.time()
        try:
            vpage.goto(self.a.vast_url, wait_until="domcontentloaded", timeout=30000)
            try:
                vpage.wait_for_load_state("networkidle", timeout=12000)
            except Exception:
                pass
            if "login" in vpage.url or "signin" in vpage.url:
                self.logw("vast", "vast_latest.jpg", "LOGGED_OUT", "", vpage.url[:80])
                log("Vast.ai storage state is logged out: run `capture.py login` again")
                return
            try:  # the cookie banner covers the instance card: decline it once, the context remembers
                deny = vpage.locator("button.osano-cm-denyAll")  # the page stacks two copies: top one first
                for i in reversed(range(deny.count())):
                    if deny.nth(i).is_visible():
                        deny.nth(i).click(timeout=2000)
                        vpage.wait_for_timeout(600)
            except Exception:
                pass
            vpage.add_style_tag(content=BLUR_CSS)
            n = vpage.evaluate(BLUR_JS)
            vpage.wait_for_timeout(150)
            left = vpage.evaluate(LEAK_JS)
            if left:
                n += vpage.evaluate(BLUR_JS)
                left = vpage.evaluate(LEAK_JS)
            if left:  # fail closed: never save a shot with readable email / key text
                self.logw("vast", "vast_latest.jpg", "DROPPED", str(left), "unblurred email/key text left")
                log(f"vast shot dropped: {left} unblurred email/key text nodes")
                return
            data = vpage.screenshot(type="jpeg", quality=JPEG_QUALITY, full_page=False)
            tmp = RUNTIME / "vast_latest.part"
            tmp.write_bytes(data)
            os.replace(tmp, RUNTIME / "vast_latest.jpg")
            meta = {"file": "vast_latest.jpg", "at": utc_iso(t), "blurred": n, "bytes": len(data)}
            (RUNTIME / "vast_latest.json.part").write_text(json.dumps(meta))
            os.replace(RUNTIME / "vast_latest.json.part", RUNTIME / "vast_latest.json")
            self.logw("vast", "vast_latest.jpg", "ok", str(len(data)), f"blurred={n}")
        except Exception as e:
            self.logw("vast", "vast_latest.jpg", "ERROR", "", str(e)[:200])
            log(f"vast shot failed: {str(e)[:200]}")

    # -- main loop
    def run(self) -> None:
        from playwright.sync_api import sync_playwright

        a = self.a
        if self.up:
            self.up.prepare()
            self.up.start()
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=a.browser_path or None)
            dash = browser.new_context(viewport=VIEWPORT, device_scale_factor=1)
            page = dash.new_page()
            page.goto(a.dashboard, wait_until="domcontentloaded", timeout=20000)
            vpage = None
            if not a.no_vast:
                st = Path(a.storage_state).expanduser()
                if not st.exists():
                    log(f"no storage state at {st}: panel 1 stays empty (run `capture.py login`, or pass --no-vast)")
                else:
                    vctx = browser.new_context(viewport=VIEWPORT, device_scale_factor=1, storage_state=str(st))
                    vpage = vctx.new_page()
            interval, t0, k, shots = a.interval, time.time(), 0, 0
            next_vast = t0 + interval / 2
            log(f"start · every {interval:g} s · phases {','.join(a.phases)} · out {self.out}"
                + ("" if self.up else " · upload OFF"))
            while not self.stop.is_set():
                t_frame = t0 + k * interval
                if vpage is not None and next_vast < t_frame:
                    self.sleep_until(next_vast)
                    if self.stop.is_set():
                        break
                    self.shoot_vast(vpage)
                    next_vast += a.vast_every
                    continue
                self.sleep_until(t_frame)
                if self.stop.is_set():
                    break
                k += 1
                if time.time() - t_frame > interval:       # we fell behind (sleep / suspend): skip, keep the grid
                    continue
                ph = self.phase()
                if ph in a.phases:
                    self.shoot_frame(page, ph, time.time())
                    shots += 1
                    if a.count and shots >= a.count:
                        break
                elif k % 15 == 1:
                    log(f"phase is '{ph}': not capturing (only {','.join(a.phases)})")
            browser.close()
        if self.up:
            log("waiting for the last uploads…")
            self.up.close()
        self.log_fh.close()
        log(f"stopped · {shots} frames this run · log {self.log_path}")

    def sleep_until(self, t: float) -> None:
        while not self.stop.is_set():
            if STOP_FILE.exists():                   # `capture.py stop`
                self.stop.set()
                return
            d = t - time.time()
            if d <= 0:
                return
            self.stop.wait(min(d, 0.5))


# ---------------------------------------------------------------------------------------------- commands
def cmd_login(a) -> None:
    from playwright.sync_api import sync_playwright

    st = Path(a.storage_state).expanduser()
    if inside_app(st):
        raise SystemExit(f"refusing to keep a session file inside the repository: {st}")
    st.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=False, executable_path=a.browser_path or None)
        ctx = b.new_context(viewport=VIEWPORT)
        p = ctx.new_page()
        p.goto(VAST_URL)
        input("Log in to Vast.ai in the browser window until the Instances page shows, then press Enter here… ")
        ctx.storage_state(path=str(st))
        b.close()
    os.chmod(st, 0o600)
    log(f"storage state saved to {st} (mode 600, never commit it)")


def cmd_check(a) -> int:
    bad, total, n = 0, 0, 0
    for p in sorted(Path(a.dir).expanduser().glob("*.jpg")):
        data = p.read_bytes()
        wh = jpeg_size(data)
        ok = len(data) <= MAX_FRAME_BYTES and wh is not None and wh[0] == VIEWPORT["width"]
        bad += not ok
        total += len(data)
        n += 1
        print(f"{'ok  ' if ok else 'FAIL'} {p.name} {len(data) / 1024:7.1f} KB {wh}")
    print(f"{n} frames · total {total / 1048576:.2f} MB (cap 30 MB) · {bad} over 150 KB or not 1280 wide")
    return 1 if bad or total > 30 * 1048576 else 0


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    lg = sub.add_parser("login", help="save your Vast.ai storage state (opens a real browser window)")
    lg.add_argument("--storage-state", default=os.environ.get("VAST_STORAGE_STATE", str(DEFAULT_STATE)))
    sub.add_parser("stop", help="stop the running capture after the last upload")
    ck = sub.add_parser("check", help="report size and width of every frame in a dir")
    ck.add_argument("dir", nargs="?", default=str(RUNTIME / "frames"))
    r = sub.add_parser("run", help="capture every 20 s and upload")
    r.add_argument("--dashboard", default="http://127.0.0.1:8770/")
    r.add_argument("--out", default=str(RUNTIME / "frames"), help="local copy of every frame")
    r.add_argument("--interval", type=float, default=20.0, help="seconds between frames (README: 20)")
    r.add_argument("--phases", default="train,eval", help="capture only in these phases")
    r.add_argument("--phase", default=None, choices=["train", "eval"], help="force the phase (ignore /state)")
    r.add_argument("--count", type=int, default=0, help="stop after N frames (0 = until stopped)")
    r.add_argument("--start-index", type=int, default=0, help="first frame number if the dir is empty")
    r.add_argument("--ssh", default=os.environ.get("RENT_SSH"), help="user@host of the rented machine")
    r.add_argument("--ssh-port", default=os.environ.get("RENT_SSH_PORT", "22"))
    r.add_argument("--ssh-key", default=os.environ.get("RENT_SSH_KEY"))
    r.add_argument("--remote-dir", default=REMOTE_FRAMES)
    r.add_argument("--no-upload", action="store_true", help="local test only: do not copy frames")
    r.add_argument("--no-vast", action="store_true", help="do not open Vast.ai (panel 1 keeps the last shot)")
    r.add_argument("--vast-every", type=float, default=60.0)
    r.add_argument("--vast-url", default=VAST_URL, help="(testing) page to shoot for panel 1")
    r.add_argument("--storage-state", default=os.environ.get("VAST_STORAGE_STATE", str(DEFAULT_STATE)))
    for sp in (lg, r):
        sp.add_argument("--browser-path", default=os.environ.get("CAPTURE_BROWSER"),
                        help="Chromium binary to use when Playwright's own revision is not installed")
    a = ap.parse_args()

    if a.cmd == "login":
        return cmd_login(a)
    if a.cmd == "check":
        sys.exit(cmd_check(a))
    if a.cmd == "stop":
        RUNTIME.mkdir(parents=True, exist_ok=True)
        STOP_FILE.touch()
        return print("stop requested; the capture ends after the current frame is uploaded")
    a.phases = [p.strip() for p in a.phases.split(",") if p.strip()]
    if not a.no_upload and not a.ssh:
        raise SystemExit("--ssh user@host (or RENT_SSH) is required, or pass --no-upload for a local test")
    if not a.no_vast and inside_app(Path(a.storage_state).expanduser()):
        raise SystemExit("the Vast.ai storage state must live outside the repository")
    c = Capture(a)
    for s in (signal.SIGINT, signal.SIGTERM):
        signal.signal(s, lambda *_: c.stop.set())
    c.run()


if __name__ == "__main__":
    main()
