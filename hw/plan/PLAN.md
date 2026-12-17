# PLAN · cwn19a

**โจทย์:** สร้างระบบ CoolerCheck (การบ้าน CWN ข้อ 10 · แทร็ก A · ป้ายเครื่อง hw-19a-c1ox9l) ให้ครบตามเอกสาร /workspace/cwn-id19-track-a/hw/docs/ (REQUIREMENTS.md · DESIGN.md · TEST-DATA.md · BUGS-SECRET.md) และโจทย์ /workspace/_ref/spec/README.md + /workspace/_ref/spec/problems/10_coolercheck.md · ส่วนเครื่องเรา: Next.js + PostgreSQL + Dispatcher + nginx + mock-ai-0/1 ใน docker compose พอร์ต 3430 เปิดด้วย 3 คำสั่ง (cp .env.example .env · docker compose up -d --build) และผ่านชุดทดสอบลับ V1–V17 · ส่วนเครื่องเช่า: สคริปต์เทรน YOLO11s · FastAPI micro-batching · NGINX · วัดผลชุดลับ · loadgen · failover · dashboard/timelapse · โค้ดอ้างอิงที่ดัดแปลงได้: /workspace/_ref/sitesafe (เว็บ+serving) · /workspace/_ref/lab1_yolo · /workspace/_ref/lab6_microbatch_lb · กติกาบังคับ: data-testid และ attribute ตรง DESIGN.md §6.4 ทุกตัว · หน้าตาตาม DESIGN.md §6.6 · ไฟล์ .sh/Dockerfile/*.conf เป็น LF · ห้ามมี API key หรือรหัสจริงในไฟล์ใด (ใช้ .env และ <AI_API_KEY>) · ห้ามใช้ Next.js Server Action สำหรับส่งชุด (ใช้ fetch → Route Handler เพื่อให้ได้ HTTP 429 จริง) · ห้ามเปิดหรือคัดลอกภาพชุดวัดผลลับ · ทุกไฟล์อยู่ใต้ app/ ตามโครง hw/app ของโจทย์ (web/ nginx/ mock-ai/ dashboard/ ai/train ai/serve ai/eval ai/loadgen logs/)

วางแผนเมื่อ 16/12/2026 16:24 · MAX_AGENTS 6 · บัญชี cyolo1, cyolo2, cyolo3, cyolo4, cyolo5, yolo1, yolo2, yolo3, yolo4, yolo5 · ตัวปรับเวลา k (ยังไม่มี calib.json → k=1)

> แผนนี้ยังไม่ได้รันจริง — KC-QUEST เลือกบัญชีจากโควตา แล้วจำลองเวลาตาม dependency

## 1) โควตาของแต่ละบัญชี

| บัญชี | แพลน | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | headroom | รีเซ็ต/หมดอายุ (ชม.) | U | slot | ที่มา |
|---|---|---|---|---|---|---|---|---|
| cyolo1 | free | 0% | 0% | **100%** | 78.9 | 0.233 | 3 | team.py quota |
| cyolo2 | free | 0% | 0% | **100%** | 78.9 | 0.233 | 3 | team.py quota |
| cyolo3 | free | 0% | 0% | **100%** | 78.9 | 0.233 | 3 | team.py quota |
| cyolo4 | free | 0% | 0% | **100%** | 78.9 | 0.233 | 3 | team.py quota |
| cyolo5 | free | 0% | 0% | **100%** | 78.9 | 0.233 | 3 | team.py quota |
| yolo1 | default | 62% | 44% | **38%** | 87.6 | 0.215 | 3 | team.py quota |
| yolo2 | default | 62% | 44% | **38%** | 87.6 | 0.215 | 3 | team.py quota |
| yolo3 | default | 62% | 44% | **38%** | 87.6 | 0.215 | 3 | team.py quota |
| yolo4 | default | 62% | 44% | **38%** | 87.6 | 0.215 | 3 | team.py quota |
| yolo5 | default | 62% | 44% | **38%** | 87.6 | 0.215 | 3 | team.py quota |


## 2) DAG + สกิล + บัญชี

![DAG](dag.png)

**สายวิกฤต:** B01 → B02 → B04 → B05 → B14 · ยาว 11.1M tok

## 3) ตารางแจกงาน (เหตุผล KC-QUEST ทุกบล็อก)

| บล็อก | สกิล | ชื่อ | ขนาด · c | รอ | rank | บัญชี (บทบาท) | เริ่ม–จบ (นาที) | เหตุผล KC-QUEST |
|---|---|---|---|---|---|---|---|---|
| **B01** | 🧠 yolo | โครงโปรเจกต์ + compose + DB schema | M · 1.5 | – | 11.1 | yolo1 (ทำ) | 0.0–12.5 | ทำ: yolo1 28.9 (U=0.215 F=0.009 S=0.341 S=1.0 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo2 28.9 |
| B10 | 🧠 yolo | GPU serving: micro-batch server + NGINX c1 c2 c3 | M · 1.5 | – | 9 | yolo2 (ทำ) | 0.0–12.5 | ทำ: yolo2 26.1 (U=0.215 F=0.009 S=0.341 S=0.811 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo3 26.1 |
| B03 | 🧠 yolo | mock-ai 2 ตัว + nginx โหมดจำลอง | M · 1.5 | – | 7.5 | yolo4 (ทำ) | 0.0–12.5 | ทำ: yolo4 24.0 (U=0.215 F=0.009 S=0.341 S=0.676 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo5 24.0 |
| B11 | 🧠 yolo | สคริปต์เทรน + วัด validation | L · 3 | – | 7.5 | yolo3 (ทำ) | 0.0–25.0 | ทำ: yolo3 23.6 (U=0.215 F=0.017 S=0.302 S=0.676 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo4 23.6 |
| B09 | ⚙️ cyolo | ข้อมูลทดสอบ make_fixtures | S · 0.6 | – | 3.6 | cyolo1 (ทำ) | 0.0–7.5 | ทำ: cyolo1 27.5 (U=0.233 F=0.002 S=0.984 S=0.227 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 cyolo2 27.5 |
| **B02** | 🔍 review | กติกาสถานะ R1–R4 · G7 · G9 · G10 · BUG_MODE | S · 0.6 | B01 | 9.6 | yolo5 (ทำ), cyolo2 (ตรวจ) | 12.5–19.7 | ทำ: yolo5 27.1 (U=0.215 F=0.003 S=0.364 S=0.865 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 yolo1 26.5 <br> ตรวจ: cyolo2 33.3 (U=0.233 F=0.001 S=0.995 S=0.605 L=0.0) · 0.18M ≈ 5ชม. 0.47% / สัปดาห์ 0.06% · อันดับ 2 cyolo3 33.3 |
| B12 | 🧠 yolo | วัดชุดลับ · loadgen · failover | L · 3 | B10 | 7.5 | yolo1 (ทำ) | 12.5–37.5 | ทำ: yolo1 23.0 (U=0.215 F=0.018 S=0.263 S=0.676 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo2 23.0 |
| **B04** | 🧠 yolo | ล็อกอิน + รับชุด G1 G2 G3 G6 + API ทดสอบ | L · 3 | B01, B02 | 9 | yolo5 (ทำ) | 19.7–44.7 | ทำ: yolo5 25.4 (U=0.215 F=0.017 S=0.286 S=0.811 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo2 25.1 |
| B08 | 🏆 best_of | โลโก้ CoolerCheck (SVG) | S · 0.6 | – | 3.6 | cyolo2 (ตอบ), cyolo3 (ตอบ), cyolo4 (ตัดสิน) | 19.7–29.5 | ตอบ: cyolo2 27.5 (U=0.233 F=0.002 S=0.98 S=0.227 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 cyolo3 27.5 <br> ตอบ: cyolo3 27.5 (U=0.233 F=0.002 S=0.984 S=0.227 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 cyolo4 27.5 <br> ตัดสิน: cyolo4 27.7 (U=0.233 F=0.001 S=0.995 S=0.227 L=0.0) · 0.18M ≈ 5ชม. 0.47% / สัปดาห์ 0.06% · อันดับ 2 cyolo5 27.7 |
| B13 | 🧠 yolo | Live dashboard + timelapse + runbook | M · 1.5 | B11, B12 | 4.5 | yolo2 (ทำ) | 37.5–50.0 | ทำ: yolo2 19.4 (U=0.215 F=0.009 S=0.302 S=0.405 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo4 19.4 |
| **B05** | 🔍 review | Dispatcher G4 G5 + telemetry | L · 3 | B03, B04 | 6 | yolo4 (ทำ), cyolo5 (ตรวจ) | 44.7–81.0 | ทำ: yolo4 21.0 (U=0.215 F=0.018 S=0.263 S=0.541 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo3 20.4 <br> ตรวจ: cyolo5 29.7 (U=0.233 F=0.003 S=0.977 S=0.379 L=0.0) · 0.90M ≈ 5ชม. 2.34% / สัปดาห์ 0.29% · อันดับ 2 cyolo4 29.6 |
| B06 | 🧠 yolo | หน้า login · submit · results · แก้ผล | L · 3 | B04 | 6 | yolo3 (ทำ) | 44.7–69.7 | ทำ: yolo3 20.4 (U=0.215 F=0.018 S=0.224 S=0.541 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo5 20.2 |
| B07 | 🧠 yolo | หน้า report + CSV · telemetry | M · 1.5 | B04 | 4.5 | yolo5 (ทำ) | 44.7–57.2 | ทำ: yolo5 18.6 (U=0.215 F=0.009 S=0.247 S=0.405 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo1 18.2 |
| **B14** | 🧠 yolo | รวม + ทดสอบจาก clone ใหม่ | L · 3 | B02, B05, B06, B07, B08, B09, B13 | 3 | yolo2 (ทำ) | 81.0–106.0 | ทำ: yolo2 16.4 (U=0.215 F=0.018 S=0.224 S=0.27 L=0.0) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo1 15.8 |

## 4) Gantt แผน

![Gantt](gantt-plan.png)

## 5) รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
|---|---|
| 0 | B01→yolo1, B10→yolo2, B11→yolo3, B03→yolo4, B09→cyolo1 |
| 12.5 | B02→yolo5+cyolo2, B12→yolo1 |
| 19.7 | B04→yolo5, B08→cyolo2+cyolo3+cyolo4 |
| 37.5 | B13→yolo2 |
| 44.7 | B05→yolo4+cyolo5, B06→yolo3, B07→yolo5 |
| 81 | B14→yolo2 |

## 6) สรุป

- บล็อก 14 · แจกได้ 14 · agent พร้อมกันสูงสุด 6/6
- เวลาประมาณ 106.0 นาที (แท่ง Gantt) · ไฟล์ผลของทีม: `/workspace/plans/cwn19a/app/`

ต่อไป: `dagplan.py export cwn19a` → `dagplan.py run cwn19a` → `dagplan.py report cwn19a`
