# หลักฐานการเช่าเครื่อง · CoolerCheck · hw-19a-c1ox9l

หน้านี้รวบรวมหลังลบเครื่องแล้ว จากไฟล์ที่บันทึกไว้ขณะเครื่องทำงาน **ไม่ได้จับภาพหน้าจอ terminal แยกไว้** จึงแสดงข้อมูลชุดเดียวกันจากไฟล์ต้นทางแทน

## 1 · หน้า Instances ของ Vast.ai และ GPU ขณะเทรน

![หน้า Vast.ai และ GPU ขณะเทรน](rent/train_0040.jpg)

ภาพต้นฉบับจาก timelapse: [`train_0040.jpg`](https://github.com/hiranya2103/cwn-id19-track-a/blob/evidence-live/evidence/live/timelapse/frames/train_0040.jpg) · วิดีโอเต็ม: [`train.mp4`](https://github.com/hiranya2103/cwn-id19-track-a/blob/evidence-live/evidence/live/timelapse/train.mp4)

## 2 · ข้อมูลเครื่องจาก Vast.ai

จาก [`vast_instance_start.json`](https://github.com/hiranya2103/cwn-id19-track-a/blob/evidence-live/evidence/live/vast_instance_start.json) (ผลของ `vastai show instance 66721400 --raw`)

| instance id | ป้ายเครื่อง | สถานะ | GPU | ราคารวม disk |
|---|---|---|---|---|
| 66721400 | `hw-19a-c1ox9l` | `running` | 2 × RTX 3090 | $0.417 ต่อชั่วโมง |

## 3 · GPU ขณะเทรน

จาก [`heartbeat.jsonl`](https://github.com/hiranya2103/cwn-id19-track-a/blob/evidence-live/evidence/live/heartbeat.jsonl) บรรทัดที่ 24 · `2026-12-19T03:55:06.600Z` · ช่วง `train` (recorder อ่านจาก `nvidia-smi`)

| GPU | รุ่น | uuid | การใช้งาน | หน่วยความจำ |
|---|---|---|---|---|
| 0 | NVIDIA GeForce RTX 3090 | `GPU-8f47cd3d-3c7b-747a-c0ab-f2bc6a8a25c0` | 99% | 11566 / 24576 MB |
| 1 | NVIDIA GeForce RTX 3090 | `GPU-7fecceda-df31-7383-2ab3-bf8f1bbfb1d6` | 0% | 4 / 24576 MB |

เทรนด้วย GPU 0 ใบเดียว GPU 1 จึงว่างในช่วงนี้ และถูกใช้ในช่วง `eval` `load` และ `failover`

## 4 · 5 บรรทัดท้ายของล็อกเทรน

จาก [`train-log.csv`](../results/train/train-log.csv)

```text
tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb
hw-19a-c1ox9l,2026-12-19T04:03:10.041Z,1034,40,3.16901,0.00004865,11565
hw-19a-c1ox9l,2026-12-19T04:03:11.055Z,1035,40,3.30778,0.00004865,11565
hw-19a-c1ox9l,2026-12-19T04:03:12.060Z,1036,40,3.26348,0.00004865,11565
hw-19a-c1ox9l,2026-12-19T04:03:13.071Z,1037,40,3.34483,0.00004865,11565
hw-19a-c1ox9l,2026-12-19T04:03:14.076Z,1038,40,3.14656,0.00004865,11565
```
