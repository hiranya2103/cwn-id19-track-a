# Test Report · CoolerCheck (ข้อ 10 · แทร็ก A · ป้ายเครื่อง `hw-19a-c1ox9l`)

รัน 19/12/2026 13:18 น. · เว็บโหมดจำลอง BUG_MODE=0 · Playwright + Chromium · แผน: [TEST-PLAN.md](TEST-PLAN.md)

**ผ่าน 90 · ไม่ผ่าน 0 · รอผลจากเครื่อง GPU 0 · ทั้งหมด 90 ข้อ**

## เทียบ Exit Criteria

| เกณฑ์ | ผล | |
|---|---|---|
| รันครบ 100% และผ่าน ≥ 95% | รัน 90/90 · ผ่าน 100.0% ของข้อที่รัน | ✅ |
| ข้อขั้นต่ำของโจทย์ผ่าน 100% | 20/20 | ✅ |
| ค่าขอบไม่ผ่าน = 0 | ผ่าน 61/61 | ✅ |
| เว็บผิดที่ยังไม่แก้ = 0 | 0 | ✅ |
| ชุด 30 ภาพ ≤ 60 วินาที | 2.5 วินาที | ✅ |

## ข้อที่ไม่ผ่าน

ผ่านทุกข้อที่รัน

## ที่เคยไม่ผ่านและแก้แล้ว

| พบที่ | ประเภท | ปัญหา | แก้อย่างไร |
|---|---|---|---|
| CH-04c (สำรวจ) | เว็บผิด | จอ 375 px หน้าล้นเป็น 459 px ปุ่มออกจากระบบหลุดจอ | แถบบนขึ้นบรรทัดใหม่เมื่อจอแคบ · ตรวจซ้ำด้วย TC-UI-1 |
| CH-01 (สำรวจ) | เว็บผิด | ทุกหน้ามี error 404 ของไอคอนแท็บ | ตั้ง `logo.svg` เป็นไอคอน · ตรวจซ้ำด้วย TC-UI-2 |
| TC-LIST-1 (รันเต็มรอบแรก 17:55 น.) | สคริปต์ผิด | สคริปต์ส่ง 300 ภาพรวดเดียว เว็บตอบ 429 ถูกต้องตาม G6 เพราะคิวเกิน 200 | ส่งทีละ 150 ภาพแล้วรอให้เสร็จ · รันเต็มใหม่ทั้งชุด |
| TC-G5-4 (รันเต็มรอบ 19/12 08:56 น.) | สคริปต์ผิด | วัดได้ 58.3–59.2 วินาที เพราะสคริปต์ใช้นาฬิกาผนังของ Docker Desktop ซึ่งถูกปรับไปมา ±1 วินาทีบนเครื่องที่รัน (วัดเทียบนาฬิกาเครื่องแล้ว) ตัวจับเวลาของเว็บตั้ง 60 วินาทีถูกต้อง | จับเวลาด้วย /proc/uptime ที่ไม่ถูกปรับย้อน · รันเต็มใหม่ทั้งชุด |

## ผลรายข้อ

GIF ทุกไฟล์กว้าง 960 px ไม่เกิน 3 MB และ 20 วินาที (รวม 61.4 MB) · ข้อที่ยาวกว่านั้นเร่งความเร็ว ไม่ได้ตัด · ภาพสุดท้ายมีแถบบอกผลที่คาดและผลที่ได้

| รหัส | ทดสอบ | ผลที่คาด | ผลที่ได้ | ผล | GIF |
|---|---|---|---|---|---|
| TC-R1-1 ★ | T 9 → ALERT | แถวผลเป็น `ALERT` | a3_f3_s3.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-R1-1.gif) |
| TC-R1-2 ★ | T 10 → WARN | แถวผลเป็น `WARN` | a4_f3_s3.jpg → WARN | ผ่าน | [ดู](../evidence/gif/TC-R1-2.gif) |
| TC-R1-3 ★ | T 11 → WARN | แถวผลเป็น `WARN` | a5_f3_s3.jpg → WARN | ผ่าน | [ดู](../evidence/gif/TC-R1-3.gif) |
| TC-R1-4 ★ | T 19 → WARN | แถวผลเป็น `WARN` | a7_f6_s6.jpg → WARN | ผ่าน | [ดู](../evidence/gif/TC-R1-4.gif) |
| TC-R1-5 ★ | T 20 → OK | แถวผลเป็น `OK` | a8_f6_s6.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R1-5.gif) |
| TC-R1-6 ★ | T 21 → OK | แถวผลเป็น `OK` | a9_f6_s6.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R1-6.gif) |
| TC-R2-1 ★ | N 0 → ALERT | แถวผลเป็น `ALERT` | a12_f12_s0.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-R2-1.gif) |
| TC-R3-1 ★ | N 1 · R3 ชนะ R1 OK → WARN | แถวผลเป็น `WARN` | a12_f12_s1.jpg → WARN | ผ่าน | [ดู](../evidence/gif/TC-R3-1.gif) |
| TC-R3-2 ★ | N 2 → WARN | แถวผลเป็น `WARN` | a12_f12_s2.jpg → WARN | ผ่าน | [ดู](../evidence/gif/TC-R3-2.gif) |
| TC-R3-3 ★ | N 3 → OK | แถวผลเป็น `OK` | a12_f12_s3.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R3-3.gif) |
| TC-R3-4 ★ | N 4 → OK | แถวผลเป็น `OK` | a12_f12_s4.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R3-4.gif) |
| TC-R4-1 ★ | T 0 → INVALID | แถวผลเป็น `INVALID` | a0_f0_s0.jpg → INVALID | ผ่าน | [ดู](../evidence/gif/TC-R4-1.gif) |
| TC-R4-2 ★ | T 1 → ALERT | แถวผลเป็น `ALERT` | a1_f0_s0.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-R4-2.gif) |
| TC-R4-3 ★ | T 2 → ALERT | แถวผลเป็น `ALERT` | a1_f1_s0.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-R4-3.gif) |
| TC-R4-4 ★ | T 44 → OK | แถวผลเป็น `OK` | a20_f18_s6.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R4-4.gif) |
| TC-R4-5 ★ | T 45 → OK | แถวผลเป็น `OK` | a20_f19_s6.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-R4-5.gif) |
| TC-R4-6 ★ | T 46 → INVALID | แถวผลเป็น `INVALID` | a20_f20_s6.jpg → INVALID | ผ่าน | [ดู](../evidence/gif/TC-R4-6.gif) |
| TC-PRI-1 ★ | R4 ชนะ R2 → INVALID | แถวผลเป็น `INVALID` | a0_f0_s0.jpg → INVALID | ผ่าน | [ดู](../evidence/gif/TC-PRI-1.gif) |
| TC-PRI-2 ★ | T 46 · N 1 · R4 ชนะ R3 → INVALID | แถวผลเป็น `INVALID` | a30_f15_s1.jpg → INVALID | ผ่าน | [ดู](../evidence/gif/TC-PRI-2.gif) |
| TC-PRI-3 | T 9 · เข้า R1 ข้อเดียว → ALERT | แถวผลเป็น `ALERT` | a3_f3_s3_pri.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-PRI-3.gif) |
| TC-PRI-4 | T 11 · N 0 · R2 ALERT ชนะ R1 WARN → ALERT | แถวผลเป็น `ALERT` | a6_f5_s0.jpg → ALERT | ผ่าน | [ดู](../evidence/gif/TC-PRI-4.gif) |
| TC-MOCK-1 ★ | ชื่อไม่ตรงรูปแบบ → a8_f8_s8 → OK | แถวผลเป็น `OK` | cooler.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-MOCK-1.gif) |
| TC-MOCK-2 | มีข้อความต่อท้ายชื่อ → OK | แถวผลเป็น `OK` | a9_f7_s5_a.jpg → OK | ผ่าน | [ดู](../evidence/gif/TC-MOCK-2.gif) |
| TC-AUTH-1 | ล็อกอิน 4 บัญชีเข้าหน้าแรกของบทบาท | ไป /submit · /submit · /results · /telemetry | staff1 → /submit · staff2 → /submit · reviewer1 → /results · admin1 → /telemetry | ผ่าน | [ดู](../evidence/gif/TC-AUTH-1.gif) |
| TC-AUTH-2 | รหัสผ่านผิดไม่สร้างเซสชัน | เห็น `login-error` · เปิด /submit แล้วกลับ /login | login-error · เปิด /submit → /login | ผ่าน | [ดู](../evidence/gif/TC-AUTH-2.gif) |
| TC-AUTH-3 | ช่องว่างเปล่าและชื่อตัวใหญ่ | เห็น `login-error` ทั้งสองครั้ง | login-error ทั้งสองครั้ง | ผ่าน | [ดู](../evidence/gif/TC-AUTH-3.gif) |
| TC-AUTH-4 | ออกจากระบบแล้วกดย้อนกลับ | อยู่ที่ /login ไม่เห็นแถวผล | อยู่ที่ /login · เห็น 0 แถว | ผ่าน | [ดู](../evidence/gif/TC-AUTH-4.gif) |
| TC-HEALTH-1 | health และ build-stamp ทุกหน้า | `status: ok` · build-stamp 1 ชิ้นต่อหน้า มีป้ายเครื่องและ mock | health 200 · build-stamp ครบ 5 หน้า | ผ่าน | [ดู](../evidence/gif/TC-HEALTH-1.gif) |
| TC-G1-1 | ชุด 0 ภาพ | ปฏิเสธทั้งชุด · `submit-error` · ไม่มีแถวใหม่ | API ชุดว่าง → 400 · HTTP 400 · 0 แถว | ผ่าน | [ดู](../evidence/gif/TC-G1-1.gif) |
| TC-G1-2 | ชุด 1 ภาพ | รับ · มีแถวใหม่ 1 แถว | HTTP 201 · 1 แถว · ครบใน 0.6 วินาที | ผ่าน | [ดู](../evidence/gif/TC-G1-2.gif) |
| TC-G1-3 | ชุด 2 ภาพ | รับ · มีแถวใหม่ 2 แถว | HTTP 201 · 2 แถว · ครบใน 0.6 วินาที | ผ่าน | [ดู](../evidence/gif/TC-G1-3.gif) |
| TC-G1-4 | ชุด 29 ภาพ | รับ · มีแถวใหม่ 29 แถว | HTTP 201 · 29 แถว · ครบใน 2.2 วินาที | ผ่าน | [ดู](../evidence/gif/TC-G1-4.gif) |
| TC-G1-5 | ชุด 30 ภาพ | รับ · มีแถวใหม่ 30 แถว · ได้สถานะสุดท้ายครบใน 60 วินาที | HTTP 201 · 30 แถว · ครบใน 2.5 วินาที | ผ่าน | [ดู](../evidence/gif/TC-G1-5.gif) |
| TC-G1-6 | ชุด 31 ภาพ | ปฏิเสธทั้งชุด · `submit-error` · ไม่มีแถวใหม่ | HTTP 400 · 0 แถว | ผ่าน | [ดู](../evidence/gif/TC-G1-6.gif) |
| TC-G2-1 | ไฟล์ 5,242,879 ไบต์ | รับ | 5,242,879 ไบต์ → HTTP 201 · 1 แถว | ผ่าน | [ดู](../evidence/gif/TC-G2-1.gif) |
| TC-G2-2 | ไฟล์ 5,242,880 ไบต์ | รับ | 5,242,880 ไบต์ → HTTP 201 · 1 แถว | ผ่าน | [ดู](../evidence/gif/TC-G2-2.gif) |
| TC-G2-3 | ไฟล์ 5,242,881 ไบต์ | ปฏิเสธทั้งชุด ไม่มีแถวใหม่แม้แต่ภาพที่ถูกต้อง | 5,242,881 ไบต์ → HTTP 400 · 0 แถว | ผ่าน | [ดู](../evidence/gif/TC-G2-3.gif) |
| TC-G2-4 | ไฟล์ .txt ปนในชุด | ปฏิเสธทั้งชุด ไม่มีแถวใหม่ | notes.txt → HTTP 400 | ผ่าน | [ดู](../evidence/gif/TC-G2-4.gif) |
| TC-G2-5 | ภาพอีกนามสกุล | รับ ได้สถานะ OK | a8_f8_s8.png → OK | ผ่าน | [ดู](../evidence/gif/TC-G2-5.gif) |
| TC-G2-6 | ไฟล์ปลอมนามสกุลและไฟล์ 0 ไบต์ | ปฏิเสธทั้งสองชุด | fake.jpg → HTTP 400 · zero.jpg → HTTP 400 | ผ่าน | [ดู](../evidence/gif/TC-G2-6.gif) |
| TC-G3-1 | ชุดด่วน 4 ภาพ | รับ · 4 แถวเป็น `data-urgent=true` | HTTP 201 · 4 แถว | ผ่าน | [ดู](../evidence/gif/TC-G3-1.gif) |
| TC-G3-2 | ชุดด่วน 5 ภาพ | รับ · 5 แถวเป็น `data-urgent=true` | HTTP 201 · 5 แถว | ผ่าน | [ดู](../evidence/gif/TC-G3-2.gif) |
| TC-G3-3 | ชุดด่วน 6 ภาพ | ปฏิเสธทั้งชุด ไม่มีแถวใหม่ | HTTP 400 · 0 แถว | ผ่าน | [ดู](../evidence/gif/TC-G3-3.gif) |
| TC-G4-1 | ด่วนแทรกได้ติดกันไม่เกิน 4 | ลำดับ ด่วน 4 · ปกติ 1 · ด่วน 4 · ปกติ 1 · ด่วน 2 · ปกติ 8 · กลุ่มเดียวกันเรียงตามเวลารับ | ลำดับ ดดดดปดดดดปดดปปปปปปปป | ผ่าน | [ดู](../evidence/gif/TC-G4-1.gif) |
| TC-G4-2 | ไม่มีงานปกติรอ ด่วนติดกันได้ | ด่วนติดกัน 10 รายการ | ด่วนติดกัน 10 รายการ seq 1–10 | ผ่าน | [ดู](../evidence/gif/TC-G4-2.gif) |
| TC-G4-3 | ด่วนติดกัน 3 แล้วรายการที่ 4 ยังเป็นด่วนได้ | ลำดับ ด่วน 4 · ปกติ 2 (หลังด่วน 3 ยังหยิบด่วนต่อ) | ลำดับ ดดดดปป | ผ่าน | [ดู](../evidence/gif/TC-G4-3.gif) |
| TC-G5-1 | ล้ม 2 ครั้งแล้วสำเร็จ | `OK` · `data-attempts=3` | OK · ส่ง 3 ครั้ง | ผ่าน | [ดู](../evidence/gif/TC-G5-1.gif) |
| TC-G5-2 | ล้มทุกครั้ง หยุดที่ 3 | `ERROR` · `data-attempts=3` ไม่มีครั้งที่ 4 | ERROR · ส่ง 3 ครั้ง | ผ่าน | [ดู](../evidence/gif/TC-G5-2.gif) |
| TC-G5-3 | สำเร็จครั้งแรก | `OK` · `data-attempts=1` · มี upstream และ request id | OK · ส่ง 1 ครั้ง | ผ่าน | [ดู](../evidence/gif/TC-G5-3.gif) |
| TC-G5-4 | AI ไม่ตอบเกิน 60 วินาที ส่งใหม่ | วินาทีที่ 59 ยังเป็นครั้งที่ 1 · ครั้งที่ 2 เริ่มหลังครบ 60 วินาที ไม่เกิน 65 · หลังเปิดได้ `OK` | วินาทีที่ 59: PROCESSING ครั้งที่ 1 · ครั้งที่ 2 เริ่มวินาทีที่ 60.0 · หลังเปิด: OK ครั้งที่ 2 | ผ่าน | [ดู](../evidence/gif/TC-G5-4.gif) |
| TC-G6-1 | คิวปกติ 198 + 1 = 199 | รับ | คิว 198 + 1 → HTTP 201 · 199 แถว | ผ่าน | [ดู](../evidence/gif/TC-G6-1.gif) |
| TC-G6-2 | คิวปกติ 199 + 1 = 200 | รับ | คิว 199 + 1 → HTTP 201 · 200 แถว | ผ่าน | [ดู](../evidence/gif/TC-G6-2.gif) |
| TC-G6-3 | คิวปกติ 200 + 1 = 201 | HTTP 429 · `Retry-After: 60` · ไม่มีแถวใหม่ | คิว 200 + 1 → HTTP 429 Retry-After 60 · 200 แถว | ผ่าน | [ดู](../evidence/gif/TC-G6-3.gif) |
| TC-G6-4 | คิวปกติ 200 + 9 = 209 | HTTP 429 · `Retry-After: 120` · ไม่มีแถวใหม่ | คิว 200 + 9 → HTTP 429 Retry-After 120 · 200 แถว | ผ่าน | [ดู](../evidence/gif/TC-G6-4.gif) |
| TC-G6-5 | คิวเต็ม ชุดด่วนยังส่งได้ | รับ · `telemetry-pending` ยังเป็น 200 | ด่วน 5 → HTTP 201 · telemetry-pending 200 | ผ่าน | [ดู](../evidence/gif/TC-G6-5.gif) |
| TC-G8-1 | เหตุผล 9 ตัวอักษร | ปฏิเสธ · `override-error` · สถานะเดิม | HTTP 400 · สถานะ WARN · สถานะเดิม WARN | ผ่าน | [ดู](../evidence/gif/TC-G8-1.gif) |
| TC-G8-2 | เหตุผล 10 ตัวอักษร | บันทึก · `data-original-status` คงเดิม | HTTP 200 · สถานะ OK · สถานะเดิม WARN | ผ่าน | [ดู](../evidence/gif/TC-G8-2.gif) |
| TC-G8-3 | เหตุผล 11 ตัวอักษร | บันทึก · `data-original-status` คงเดิม | HTTP 200 · สถานะ OK · สถานะเดิม WARN | ผ่าน | [ดู](../evidence/gif/TC-G8-3.gif) |
| TC-G8-4 | ช่องว่างหัวท้ายไม่นับ | ปฏิเสธ · `override-error` | HTTP 400 · สถานะ WARN · สถานะเดิม WARN | ผ่าน | [ดู](../evidence/gif/TC-G8-4.gif) |
| TC-G8-5 | ผู้ส่งงานและผู้ดูแลระบบแก้ผลไม่ได้ | ไม่เห็นปุ่มแก้ผล · API ตอบ 403 · ผลไม่เปลี่ยน | staff1 API → 403 · admin1 API → 403 | ผ่าน | [ดู](../evidence/gif/TC-G8-5.gif) |
| TC-G8-6 | ยกเลิกหรือกด Esc ไม่บันทึก | กล่องปิด สถานะไม่เปลี่ยน ไม่มีประวัติ | สถานะ WARN · ไม่มีประวัติ | ผ่าน | [ดู](../evidence/gif/TC-G8-6.gif) |
| TC-G8-7 | แก้ 2 ครั้ง ประวัติครบ | ประวัติ 2 แถว มีผู้แก้และเวลา · สถานะเดิมยังเป็น WARN | ประวัติ OK→ALERT · WARN→OK · สถานะเดิม WARN | ผ่าน | [ดู](../evidence/gif/TC-G8-7.gif) |
| TC-G8-8 | HTML ในเหตุผลเป็นข้อความธรรมดา | เห็นเป็นข้อความ ไม่มีสคริปต์ทำงาน | เห็นเป็นข้อความ · สคริปต์ไม่ทำงาน | ผ่าน | [ดู](../evidence/gif/TC-G8-8.gif) |
| TC-G9-1 | OK 2 จาก 3 | `66.7` · INVALID ไม่เข้าตัวหาร | OK 2 · WARN 1 · INVALID 1 → 66.7 | ผ่าน | [ดู](../evidence/gif/TC-G9-1.gif) |
| TC-G9-2 | OK 1 จาก 8 | `12.5` | OK 1 · WARN 7 · INVALID 0 → 12.5 | ผ่าน | [ดู](../evidence/gif/TC-G9-2.gif) |
| TC-G9-3 | ปัดครึ่งขึ้น 18.75 | `18.8` | OK 3 · WARN 13 · INVALID 0 → 18.8 | ผ่าน | [ดู](../evidence/gif/TC-G9-3.gif) |
| TC-G9-4 | ไม่มีตัวหาร | `NA` · `data-total=2` | U2 อัตรา NA · total 2 | ผ่าน | [ดู](../evidence/gif/TC-G9-4.gif) |
| TC-G9-5 | อัตราเปลี่ยนตามผลที่แก้ | `66.7` → `100.0` | 66.7 → 100.0 | ผ่าน | [ดู](../evidence/gif/TC-G9-5.gif) |
| TC-G9-6 | ตัดวันตามเวลาไทย | รายการแรกอยู่ในวันแรก รายการที่สองอยู่ในวันถัดไป | 2026-12-17: OK 1 WARN 0 · 2026-12-18: OK 0 WARN 1 | ผ่าน | [ดู](../evidence/gif/TC-G9-6.gif) |
| TC-G9-7 | วันที่ผิดรูปและวันพรุ่งนี้ | หน้าไม่พัง ใช้วันนี้แทน · พรุ่งนี้เป็น NA ทุกหน่วยงาน | date=abc → วันนี้ · พรุ่งนี้ U1 NA U2 NA | ผ่าน | [ดู](../evidence/gif/TC-G9-7.gif) |
| TC-G10-1 | เส้นแดง 599/401 = 59.9 | `data-alert=red` | OK 599 · WARN 401 → 59.9 · data-alert red | ผ่าน | [ดู](../evidence/gif/TC-G10-1.gif) |
| TC-G10-2 | เส้นแดง 600/400 = 60.0 | `data-alert=none` | OK 600 · WARN 400 → 60.0 · data-alert none | ผ่าน | [ดู](../evidence/gif/TC-G10-2.gif) |
| TC-G10-3 | เส้นแดง 601/399 = 60.1 | `data-alert=none` | OK 601 · WARN 399 → 60.1 · data-alert none | ผ่าน | [ดู](../evidence/gif/TC-G10-3.gif) |
| TC-G11-1 | CSV ตรงกับหน้ารายงาน | หัวคอลัมน์ตรงกติกา · ทุกค่าเท่ากับ `report-row` | 2 แถว · 2026-12-19,U1,4,2,1,0,1,0,66.7 | ผ่าน | [ดู](../evidence/gif/TC-G11-1.gif) |
| TC-G12-1 | เห็นเฉพาะหน่วยงานตัวเอง | staff1 เห็น U1 · staff2 เห็น U2 · reviewer1 เห็น 3 แถว | staff1: U1 U1 · staff2: U2 · reviewer1: U1 U1 U2 | ผ่าน | [ดู](../evidence/gif/TC-G12-1.gif) |
| TC-G12-2 | พิมพ์ URL ข้ามสิทธิ์ | กลับ /login ทุกหน้า | 7 หน้า → /login ทั้งหมด | ผ่าน | [ดู](../evidence/gif/TC-G12-2.gif) |
| TC-G12-3 | เรียก API ข้ามสิทธิ์ | 403 ทุกคำขอ | ไม่ล็อกอิน GET /api/items 403 · staff1 GET /api/telemetry 403 · staff1 GET /api/report 403 · reviewer1 GET /api/telemetry 403 · admin1 GET /api/items 403 · admin1 POST /api/batches 403 · reviewer1 POST /api/batches 403 | ผ่าน | [ดู](../evidence/gif/TC-G12-3.gif) |
| TC-LIST-1 | 300 แถวในหน้าเดียว ใหม่อยู่บน | 300 แถวในหน้าเดียว · แถวแรกเป็นของชุดสุดท้าย | 300 แถว · แถวแรก a8_f8_s8_01_l10_01.jpg | ผ่าน | [ดู](../evidence/gif/TC-LIST-1.gif) |
| TC-NAME-1 | ชื่อไฟล์ภาษาไทยมีช่องว่าง | ชื่อในตารางตรงเดิมทุกตัว | "ร้าน ที่ 5.jpg" → OK | ผ่าน | [ดู](../evidence/gif/TC-NAME-1.gif) |
| TC-DUP-1 | ดับเบิลคลิกปุ่มส่ง | ได้แถวเดียว | 1 แถว | ผ่าน | [ดู](../evidence/gif/TC-DUP-1.gif) |
| TC-TEL-1 | งานกระจาย 2 เครื่อง และมีในล็อก | `upstream-row` 2 แถว up ทั้งคู่ รวม 30 · ทุก request id อยู่ใน nginx_access.log | :8101 up 15 · :8201 up 15 · พบ request id ในล็อก 30/30 | ผ่าน | [ดู](../evidence/gif/TC-TEL-1.gif) |
| TC-TEL-2 | หน้าระบบอัปเดตเอง | จำนวนคำตอบเพิ่ม 3 โดยไม่โหลดหน้าใหม่ | 3 → 6 โดยไม่โหลดหน้าใหม่ | ผ่าน | [ดู](../evidence/gif/TC-TEL-2.gif) |
| TC-FAIL-1 | เครื่อง AI ดับ 1 ตัว | ไม่มี ERROR · `mock-ai-1` เป็น down | ERROR 0 จาก 20 · :8101 up · :8201 down | ผ่าน | [ดู](../evidence/gif/TC-FAIL-1.gif) |
| TC-UI-1 | จอมือถือ 375 px | หน้าไม่ล้นแนวนอน ปุ่มออกจากระบบอยู่ในจอ | /login กว้าง 375/375 · /submit กว้าง 375/375 · /results กว้าง 375/375 | ผ่าน | [ดู](../evidence/gif/TC-UI-1.gif) |
| TC-UI-2 | ทุกหน้าไม่มี error ใน console | ไม่มี error (รวมไอคอนแท็บ) | console error 0 · ไอคอนแท็บ HTTP 200 | ผ่าน | [ดู](../evidence/gif/TC-UI-2.gif) |
| TC-API-1 | API ทดสอบต้องมีรหัส | สองกรณีแรกถูกปฏิเสธและข้อมูลยังอยู่ · กรณีสุดท้ายล้างข้อมูล | ไม่มี key 403 · key ผิด 403 · ยังมี 1 แถว · key ถูก → เหลือ 0 | ผ่าน | [ดู](../evidence/gif/TC-API-1.gif) |
| TC-SEC-1 | NGINX ปฏิเสธคำขอที่ไม่มี key | 401 ทั้งสองกรณี | ไม่มี key และ key ผิด → 401 401 | ผ่าน | [ดู](../evidence/gif/TC-SEC-1.gif) |
| TC-SEC-2 | ไม่มีค่าลับหลุด | ไม่พบ · `nginx*.conf` ไม่มี key จริง · รหัสผ่านเป็น bcrypt ทุกบัญชี | ค้น 195 ไฟล์ พบ 0 · รหัสผ่าน bcrypt 4/4 | ผ่าน | [ดู](../evidence/gif/TC-SEC-2.gif) |
| TC-GPU-1 | ผลตั้งระบบบนเครื่อง GPU | c3 มีครบทุก upstream ของ 2 GPU ในไฟล์ตั้งค่าและในล็อกจริง · `least_conn` · ทุกบรรทัดล็อกมี request id · ไม่มี key จริง | upstream 8 ตัว · least_conn true · ล็อก 359006 บรรทัด ถึง 8 upstream | ผ่าน | [ดู](../evidence/gif/TC-GPU-1.gif) |
| TC-GPU-2 | ผลเทรนบนเครื่อง GPU | log ครบ · seed ถูก · ≥ 10 epoch · มี `baseline.pt` จาก epoch ที่ 3 · เลือก checkpoint จาก validation · เทรนไม่เกิน 60 นาที | seed 1606438874 ตรง · train-log 1038 แถว · 40 epoch · 19 นาที · best.pt baseline.pt | ผ่าน | [ดู](../evidence/gif/TC-GPU-2.gif) |
