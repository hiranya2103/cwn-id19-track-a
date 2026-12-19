# Bug Hunt · CoolerCheck (ข้อ 10 · แทร็ก A · ป้ายเครื่อง `hw-19a-c1ox9l`)

**จับได้ 3 ข้อจาก 3** · TC-R1-5 · TC-R4-5 · TC-G6-3

รัน 2026-12-19 09:44 น. · `bash run.sh bug` เปิดเว็บ `BUG_MODE=1` แล้วรันชุดเดียวกับ [TEST-REPORT.md](TEST-REPORT.md) ทุกข้อ · ผ่าน 85 · ไม่ผ่าน 3 · รอ GPU 2

## คำตัดสินของ Codex (cyolo1)

จับได้ 3 จาก 3

| บั๊ก | Test Case ที่จับได้ | อาการ (ผลที่คาด → ผลที่ได้) | กฎที่ผิด | ค่าขอบที่ชี้ตำแหน่ง |
|---|---|---|---|---|
| R1: เกณฑ์สต็อกรวม | TC-R1-5 | T=20: OK → WARN | BR-R1: T ≥ 20 ต้อง OK | T=19 ผ่านเป็น WARN; T=20 ผิดเป็น WARN; T=21 ผ่านเป็น OK |
| R4: ขอบภาพใช้ไม่ได้ | TC-R4-5 | T=45: OK → INVALID | BR-R4: INVALID เมื่อ T=0 หรือ T>45 | T=44 ผ่านเป็น OK; T=45 ผิดเป็น INVALID; T=46 ผ่านเป็น INVALID |
| G6: เพดานคิวปกติ | TC-G6-3 | P+n=201: HTTP 429, Retry-After 60, ไม่มีแถวใหม่ → HTTP 201, 201 แถว | BR-G6: รับเมื่อ P+n≤200; เกินต้องปฏิเสธทั้งชุด | P+n=200 ผ่าน; P+n=201 ผิด; P+n=209 ผ่านเป็น 429 Retry-After 120 |

จับไม่ได้: ไม่มี

## หลักฐาน

- ผลรายข้อ [results.json](evidence/bughunt/results.json) · log [run.log](evidence/bughunt/run.log) · GIF [TC-R1-5](evidence/bughunt/TC-R1-5.gif) · [TC-R4-5](evidence/bughunt/TC-R4-5.gif) · [TC-G6-3](evidence/bughunt/TC-G6-3.gif)
- ทั้ง 3 ข้อผ่านเมื่อรันกับเว็บปกติ (`BUG_MODE=0`)

## ใครรู้อะไรบ้าง

- ผู้ฝังบั๊กและผู้เขียนชุดทดสอบใช้ Claude เหมือนกัน และ Claude ที่เขียนชุดทดสอบเคยเห็นตำแหน่งบั๊กจากตอนสร้างเว็บ จึงไม่ให้ Claude ตัดสินเอง
- ชุดทดสอบไม่ได้แก้เพื่อจับบั๊ก ค่าขอบทุกจุดมาจากโจทย์ และ Codex ตรวจแผนไว้ก่อนรัน ([PLAN-REVIEW.md](PLAN-REVIEW.md))
- Codex ตัดสินในโฟลเดอร์แยกที่มีเฉพาะผลรัน แผน และโจทย์ ไม่มี `BUGS-SECRET.md` และไม่มีโค้ดเว็บ
