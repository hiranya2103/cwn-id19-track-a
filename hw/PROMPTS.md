# Prompts · ข้อ 10 CoolerCheck

พรอมต์ที่ใช้จริงทุกขั้น เรียงตามรหัสขั้นในเกณฑ์คะแนน · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

| ขั้น | เครื่องมือ · โมเดล | วันที่ (Asia/Bangkok) | ไฟล์ที่ได้ |
|---|---|---|---|
| A1–A4 | Claude Code · Claude Opus 5.5 (เซสชันเดียว ผู้ใช้สั่ง ผู้ใช้ตรวจ) | 2026-12-16 | `docs/USER-STORIES.md` · `docs/REQUIREMENTS.md` · `docs/DESIGN.md` · `docs/TEST-DATA.md` · `docs/BUGS-SECRET.md` |
| B | agent-team · Claude Code (yolo) + Codex (cyolo) | 2026-12-16 ถึง 12-17 | `plan/` · `agent-team/` · `app/` |
| D1–D2 | Claude Code · Claude Opus 5.5 | 2026-12-18 | `test/CHARTERS.md` · `test/EXPLORATION.md` · `test/TEST-PLAN.md` |
| D3 | Codex (`cyolo1`) | 2026-12-18 | `test/PLAN-REVIEW.md` |
| D4 | Claude Code · Claude Opus 5.5 | 2026-12-18 ถึง 12-19 | `test/e2e/` · `test/TEST-REPORT.md` · `evidence/gif/` |
| D5 | Codex (`cyolo1`) | 2026-12-19 | `test/BUG-HUNT.md` |
| M · C · E | Claude Code · Claude Opus 5.5 | 2026-12-19 | `results/` · `DELIVERY.md` |

## A1–A4 · Requirement และ Design

**พรอมต์ของผู้ใช้**

```text
ลองอ่าน 05_Final_Homework_Slides.html และ 05_Final_Homework/README.md … สรุปให้ฉันว่าแท้จริงแล้วเขาต้องการอะไร …
บอกแพลนเป็น ticket ว่าจะทำอะไรก่อนหลัง
เริ่มเลย
```

**พรอมต์งานที่ Claude Code ใช้ทำระยะ A** (ticket T10–T13 ของแผน)

```text
อ่านบทสัมภาษณ์หัวข้อ 1.1 ของ problems/10_coolercheck.md ทั้งหมด และโจทย์กลางหัวข้อ "กติกากลาง" "ข้อกำหนดของเว็บเพื่อการตรวจ"
"การวัด Serving" "รูปแบบล็อก NGINX" "schema ของ predictions.jsonl" และเกณฑ์คะแนน A1–A4 แล้วเขียน
1. docs/USER-STORIES.md: ≥ 15 เรื่อง · ผู้ใช้เป็น 1 ใน 3 บทบาท · Must/Should/Could ทุกเรื่อง ·
   อ้างบทพูดพร้อมลิงก์บรรทัดของไฟล์โจทย์ · เกณฑ์ยอมรับที่ทดสอบได้
2. docs/REQUIREMENTS.md: FR · BR ครบ G1–G12 และ R1–R4 (16 ข้อ) ทุกกติกาที่มีตัวเลขมีค่าขอบ 3 จุดตรงโจทย์ ·
   NFR ≥ 6 ข้อที่มีค่า SLO และเกณฑ์คุณภาพตัวเลขเดียวกับไฟล์โจทย์ · ตาราง User Story → Requirement
   ที่ทุกเรื่อง Must มี Requirement · ฟังก์ชันสถานะอ้างอิงที่ทดสอบกับตารางค่าขอบจริงแล้ว
3. docs/DESIGN.md: Mermaid 4 ภาพ (Architecture · ER · Sequence · State) · API contract Dispatcher ↔ NGINX
   ตามโค้ดอ้างอิงของบทเรียน · การออกแบบ Outbox/Dispatcher ของ G3 G4 G5 G6 · ข้อกำหนดของเว็บเพื่อการตรวจครบ 5 ส่วน
4. docs/TEST-DATA.md: ข้อมูลของค่าขอบทุกจุดของ R1–R4 และ G1–G12 พร้อมวิธีสร้างไฟล์ ·
   docs/BUGS-SECRET.md: BUG_MODE=1 ทำให้ 3 กติกา (จาก R1–R4 และ G3–G6) ผิดที่ค่าขอบ
ห้ามคัดลอกเนื้อหาหรือตัวเลขจากข้อตัวอย่าง (ใช้ดูรูปแบบได้) · ตรวจทุกตัวเลขในเอกสารด้วยสคริปต์ก่อนส่ง
```

## B · แผน 14 บล็อกและพรอมต์ของแต่ละบล็อก

**พรอมต์ของผู้ใช้**

```text
เริ่มเลย
แผนคุณไม่ได้ คุณต้องใช้ yolo เป็นบัญชีหลัก …
รันเลย
แต่ละ block ก็รายงานฉันเป็นระยะๆ
```

**พรอมต์งานที่ส่งให้แต่ละบล็อก** (`detail` และเกณฑ์เสร็จ `done` จาก [`plan/blocks.json`](plan/blocks.json))

### B01 · โครงโปรเจกต์ + compose + DB schema

```text
สร้าง docker-compose.yml ที่มี service ชื่อ web · db · nginx · mock-ai-0 · mock-ai-1 (ชื่อตรงตัว) · .env.example ตาม DESIGN.md §6.1 · web/ เป็น Next.js (App Router · output standalone · Dockerfile multi-stage) มี GET /api/health → {"status":"ok"} หลังเชื่อม DB ได้ · web รัน migration SQL (ตาราง users batches items overrides dispatcher_state upstream_stats ตาม ER ใน DESIGN.md §2.2) และ seed 4 บัญชี (bcrypt ของ Hw-test-pass) ตอนเริ่ม · db มี healthcheck · nginx mount ./logs → hw/app/logs · ทำ placeholder ให้ nginx/ และ mock-ai/ build ผ่าน (บล็อกอื่นจะเติม) · เพิ่ม web/lib/db.ts (pg pool) และ web/lib/auth.ts (session cookie · role · unit)

เสร็จเมื่อ: docker compose config ผ่าน · web build ผ่าน · migration + seed สร้าง 4 บัญชี · /api/health ตอบ 200 {"status":"ok"}
```

### B02 · กติกาสถานะ R1–R4 · G7 · G9 · G10 · BUG_MODE

```text
web/lib/rules.ts: status(cola,fanta,sprite) ตาม REQUIREMENTS.md §2.2 · answerFromRaw(raw) นับกรอบ conf ≥ conf_threshold (coca-cola→cola) · okRate() คำนวณด้วยจำนวนเต็มปัดครึ่งขึ้น 1 ตำแหน่ง · isRed() เกณฑ์ 60.0 · retryAfter(P,n) ของ G6 · ค่าคงที่ G1 G2 G3 G6 G8 · BUG_MODE อ่านที่ไฟล์นี้ไฟล์เดียวตาม BUGS-SECRET.md · web/lib/rules.test.ts ทดสอบทุกแถวของตารางค่าขอบใน TEST-DATA.md ทั้ง BUG_MODE=0 (ผ่านหมด) และ BUG_MODE=1 (ผิดตรง 3 จุดตาม BUGS-SECRET)

เสร็จเมื่อ: rules.test.ts ผ่านครบทุกค่าขอบใน TEST-DATA.md เมื่อ BUG_MODE=0 และผิดตรง 3 จุดตาม BUGS-SECRET.md เมื่อ BUG_MODE=1
```

### B03 · mock-ai 2 ตัว + nginx โหมดจำลอง

```text
mock-ai/ FastAPI + Dockerfile: POST /v1/detect (multipart file · Bearer key) ตาม DESIGN.md §3 · ชื่อไฟล์ a<cola>_f<fanta>_s<sprite> (มีข้อความต่อท้ายได้) → boxes จำนวนเท่านั้นต่อคลาส conf 0.9 · ชื่ออื่น = a8_f8_s8 · poison → 500 ทุกครั้ง · fail2 → 500 สองครั้งแรกต่อชื่อไฟล์ (ตัวนับในไฟล์บน volume ร่วม /state ใช้ร่วม 2 ตัว · ล็อกไฟล์) · POST /reset ล้างตัวนับ · หน่วง MOCK_DELAY_MS · GET /health · พอร์ต mock-ai-0=8101 mock-ai-1=8201 · nginx/: Dockerfile + nginx.conf.template (envsubst AI_API_KEY ตอนเริ่ม) least_conn · max_fails=1 fail_timeout=10s · proxy_next_upstream error timeout non_idempotent · log_format hw ตาม DESIGN.md §3 ป้าย hw-19a-c1ox9l · access log → /var/log/hw/nginx_access.log · client_max_body_size 32m · add_header X-Request-Id X-Upstream

เสร็จเมื่อ: curl ผ่าน nginx :8080/v1/detect ด้วย a9_f7_s5.jpg ได้ 21 boxes + header X-Upstream X-Request-Id · ไม่มี key → 401 · poison → 500 · fail2 สำเร็จครั้งที่ 3 · ล็อกเป็นรูปแบบ hw
```

### B04 · ล็อกอิน + รับชุด G1 G2 G3 G6 + API ทดสอบ

```text
POST /api/login · /api/logout · middleware ตรวจสิทธิ์ G12 (หน้า → redirect /login · API → 403) · POST /api/batches ตาม DESIGN.md §4.1: ตรวจ G1 G2 (magic bytes JPG/PNG · ≤ 5,242,880 ไบต์) G3 · ชุดปกติใช้ pg_advisory_xact_lock + นับ P ในธุรกรรมเดียวกับ INSERT · เกิน → 429 + Retry-After · ผิด → 400 {error} ไม่บันทึกอะไร · สำเร็จ 201 {batch_id} · POST /api/test/reset และ /api/test/dispatcher (ENABLE_TEST_API=1 + X-Test-Key) ตาม DESIGN.md §6.3 (reset เรียก mock /reset ด้วย) · GET /api/items (ตามสิทธิ์ ใหม่อยู่บน) · POST /api/items/[id]/override (G8 · เก็บประวัติ) · GET /api/report?date= และ /api/report.csv (G9 G10 G11 Asia/Bangkok) · GET /api/telemetry (G12 admin)

เสร็จเมื่อ: ชุด 30 รับ 31 ปฏิเสธ · ไฟล์ 5,242,881 ไบต์ปฏิเสธทั้งชุด · ด่วน 6 ปฏิเสธ · P+n=201 ได้ 429 Retry-After 60 · override 9 ตัวอักษรปฏิเสธ · staff2 ไม่เห็น U1 · admin1 ส่งงานไม่ได้
```

### B05 · Dispatcher G4 G5 + telemetry

```text
worker loop เริ่มตอน server boot (instrumentation.ts) จำนวน DISPATCH_WORKERS=4 · การหยิบตาม DESIGN.md §4.2 (lock แถว dispatcher_state · urgent_streak · FOR UPDATE SKIP LOCKED · seq ครั้งแรก) · paused จาก /api/test/dispatcher · ส่ง POST {AI_BASE_URL}/v1/detect พร้อม Bearer AI_API_KEY · timeout 60s (AbortController) · G5 ตาม §4.3 · บันทึก raw answer model_status status upstream(X-Upstream) request_id(X-Request-Id) · upstream_stats + กติกา up/down ตาม §4.4 · คืนรายการค้าง PROCESSING > 90s ตอนเริ่ม

เสร็จเมื่อ: หยุด→ปกติ 10 ด่วน 5+5→เปิด ได้ data-seq ไม่มีด่วนติดกันเกิน 4 และด่วนครบก่อนปกติรายการที่ 3 · fail2 attempts 3 ได้ผล · poison ERROR attempts 3 · ชุด 30 เสร็จใน 60 วินาทีและกระจาย 2 upstream
```

### B06 · หน้า login · submit · results · แก้ผล

```text
ทำตาม DESIGN.md §6.4 และ §6.6 (สไตล์ SiteSafe ใน /workspace/_ref/sitesafe/app/web · สีหลัก #b91c1c · โลโก้ใช้ web/public/logo.svg ถ้ามี) · /login · /submit (input file multiple · checkbox ด่วน · fetch POST /api/batches · แสดง error และ Retry-After) · /results ตารางเดียวไม่แบ่งหน้า ≥ 300 แถว รีเฟรช 2 วินาที · result-row มี data-item data-unit data-urgent data-status data-original-status data-seq data-attempts data-upstream data-request-id · ปุ่ม override-open เฉพาะผู้ตรวจทาน · modal override-status override-reason override-submit override-error · layout มีแถบบนตามบทบาท และ build-stamp ท้ายทุกหน้า (STUDENT_TAG · AI_MODE · GIT_COMMIT · เวลา UTC · VAST_INSTANCE_ID)

เสร็จเมื่อ: ทุก data-testid และ attribute ของ login submit results override และ build-stamp มีครบตาม DESIGN.md §6.4 และใช้งานได้ด้วย 4 บัญชีทดสอบ
```

### B07 · หน้า report + CSV · telemetry

```text
/report: report-date (เปิดเป็นวันนี้ Asia/Bangkok) · report-row 1 แถวต่อหน่วยงาน attribute data-unit data-ok-rate data-alert data-total data-n-ok data-n-warn data-n-alert data-n-invalid data-n-error · แถวแดงตาม G10 · report-export-csv ดาวน์โหลด /api/report.csv · /telemetry (admin): telemetry-pending · upstream-row (data-upstream data-state data-count) รีเฟรช 2 วินาที · หน้าตาตาม DESIGN.md §6.6

เสร็จเมื่อ: report-row และ CSV ตรงกันทุกตัวเลข · data-alert red เมื่ออัตรา < 60.0 · telemetry-pending และ upstream-row มีครบ · staff1 เปิด /telemetry ไม่ได้
```

### B08 · โลโก้ CoolerCheck (SVG)

```text
ตอบเป็นเนื้อหาไฟล์ SVG ล้วน (เริ่มด้วย <svg และจบด้วย </svg>) ขนาด viewBox 0 0 64 64 ไม่มีข้อความอื่น ไม่มี script ไม่มีภาพภายนอก

เสร็จเมื่อ: SVG ถูกต้องเปิดในเบราว์เซอร์ได้ เป็นไอคอนตู้แช่มีขวด 3 สี (แดง ส้ม เขียว) โทนหลักแดง #b91c1c อ่านชัดที่ขนาด 32 px บนพื้นเข้ม
```

### B09 · ข้อมูลทดสอบ make_fixtures

```text
สคริปต์ Python (Pillow) สร้างทุกไฟล์ใน /workspace/cwn-id19-track-a/hw/docs/TEST-DATA.md ลง test/fixtures/out/ (JPG เทา 640×360 · ไฟล์ขนาดพอดี 5,242,879/5,242,880/5,242,881 ไบต์ด้วยการเติมไบต์หลัง FFD9 · PNG · notes.txt · ชุด 30/31 ไฟล์) · มี --check ตรวจขนาดและชื่อ

เสร็จเมื่อ: python3 make_fixtures.py && python3 make_fixtures.py --check ผ่าน และสร้างไฟล์ครบทุกแถวของ TEST-DATA.md
```

### B10 · GPU serving: micro-batch server + NGINX c1 c2 c3

```text
ดัดแปลง /workspace/_ref/lab6_microbatch_lb/server.py: POST /v1/detect ตอบ boxes ทุกกรอบ conf ≥ 0.10 (cls เป็นชื่อคลาส · xyxy พิกเซลภาพต้นฉบับ · conf 4 ตำแหน่ง) + conf_threshold + imgsz ตาม DESIGN.md §3 · MAX_BATCH MAX_WAIT_MS MODEL_PATH (best.pt/baseline.pt) · ai/serve/cluster.sh up c1|c2|c3 (c1: 8101 MAX_BATCH=1 · c2: 8101 micro · c3: 8101–8104 GPU0 + 8201–8204 GPU1 · CUDA_VISIBLE_DEVICES ตามกลุ่ม) และ stop-gpu1 · ai/serve/nginx_c1.conf nginx_c2.conf nginx.conf (c3) ตาม DESIGN.md §3 ป้าย hw-19a-c1ox9l · key ผ่าน include /etc/nginx/hw_api_key.conf ที่สร้างจาก env และไม่ commit · log ไป /root/hw/results/serving/

เสร็จเมื่อ: server.py รันบน CPU ด้วย yolo11s.pt ได้ boxes ตาม schema · cluster.sh up c3 สร้าง 8 process ตามพอร์ต · nginx -t ผ่านทั้ง 3 ไฟล์ · ไม่มี key จริงในไฟล์
```

### B11 · สคริปต์เทรน + วัด validation

```text
ดัดแปลง /workspace/_ref/lab1_yolo: ai/train/download.py (Roboflow soda-bottles v4 รูปแบบ YOLO ด้วย ROBOFLOW_API_KEY · ใช้เฉพาะ train/valid · ห้ามใช้ test) · split.json (id+sha256 ของ Training 1,547 · Validation 486) · train.py yolo11s.pt · seed 1606438874 · epochs ≥ 10 · ไม่ใช้ time= · callback เขียน train-log.csv ทุก optimizer step (tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb) และ val-log.csv ทุก epoch · คัดลอก baseline.pt หลังบันทึก epoch ที่ 3 (index 2) · train-config.json model-card.json curves.png data.yaml · ai/train/val_eval.py เลือก conf_threshold จาก validation แล้วเขียน val_predictions.jsonl (schema README · มี truth) ของ baseline และ trained · ไฟล์ผลทั้งหมดเขียนลง ~/hw/results/train/ ขณะรัน

เสร็จเมื่อ: train.py --dry-run (1 epoch · fraction เล็ก · CPU) เขียนไฟล์ผลครบทุกไฟล์ตาม schema และ val_eval.py คำนวณ status_agreement ได้
```

### B12 · วัดชุดลับ · loadgen · failover

```text
ai/eval/hidden_eval.py: ส่งทุกรายการใน manifest.csv ตาม ORDER (sha256 ของ f"{NONCE}:{id}") ไป http://127.0.0.1:8080 พร้อมกัน 4 · 1 คำขอต่อรายการ · ไม่ส่งซ้ำ · เขียน baseline_predictions.jsonl / predictions.jsonl ตาม schema · ai/loadgen/loadgen.py: closed-loop · ขั้น N 1,2,4,8,16,32,48,64,96,128,192,256 · warm-up 10 + 60 วินาที · หยุดเมื่อไม่ผ่าน SLO (p95 ≤ 1000 ms · error < 1%) 2 ขั้นติด · ผู้ใช้ u ครั้ง j ใช้ ORDER[(u+j)%len] · บันทึก loadgen_raw.jsonl ทุกคำขอ · ai/loadgen/summarize.py สร้าง summary.json ด้วยนิยาม nearest-rank ของ README · ai/loadgen/failover.py: N_f = max(1, floor(cap_c3×0.5)) 90 วินาที หยุดกลุ่ม GPU1 ที่วินาที 30 (เรียก cluster.sh stop-gpu1) · failover_timeline.json · error 3 ช่วง

เสร็จเมื่อ: ทดสอบกับ mock ผ่าน nginx ได้ loadgen_raw.jsonl และ summary.json ที่คำนวณซ้ำได้ตรง · hidden_eval.py เขียนครบตาม manifest ทดลอง · failover.py เขียน timeline ครบ
```

### B13 · Live dashboard + timelapse + runbook

```text
dashboard/: หน้า HTML 4 ช่องตาม README ขั้นที่ 4 (ซ้ายบน ภาพหน้า Instances ของ Vast.ai ล่าสุด · ขวาบน nvidia-smi 2 ใบทุก ≤ 5 วินาทีผ่าน SSH tunnel · ซ้ายล่าง กราฟ train/val loss + ตัวชี้วัดจาก train-log.csv val-log.csv · ขวาล่าง ความคืบหน้า eval) · capture.py ใช้ Playwright จับทุก 20 วินาที JPEG q70 กว้าง 1280 ≤ 150 KB ฉีด CSS เบลออีเมล ยอดเงิน key แล้ว scp ขึ้น ~/evidence/evidence/live/timelapse/frames/ ทันที · make_mp4.sh ตาม README · ai/RUNBOOK.md ลำดับคำสั่งวันเช่า (recorder ก่อน · echo phase > ~/hw/PHASE ทุกช่วง · teardown kill recorder)

เสร็จเมื่อ: dashboard เปิดได้ด้วยข้อมูลตัวอย่าง · capture.py จับภาพตามเพดานขนาด · make_mp4.sh ได้ mp4 ≤ 10 MB · RUNBOOK ครบทุกช่วง setup→teardown
```

### B14 · รวม + ทดสอบจาก clone ใหม่

```text
แก้ให้ทุกส่วนทำงานร่วมกัน · ทดสอบจากสำเนาใหม่: cp .env.example .env && docker compose up -d --build แล้วจับเวลาถึง /api/health 200 (ต้อง ≤ 600 วินาที) · เขียน test/smoke.spec.ts (Playwright) ครอบ V1–V17 ตาม DESIGN.md §6.5 โดยใช้ไฟล์จาก test/fixtures · รันทั้ง BUG_MODE=0 (ผ่านหมด) และ BUG_MODE=1 (ไม่ผ่าน ≥ 3 กติกา) · ตรวจ LF และไม่มี secret · TEST.md บันทึกผลจริงทุกข้อ

เสร็จเมื่อ: TEST.md แสดง health ภายใน 600 วินาที · V1–V17 ของ smoke ผ่านครบเมื่อ BUG_MODE=0 · ไม่ผ่าน ≥ 3 กติกาเมื่อ BUG_MODE=1
```

## D · Verification

**พรอมต์ของผู้ใช้**

```text
ทำ B ต่อให้เสร็จ
โอเคตามนั้น
มองด้วยตาเปล่า / ก่อนเทรนหลังเทรน / ฉันอยากเห็นด้วยตา ไม่ใช่แค่โค้ด
```

**D3 · พรอมต์ตรวจไขว้ Test Plan** (ส่งให้ Codex `cyolo1`)

```text
คุณเป็นผู้ตรวจไขว้ Test Plan (ขั้น D3) ผู้เขียนแผนคือ Claude คุณคือ Codex ซึ่งเป็นคนละค่าย
อ่านเฉพาะไฟล์ใน /workspace/_devtool/d3/a: TEST-PLAN.md (สิ่งที่ตรวจ) · REQUIREMENTS.md · TEST-DATA.md · PROBLEM.md (หัวข้อ 4 5 9) · HOMEWORK.md (กติกากลาง G1–G12 · ข้อกำหนดของเว็บเพื่อการตรวจ · เกณฑ์ D1–D5) · EXPLORATION.md
ห้ามเปิดโฟลเดอร์อื่น โดยเฉพาะไฟล์ BUGS-SECRET.md ห้ามค้นหรืออ่านเด็ดขาด
ตรวจ: (1) ค่าที่คาดผิดจากโจทย์หรือไม่ ทุกแถว (2) Test Case ขั้นต่ำหัวข้อ 9 ขาดหรือไม่ (3) ค่าขอบ 3 จุดของ G1–G10 และ R1–R4 ขาดจุดใด (4) FR หรือ BR ที่อ้าง Test Case ซึ่งไม่ได้ทดสอบสิ่งนั้นจริง (5) Exit Criteria วัดได้จริงหรือไม่ (6) ข้อที่ผ่านได้ทั้งที่เว็บผิด
อย่าชมเชย อย่ารายงานเรื่องถ้อยคำ รายงานเฉพาะปัญหาที่มีหลักฐานจากไฟล์ ถ้าไม่พบในข้อใดให้บอกว่าไม่พบ
เขียนผลลงไฟล์ /workspace/_devtool/d3/a/REVIEW.md ภาษาไทย เป็นตาราง Markdown คอลัมน์: ลำดับ | ความรุนแรง (สูง/กลาง/ต่ำ) | Test Case หรือหัวข้อ | ปัญหาและหลักฐาน | ข้อเสนอ  เรียงจากรุนแรงสูง แล้วปิดท้ายด้วยสรุป 1 บรรทัดว่าแผนใช้ได้หรือไม่
นิยาม สูง = ค่าที่คาดผิดจากโจทย์ ขาดข้อขั้นต่ำ หรือทำให้จับข้อผิดพลาดของกติกาไม่ได้
ตอบสั้น ๆ 1 บรรทัดเมื่อเขียนไฟล์เสร็จ
```

**D5 · พรอมต์ตัดสินการจับบั๊ก** (ส่งให้ Codex `cyolo1`)

```text
คุณคือ Codex ผู้ตัดสินการจับบั๊ก (ขั้น D5) ของแทร็ก A ผู้เขียนชุดทดสอบคือ Claude
อ่านเฉพาะไฟล์ใน /workspace/_devtool/d5/a: results.json (ผลรันกับเว็บ BUG_MODE=1) · normal.md (ผลรันกับเว็บปกติ) · TEST-PLAN.md · REQUIREMENTS.md · PROBLEM.md · HOMEWORK.md
ห้ามเปิดโฟลเดอร์อื่น โดยเฉพาะ BUGS-SECRET.md และโค้ดเว็บ ห้ามค้นหรืออ่านเด็ดขาด
เว็บ BUG_MODE=1 มีบั๊กฝังไว้ 3 ข้อ ตัดสินจากผลรันว่าจับได้กี่ข้อจาก 3: ข้อที่ไม่ผ่านแต่ละข้อเป็นอาการของบั๊กใด เทียบกฎข้อใด ตัดข้อที่ไม่ผ่านในเว็บปกติด้วย (ไม่ใช่บั๊กที่ฝัง) และรวมข้อที่มาจากบั๊กเดียวกัน ถ้าจับได้ไม่ครบให้บอกสาเหตุและ Test Case ที่ควรเพิ่ม
เขียนลง /workspace/_devtool/d5/a/VERDICT.md ภาษาไทย สั้น: บรรทัดแรก "จับได้ N จาก 3" แล้วตาราง Markdown คอลัมน์: บั๊ก | Test Case ที่จับได้ | อาการ (ผลที่คาด → ผลที่ได้) | กฎที่ผิด | ค่าขอบที่ชี้ตำแหน่ง ปิดท้ายด้วยรายการที่จับไม่ได้ (หรือ "ไม่มี")
```

## M · C · E · เครื่องเช่าและรายงาน

**พรอมต์ของผู้ใช้**

```text
ฉันคิดว่า 5$ น่าจะพอสำหรับ 2 เครื่องปะ … เช่า 2 ใบ แบบ data parallel ใช่ไหม
โอเคตามนั้น เดี๋ยวเติมให้
เวลาทดสอบ หรือจะให้ล็อกอินอะไรก็เปิดหน้าจอให้ดูด้วยได้ไหม
```

ขั้นตอนบนเครื่องเช่าทำตาม [`app/ai/RUNBOOK.md`](app/ai/RUNBOOK.md) ทีละช่วง (`setup` ถึง `teardown`) · รายการภาพที่โมเดลตอบผิดใน `COMPARE.md` มาจากผู้ใช้ดูด้วยตาเอง AI ใช้เพียงค่าความมั่นใจช่วยเรียงลำดับ
