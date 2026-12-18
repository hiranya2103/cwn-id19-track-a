# REPORT · cwn19a

**run:** `cwn19a-20261216-155917` · `/workspace/.agent-team/cwn19a-20261216-155917` · โจทย์: สร้างระบบ CoolerCheck (การบ้าน CWN ข้อ 10 · แทร็ก A · ป้ายเครื่อง hw-19a-c1ox9l) ให้ครบตามเอกสาร /workspace/cwn-id19-track-a/hw/docs/ (REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) และโจทย์ /workspace/_ref/spec/README.md + /workspace/_ref/spec/problems/10_coolercheck.md · ส่วนเครื่องเรา: Next.js + PostgreSQL + Dispatcher + nginx + mock-ai-0/1 ใน docker compose พอร์ต 3430 เปิดด้วย 3 คำสั่ง (cp .env.example .env · docker compose up -d --build) และผ่านชุดทดสอบลับ V1–V17 · ส่วนเครื่องเช่า: สคริปต์เทรน YOLO11s · FastAPI micro-batching · NGINX · วัดผลชุดลับ · loadgen · failover · dashboard/timelapse · โค้ดอ้างอิงที่ดัดแปลงได้: /workspace/_ref/sitesafe (เว็บ+serving) · /workspace/_ref/lab1_yolo · /workspace/_ref/lab6_microbatch_lb · กติกาบังคับ: data-testid และ attribute ตรง DESIGN.md §6.4 ทุกตัว · หน้าตาตาม DESIGN.md §6.6 · ไฟล์ .sh/Dockerfile/*.conf เป็น LF · ห้ามมี API key หรือรหัสจริงในไฟล์ใด (ใช้ .env และ <AI_API_KEY>) · ห้ามใช้ Next.js Server Action สำหรับส่งชุด (ใช้ fetch → Route Handler เพื่อให้ได้ HTTP 429 จริง) · ห้ามเปิดหรือคัดลอกภาพชุดวัดผลลับ · ทุกไฟล์อยู่ใต้ app/ ตามโครง hw/app ของโจทย์ (web/ nginx/ mock-ai/ dashboard/ ai/train ai/serve ai/eval ai/loadgen logs/)

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ), yolo2(ทำ) | 12.50 | 4.12 | 194,700 | 2 | ok | ✅ docker-compose.yml |
| **B02** | 🔍 review | yolo5(ทำ), cyolo2(ตรวจ) | yolo5(ทำ), cyolo2(ตรวจ), yolo4(ทำ), cyolo3(ตรวจ) | 7.25 | 6.47 | 164,130 | 4 | ok | ✅ web/lib/rules.ts |
| B03 | 🧠 yolo | yolo4(ทำ) | yolo2(ทำ) | 12.50 | 0.83 | 27,390 | 1 | ok | ✅ mock-ai/main.py |
| **B04** | 🧠 yolo | yolo5(ทำ) | yolo5(ทำ), yolo1(ทำ) | 25.00 | 20.95 | 374,716 | 2 | ok | ✅ web/app/api/batches/route.ts |
| **B05** | 🔍 review | yolo4(ทำ), cyolo5(ตรวจ) | yolo2(ทำ), cyolo4(ตรวจ), yolo3(ทำ), cyolo5(ตรวจ), cyolo2(ตรวจ), cyolo1(ตรวจ) | 36.25 | 5.48 | 721,434 | 8 | ok | ✅ web/lib/dispatcher.ts |
| B06 | 🧠 yolo | yolo3(ทำ) | yolo5(ทำ) | 25.00 | 12.25 | 132,294 | 1 | ok | ✅ web/app/results/page.tsx |
| B07 | 🧠 yolo | yolo5(ทำ) | yolo3(ทำ) | 12.50 | 6.05 | 103,264 | 1 | ok | ✅ web/app/report/page.tsx |
| B08 | 🏆 best_of | cyolo2(ตอบ), cyolo3(ตอบ), cyolo4(ตัดสิน) | cyolo2(ทำ), cyolo4(ตอบ), cyolo2(ตอบ), cyolo5(ตัดสิน) | 9.75 | 0.52 | 41,095 | 4 | ok | ✅ web/public/logo.svg |
| B09 | ⚙️ cyolo | cyolo1(ทำ) | cyolo1(ทำ) | 7.50 | 1.28 | 13,908 | 1 | ok | ✅ test/fixtures/make_fixtures.py |
| B10 | 🧠 yolo | yolo2(ทำ) | yolo3(ทำ), yolo1(ทำ) | 12.50 | 10.22 | 227,980 | 2 | ok | ✅ ai/serve/server.py |
| B11 | 🧠 yolo | yolo3(ทำ) | yolo4(ทำ), yolo3(ทำ) | 25.00 | 12.57 | 314,873 | 2 | ok | ✅ ai/train/train.py |
| B12 | 🧠 yolo | yolo1(ทำ) | yolo5(ทำ), yolo3(ทำ) | 25.00 | 29.45 | 179,707 | 2 | ok | ✅ ai/loadgen/loadgen.py |
| B13 | 🧠 yolo | yolo2(ทำ) | yolo4(ทำ) | 12.50 | 9.52 | 175,618 | 1 | ok | ✅ dashboard/capture.py |
| **B14** | 🧠 yolo | yolo2(ทำ) | yolo2(ทำ) | 25.00 | 15.27 | 854 | 1 | ok | ✅ TEST.md |

- tokens รวมของบล็อก **2,671,963** = ผลรวมจาก ledger ของ run (32 การเรียก) **2,671,963** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 0 ครั้ง · 0 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 106.0 นาที · จริง 1488.8 นาที
- บล็อกเสร็จ 14/14

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B01: แผน yolo1(ทำ) → จริง yolo1(ทำ), yolo2(ทำ)
- B02: แผน yolo5(ทำ), cyolo2(ตรวจ) → จริง yolo5(ทำ), cyolo2(ตรวจ), yolo4(ทำ), cyolo3(ตรวจ)
- B03: แผน yolo4(ทำ) → จริง yolo2(ทำ)
- B04: แผน yolo5(ทำ) → จริง yolo5(ทำ), yolo1(ทำ)
- B05: แผน yolo4(ทำ), cyolo5(ตรวจ) → จริง yolo2(ทำ), cyolo4(ตรวจ), yolo3(ทำ), cyolo5(ตรวจ), cyolo2(ตรวจ), cyolo1(ตรวจ)
- B06: แผน yolo3(ทำ) → จริง yolo5(ทำ)
- B07: แผน yolo5(ทำ) → จริง yolo3(ทำ)
- B08: แผน cyolo2(ตอบ), cyolo3(ตอบ), cyolo4(ตัดสิน) → จริง cyolo2(ทำ), cyolo4(ตอบ), cyolo2(ตอบ), cyolo5(ตัดสิน)
- B10: แผน yolo2(ทำ) → จริง yolo3(ทำ), yolo1(ทำ)
- B11: แผน yolo3(ทำ) → จริง yolo4(ทำ), yolo3(ทำ)
- B12: แผน yolo1(ทำ) → จริง yolo5(ทำ), yolo3(ทำ)
- B13: แผน yolo2(ทำ) → จริง yolo4(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)
- event worker_stop:  → โควตา 81% ≥ เกณฑ์ 80%
- event worker_switch: B14 yolo4→yolo2 บัญชี yolo4 หยุดรับงาน: โควตา 81% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 81% ≥ เกณฑ์ 80%
- event worker_switch: B13 yolo1→yolo2 บัญชี yolo1 หยุดรับงาน: โควตา 81% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 88% ≥ เกณฑ์ 80%
- event worker_switch: B07 yolo3→yolo2 บัญชี yolo3 หยุดรับงาน: โควตา 88% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 100% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 80% ≥ เกณฑ์ 80%
- event worker_switch: B14 yolo2→yolo3 บัญชี yolo2 หยุดรับงาน: โควตา 80% ≥ เกณฑ์ 80%
- event worker_stop:  → โควตา 88% ≥ เกณฑ์ 80%

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"yolo": 0.6465, "review": 0.2747, "best_of": 0.053, "cyolo": 0.1711}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น

## บล็อกที่คลาดจากแผนมากที่สุด

**B05 · Dispatcher: แผน 36.25 นาที · ตาราง 5.48 นาที (ต่าง −30.77 นาที)**

- ตัวเลข 5.48 นับเฉพาะรอบสุดท้าย เมื่อรวมทุกการเรียกใน `ledger.jsonl` (8 ครั้ง) ใช้ราว 39 นาที ใกล้เคียงแผน
- ใช้หลายรอบเพราะผู้ตรวจ (Codex) ให้แก้ และมีการหยุดพักระหว่างรันเมื่อโควตาถึงเกณฑ์
- บล็อกที่**ช้ากว่าแผน**มีบล็อกเดียวคือ B12 (แผน 25.00 · จริง 29.45 นาที)

## ทำไมเวลารวมจริง 1,488.8 นาที แต่แผน 106 นาที

เวลารวมนับตามนาฬิกาตั้งแต่เริ่มจนจบ รวมช่วงที่ไม่มีใครทำงาน

| ช่วง | เกิดอะไร |
|---|---|
| 16 ธ.ค. 15:59–16:09 | B01 · B10 · B11 เกินเวลา 600 วินาทีต่อการเรียก ต้องทำใหม่ |
| 16 ธ.ค. 16:41 | Claude ชนโควตา 5 ชั่วโมง · หยุดข้ามคืน ทำต่อ 17 ธ.ค. 09:28 |
| 17 ธ.ค. 10:07–14:32 | โควตาถึงเกณฑ์ 80% อีกครั้ง หยุดรอ |
| 17 ธ.ค. 14:55–16:33 | พักก่อนรวมระบบ B14 |

บทเรียน: 5 โปรไฟล์ในบัญชีเดียวทำงานพร้อมกันได้ แต่ทำให้โควตาก้อนเดียวหมดเร็วขึ้น

## หมายเหตุตัวเลข

- token ของ B14 (854) ต่ำผิดปกติเมื่อเทียบกับงาน 15 นาที เป็นค่าที่ CLI รายงานลง `ledger.jsonl` เราไม่ได้แก้ ยอดรวมจึงอาจต่ำกว่าที่ใช้จริง
- `yolo1`–`yolo5` เป็นบัญชี Claude เดียวกัน · `cyolo1`–`cyolo5` เป็นบัญชี Codex เดียวกัน (ดู PLAN.md หัวข้อ 7)
