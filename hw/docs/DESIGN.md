# Design · CoolerCheck (ข้อ 10 · แทร็ก A)

ที่มา: [REQUIREMENTS.md](REQUIREMENTS.md) · ป้ายเครื่อง `hw-19a-c1ox9l` · โค้ดอ้างอิงจากบทเรียน: SiteSafe Inspect (เว็บ + serving) · LAB 1 (เทรน YOLO) · LAB 6 (Micro-batching · NGINX · loadgen)

## 1. ภาพรวม

| ส่วน | อยู่ที่ | เทคโนโลยี | หน้าที่ |
|---|---|---|---|
| `web` | เครื่องเรา พอร์ต 3430 | Next.js (App Router · Route Handlers) | หน้าจอ · ตรวจสิทธิ์ · ตรวจ G1–G3 G6 · คิดสถานะ R1–R4 G7 · รายงาน · `/telemetry` · API ทดสอบ |
| Dispatcher | เครื่องเรา ใน process ของ `web` (worker loop ที่เริ่มตอน boot) | Node.js + `pg` | หยิบจาก Outbox ตาม G4 · เรียก NGINX · ลองซ้ำ G5 · บันทึกผล |
| `db` | เครื่องเรา | PostgreSQL 16 | บัญชี · รายการ (Outbox) · ประวัติแก้ผล · สถานะ Dispatcher · สถิติ upstream |
| `nginx` (โหมดจำลอง) | เครื่องเรา | NGINX ≥ 1.18 | `least_conn` · ตรวจ API key · Passive Failover · ล็อก `hw` → `hw/app/logs/nginx_access.log` |
| `mock-ai-0` · `mock-ai-1` | เครื่องเรา | FastAPI | API เดียวกับฝั่ง GPU · ตอบจากชื่อไฟล์ |
| NGINX (โหมด GPU) | เครื่องที่เช่า พอร์ต 8080 | NGINX | เหมือนโหมดจำลอง · upstream `127.0.0.1:8101–8104` (GPU 0) และ `8201–8204` (GPU 1) |
| Detector (โหมด GPU) | เครื่องที่เช่า | FastAPI + Ultralytics + Micro-batching | 1 process ต่อพอร์ต · `CUDA_VISIBLE_DEVICES` ตามกลุ่ม · โหลด `best.pt` หรือ `baseline.pt` |

ค่าที่เปลี่ยนตามเครื่องอ่านจาก `.env`: `AI_MODE` · `AI_BASE_URL` · `AI_API_KEY` · `STUDENT_TAG` · `VAST_INSTANCE_ID` · `CONF_THRESHOLD`

## 2. แผนภาพ

### 2.1 Architecture

```mermaid
flowchart LR
    subgraph LOCAL["เครื่องเรา · docker compose"]
        B["เบราว์เซอร์"] -->|"HTTP :3430"| W["web · Next.js"]
        W <-->|"SQL"| DB[("db · PostgreSQL<br/>Outbox")]
        D["Dispatcher<br/>ใน process ของ web"] <-->|"FOR UPDATE SKIP LOCKED"| DB
        NM["nginx · least_conn<br/>(AI_MODE=mock)"]
        M0["mock-ai-0"]
        M1["mock-ai-1"]
        NM --> M0
        NM --> M1
    end
    subgraph GPU["เครื่องที่เช่า · 1 โหนด × 2 GPU"]
        NG["NGINX :8080<br/>API key · least_conn · Failover"]
        G0["GPU 0<br/>:8101–8104"]
        G1["GPU 1<br/>:8201–8204"]
        NG --> G0
        NG --> G1
    end
    D -->|"POST /v1/detect + Bearer key<br/>(AI_MODE=mock)"| NM
    D -->|"POST /v1/detect + Bearer key<br/>(AI_MODE=gpu)"| NG
```

### 2.2 ER

```mermaid
erDiagram
    USERS ||--o{ BATCHES : submits
    BATCHES ||--|{ ITEMS : contains
    ITEMS ||--o{ OVERRIDES : "has history"
    USERS ||--o{ OVERRIDES : makes
    USERS {
        int id PK
        text username UK
        text password_hash
        text role "staff | reviewer | admin"
        text unit "U1 | U2 | null"
    }
    BATCHES {
        uuid id PK
        int user_id FK
        text unit
        bool urgent
        timestamptz received_at
    }
    ITEMS {
        uuid id PK
        uuid batch_id FK
        int pos "ลำดับในชุด เริ่ม 1"
        text filename
        bytea image
        text unit
        bool urgent
        timestamptz received_at
        text state "QUEUED | PROCESSING | DONE"
        int seq "เลขหยิบครั้งแรก null = ยังไม่หยิบ"
        int attempts "0-3"
        timestamptz next_try_at
        text upstream
        text request_id
        jsonb raw
        jsonb answer
        text model_status "สถานะจากโมเดล"
        text status "สถานะปัจจุบัน หลังแก้ผล"
        text error
    }
    OVERRIDES {
        int id PK
        uuid item_id FK
        int reviewer_id FK
        text old_status
        text new_status
        text reason
        timestamptz at
    }
    DISPATCHER_STATE {
        int id PK "แถวเดียว"
        bool paused
        int last_seq
        int urgent_streak
    }
    UPSTREAM_STATS {
        text upstream PK
        int count
        bool last_ok
        timestamptz last_ok_at
    }
```

### 2.3 Sequence (1 ชุดตั้งแต่ส่งจนเห็นผล)

```mermaid
sequenceDiagram
    actor S as ผู้ส่งงาน
    participant W as web
    participant DB as PostgreSQL
    participant D as Dispatcher
    participant N as NGINX
    participant U as upstream (GPU 0 / GPU 1)
    S->>W: POST /api/batches (ภาพ 1-30 · urgent)
    W->>DB: BEGIN · pg_advisory_xact_lock(G6) · นับ P
    alt ผิด G1 G2 G3
        W-->>S: 400 + ข้อความ (submit-error) · ไม่บันทึก
    else ชุดปกติ และ P + n > 200
        W-->>S: 429 + Retry-After · ไม่บันทึก
    else ผ่าน
        W->>DB: INSERT batch + items (QUEUED) · COMMIT
        W-->>S: 201 รับแล้ว
    end
    loop ทุกรายการ
        D->>DB: เลือกรายการถัดไปตาม G4 · FOR UPDATE SKIP LOCKED
        D->>DB: state = PROCESSING · seq (ครั้งแรก) · attempts + 1
        D->>N: POST /v1/detect + Authorization Bearer
        N->>U: least_conn
        U-->>N: 200 boxes
        N-->>D: 200 + X-Upstream + X-Request-Id
        alt 200 ภายใน 60 วินาที
            D->>DB: raw · answer · model_status = status = rules() · DONE
        else ไม่สำเร็จ และ attempts < 3
            D->>DB: QUEUED อีกครั้ง (ลองซ้ำ)
        else ไม่สำเร็จครั้งที่ 3
            D->>DB: status = ERROR · DONE
        end
    end
    S->>W: GET /results
    W->>DB: SELECT ตามสิทธิ์ ORDER BY received_at DESC
    W-->>S: result-row ทุกแถว
```

### 2.4 State ของรายการ

```mermaid
stateDiagram-v2
    [*] --> QUEUED: รับชุด (ผ่าน G1-G3 G6)
    QUEUED --> PROCESSING: Dispatcher หยิบ (G4) attempts + 1
    PROCESSING --> OK: 200 และ rules() = OK
    PROCESSING --> WARN: 200 และ rules() = WARN
    PROCESSING --> ALERT: 200 และ rules() = ALERT
    PROCESSING --> INVALID: 200 และ rules() = INVALID
    PROCESSING --> QUEUED: ล้มเหลว และ attempts < 3
    PROCESSING --> ERROR: ล้มเหลวครั้งที่ 3
    OK --> WARN: ผู้ตรวจทานแก้ผล (G8)
    WARN --> OK: ผู้ตรวจทานแก้ผล (G8)
    ALERT --> OK: ผู้ตรวจทานแก้ผล (G8)
    INVALID --> ALERT: ผู้ตรวจทานแก้ผล (G8)
    OK --> [*]
    WARN --> [*]
    ALERT --> [*]
    INVALID --> [*]
    ERROR --> [*]: ผู้ส่งงานส่งภาพนั้นใหม่เป็นรายการใหม่
```

การแก้ผลเปลี่ยนได้ระหว่าง `OK` `WARN` `ALERT` `INVALID` ทุกคู่ (ภาพแสดงเพียงตัวอย่าง) · `data-original-status` คงค่าสถานะจากโมเดลเสมอ

## 3. API contract · Dispatcher ↔ NGINX

ใช้ทั้งโหมดจำลอง (`mock-ai-*`) และโหมด GPU · ทุกตัวเรียกผ่าน NGINX เท่านั้น (Dispatcher · สคริปต์วัดผล · `loadgen`)

### `POST {AI_BASE_URL}/v1/detect`

| ส่วน | ค่า |
|---|---|
| Header | `Authorization: Bearer <AI_API_KEY>` · `Content-Type: multipart/form-data` |
| Body | field `file` = ไฟล์ภาพต้นฉบับ (JPG/PNG ≤ 5 MB ไม่ย่อ) · ชื่อไฟล์ส่งตามจริง (mock ใช้ชื่อไฟล์) |
| Timeout ฝั่งผู้เรียก | 60 วินาที (เกิน = ล้มเหลวตาม G5) |
| 200 | `{"boxes": [{"cls": "coca-cola", "conf": 0.9134, "xyxy": [x1, y1, x2, y2]}, …], "conf_threshold": 0.xx, "imgsz": 1280, "server": "gpu0-8101"}` · `boxes` = ทุกกรอบที่ `conf` ≥ 0.10 · `xyxy` เป็นพิกเซลของภาพต้นฉบับ · `cls` ∈ `coca-cola` `fanta` `sprite` |
| Header คำตอบ | `X-Upstream` (`127.0.0.1:8101` หรือหลายค่าคั่นจุลภาคเมื่อ NGINX ลองซ้ำ) · `X-Request-Id` (32 ตัวฐาน 16) — ผู้เรียกบันทึกตามที่ได้รับ ไม่สร้างเอง |
| 401 | ไม่มีหรือผิด API key (NGINX ตรวจก่อน · upstream ตรวจซ้ำ) |
| 400 · 413 | ภาพอ่านไม่ได้ · เกินขนาด |
| 500 · 502 · 503 · 504 | upstream ล้มเหลว / ไม่มี upstream ที่ใช้ได้ / หมดเวลา → Dispatcher นับเป็นล้มเหลว 1 ครั้ง |

เว็บแปลง `raw` เป็น `answer` เอง: นับกรอบที่ `conf` ≥ `conf_threshold` ต่อคลาส (`coca-cola` → `cola`) · ค่า `conf_threshold` ที่ใช้ตลอดอยู่ใน `train-config.json` และส่งมากับคำตอบ

### `GET {upstream}/health`
200 `{"status": "ready", …}` เมื่อโหลดโมเดลและ warm-up แล้ว · ใช้ตอนเปิดระบบ (ไม่ผ่าน NGINX)

### NGINX

```nginx
upstream detect {
    least_conn;
    server 127.0.0.1:8101 max_fails=1 fail_timeout=10s;   # GPU 0 … 8104
    server 127.0.0.1:8201 max_fails=1 fail_timeout=10s;   # GPU 1 … 8204
}
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-19a-c1ox9l';
server {
    listen 8080;
    client_max_body_size 32m;
    access_log /root/hw/results/serving/nginx_access.log hw;
    error_log  /root/hw/results/serving/nginx_error.log warn;
    add_header X-Request-Id $request_id always;
    add_header X-Upstream   $upstream_addr always;
    location /v1/ {
        include /etc/nginx/hw_api_key.conf;               # if ($http_authorization != "Bearer <AI_API_KEY>") { return 401; } · ไม่ commit
        proxy_pass http://detect;
        proxy_next_upstream error timeout non_idempotent;
        proxy_read_timeout 60s;
        proxy_set_header X-Request-Id $request_id;
    }
}
```

โหมดจำลองใช้ไฟล์เดียวกัน เปลี่ยนเฉพาะ upstream เป็น `mock-ai-0:8101` และ `mock-ai-1:8201` · ล็อกเขียนที่ `/var/log/hw/nginx_access.log` ซึ่ง mount ออกมาเป็น `hw/app/logs/` · key ของโหมดจำลองสร้างจาก `AI_API_KEY` ใน `.env` ตอน container เริ่ม (envsubst)

## 4. Outbox และ Dispatcher (G3 · G4 · G5 · G6)

### 4.1 รับชุด · G1 G2 G3 G6 (`POST /api/batches`)
1. ตรวจสิทธิ์: ต้องเป็นผู้ส่งงาน · หน่วยงาน = หน่วยงานของบัญชี (ผู้ใช้เลือกหน่วยอื่นไม่ได้)
2. **G1** n = จำนวนไฟล์ · 1 ≤ n ≤ 30 · **G2** ทุกไฟล์: ขนาด ≤ 5,242,880 ไบต์ และ magic bytes เป็น JPG (`FF D8 FF`) หรือ PNG (`89 50 4E 47`) · **G3** ถ้า `urgent` ต้อง n ≤ 5 · ผิดข้อใด → 400 + ข้อความ ไม่เขียนฐานข้อมูล
3. **G6** (ชุดปกติเท่านั้น) ในธุรกรรมเดียว: `SELECT pg_advisory_xact_lock(6)` → `P = count(*) WHERE NOT urgent AND state IN ('QUEUED','PROCESSING')` → ถ้า P + n > 200 → ROLLBACK · ตอบ **429** + `Retry-After: max(60, ceil((P+n-200)/8)*60)` · lock ทำให้ 2 ชุดที่ส่งพร้อมกันนับ P ต่อกันถูกต้อง
4. ผ่าน → INSERT `batches` + `items` (`QUEUED` · `attempts` 0 · `received_at` = now() เดียวกันทั้งชุด เรียงด้วย `pos`) → COMMIT → 201
5. ฝั่งหน้าเว็บเรียก API นี้ด้วย `fetch` (ไม่ใช้ Server Action) เพื่อให้รหัส 429 และ `Retry-After` ถึงผู้เรียกตามจริง

### 4.2 หยิบรายการ · G4
Dispatcher มี worker K ตัว (ค่าเริ่ม 4 · ทำงานพร้อมกัน) · การ "หยิบ" ทำทีละครั้งใต้ lock เดียวเพื่อให้ `seq` และ `urgent_streak` ถูกต้อง

```sql
BEGIN;
SELECT paused, urgent_streak, last_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE;   -- serialize การหยิบ
-- normal_waiting = EXISTS(SELECT 1 FROM items WHERE NOT urgent AND state = 'QUEUED' AND next_try_at <= now())
-- ถ้า urgent_streak >= 4 AND normal_waiting → เลือกจากกลุ่มปกติ ไม่งั้นเลือกด่วนก่อน (ถ้าไม่มีด่วน เลือกปกติ)
SELECT id, urgent, seq FROM items
 WHERE state = 'QUEUED' AND next_try_at <= now() AND urgent = $group
 ORDER BY received_at, pos
 FOR UPDATE SKIP LOCKED LIMIT 1;
UPDATE items SET state = 'PROCESSING', attempts = attempts + 1,
       seq = COALESCE(seq, last_seq + 1) WHERE id = $id;
UPDATE dispatcher_state SET last_seq = last_seq + (seq_was_null)::int,
       urgent_streak = CASE WHEN $urgent THEN urgent_streak + 1 ELSE 0 END;
COMMIT;
```

- `urgent_streak` นับรายการด่วนที่หยิบติดกัน · หยิบปกติ → 0 · ด่วนครั้งที่ 5 ติดกันเกิดได้เฉพาะเมื่อไม่มีปกติรอ
- `seq` ให้เฉพาะการหยิบครั้งแรก (การลองซ้ำไม่ได้เลขใหม่) · เริ่มที่ 1 · `POST /api/test/reset` ตั้ง `last_seq = 0` `urgent_streak = 0` `paused = false`
- `paused = true` → worker ไม่หยิบ · รายการค้าง `QUEUED` (ใช้ทดสอบ G4 G6)

### 4.3 ลองซ้ำ · G5
- ล้มเหลว = HTTP ≠ 200 · เกิน 60 วินาที (AbortController) · เชื่อมต่อไม่ได้ · คำตอบแปลงไม่ได้
- ล้มเหลวและ `attempts` < 3 → `state = 'QUEUED'` `next_try_at = now()` (คงกลุ่มและ `received_at` เดิม จึงได้ลำดับเดิม) · ครบ 3 → `status = 'ERROR'` `state = 'DONE'` ไม่มีครั้งที่ 4
- `data-attempts` = `attempts` (0–3) · ผู้ส่งงานส่งภาพนั้นใหม่ได้เป็นรายการใหม่
- เมื่อ Dispatcher เริ่มใหม่ รายการที่ค้าง `PROCESSING` เกิน 90 วินาทีถูกคืนเป็น `QUEUED` (นับ attempt ที่ใช้ไปแล้ว)

### 4.4 บันทึกผล · telemetry
- สำเร็จ → `raw` · `answer` · `model_status = status = rules(answer)` · `upstream` (`X-Upstream`) · `request_id` (`X-Request-Id`) · `state = 'DONE'`
- ทุกคำตอบอัปเดต `upstream_stats`: `count + 1` · `last_ok` · `last_ok_at` · คำขอที่ล้มเหลวไม่มี `X-Upstream` จาก upstream ที่ล่ม จึงนับ `down` จาก (ก) คำตอบล่าสุดจาก upstream นั้นล้มเหลว หรือ (ข) ไม่มีคำตอบจาก upstream นั้นใน 30 วินาทีล่าสุด ขณะที่ upstream อื่นมี
- `telemetry-pending` = P ของ G6 (ปกติ `QUEUED` + `PROCESSING`)

## 5. กติกาสถานะ (`web/lib/rules.ts`)
- ฟังก์ชันเดียว `status(cola, fanta, sprite)` ตาม REQUIREMENTS §2.2 ใช้ทั้งโหมดจำลองและโหมด GPU และสคริปต์วัดผลในระยะ M/C ใช้สูตรเดียวกันในภาษา Python
- `answer` = นับกรอบ `conf` ≥ `conf_threshold` ต่อคลาส · `raw` ไม่มี `boxes` หรือแปลงไม่ได้ → ล้มเหลวตาม G5
- ค่าคงที่ของทุกกติกาอยู่ในไฟล์นี้ไฟล์เดียว · `BUG_MODE=1` เปลี่ยนค่าขอบ 3 กติกา (รายละเอียดใน `BUGS-SECRET.md`)
- อัตราปกติ (G9) คำนวณด้วยจำนวนเต็ม: `round_half_up(ok * 1000 / denom) / 10` · G10 เทียบ `ok_rate_x10 < 600`

## 6. ข้อกำหนดของเว็บเพื่อการตรวจ (5 ส่วน)

### 6.1 การเปิดระบบ
```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```
- `GET http://127.0.0.1:3430/api/health` → 200 `{"status":"ok"}` ภายใน 600 วินาที โดยไม่แก้ไฟล์ · `web` รอ `db` healthy แล้วรัน migration + seed บัญชีเองตอนเริ่ม
- `.env.example`: `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-19a-c1ox9l` · `AI_BASE_URL=http://nginx:8080` · `AI_API_KEY=mock-key-change-me`
- service: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1` · ล็อก NGINX ที่ `hw/app/logs/nginx_access.log`
- ชุด 30 รายการได้สถานะสุดท้ายครบภายใน 60 วินาที (200 ms × 30 ÷ worker 4 ≈ 2 วินาที)
- ไฟล์ `.sh` · `Dockerfile` · `*.conf` เป็น LF (`.gitattributes`) เพื่อให้ build บน Linux ได้

### 6.2 บัญชีทดสอบ (รหัสผ่าน `Hw-test-pass` เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน |
|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` เขตเหนือ |
| `staff2` | ผู้ส่งงาน | `U2` เขตใต้ |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน |
| `admin1` | ผู้ดูแลระบบ | — |

### 6.3 ตัวประมวลผลจำลองและ API ทดสอบ
- `mock-ai-0` (พอร์ต 8101) · `mock-ai-1` (พอร์ต 8201) ใช้ API ตาม §3 · ชื่อไฟล์ `a<cola>_f<fanta>_s<sprite>` (มีข้อความต่อท้ายได้ เช่น `a9_f7_s5_a.jpg`) → สร้าง `boxes` จำนวนเท่านั้นของแต่ละคลาส `conf` 0.9 · ชื่อแบบอื่น = `a8_f8_s8` · หน่วง `MOCK_DELAY_MS`
- ชื่อมี `poison` → 500 ทุกครั้ง · มี `fail2` → 500 ใน 2 ครั้งแรกของชื่อนั้น (นับใน mock ตามชื่อไฟล์ · ใช้ร่วมกันทั้ง 2 ตัวผ่าน volume) แล้วตอบปกติครั้งที่ 3
- API ทดสอบ (`ENABLE_TEST_API=1` และ header `X-Test-Key: hw-test-key`): `POST /api/test/reset` (ล้างรายการ ผล รายงาน คงบัญชี · Dispatcher ทำงาน · `data-seq` กลับเป็น 0 · ล้างตัวนับ `fail2` และ `upstream_stats`) · `POST /api/test/dispatcher` `{"paused": true|false}`

### 6.4 หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input file multiple) · `submit-urgent` · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` · ปุ่ม `override-open` ในแถว (เฉพาะผู้ตรวจทาน) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input date) · `report-row` · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` · `upstream-row` |
| ทุกหน้า | — | `build-stamp`: `hw-19a-c1ox9l` · `AI_MODE` · commit สั้น · เวลา UTC · instance id (โหมด GPU) |

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` (`QUEUED` `PROCESSING` `OK` `WARN` `ALERT` `INVALID` `ERROR`) · `data-original-status` · `data-seq` (ว่างถ้ายังไม่หยิบ) · `data-attempts` · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (`66.7` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` · `data-state` (`up`/`down`) · `data-count` |

- `/results` ไม่แบ่งหน้า (≥ 300 แถว) ใหม่อยู่บน · `/report` เปิดมาเป็นวันนี้ (Asia/Bangkok) · `total` = OK + WARN + ALERT + INVALID + ERROR
- คำขอที่ถูกปฏิเสธแสดงข้อความใน `submit-error` / `override-error` และไม่บันทึกรายการใดในชุด · G6 ตอบ 429 + `Retry-After` ที่ `POST /api/batches`
- ไม่มีสิทธิ์ → redirect `/login` (หน้า) หรือ 403 (API)

### 6.5 สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V) และการรองรับ

| รหัส | ตรวจ | รองรับด้วย |
|---|---|---|
| V1 | เปิดระบบ · health · ล็อกอิน 4 บัญชี · รหัสผิด · รายการปกติได้ `OK` | §6.1 · §6.2 · `cooler.jpg` → `a8_f8_s8` → `OK` |
| V2–V5 | R1–R4 ที่ค่าขอบ 3 จุด | §5 · REQUIREMENTS §2.2 |
| V6 | G7 | §5 |
| V7 | G1 30/31 · G2 พอดี/เกิน | §4.1 |
| V8 | G3 5/6 · `data-urgent` | §4.1 · §6.4 |
| V9 | G4 ด่วนติดกัน ≤ 4 | §4.2 |
| V10 | G5 `fail2` · `poison` · `data-attempts` | §4.3 · §6.3 |
| V11 | G6 200 รับ · 201 → 429 `Retry-After: 60` · ชุดด่วนยังรับ | §4.1 |
| V12 | G8 สิทธิ์ · เหตุผล 9/10/11 · สถานะเดิม | §6.4 · REQUIREMENTS BR-G8 |
| V13 | G9 G10 ค่าขอบ · ไม่นับ INVALID · เปลี่ยนตามแก้ผล · CSV | §5 · FR-09 · FR-10 |
| V14 | G12 | FR-12 |
| V15 | 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 · ล็อกมี 2 upstream | `least_conn` + worker 4 ตัวทำให้มีคำขอพร้อมกัน |
| V16 | stop `mock-ai-1` → 20 รายการไม่เป็น `ERROR` | `proxy_next_upstream error timeout non_idempotent` + `max_fails=1` + G5 |
| V17 | `BUG_MODE=1` ตก ≥ 3 กติกา | `BUGS-SECRET.md` |

### 6.6 หน้าจอ (แนวทางให้ทุกบล็อกทำหน้าตาเหมือนกัน)

ยึดโครงและสไตล์ของ SiteSafe Inspect ในบทเรียน (`03_week03/03_Agent_Team_End_to_End/01_sitesafe_inspect/code_reference/app/`) · ไม่ทำ dark mode · ไม่ทำ responsive มือถือ · ข้อความภาษาไทย

| ส่วน | กำหนด |
|---|---|
| แถบบน (ทุกหน้า หลังล็อกอิน) | พื้นเข้ม `#111827` · ชื่อระบบ **CoolerCheck** + ป้ายโหมด (`MOCK` / `GPU`) · เมนูตามบทบาท · มุมขวาแสดงชื่อผู้ใช้ บทบาท หน่วยงาน และปุ่มออกจากระบบ |
| สีหลัก | แดงน้ำอัดลม `#b91c1c` (ปุ่มหลัก ลิงก์ ไฮไลต์) |
| เมนูตามบทบาท | ผู้ส่งงาน: ส่งงาน · ผล · ผู้ตรวจทาน: ผล · รายงานรายวัน · ผู้ดูแลระบบ: สถานะระบบ (เมนูที่ไม่มีสิทธิ์ไม่แสดง) |
| ป้ายสถานะ | `OK` เขียว `#16a34a` · `WARN` เหลือง `#ca8a04` · `ALERT` แดง `#dc2626` · `INVALID` เทา `#6b7280` · `ERROR` ม่วง `#7c3aed` · `QUEUED`/`PROCESSING` ฟ้าอ่อน |
| `/login` | การ์ดกลางจอ · ชื่อระบบ · ช่องชื่อผู้ใช้ รหัสผ่าน ปุ่มเข้าสู่ระบบ · ข้อความผิดสีแดงใต้ปุ่ม |
| `/submit` | หัวข้อ + คำอธิบายกติกา (1–30 ภาพ · JPG/PNG ≤ 5 MB · ด่วน ≤ 5) · ปุ่มเลือกไฟล์หลายไฟล์ · จำนวนที่เลือก · checkbox ด่วน · ปุ่มส่ง · กล่อง error สีแดง (แสดง `Retry-After` เป็นวินาทีเมื่อได้ 429) |
| `/results` | ตารางเดียวไม่แบ่งหน้า ใหม่อยู่บน · คอลัมน์: ไฟล์ · หน่วยงาน · ด่วน · cola · fanta · sprite · รวม T · สถานะ (ป้าย) · สถานะเดิม (ถ้าแก้) · seq · ครั้งที่ส่ง · upstream · ปุ่ม "แก้ผล" ท้ายแถว (ผู้ตรวจทาน) · รีเฟรชเองทุก 2 วินาทีขณะมีรายการค้าง |
| กล่องแก้ผล | modal · เลือกสถานะใหม่ · ช่องเหตุผล (แสดงจำนวนตัวอักษร / 10) · ปุ่มบันทึก · ข้อความผิดสีแดง · ใต้กล่องแสดงประวัติการแก้ |
| `/report` | ช่องวันที่ + ปุ่มวันก่อน/ถัดไป · การ์ดสรุป 3 ใบ · ตาราง 1 แถวต่อหน่วยงาน (ยอดรวม · OK · WARN · ALERT · INVALID · ERROR · อัตราปกติ) · แถวที่ต่ำกว่าเกณฑ์ 60.0 พื้นแดงอ่อนและตัวเลขแดง · ปุ่มดาวน์โหลด CSV |
| `/telemetry` | การ์ด `telemetry-pending` · ตาราง upstream (ที่อยู่ · ป้าย up เขียว / down แดง · จำนวนคำตอบ · เวลาคำตอบล่าสุด) · รีเฟรชทุก 2 วินาที |
| `build-stamp` | แถบท้ายทุกหน้า ตัวอักษร monospace เล็ก สีเทา: `hw-19a-c1ox9l · AI_MODE · commit · UTC เวลา · instance` · ต้องเห็นในทุกเฟรมของ GIF |

## 7. โหมด GPU (ระยะ M และ C)
- เครื่อง: 1 เครื่อง GPU รุ่นเดียวกัน 2 ใบ VRAM ≥ 24 GB · label `hw-19a-c1ox9l` · image `pytorch/pytorch:*-cuda12.x-cudnn9-runtime`
- เทรนบน GPU 0 (`gpus: 1`) · `seed = 1606438874` · ช่วง `train` ≤ 45 นาทีตามแผน
- Serving แบบที่ 3: 4 process ต่อ GPU (`8101–8104` · `8201–8204`) · `MAX_BATCH=32` · รอ 5 ms · ค่าจริงรายงานใน `SERVING.md`
- เว็บบนเครื่องเรา: `AI_MODE=gpu` · `AI_BASE_URL=http://<ip>:<port ที่ map ไป 8080>` · `AI_API_KEY` จริง (ไม่ commit) · `VAST_INSTANCE_ID`
