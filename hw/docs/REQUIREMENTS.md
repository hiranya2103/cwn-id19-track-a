# Requirements · CoolerCheck (ข้อ 10 · แทร็ก A)

ที่มา: [USER-STORIES.md](USER-STORIES.md) · [โจทย์กลาง](https://github.com/Tuchsanai/Teaching_CWN2026/blob/main/05_Final_Homework/README.md) · [ไฟล์โจทย์ข้อ 10](https://github.com/Tuchsanai/Teaching_CWN2026/blob/main/05_Final_Homework/problems/10_coolercheck.md) · ป้ายเครื่อง `hw-19a-c1ox9l`

**คำที่ใช้:** T = `cola` + `fanta` + `sprite` · N = ค่าน้อยที่สุดใน 3 ค่า · P (G6) = จำนวนรายการ **ปกติ** ที่ `QUEUED` + `PROCESSING` ทั้งระบบ · จำนวนตัวอักษรนับเป็น Unicode code point หลังตัดช่องว่างหัวท้าย · ค่าขอบที่เป็นทศนิยมเทียบด้วยจำนวนเต็ม

## 1. Functional Requirements (FR)

| รหัส | ความต้องการ | User Story |
|---|---|---|
| FR-01 | ล็อกอินด้วยชื่อผู้ใช้และรหัสผ่าน · ผิด → แสดง `login-error` ไม่สร้างเซสชัน · บัญชี `staff1` `staff2` `reviewer1` `admin1` | US-01 |
| FR-02 | หน้า `/submit` อัปโหลดภาพหลายไฟล์ (`submit-files`) พร้อม checkbox ด่วน (`submit-urgent`) แล้วส่ง (`submit-send`) · ตรวจ G1 G2 G3 G6 ก่อนบันทึก · ผิดข้อใด ปฏิเสธทั้งชุด แสดง `submit-error` | US-02 · US-03 · US-04 · US-12 |
| FR-03 | บันทึก 1 แถวต่อ 1 ภาพใน Outbox สถานะ `QUEUED` พร้อมหน่วยงาน ด่วน และเวลารับ | US-02 |
| FR-04 | Dispatcher หยิบรายการตาม G4 ด้วย `SELECT … FOR UPDATE SKIP LOCKED` ตั้ง `PROCESSING` และให้เลข `seq` ครั้งแรกที่หยิบ | US-05 |
| FR-05 | Dispatcher ส่ง `POST /v1/detect` ไปที่ `AI_BASE_URL` พร้อม `Authorization: Bearer <AI_API_KEY>` 1 คำขอต่อ 1 ภาพ · timeout 60 วินาที · ลองซ้ำตาม G5 · เก็บ `X-Upstream` และ `X-Request-Id` จากคำตอบ | US-11 · US-20 |
| FR-06 | เว็บนับกรอบที่ `conf` ≥ `conf_threshold` เป็น `answer` `{cola, fanta, sprite}` แล้วคิดสถานะตาม R1–R4 และ G7 · โค้ดกติกาชุดเดียวทั้งโหมดจำลองและโหมด GPU | US-06 · US-07 · US-08 · US-09 · US-10 |
| FR-07 | หน้า `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว (≥ 300 แถว) รายการใหม่อยู่บน · แต่ละแถวมี `result-row` และแอตทริบิวต์ตาม DESIGN §5 | US-06 · US-16 |
| FR-08 | ผู้ตรวจทานแก้สถานะผ่านกล่องโต้ตอบ (`override-open` → `override-status` · `override-reason` · `override-submit`) ตาม G8 · เก็บประวัติ | US-13 |
| FR-09 | หน้า `/report` เลือกวัน (`report-date`) เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · 1 แถวต่อ 1 หน่วยงาน · คิดตาม G9 G10 | US-14 |
| FR-10 | ปุ่ม `report-export-csv` ดาวน์โหลด CSV ตาม G11 | US-15 |
| FR-11 | หน้า `/telemetry` แสดง `telemetry-pending` และ `upstream-row` ต่อ upstream (`up`/`down` · จำนวนคำตอบ) | US-17 · US-21 |
| FR-12 | ตรวจสิทธิ์ตาม G12 ทั้งหน้าและ API · ไม่มีสิทธิ์ → พากลับ `/login` หรือ 403 | US-16 · US-17 |
| FR-13 | `GET /api/health` ตอบ `{"status":"ok"}` · ทุกหน้ามี `build-stamp` (`STUDENT_TAG` · `AI_MODE` · commit สั้น · เวลา UTC · instance id ในโหมด GPU) | US-21 |
| FR-14 | โหมดจำลอง: `mock-ai-0` `mock-ai-1` ตอบจากชื่อไฟล์ `a<cola>_f<fanta>_s<sprite>` (ชื่ออื่น = `a8_f8_s8`) · `poison` → 500 ทุกครั้ง · `fail2` → 500 สองครั้งแรก · หน่วง `MOCK_DELAY_MS` | US-11 |
| FR-15 | API ทดสอบ (`ENABLE_TEST_API=1` + `X-Test-Key`): `POST /api/test/reset` · `POST /api/test/dispatcher` | — |
| FR-16 | ฝั่ง GPU: FastAPI + Micro-batching บนพอร์ต `8101`–`8104` (GPU 0) และ `8201`–`8204` (GPU 1) หลัง NGINX `least_conn` พอร์ต `8080` ที่ตรวจ API key และแนบ `X-Upstream` `X-Request-Id` | US-18 · US-20 |
| FR-17 | Fine-tune `yolo11s.pt` 3 คลาสด้วย Training Set · บันทึก `baseline.pt` เมื่อจบ epoch ที่ 3 · ≥ 10 epoch · เลือก checkpoint และ `conf_threshold` จาก Validation Set เท่านั้น | US-19 |

## 2. Business Rules (BR) · ค่าขอบ 3 จุด

### 2.1 กติกากลาง G1–G12

| รหัส | กติกา | ค่าขอบ 3 จุด (ต่ำกว่า · เท่ากับ · สูงกว่าเส้น) |
|---|---|---|
| BR-G1 | ชุดละ 1–30 ภาพ · ผิด → ปฏิเสธทั้งชุด | เส้น 30: 29 → รับ · 30 → รับ · 31 → ปฏิเสธ · เส้น 1: 0 → ปฏิเสธ · 1 → รับ · 2 → รับ |
| BR-G2 | ภาพ JPG หรือ PNG ไม่เกิน 5 MB · มีภาพใดผิด → ปฏิเสธทั้งชุด | 5,242,879 ไบต์ → รับ · 5,242,880 → รับ · 5,242,881 → ปฏิเสธ · ไฟล์ `.txt` → ปฏิเสธ (ข้อนี้เป็นภาพ ไม่มีช่องข้อความ) |
| BR-G3 | ชุดด่วนไม่เกิน 5 ภาพ | 4 → รับ · 5 → รับ · 6 → ปฏิเสธทั้งชุด |
| BR-G4 | หยิบด่วนก่อนปกติ · เมื่อมีปกติรอ หยิบด่วนติดกันได้ไม่เกิน 4 · ในกลุ่มเดียวกันเรียงตามเวลารับ · วัดจาก `data-seq` | ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้ · 4 → ถัดไปต้องเป็นปกติ · 5 → ห้าม (เมื่อมีปกติรอ) · ไม่มีปกติรอ → ติดกันกี่รายการก็ได้ |
| BR-G5 | ไม่สำเร็จ (HTTP ≠ 200 หรือเกิน 60 วินาที) ส่งรวมไม่เกิน 3 ครั้ง · ครบ 3 → `ERROR` · ผู้ส่งส่งใหม่ได้ | ล้ม 2 ครั้งแล้วสำเร็จ → ผลปกติ `data-attempts` 3 · ล้ม 3 → `ERROR` `data-attempts` 3 · ไม่มีครั้งที่ 4 · เส้นเวลา: 59 วินาที → รอ · 60 วินาที → timeout |
| BR-G6 | ชุดปกติขนาด n รับเมื่อ P + n ≤ 200 · เกิน → HTTP 429 + `Retry-After` = max(60, ⌈(P + n − 200) ÷ 8⌉ × 60) · ชุดด่วนไม่นับและไม่ถูกปฏิเสธด้วยกติกานี้ | P + n = 199 → รับ · 200 → รับ · 201 → 429 `Retry-After: 60` · (P + n = 209 → `Retry-After: 120`) |
| BR-G7 | หลายกติกาใช้สถานะที่สำคัญที่สุด `INVALID` > `ALERT` > `WARN` > `OK` | `a0_f0_s0` (R2 + R4) → `INVALID` · `a3_f3_s3` (R1 ALERT) → `ALERT` · `a12_f12_s1` (R3) → `WARN` |
| BR-G8 | แก้ผลได้เฉพาะผู้ตรวจทาน · เหตุผล ≥ 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ เวลา | 9 → ปฏิเสธ · 10 → รับ · 11 → รับ |
| BR-G9 | อัตราปกติ = OK ÷ (OK + WARN + ALERT) × 100 ปัดครึ่งขึ้น 1 ตำแหน่ง · สถานะหลังแก้ · ไม่นับ `INVALID` `ERROR` · ตัวหาร 0 → `NA` · วันตามวันที่ส่ง Asia/Bangkok | 2 ÷ 3 = 66.67 → 66.7 · 1 ÷ 8 = 12.5 → 12.5 · 3 ÷ 16 = 18.75 → 18.8 · ส่งเวลา 23:59:59 ไทย → วันนั้น · 00:00:00 → วันถัดไป |
| BR-G10 | อัตราปกติ **ต่ำกว่า** 60.0 → แดง | 59.9 → `red` · 60.0 → `none` · 60.1 → `none` |
| BR-G11 | CSV คอลัมน์ `date,unit,total,ok,warn,alert,invalid,error,ok_rate` | — (ไม่มีตัวเลขขอบ) |
| BR-G12 | ผู้ส่งงาน: ส่งและดูเฉพาะหน่วยงานตัวเอง · ผู้ตรวจทาน: ดูทุกหน่วย แก้ผล ดูรายงาน · ผู้ดูแลระบบ: `/telemetry` อย่างเดียว | — (ไม่มีตัวเลขขอบ) |

### 2.2 กติกาเฉพาะข้อ R1–R4

| รหัส | กติกา | ค่าขอบ 3 จุด |
|---|---|---|
| BR-R1 | สต็อกรวม: T ≥ 20 → `OK` · 10 ≤ T ≤ 19 → `WARN` · T < 10 → `ALERT` | เส้น T = 20: `a7_f6_s6` (19) → `WARN` · `a8_f6_s6` (20) → `OK` · `a9_f6_s6` (21) → `OK` · เส้น T = 10: `a3_f3_s3` (9) → `ALERT` · `a4_f3_s3` (10) → `WARN` · `a5_f3_s3` (11) → `WARN` |
| BR-R2 | ยี่ห้อหมด: N = 0 → `ALERT` | `a12_f12_s0` (N 0) → `ALERT` · `a12_f12_s1` (N 1) → `WARN` · `a12_f12_s2` (N 2) → `WARN` |
| BR-R3 | ยี่ห้อใกล้หมด: N = 1 หรือ 2 → อย่างน้อย `WARN` | `a12_f12_s2` (N 2) → `WARN` · `a12_f12_s3` (N 3) → `OK` · `a12_f12_s4` (N 4) → `OK` |
| BR-R4 | ภาพใช้ไม่ได้: T = 0 หรือ T > 45 → `INVALID` | เส้น T = 45: `a20_f18_s6` (44) → `OK` · `a20_f19_s6` (45) → `OK` · `a20_f20_s6` (46) → `INVALID` · เส้น T = 1: `a0_f0_s0` (0) → `INVALID` · `a1_f0_s0` (1) → `ALERT` · `a1_f1_s0` (2) → `ALERT` |

ฟังก์ชันอ้างอิงที่ใช้ทั้งเว็บและสคริปต์วัดผล (ตรวจกับทุกค่าขอบข้างบนแล้ว)

```python
def status(cola, fanta, sprite):
    t, n = cola + fanta + sprite, min(cola, fanta, sprite)
    if t == 0 or t > 45:
        return "INVALID"                      # R4
    if t < 10 or n == 0:
        return "ALERT"                        # R1 · R2
    if t <= 19 or n <= 2:
        return "WARN"                         # R1 · R3
    return "OK"
```

## 3. Non-Functional Requirements (NFR)

| รหัส | ความต้องการ | ค่า | ที่มา |
|---|---|---|---|
| NFR-01 | Latency ของ Serving ในแต่ละขั้นโหลดที่ผ่าน | p95 ของ `latency_ms` ≤ **1,000 ms** (nearest-rank บนคำขอที่สำเร็จ) | ไฟล์โจทย์ §8 · US-18 |
| NFR-02 | Error rate ของ Serving | **< 1%** ของคำขอที่นับ | ไฟล์โจทย์ §8 · US-18 |
| NFR-03 | คุณภาพบนชุดวัดผลลับ | `status_agreement` ≥ **80.0** | ไฟล์โจทย์ §7 · US-19 |
| NFR-04 | เทรนแล้วดีกว่า Baseline | `status_agreement` (trained) − (baseline) ≥ **5.0** | ไฟล์โจทย์ §7 · US-19 |
| NFR-05 | Failover | หยุดกลุ่ม GPU 1 ที่วินาทีที่ 30 → error ช่วง [40, 90) = **0** · โหมดจำลอง: หยุด `mock-ai-1` แล้ว 20 รายการไม่เป็น `ERROR` | README การวัด Serving · US-20 |
| NFR-06 | การเปิดระบบ | clone ใหม่ → 3 คำสั่ง → `/api/health` 200 ภายใน **600 วินาที** โดยไม่แก้ไฟล์ | README §ข้อกำหนดของเว็บ |
| NFR-07 | ความเร็วของคิวในโหมดจำลอง | ชุด 30 รายการได้สถานะสุดท้ายครบภายใน **60 วินาที** (`MOCK_DELAY_MS=200`) | README §ข้อกำหนดของเว็บ |
| NFR-08 | ความปลอดภัย | ทุกคำขอไป NGINX มี API key · ไม่มี key จริงใน repository (ทุก branch) · `nginx.conf` ที่ commit ใช้ `<AI_API_KEY>` · รหัสผ่านเก็บแบบ hash | ไฟล์โจทย์ L98 · README การหักคะแนน |
| NFR-09 | ข้อมูลลับ | ภาพชุดวัดผลลับไม่ออกนอกเครื่องที่เช่า · ไม่ commit ภาพชุดลับ · ไม่ใช้ Test Set ในการเทรนหรือเลือก checkpoint / `conf_threshold` | README §ข้อกำหนด |
| NFR-10 | การเทรน | ช่วง `train` ≤ **60 นาที** (ตั้งเป้า 45) · seed `1606438874` | ไฟล์โจทย์ §3 |
| NFR-11 | ความจุหน้าเว็บ | `/results` แสดง ≥ 300 แถวในหน้าเดียว | README §4 |

## 4. ตาราง User Story → Requirement

| User Story | ลำดับ | Requirement |
|---|---|---|
| US-01 | Must | FR-01 · FR-12 · BR-G12 |
| US-02 | Must | FR-02 · FR-03 · BR-G1 |
| US-03 | Must | FR-02 · BR-G2 |
| US-04 | Must | FR-02 · BR-G3 |
| US-05 | Must | FR-04 · BR-G4 |
| US-06 | Must | FR-06 · FR-07 |
| US-07 | Must | FR-06 · BR-R1 |
| US-08 | Must | FR-06 · BR-R2 · BR-R3 |
| US-09 | Must | FR-06 · BR-R4 |
| US-10 | Must | FR-06 · BR-G7 |
| US-11 | Must | FR-05 · FR-14 · BR-G5 |
| US-12 | Must | FR-02 · BR-G6 |
| US-13 | Must | FR-08 · BR-G8 |
| US-14 | Must | FR-09 · BR-G9 · BR-G10 |
| US-15 | Should | FR-10 · BR-G11 |
| US-16 | Must | FR-07 · FR-12 · BR-G12 |
| US-17 | Must | FR-11 · FR-12 · BR-G12 |
| US-18 | Should | FR-16 · NFR-01 · NFR-02 |
| US-19 | Should | FR-17 · NFR-03 · NFR-04 · NFR-10 |
| US-20 | Should | FR-05 · FR-16 · NFR-05 |
| US-21 | Could | FR-11 · FR-13 |

ทุกเรื่องที่เป็น Must (16 เรื่อง) มี Requirement อย่างน้อย 1 ข้อ
