# TEST.md · CoolerCheck (ข้อ 10 · แทร็ก A · ป้ายเครื่อง `hw-19a-c1ox9l`)

ผลทดสอบจริงของบล็อก B14 (รวมระบบ + ทดสอบจาก clone ใหม่) · วันที่ 2026-12-17 (เวลาไทย) · เครื่อง Linux (WSL2) · Docker Compose v2 · Node 22.23 · Playwright 1.66 (Chromium 1254)

## สรุปเกณฑ์เสร็จ

| เกณฑ์ | ผลจริง | ผ่าน |
|---|---|---|
| clone ใหม่ → `cp .env.example .env` → `docker compose up -d --build` → `GET /api/health` 200 ภายใน 600 วินาที | **55.96 s** (clone ที่ 1) · **13.66 s** (clone ที่ 2) · **77.12 s** (build แบบ `--no-cache`) | ✅ |
| smoke V1–V17 เมื่อ `BUG_MODE=0` | **17 passed · 0 failed** (1.9 นาที) | ✅ |
| `BUG_MODE=1` ไม่ผ่าน ≥ 3 กติกา | **3 failed** = V2 (R1) · V5 (R4) · V11 (G6) · 14 passed · และ V17 รายงานกติกาที่ตก `R1 R4 G6` | ✅ |
| ไฟล์ `.sh` · `Dockerfile` · `*.conf` · `*.template` · `*.yml` เป็น LF | 15 ไฟล์ (รวม `test/run-smoke.sh` และสคริปต์จับเวลา) · CR = 0 ทุกไฟล์ · ทั้งโปรเจกต์ไม่มีไฟล์ข้อความที่มี CR | ✅ |
| ไม่มี API key หรือรหัสจริงในไฟล์ | สแกนรูปแบบ key (sk- · ghp_ · AKIA · hf_ · private key · `api_key=<ยาว>`) ไม่พบ · `AI_API_KEY` มีค่าเดียวคือ `mock-key-change-me` ของโหมดจำลอง · ที่เหลือเป็น `<AI_API_KEY>` | ✅ |
| `BUG_MODE` อ่านที่ `web/lib/rules.ts` ที่เดียว | `grep process.env.BUG_MODE` พบเฉพาะ `web/lib/rules.ts` | ✅ |
| ส่งชุดด้วย `fetch` → Route Handler (ไม่ใช้ Server Action) | ไม่มี `'use server'` ใน `web/` · V11 ได้ HTTP 429 + `Retry-After` จริงที่ `POST /api/batches` | ✅ |

ไฟล์ผลดิบอยู่ที่ [`test/evidence/b14/`](test/evidence/b14/) (ล็อกเวลาเปิดระบบ · ล็อก smoke ทั้งสองโหมด · รายงาน JSON ของ Playwright)

## 1. วิธีทดสอบจาก clone ใหม่

ทำสำเนาแบบเดียวกับ `git clone` (เอาเฉพาะไฟล์ที่ไม่ถูก `.gitignore` · ไม่มี `.env` · `node_modules` · `.next` · `test/fixtures/out` · `logs/*.log`) ไว้ที่ `app/.fresh-clone/app` แล้วเปิดระบบด้วย 3 คำสั่งตาม DESIGN §6.1 โดยไม่แก้ไฟล์ใด

```bash
# สร้างสำเนา (ทำใน app/ · .fresh-clone/ อยู่ใน .gitignore)
git --git-dir=.fresh-clone/src.git --work-tree=. init -q -b main
git --git-dir=.fresh-clone/src.git --work-tree=. add -A . && git --git-dir=.fresh-clone/src.git --work-tree=. commit -qm snapshot
git clone -q .fresh-clone/src.git .fresh-clone/app

# 3 คำสั่งที่จับเวลา (สคริปต์ test/evidence/b14/timed_up.sh จับเวลาตั้งแต่ cp จน /api/health ตอบ 200)
cd .fresh-clone/app
cp .env.example .env
docker compose up -d --build
curl http://127.0.0.1:3430/api/health     # → 200 {"status":"ok"}
```

| ครั้ง | สำเนา | สภาพ build cache | `compose up` คืนค่า | `/api/health` 200 |
|---|---|---|---|---|
| 1 | snapshot 1 (89 ไฟล์) | มี cache ของ base image และ npm บางชั้น · web build ใหม่ | 54.65 s | **55.96 s** |
| 2 | snapshot 2 (92 ไฟล์ · เพิ่ม `test/run-smoke.sh`) | มี cache ครบ | 12.57 s | **13.66 s** |
| 3 | snapshot 2 · `docker compose build --no-cache` แล้ว `up -d` | ไม่ใช้ cache ของชั้น build (base image มีในเครื่องแล้ว) | 76.15 s (build + up) | **77.12 s** |

หลังเปิดระบบ log ของ web แสดง `[migrate] schema ok · users = 4` และ `[dispatcher] starting 4 worker(s) → http://nginx:8080/v1/detect` ทันทีหลัง `Ready` (Dispatcher เริ่มจาก `web/instrumentation.ts`) · service ครบ 5 ตัว: `db` (healthy) · `web` (healthy) · `nginx` · `mock-ai-0` · `mock-ai-1` · ล็อก NGINX ออกมาที่ `app/logs/nginx_access.log`

## 2. Smoke test V1–V17 (`test/smoke.spec.ts`)

- ใช้ไฟล์จาก `test/fixtures/out` ที่สร้างด้วย `python3 test/fixtures/make_fixtures.py` (298 ไฟล์ตาม TEST-DATA.md · ต้องมี Pillow)
- ทุก test เริ่มด้วย `POST /api/test/reset` จึงรันแยกข้อได้ (`npx playwright test -g V9`) · รันทีละข้อ (workers 1)
- อ่านค่าจากหน้าเว็บตาม `data-testid` และ attribute ของ DESIGN §6.4 (`result-row` · `report-row` · `upstream-row` · `submit-*` · `override-*` · `login-*` · `build-stamp`) · ส่งชุดผ่านหน้า `/submit` จริงและอ่านรหัส HTTP ของ `POST /api/batches`
- V15 อ่าน `logs/nginx_access.log` · V16 สั่ง `docker compose stop mock-ai-1` แล้ว `start` คืน · V17 สร้าง web ใหม่ด้วย `BUG_MODE=1` ชั่วคราว ทดสอบค่าขอบซ้ำผ่าน API แล้วคืนค่าเดิม

วิธีรัน (หลังเปิดระบบแล้ว):

```bash
cd app/test
npm ci                    # @playwright/test
./run-smoke.sh 0          # web ใช้ BUG_MODE=0 → คาด 17 passed
./run-smoke.sh 1          # web ใช้ BUG_MODE=1 → คาดตก ≥ 3 กติกา
```

`run-smoke.sh` สร้าง fixtures ถ้ายังไม่มี · สั่ง `BUG_MODE=<mode> docker compose up -d --no-deps web` (ไม่แก้ `.env`) · รอ health · รัน Playwright · แล้วคืน web ตามค่าใน `.env` · ผลอยู่ที่ `test/test-results/smoke-bug<mode>.{log,json}`

### 2.1 ผลจริงเมื่อ `BUG_MODE=0` — 17 passed (clone ที่ 2 · `run-smoke.sh 0` · 1 นาที 58 วินาที)

| รหัส | ตรวจ | ค่าที่ได้จริง | ผล |
|---|---|---|---|
| V1 | health · ล็อกอิน 4 บัญชี · รหัสผิด · `cooler.jpg` → OK | `/api/health` 200 `{"status":"ok"}` · รหัสผิด → `login-error` อยู่ที่ `/login` · staff1/staff2 → `/submit` · reviewer1 → `/results` · admin1 → `/telemetry` · `build-stamp` 1 ชิ้นทุกหน้า มี `hw-19a-c1ox9l` และ `mock` · `cooler.jpg` → `OK` seq 1 attempts 1 upstream `…:8101` · request-id 32 ตัวฐาน 16 | ✅ |
| V2 | R1 เส้น T 10 / 20 | `a3_f3_s3` ALERT · `a4_f3_s3` WARN · `a5_f3_s3` WARN · `a7_f6_s6` WARN · `a8_f6_s6` **OK** · `a9_f6_s6` OK | ✅ |
| V3 | R2 N 0/1/2 | `a12_f12_s0` ALERT · `a12_f12_s1` WARN · `a12_f12_s2` WARN | ✅ |
| V4 | R3 N 2/3/4 | `a12_f12_s2` WARN · `a12_f12_s3` OK · `a12_f12_s4` OK | ✅ |
| V5 | R4 เส้น T 45 และ T 0 | `a20_f18_s6` OK · `a20_f19_s6` **OK** · `a20_f20_s6` INVALID · `a0_f0_s0` INVALID · `a1_f0_s0` ALERT · `a1_f1_s0` ALERT | ✅ |
| V6 | G7 ลำดับ | `a0_f0_s0_pri` INVALID · `a30_f15_s1` INVALID · `a3_f3_s3_pri` ALERT · `a12_f12_s1` WARN · `a9_f7_s5_a` OK · `cooler.jpg` OK · `data-original-status` = `data-status` ทุกแถว | ✅ |
| V7 | G1 0/1/29/30/31 · G2 | 0 ไฟล์ → 400 · 31 → 400 (ไม่มีแถวใหม่) · 1 → 201 · 29 → 201 · 30 → 201 เสร็จครบใน 3.4 s · 5,242,879 B → 201 · 5,242,880 B → 201 · 5,242,881 B + ภาพปกติ 2 → 400 · `notes.txt` + ภาพ 1 → 400 · PNG → 201 OK | ✅ |
| V8 | G3 ด่วน 4/5/6 · `data-urgent` | ด่วน 4 → 201 · ด่วน 5 → 201 · ด่วน 6 → 400 (0 แถว) · `data-urgent="true"` 9 แถว · ปกติ `false` | ✅ |
| V9 | G4 | หยุด → ปกติ 10 + ด่วน 5 + ด่วน 5 → เปิด: ลำดับ seq `UUUUNUUUUNUUNNNNNNNN` (ด่วนติดกันสูงสุด 4 · ด่วนทุกรายการได้ seq ก่อนปกติรายการที่ 3 · seq 1..20 ไม่ซ้ำ) · ด่วนล้วน 10 → `UUUUUUUUUU` | ✅ |
| V10 | G5 | `a8_f8_s8_fail2` OK attempts 3 · `a8_f8_s8_poison` ERROR attempts 3 · `a8_f8_s8_ok` OK attempts 1 · ปุ่ม `override-open` ของแถว ERROR ถูกปิด | ✅ |
| V11 | G6 | หยุด → 6 × 30 + 19 (P 199) + 1 → 201 · `telemetry-pending` = 200 · +1 (P+n 201) → **429 `Retry-After: 60`** (`submit-error` แสดง 60 · ไม่มีแถวใหม่) · +9 (209) → 429 `Retry-After: 120` · ชุดด่วน 5 → 201 · pending ยัง 200 | ✅ |
| V12 | G8 | เหตุผล `ขวดนับผิด` (9) → 400 `override-error` · `␠␠ขวดนับผิด␠␠` → 400 · `ขวดนับผิด1` (10) → 200 (WARN→OK · `data-original-status` WARN) · `ขวดนับผิด12` (11) → 200 (ALERT→WARN) · ประวัติการแก้ 1 รายการ · staff1/admin1 ไม่เห็นปุ่ม · เรียก API แก้ผล → 403 | ✅ |
| V13 | G9 G10 G11 | U1 OK2 WARN1 INVALID1 → `66.7`/none (total 4) · U2 INVALID1 ERROR1 → `NA` total 2 · CSV หัว `date,unit,total,ok,warn,alert,invalid,error,ok_rate` ค่าตรง `report-row` · แก้ WARN→OK → `100.0` · OK2 WARN2 → `50.0`/red · OK1 WARN6 ALERT1 → `12.5`/red · OK3 WARN2 → `60.0`/none · OK3/16 → `18.8`/red (ปัดครึ่งขึ้น) · OK5 WARN3 → `62.5`/none · `report-date` เปิดมาเป็นวันนี้ (Asia/Bangkok) · วันก่อน → 2 แถว NA total 0 | ✅ |
| V14 | G12 | staff2 เห็นเฉพาะ U2 · staff1 เห็นเฉพาะ U1 · reviewer1 เห็นทุกหน่วย · 7 หน้า (admin1 → /submit /results /report · staff1 → /telemetry /report · reviewer1 → /telemetry /submit) → `/login` · 7 API (ไม่ล็อกอิน /api/items · staff1 /api/telemetry /api/report · reviewer1 /api/telemetry · admin1 /api/items · admin1/reviewer1 POST /api/batches) → 403 | ✅ |
| V15 | 30 รายการ → 2 upstream | เสร็จใน 2.3 s · `upstream-row` 2 แถว: `…:8101` = 15 up · `…:8201` = 15 up · `nginx_access.log` 30 บรรทัด 9 ช่องลงท้าย `hw-19a-c1ox9l` มีทั้งพอร์ต 8101 และ 8201 · request-id ของทุกรายการอยู่ในล็อก | ✅ |
| V16 | stop `mock-ai-1` | รอ 10 s → ชุด 20 → OK ทั้ง 20 (ไม่มี ERROR) ใน 3.4 s · `…:8201` = `down` · `…:8101` = 20 up | ✅ |
| V17 | `BUG_MODE=1` ตก ≥ 3 กติกา | web ใหม่ด้วย BUG_MODE=1 → ตก **3 กติกา R1 R4 G6**: `a8_f6_s6` ได้ WARN (คาด OK) · `a20_f19_s6` ได้ INVALID (คาด OK) · P+n=201 ได้ 201 (คาด 429/60) · G3 G4 G5 R2 R3 ยังถูก · คืน web เป็น BUG_MODE=0 แล้ว health 200 | ✅ |

ก่อนหน้านี้รันชุดเดียวกันบน clone ที่ 1 ด้วย `npx playwright test` ตรง ๆ ได้ 17 passed (2.1 นาที) เช่นกัน ([ล็อก](test/evidence/b14/02_smoke_bug0_snapshot1.log))

### 2.2 ผลจริงเมื่อ `BUG_MODE=1` — 3 failed · 14 passed (`run-smoke.sh 1` · 2 นาที 10 วินาที)

| รหัส | กติกา | ค่าที่ได้ | ค่าที่ถูก | ผล |
|---|---|---|---|---|
| V2 | R1 เส้น T = 20 | `a8_f6_s6.jpg` (T 20) → **WARN** | OK | ❌ ตก |
| V5 | R4 เส้น T = 45 | `a20_f19_s6.jpg` (T 45) → **INVALID** | OK | ❌ ตก |
| V11 | G6 เส้น P + n = 200 | P 200 + 1 → **201 รับเข้าคิว** | 429 `Retry-After: 60` | ❌ ตก |
| V1 V3 V4 V6–V10 V12–V16 | — | ตรงข้อกำหนด | — | ✅ |
| V17 | ตก ≥ 3 กติกา | R1 R4 G6 | ≥ 3 | ✅ |

จุดที่ยังถูกใน BUG_MODE=1 ตรงกับที่คาด: T 19 → WARN · T 21 → OK · T 44 → OK · T 46 → INVALID · ด่วน 5/6 → 201/400 · ลำดับ G4 · fail2/poison · หลังจบ `run-smoke.sh` คืน web เป็นค่าใน `.env` (`docker compose exec web printenv BUG_MODE` → `0`)

## 3. Unit test ของกติกา (`web/lib/rules.test.ts`)

```text
cd web && BUG_MODE=0 node --test lib/rules.test.ts   → tests 57 · pass 57 · fail 0
cd web && BUG_MODE=1 node --test lib/rules.test.ts   → tests 57 · pass 54 · fail 3
   not ok  TC-R1-5 a8_f6_s6 (T 20) → OK
   not ok  TC-R4-5 a20_f19_s6 (T 45) → OK
   not ok  TC-G6-2 P 200 + n 1 = 201 → 429 Retry-After 60
```

## 4. ตรวจแบบ static ของส่วนเครื่องเช่า (ไม่มี GPU ในเครื่องนี้ จึงไม่ได้รันจริง)

| ส่วน | วิธีตรวจ | ผล |
|---|---|---|
| `ai/train` `ai/serve` `ai/eval` `ai/loadgen` `dashboard` `mock-ai` `test/fixtures` (Python 13 ไฟล์) | parse ด้วย `ast` | ✅ ทุกไฟล์ |
| `*.sh` 5 ไฟล์ (`ai/serve/cluster.sh` · `dashboard/make_mp4.sh` · `nginx/` · `web/` · `test/run-smoke.sh`) | `bash -n` | ✅ |
| `ai/serve/nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` | `nginx -t` ใน image `nginx:1.27` (ใส่ `hw_api_key.conf` จำลอง) | ✅ syntax ok ทั้ง 3 ไฟล์ |
| `dashboard/server.py sample` | เปิดพอร์ตชั่วคราว → `GET /` 200 (หน้า "CoolerCheck · Live Training Dashboard") · `GET /state` 200 JSON | ✅ |

## 5. สิ่งที่ B14 แก้/เพิ่มเพื่อรวมระบบ

- `test/run-smoke.sh` (ใหม่): รันชุด smoke ด้วย `BUG_MODE` ที่เลือกโดยไม่แก้ `.env` แล้วคืนค่าเดิม · `smoke.spec.ts` อ้างถึงไฟล์นี้แต่ยังไม่มี
- `test/playwright.config.ts`: ชื่อไฟล์รายงาน JSON เลือกได้ด้วย `SMOKE_JSON` (ไม่ทับกันระหว่างสองโหมด)
- `test/package.json`: `npm run smoke` / `npm run smoke:bug` เรียก `run-smoke.sh 0` / `1` (ของเดิม `BUG_MODE=1 playwright test` ไม่ได้เปลี่ยนโหมดของ web จริง)
- `test/smoke.spec.ts`: รอบก่อนของ B14 เขียนไว้ · รอบนี้ใช้ตามเดิมโดยไม่แก้ และผ่านครบบน clone ใหม่ 2 ครั้ง
- ยืนยันว่ามีชิ้นที่บล็อกอื่นฝากไว้ครบแล้ว: `web/instrumentation.ts` (Dispatcher เริ่มตอน boot) · `web/public/logo.svg` (`GET /logo.svg` → 200 `image/svg+xml`) · `nginx.conf.template` มี `zone detect 64k` + `proxy_connect_timeout 2s` (V16 ใช้ 3.4 s แทน 20–37 s)

## 6. ข้อสังเกต

- `build-stamp` แสดง commit เป็น `dev` เมื่อเปิดด้วย 3 คำสั่ง เพราะ build context ของ web คือ `web/` ซึ่งไม่มี `.git` · ใส่ commit จริงได้ด้วย `GIT_COMMIT=$(git rev-parse --short HEAD) docker compose up -d --build`
- `data-upstream` ของ `result-row` และ `upstream-row` เป็น IP:พอร์ตภายใน docker network ตามที่ NGINX ส่งมาใน `X-Upstream` (เช่น `172.18.0.4:8101`) · พอร์ตบอกได้ว่าเป็น `mock-ai-0` (8101) หรือ `mock-ai-1` (8201)
- เวลาเปิดระบบวัดบนเครื่องที่มี base image (`postgres:16-alpine` · `node:22-bookworm-slim` · `nginx:1.27-alpine` · python) อยู่แล้ว · เครื่องที่ต้องดึง image ครั้งแรกจะใช้เวลาเพิ่มตามความเร็วเน็ต · บนเครื่องนี้เคยพบ `tls: bad record MAC` ตอนดึง image/npm (กระดานของทีม) ถ้าเจอให้สั่ง build ซ้ำ
- ส่วนเครื่องเช่า (เทรน · serving · วัดผลชุดลับ · loadgen · failover บน GPU) ตรวจได้แค่ syntax ในเครื่องนี้ ต้องรันจริงตาม `ai/RUNBOOK.md`
