"""อัดฉาก GPU 3 ไฟล์ของขั้นที่ 6 จากเว็บจริงโหมด GPU (รันบนเครื่องเรา)
  python gpu_scene.py e2e --images DIR --ids ids.txt   ส่ง 10 รายการแรกของ ORDER ผ่านเว็บ -> gpu-e2e.gif + results/deploy/E2E.md
  python gpu_scene.py load                             หน้า /telemetry 18 วินาทีขณะยิงโหลดแบบ c3 -> gpu-load.gif
  python gpu_scene.py failover --t0 EPOCH              หน้า /telemetry วินาทีที่ 25-45 นับจาก t0 -> gpu-failover.gif
failover ต้องเปิดเว็บด้วย DISPATCH_WORKERS=32 เพื่อให้มีคำขอค้างอยู่ที่ทุก upstream ตอนหยุด GPU 1
load และ failover ส่งภาพทดสอบของเราเองผ่านเว็บทีละน้อย เพื่อให้ตัวนับของเว็บเห็น upstream (loadgen ยิงตรงที่เครื่องเช่า ไม่ผ่านเว็บ)
"""
import argparse, io, json, os, re, shutil, subprocess, threading, time
from datetime import datetime, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

HW = Path(__file__).resolve().parent.parent
A = "hw-19a-" in (HW / "app/.env.example").read_text("utf-8")
BASE = "http://localhost:3430" if A else "http://localhost:3431"
FIX = HW / "app/test/fixtures/out" / ("a8_f8_s8_01.jpg" if A else "p10_01.png")
GIF, TMP = HW / "evidence/gif", HW / "test/test-results/gpu"
PW, SIZE = "Hw-test-pass", {"width": 1280, "height": 720}
BROWSER = os.environ.get("CAPTURE_BROWSER") or None


def login(page, user, to):
    page.context.clear_cookies()
    page.goto("about:blank"); page.goto(BASE + "/login")
    page.get_by_test_id("login-username").fill(user)
    page.get_by_test_id("login-password").fill(PW)
    page.get_by_test_id("login-submit").click()
    page.wait_for_url(lambda u: "/login" not in u)
    page.goto(BASE + to)


def api(pw, user):
    c = pw.request.new_context(base_url=BASE)
    assert c.post("/api/login", data={"username": user, "password": PW}, headers={"Accept": "application/json"}).ok
    return c


def gif(webm, name, start, secs, speed=1.0):
    GIF.mkdir(parents=True, exist_ok=True)
    out = GIF / name
    for colors, fps in ((96, 10), (48, 10), (32, 6)):
        vf = (f"setpts=(PTS-STARTPTS)/{speed:.3f},fps={fps},scale=960:-2:flags=lanczos,split[a][b];"
              f"[a]palettegen=max_colors={colors}:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.2f}", "-t", f"{secs:.2f}", "-i", str(webm), "-vf", vf, str(out)], check=True)
        if out.stat().st_size <= 3 * 1048576:
            break
    print(name, round(out.stat().st_size / 1048576, 2), "MB", round(secs / speed, 1), "s")


def trickle(stop, log, per):
    """ส่งภาพทดสอบชุดละ per ภาพผ่านเว็บต่อเนื่อง · คิวเต็ม (429 ตาม G6) ให้รอแล้วส่งใหม่"""
    body, mime = FIX.read_bytes(), "image/png" if FIX.suffix == ".png" else "image/jpeg"
    with sync_playwright() as pw:
        c, n = api(pw, "staff1"), 0
        while not stop.is_set():
            parts, b = [], "scene" + str(n)
            for k in range(per):
                n += 1
                parts.append(f'--{b}\r\nContent-Disposition: form-data; name="files"; filename="scene_{n:05d}{FIX.suffix}"\r\nContent-Type: {mime}\r\n\r\n'.encode() + body + b"\r\n")
            parts.append(f'--{b}\r\nContent-Disposition: form-data; name="urgent"\r\n\r\nfalse\r\n--{b}--\r\n'.encode())
            r = c.post("/api/batches", data=b"".join(parts), headers={"Accept": "application/json", "Content-Type": f"multipart/form-data; boundary={b}"})
            log.append(r.status)
            stop.wait(0.25 if r.status == 201 else 0.5)


def telemetry_scene(a, name):
    stop, log = threading.Event(), []
    th = threading.Thread(target=trickle, args=(stop, log, 20 if name == "failover" else 4)); th.start()
    shutil.rmtree(TMP / name, ignore_errors=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=BROWSER)
        ctx = b.new_context(viewport=SIZE, record_video_dir=str(TMP / name), record_video_size=SIZE)
        page = ctx.new_page(); t_video = time.time()
        login(page, "admin1", "/telemetry")
        t_from = (a.t0 + 25) if name == "failover" else time.time() + 6
        secs = 19.8 if name == "failover" else 18
        rows = []
        while time.time() < t_from + secs + 0.8:
            page.wait_for_timeout(1000)
            rows.append((round(time.time() - (a.t0 or t_from), 1), [(e["upstream"], e["state"], e["count"]) for e in
                        page.get_by_test_id("upstream-row").evaluate_all("es => es.map(e => ({...e.dataset}))")]))
        video = page.video; ctx.close(); b.close()
        webm = Path(video.path())
    stop.set(); th.join()
    for r in rows[:: max(1, len(rows) // 12)]:
        print(r)
    print("web requests", len(log), "not 201:", {s: log.count(s) for s in set(log)})
    gif(webm, f"gpu-{name}.gif", t_from - t_video, secs)


def e2e(a):
    ids = [x.strip() for x in Path(a.ids).read_text().split() if x.strip()][:10]
    files = []
    for i in ids:
        f = [p for p in Path(a.images).iterdir() if p.stem == i or p.name == i]
        assert len(f) == 1, i
        files.append(str(f[0]))
    shutil.rmtree(TMP / "e2e", ignore_errors=True)
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=BROWSER)
        ctx = b.new_context(viewport=SIZE, record_video_dir=str(TMP / "e2e"), record_video_size=SIZE)
        page = ctx.new_page(); t_video = time.time()
        login(page, "staff1", "/submit"); t_from = time.time()
        page.get_by_test_id("submit-files").set_input_files(files); page.wait_for_timeout(1000)
        sent = datetime.now(timezone.utc)
        page.get_by_test_id("submit-send").click()
        c = api(pw, "reviewer1")
        names = {Path(f).name for f in files}
        for _ in range(240):
            its = [i for i in c.get("/api/items").json()["items"] if i["filename"] in names]
            if len(its) == 10 and all(i["state"] == "DONE" for i in its):
                break
            page.wait_for_timeout(250)
        login(page, "reviewer1", "/results"); page.wait_for_timeout(4000)
        login(page, "admin1", "/telemetry"); page.wait_for_timeout(4500)
        stamp = page.get_by_test_id("build-stamp").inner_text()
        tele = [(e["upstream"], e["state"], e["count"]) for e in page.get_by_test_id("upstream-row").evaluate_all("es => es.map(e => ({...e.dataset}))")]
        t_end = time.time(); video = page.video; ctx.close(); b.close()
        webm = Path(video.path())
    by = {Path(i["filename"]).stem: i for i in its}
    print(json.dumps({"stamp": stamp, "telemetry": tele}, ensure_ascii=False))
    o = [f"# E2E · เว็บบนเครื่องเรา → NGINX → 2 GPU · {re.search(r'hw-19[ab]-[a-z0-9]{6}', stamp)[0]}", "",
         f"ส่ง 10 รายการแรกของ `ORDER` ผ่านหน้า `/submit` เมื่อ {sent:%Y-%m-%d %H:%M:%S} UTC · ภาพหน้าจอ: [gpu-e2e.gif](../../evidence/gif/gpu-e2e.gif)", "",
         f"build-stamp: `{' '.join(stamp.split())}`", "", "| # | id | request_id | x_upstream | สถานะ | ครั้งที่ส่ง |", "|---|---|---|---|---|---|"]
    for n, i in enumerate(ids, 1):
        x = by[Path(i).stem]
        o.append(f"| {n} | {Path(i).stem} | `{x['request_id']}` | {x['upstream']} | {x['status']} | {x['attempts']} |")
    o += ["", "## หน้า /telemetry หลังส่งครบ", "", "| upstream | สถานะ | จำนวนคำตอบ |", "|---|---|---|"] + [f"| {u} | {s} | {n} |" for u, s, n in tele]
    d = HW / "results/deploy"; d.mkdir(parents=True, exist_ok=True)
    (d / "E2E.md").write_text("\n".join(o) + "\n", "utf-8", newline="\n")
    dur = t_end - t_from
    gif(webm, "gpu-e2e.gif", t_from - t_video, dur, max(1.0, dur / 19))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("scene", choices=["e2e", "load", "failover"])
    ap.add_argument("--images"); ap.add_argument("--ids"); ap.add_argument("--t0", type=float, default=0)
    a = ap.parse_args()
    e2e(a) if a.scene == "e2e" else telemetry_scene(a, a.scene)
