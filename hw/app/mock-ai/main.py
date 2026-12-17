"""mock-ai: จำลอง API ฝั่ง GPU (DESIGN.md §3) โดยตอบจากชื่อไฟล์

ไม่พึ่ง python-multipart (แยก multipart ด้วย stdlib) -> ต้องการแค่ fastapi + uvicorn
รัน: uvicorn main:app --host 0.0.0.0 --port $PORT   (mock-ai-0=8101, mock-ai-1=8201)
env: AI_API_KEY (ถ้าตั้ง = ตรวจ Bearer) · MOCK_DELAY_MS · STATE_DIR (/state) · PORT · SERVER_NAME
"""
import asyncio
import fcntl
import json
import os
import re
from email.parser import BytesParser
from email.policy import HTTP

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

STATE_DIR = os.environ.get("STATE_DIR", "/state")
PORT = os.environ.get("PORT", "8101")
SERVER = os.environ.get("SERVER_NAME", f"mock-{PORT}")
CONF = 0.9
NAME_RE = re.compile(r"a(\d+)_f(\d+)_s(\d+)")
CLASSES = (("coca-cola", 0), ("fanta", 1), ("sprite", 2))

app = FastAPI()


def _delay() -> float:
    try:
        return max(0.0, float(os.environ.get("MOCK_DELAY_MS", "200"))) / 1000.0
    except ValueError:
        return 0.2


def _counter_path() -> str:
    os.makedirs(STATE_DIR, exist_ok=True)
    return os.path.join(STATE_DIR, "fail2_counters.json")


def _bump(name: str) -> int:
    """เพิ่มตัวนับของชื่อไฟล์ใต้ flock (ใช้ร่วมกัน 2 ตัว) คืนค่าครั้งที่"""
    with open(_counter_path() + ".lock", "a+") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        try:
            p = _counter_path()
            try:
                with open(p) as f:
                    d = json.load(f)
            except (FileNotFoundError, ValueError):
                d = {}
            d[name] = d.get(name, 0) + 1
            tmp = p + ".tmp"
            with open(tmp, "w") as f:
                json.dump(d, f)
            os.replace(tmp, p)
            return d[name]
        finally:
            fcntl.flock(lk, fcntl.LOCK_UN)


def _parse_file(content_type: str, body: bytes):
    """คืน (filename, bytes) ของ field 'file' หรือ None"""
    raw = b"Content-Type: " + content_type.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n" + body
    msg = BytesParser(policy=HTTP).parsebytes(raw)
    if not msg.is_multipart():
        return None
    for part in msg.iter_parts():
        if part.get_param("name", header="content-disposition") == "file":
            return part.get_filename() or "", part.get_payload(decode=True) or b""
    return None


def _boxes(filename: str):
    m = NAME_RE.search(os.path.basename(filename))
    counts = tuple(int(x) for x in m.groups()) if m else (8, 8, 8)
    out = []
    for (cls, ci), n in zip(CLASSES, counts):
        for i in range(n):
            x = 10 + (i % 20) * 40
            y = 10 + ci * 120 + (i // 20) * 50
            out.append({"cls": cls, "conf": CONF, "xyxy": [x, y, x + 30, y + 100]})
    return out


def _auth_ok(request: Request) -> bool:
    key = os.environ.get("AI_API_KEY", "")
    if not key:
        return True
    return request.headers.get("authorization", "") == f"Bearer {key}"


@app.get("/health")
async def health():
    return {"status": "ready", "server": SERVER}


@app.post("/reset")
async def reset():
    with open(_counter_path() + ".lock", "a+") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        try:
            with open(_counter_path(), "w") as f:
                f.write("{}")
        finally:
            fcntl.flock(lk, fcntl.LOCK_UN)
    return {"status": "reset"}


@app.post("/v1/detect")
async def detect(request: Request):
    if not _auth_ok(request):
        return JSONResponse({"detail": "unauthorized"}, status_code=401)
    body = await request.body()
    parsed = _parse_file(request.headers.get("content-type", ""), body)
    if parsed is None:
        return JSONResponse({"detail": "missing file"}, status_code=400)
    filename, _data = parsed
    await asyncio.sleep(_delay())
    if "poison" in filename:
        return JSONResponse({"detail": "poison"}, status_code=500)
    if "fail2" in filename and _bump(filename) <= 2:
        return JSONResponse({"detail": "fail2"}, status_code=500)
    return {"boxes": _boxes(filename), "conf_threshold": 0.5, "imgsz": 1280, "server": SERVER}
