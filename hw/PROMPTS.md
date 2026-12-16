# Prompts · ข้อ 10 CoolerCheck

พรอมต์ที่ใช้จริงทุกขั้น เรียงตามรหัสขั้นในเกณฑ์คะแนน · คำตอบของ AI แต่ละขั้นอยู่ใน [`results/answers/`](results/answers/)

| ขั้น | เครื่องมือ · โมเดล | วันที่ (Asia/Bangkok) | ไฟล์ที่ได้ |
|---|---|---|---|
| A1–A4 | Claude Code · Claude Opus 5.5 (เซสชันเดียว ผู้ใช้สั่ง ผู้ใช้ตรวจ) | 2026-12-16 | `docs/USER-STORIES.md` · `docs/REQUIREMENTS.md` · `docs/DESIGN.md` · `docs/TEST-DATA.md` · `docs/BUGS-SECRET.md` |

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
