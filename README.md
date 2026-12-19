แบบทดสอบจบการศึกษา Teaching CWN  

ชื่อ-นามสกุล: หิรัญญา บุญชู  
รหัสพนักงาน: 33613  
เลขผู้สอบ: 19  
repository นี้: แทร็ก A ข้อ 10 CoolerCheck

แทร็ก A: ข้อ 10 CoolerCheck  
github.com/hiranya2103/cwn-id19-track-a

แทร็ก B: ข้อ 6 StormEye  
github.com/hiranya2103/cwn-id19-track-b


## เปิดเว็บในโหมดจำลอง (ไม่ใช้ GPU)

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

เปิด http://localhost:3430 · ตรวจว่าเว็บพร้อมที่ http://localhost:3430/api/health · บัญชีทดสอบ `staff1` `staff2` `reviewer1` `admin1` รหัสผ่าน `Hw-test-pass`

## เอกสาร

- [รายงานส่งมอบ](hw/DELIVERY.md)
- [Requirements](hw/docs/REQUIREMENTS.md) · [Design](hw/docs/DESIGN.md)
- [ผลทดสอบ](hw/test/TEST-REPORT.md)
- [เทียบก่อนและหลังเทรน](hw/results/train/COMPARE.md) · [ผล Serving](hw/results/serving/SERVING.md)
- [หลักฐานการเช่าเครื่อง GPU](hw/evidence/GPU-PROOF.md) · [หลักฐานสดทั้งหมด](../../tree/evidence-live/evidence/live)
