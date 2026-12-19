"""อ่านผลของ Playwright แล้วทำ GIF และรายงาน
  python report.py        test-results/results.json → TEST-REPORT.md + ../evidence/gif/TC-*.gif
  python report.py bug    test-results/bughunt.json → evidence/bughunt/results.json + GIF ของข้อที่ไม่ผ่าน
สาเหตุของข้อที่ไม่ผ่านเขียนเองใน triage.json: {"TC-…": ["เว็บผิด|แผนผิด|สคริปต์ผิด", "คำอธิบายและการแก้"]}
"""
import json, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
BUG = sys.argv[1:] == ["bug"]
CASES = json.loads((HERE / "e2e/cases.json").read_text("utf-8"))
RAW = json.loads((HERE / "test-results" / ("bughunt.json" if BUG else "results.json")).read_text("utf-8"))
VIDEO = HERE / "test-results/video"
GIF = HERE / "evidence/bughunt" if BUG else HERE.parent / "evidence/gif"
MAX_S, MAX_B = 20, 3 * 1024 * 1024


def collect(suite, out):
    for s in suite.get("suites", []):
        collect(s, out)
    for sp in suite.get("specs", []):
        t = sp["tests"][0]
        r = t["results"][-1]
        notes = [a["description"] for a in [*t.get("annotations", []), *r.get("annotations", [])] if a["type"] == "got"]
        out[sp["title"].split(" ")[0]] = {
            "status": {"passed": "ผ่าน", "skipped": "รอ GPU"}.get(r["status"], "ไม่ผ่าน"),
            "got": notes[-1] if notes else "", "seconds": round(r["duration"] / 1000, 1)}
    return out


def make_gif(case_id):
    src, dst = VIDEO / f"{case_id}.webm", GIF / f"{case_id}.gif"
    if not src.exists():
        return
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(src)],
                               capture_output=True, text=True, check=True).stdout)
    speed = max(1.0, dur / (MAX_S - 1))  # ยาวเกินเพดานให้เร่งความเร็ว ไม่ตัดช่วงใดทิ้ง
    for colors, fps in ((96, 10), (48, 10), (32, 5)):
        vf = (f"setpts=PTS/{speed:.4f},fps={fps},scale=960:-2:flags=lanczos,split[a][b];"
              f"[a]palettegen=max_colors={colors}:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", vf, str(dst)], check=True)
        if dst.stat().st_size <= MAX_B:
            return
    print("GIF ใหญ่เกิน 3 MB:", dst.name, dst.stat().st_size)


GIF.mkdir(parents=True, exist_ok=True)
res = collect(RAW, {})
ids = [c["id"] for c in CASES if c["id"] in res]
todo = [i for i in ids if res[i]["status"] == "ไม่ผ่าน" or (not BUG and res[i]["status"] == "ผ่าน")]
with ThreadPoolExecutor(6) as ex:
    list(ex.map(make_gif, todo))

start = datetime.fromisoformat(RAW["stats"]["startTime"].replace("Z", "+00:00")).astimezone(timezone(timedelta(hours=7)))
n = {k: sum(res[i]["status"] == k for i in ids) for k in ("ผ่าน", "ไม่ผ่าน", "รอ GPU")}
if BUG:
    out = {"started": start.isoformat(timespec="seconds"), "bug_mode": 1, "passed": n["ผ่าน"], "failed": n["ไม่ผ่าน"], "skipped": n["รอ GPU"],
           "cases": [{"id": i, **res[i]} for i in ids]}
    (GIF / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", "utf-8", newline="\n")
    print(n, [i for i in ids if res[i]["status"] == "ไม่ผ่าน"])
    sys.exit()

tri = json.loads((HERE / "triage.json").read_text("utf-8")) if (HERE / "triage.json").exists() else {}
bad = [i for i in ids if res[i]["status"] == "ไม่ผ่าน"]
# ข้อที่ยังไม่จัดประเภทนับเป็นเว็บผิดไว้ก่อน
web_bad = [i for i in bad if tri.get(i, ['เว็บผิด'])[0] == 'เว็บผิด']
star = [c["id"] for c in CASES if c["min"]]
edge = [i for i in ids if re.match(r"TC-(R\d|PRI|G[1-6]-|G8-[1-4]|G9-[1-6]|G10)", i)]
ok = lambda xs: sum(res[i]["status"] == "ผ่าน" for i in xs)
ran = len(ids) - n["รอ GPU"]
t30 = re.search(r"ครบใน ([\d.]+)", res["TC-G1-5"]["got"])
gif_mb = sum(f.stat().st_size for f in GIF.glob("TC-*.gif")) / 1048576
mark = lambda b: "✅" if b else "❌"
head = (HERE / "TEST-PLAN.md").read_text("utf-8").split("\n")[0].replace("# Test Plan", "# Test Report")
o = [head, "", f"รัน {start:%d/%m/%Y %H:%M} น. · เว็บโหมดจำลอง BUG_MODE=0 · Playwright + Chromium · แผน: [TEST-PLAN.md](TEST-PLAN.md)", "",
     f"**ผ่าน {n['ผ่าน']} · ไม่ผ่าน {n['ไม่ผ่าน']} · รอผลจากเครื่อง GPU {n['รอ GPU']} · ทั้งหมด {len(ids)} ข้อ**", "",
     "## เทียบ Exit Criteria", "", "| เกณฑ์ | ผล | |", "|---|---|---|",
     f"| รันครบ 100% และผ่าน ≥ 95% | รัน {ran}/{len(ids)} · ผ่าน {100 * n['ผ่าน'] / max(ran, 1):.1f}% ของข้อที่รัน | {mark(ran == len(ids) and n['ผ่าน'] >= .95 * ran) if ran == len(ids) else '⏳ รอข้อ GPU'} |",
     f"| ข้อขั้นต่ำของโจทย์ผ่าน 100% | {ok(star)}/{len(star)} | {mark(ok(star) == len(star))} |",
     f"| ค่าขอบไม่ผ่าน = 0 | ผ่าน {ok(edge)}/{len(edge)} | {mark(ok(edge) == len(edge))} |",
     f"| เว็บผิดที่ยังไม่แก้ = 0 | {len(web_bad)} | {mark(not web_bad)} |",
     f"| ชุด 30 ภาพ ≤ 60 วินาที | {t30[1] if t30 else '—'} วินาที | {mark(bool(t30) and float(t30[1]) <= 60)} |", "",
     "## ข้อที่ไม่ผ่าน", ""]
o += ["| รหัส | ประเภท | สาเหตุ |", "|---|---|---|"] + [f"| {i} | {tri.get(i, ['ยังไม่จัด'])[0]} | {tri.get(i, ['', res[i]['got']])[1]} |" for i in bad] if bad else ["ผ่านทุกข้อที่รัน"]
if tri.get("history"):
    o += ["", "## ที่เคยไม่ผ่านและแก้แล้ว", "", "| พบที่ | ประเภท | ปัญหา | แก้อย่างไร |", "|---|---|---|---|"] + ["| " + " | ".join(h) + " |" for h in tri["history"]]
o += ["", "## ผลรายข้อ", "", f"GIF ทุกไฟล์กว้าง 960 px ไม่เกิน 3 MB และ 20 วินาที (รวม {gif_mb:.1f} MB) · ข้อที่ยาวกว่านั้นเร่งความเร็ว ไม่ได้ตัด · ภาพสุดท้ายมีแถบบอกผลที่คาดและผลที่ได้", "",
      "| รหัส | ทดสอบ | ผลที่คาด | ผลที่ได้ | ผล | GIF |", "|---|---|---|---|---|---|"]
esc = lambda x: x.replace("|", "\\|").replace("<", "&lt;")
for c in CASES:
    r = res[c["id"]]
    g = f"[ดู](../evidence/gif/{c['id']}.gif)" if (GIF / f"{c['id']}.gif").exists() else "—"
    o.append(f"| {c['id']}{' ★' if c['min'] else ''} | {esc(c['title'])} | {esc(c['expected'])} | {esc(r['got']) or '—'} | {r['status']} | {g} |")
(HERE / "TEST-REPORT.md").write_text("\n".join(o) + "\n", "utf-8", newline="\n")
print(n, bad, f"GIF {gif_mb:.1f} MB")
