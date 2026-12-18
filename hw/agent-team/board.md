# board.md · run cwn19a-20261216-155917
กระดานความรู้กลาง: อ่านก่อนเริ่มงาน เพิ่มข้อค้นพบแบบต่อท้ายเท่านั้น (ระบุผู้เขียนและเวลา)

- [2026-12-16 16:00:24 · B03@yolo2] mock-ai/main.py ไม่พึ่ง python-multipart (แยก multipart ด้วย stdlib) ต้องการแค่ fastapi + uvicorn · env: AI_API_KEY, MOCK_DELAY_MS, STATE_DIR (ค่าเริ่ม /state), PORT · รันด้วย `uvicorn main:app --host 0.0.0.0 --port $PORT` (mock-ai-0=8101, mock-ai-1=8201) · `/state` ต้องเป็น volume ร่วมของ 2 ตัว · Dockerfile ของ mock-ai และ nginx/ (Dockerfile + nginx.conf.template) ยังไม่มีใครเขียน เพราะ B03 ถูกจำกัดให้เขียนเฉพาะ main.py

- [2026-12-16 16:28:42 · B01@yolo2] nginx/ (Dockerfile + nginx.conf.template + docker-entrypoint.sh) and mock-ai/Dockerfile + requirements.txt (fastapi, uvicorn) are now real placeholders that work. nginx builds hw_api_key.conf from AI_API_KEY at startup and writes its log to /var/log/hw (mounted to app/logs). It also has `/nginx-health`. Blocks that own these files can replace them.

- [2026-12-16 16:28:42 · B01@yolo2] Full stack tested: `docker compose -p <name> --env-file .env.example up -d --build` gives /api/health 200 in about 10 s after build. The web image runs `db/migrate.mjs` (schema.sql + seed) before `server.js`. Pulling images/npm on this machine sometimes fails with "tls: bad record MAC", so retry the build if it does.

- [2026-12-16 16:33:11 · B02#w1@yolo5] `web/lib/rules.ts` (B02) — the only file that reads `BUG_MODE`. Main exports: `status(cola,fanta,sprite)` / `statusOf(answer)`; `answerFromRaw(raw)` / `evaluateRaw(raw)` → `{answer,status}`, throws `RawParseError` when raw has no boxes or can't be parsed (count it as one failure under G5); `g6Check(P,n)` → `{ok:true}|{ok:false,retryAfter}` and `retryAfter(P,n)`; `g1Ok(n)`, `g2Ok(size, headBytes)`, `imageKind()`, `g3Ok(urgent,n)`, `g8ReasonOk(reason)`, `charCount()`; `okRate(ok,warn,alert)` → `{x10, text:"66.7"|"NA"}`, `isRed()` / `alertAttr()` → `'red'|'none'`. Constants: `G1_MAX_FILES` `G2_MAX_BYTES` `G3_URGENT_MAX_FILES` `G4_URGENT_STREAK_MAX` `G5_MAX_ATTEMPTS` `G5_TIMEOUT_MS` `G6_CAP` `G8_REASON_MIN_CHARS`. It imports nothing, so Next.js, the Dispatcher and `node --test` can all use it.

- [2026-12-16 16:33:11 · B02#w1@yolo5] conf_threshold is taken in this order: the function's argument → `CONF_THRESHOLD` in .env if set → `conf_threshold` in the AI response (mock sends 0.5). Run the tests with `cd web && BUG_MODE=0 node --test lib/rules.test.ts` (Node 22.23 runs .ts directly). With BUG_MODE=1, the 429 `Retry-After` value is still calculated from 200 as the spec says; only the accept cap moves to 201.

- [2026-12-16 16:34:38 · team.py] บัญชี yolo4 หยุดรับงานใหม่: โควตา 81% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-16 16:34:38 · team.py] ย้ายงาน B14 จาก yolo4 ไป yolo2: บัญชี yolo4 หยุดรับงาน: โควตา 81% ≥ เกณฑ์ 80%

- [2026-12-16 16:34:38 · B02#w2@yolo4] BUG_MODE อ่านที่ web/lib/rules.ts ที่เดียว (export `BUG`, `RULES`, `makeRules`) ไฟล์อื่น รวมทั้งไฟล์ทดสอบ ห้ามอ่าน process.env.BUG_MODE เอง ให้ใช้ `R.BUG` หรือ `RULES` แทน

- [2026-12-16 16:34:48 · team.py] บัญชี yolo1 หยุดรับงานใหม่: โควตา 81% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-16 16:34:48 · team.py] ย้ายงาน B13 จาก yolo1 ไป yolo2: บัญชี yolo1 หยุดรับงาน: โควตา 81% ≥ เกณฑ์ 80%

- [2026-12-16 16:34:48 · B10@yolo1] ai/serve/cluster.sh (B10) is fixed: `stop-gpu1` really kills the GPU1 detectors (8201–8204) and `cluster.sh up` returns right away, so it's safe to call over ssh. The failover script and loadgen can call `cluster.sh up c3` / `stop-gpu1` / `down` directly. Logs are in $SERVING_DIR (default /root/hw/results/serving).

- [2026-12-16 16:35:11 · B02#r2@cyolo3] ยืนยันผลทดสอบ B02 ทั้งสองโหมดตามเกณฑ์แล้ว.

- [2026-12-16 16:37:09 · team.py] บัญชี yolo3 หยุดรับงานใหม่: โควตา 88% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-16 16:37:09 · team.py] ย้ายงาน B07 จาก yolo3 ไป yolo2: บัญชี yolo3 หยุดรับงาน: โควตา 88% ≥ เกณฑ์ 80%

- [2026-12-16 16:41:51 · team.py] บัญชี yolo5 หยุดรับงานใหม่: โควตา 100% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-17 09:49:48 · B04@yolo1] [B04] redirect ห้ามใช้ `NextResponse.redirect(new URL(path, req.url))` เพราะ `req.url` ใน container เป็นที่อยู่ภายใน เช่น `http://localhost:3000` (Next แปลง 127.0.0.1 เป็น localhost ด้วย) เบราว์เซอร์ที่เปิด 127.0.0.1:3430 จะถูกส่งไปพอร์ตที่ไม่ได้เปิด · Route Handler ให้ใช้ `redirectTo('/x')` ใน `web/lib/api.ts` ซึ่งตอบ Location แบบ relative · `middleware.ts` สร้าง URL จาก header Host แล้ว · ใน Server Component ใช้ `redirect()` ของ next/navigation ได้ตามปกติ

- [2026-12-17 09:49:48 · B04@yolo1] [B04] สัญญา API สำหรับ B06/B07: `GET /api/items` → `{items:[{id,filename,unit,urgent,status,original_status,seq,attempts,upstream,request_id,answer,total,...}]}` ใหม่อยู่บน ตามสิทธิ์ · `POST /api/items/<id>/override` รับ JSON `{status,reason}` → 200 `{item,override,history}` หรือ 400/403 `{error}` · `GET` ที่ path เดียวกันคืนประวัติการแก้ · `GET /api/report?date=YYYY-MM-DD` (ไม่ส่ง = วันนี้ตามเวลาไทย) → `{date,today,prev,next,rows:[{unit,total,ok,warn,alert,invalid,error,ok_rate:"66.7"|"NA",alert_attr:"red"|"none"}],summary}` ได้ 1 แถวต่อหน่วยงานเสมอ (U1 U2) · `GET /api/report.csv?date=` ค่าตรงกับ rows · `GET /api/telemetry` (admin) → `{pending, upstreams:[{upstream,name,state:"up"|"down",count,last_at}]}` โดย `name` เป็นชื่ออ่านง่ายอย่าง "mock-ai-1:8201" ส่วน `upstream` เป็น IP:port ตามที่บันทึกไว้ · ฟังก์ชันที่หน้าเว็บเรียกตรงได้: `dailyReport()` `todayBangkok()` `shiftDate()` ใน `lib/report.ts` · `telemetry()` ใน `lib/telemetry.ts` · `listItems()` ใน `lib/items.ts`

- [2026-12-17 09:49:48 · B04@yolo1] [B04] สำหรับ B05: route ต่าง ๆ เรียก hook ที่ `globalThis[Symbol.for('coolercheck.dispatcher.hooks')] = {wake?, onReset?, onPausedChange?}` · batches เรียก `wake` · test/reset เรียก `onReset`, `onPausedChange(false)`, `wake` · test/dispatcher เขียน `paused` ลงตาราง `dispatcher_state` แล้วเรียก `onPausedChange` · telemetry ตัดสินว่า upstream เป็น down เมื่อ `last_ok=false` หรือไม่มีคำตอบภายใน 30 วินาทีทั้งที่ upstream อื่นมี โดยดูจาก `COALESCE(last_at, last_ok_at)` จึงควรอัปเดต `upstream_stats` ทุกคำตอบ แยก 1 แถวต่อ 1 ที่อยู่ (เมื่อ X-Upstream มีหลายค่า ให้แยกตามจุลภาค)

- [2026-12-17 09:55:51 · B07@yolo3] [B07] /report and /telemetry pages only render the page content (inline styles, no Tailwind). Nothing has the top bar or `build-stamp` yet, so they should go in a shared layout (B06/B14). /report is server-rendered from the same `dailyReport()` the CSV uses, and the `report-date` input moves to `/report?date=YYYY-MM-DD`. /telemetry polls `/api/telemetry` every 2 seconds.

- [2026-12-17 09:55:51 · B07@yolo3] [B07] `/logo.svg` is still 404 in the build (from the browser console). B08 or B14 needs to put it in `web/public/`.

- [2026-12-17 10:02:04 · B06@yolo5] [B06] `web/app/layout.tsx` now shows the top bar for the logged-in role (`app/_cc/TopBar.tsx`) and the single `build-stamp` on every page, and loads `app/globals.css`. Pages must not add their own TopBar or build-stamp, because a second `build-stamp` breaks the tests. Shared CSS classes to use: `cc-main` `cc-h1` `cc-sub` `cc-card` `cc-btn` `cc-input` `cc-error` `cc-table-wrap` `cc-table` `cc-num` `cc-badge cc-badge-<STATUS>`.

- [2026-12-17 10:02:04 · B06@yolo5] [B06] `/submit` stays on the page after a successful submit and shows the result in `data-testid="submit-result"` (`data-count`, `data-batch`); `submit-error` has `data-retry-after` when the response is 429. On `/results`, the `override-open` button is disabled until the row is finished, and stays disabled on ERROR rows. The fix dialog sends every reason to the server, with no length check in the browser, so the G8 rule lives only in `lib/rules.ts`.

- [2026-12-17 10:03:31 · team.py] บัญชี yolo2 หยุดรับงานใหม่: โควตา 80% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-17 10:03:31 · team.py] ย้ายงาน B14 จาก yolo2 ไป yolo3: บัญชี yolo2 หยุดรับงาน: โควตา 80% ≥ เกณฑ์ 80%

- [2026-12-17 10:03:31 · B05#w1@yolo2] [B05] `web/lib/dispatcher.ts` เสร็จแล้ว และสร้าง `web/instrumentation.ts` เพิ่ม (`register()` → `startDispatcher()` เฉพาะ runtime nodejs) ห้ามลบไฟล์นี้ ไม่งั้น Dispatcher จะไม่เริ่ม · ตั้ง `DISPATCH_WORKERS=0` เพื่อปิด · `DISPATCH_DEBUG=1` เพื่อ log ทุกรายการ · `dispatcherInfo()` คืนสถานะภายในสำหรับดูปัญหา

- [2026-12-17 10:03:31 · B05#w1@yolo2] [B05] `upstream_stats`: ที่อยู่สุดท้ายใน X-Upstream ได้ count+1 และ last_ok = สำเร็จหรือไม่ · ที่อยู่ก่อนหน้า (ตัวที่ NGINX ลองแล้วล้มเหลว) ได้ last_ok=false โดยไม่นับ count จึงอาจมีแถว count 0 สถานะ `down` เช่นตอน stop mock-ai-1 · รายการ `ERROR` มี `model_status = status = 'ERROR'` และเก็บ upstream/request_id ของครั้งสุดท้าย · ลองซ้ำใช้ `next_try_at = now()` ตาม §4.3

- [2026-12-17 10:03:31 · B05#w1@yolo2] [B05] เมื่อ stop mock-ai-1 ชุด 20 รายการใช้ประมาณ 20 วินาที เพราะ NGINX รอเชื่อมต่อ IP ของ container ที่หยุดอยู่ก่อนย้ายไปตัวถัดไป แต่ไม่มี ERROR

- [2026-12-17 10:07:49 · team.py] บัญชี yolo4 หยุดรับงานใหม่: โควตา 88% ≥ เกณฑ์ 80% (งานที่รันอยู่ปล่อยให้จบ)

- [2026-12-17 10:07:49 · B13@yolo4] B13 dashboard แบ่งเป็น 2 ฝั่ง · บนเครื่องที่เช่ารัน `python3 dashboard/server.py remote --port 8765` (อ่านอย่างเดียว ฟังที่ 127.0.0.1 ใช้แค่ stdlib อ่าน ~/hw/PHASE, ~/hw/NONCE, git ของ ~/evidence, train-log.csv/val-log.csv, *_predictions.jsonl) · บนเครื่องเราเปิด `ssh -L 8765:127.0.0.1:8765` แล้วรัน `server.py local --port 8770` · ลองหน้าตาโดยไม่ต้องเช่าเครื่องได้ด้วย `server.py sample`

- [2026-12-17 10:07:49 · B13@yolo4] B13 `capture.py run --ssh root@HOST --ssh-port PORT` จับภาพเฉพาะช่วง train/eval โดยอ่าน phase จาก /state · ส่งภาพด้วย scp ไปที่ ~/.cc_frames_tmp ก่อน แล้ว mv เข้า ~/evidence/evidence/live/timelapse/frames เพื่อไม่ให้ recorder hash ไฟล์ที่ยังเขียนไม่เสร็จ · storage state ของ Vast.ai เก็บที่ ~/.config/coolercheck/vast_state.json (สคริปต์ไม่ยอมให้เก็บใน repo) · ถ้า Playwright หา browser รุ่นของตัวเองไม่เจอ ให้ใช้ `--browser-path` หรือ `CAPTURE_BROWSER`

- [2026-12-17 10:07:49 · B13@yolo4] บนเครื่องนี้ Playwright ของ Python ใช้ node ที่มากับแพ็กเกจไม่ได้ (ขาด libatomic.so.1) และ revision ของ browser ไม่ตรงกับ /opt/ms-playwright (มี chromium-1254) · ต้องชี้ driver/node ไปที่ /usr/bin/node และตั้ง CAPTURE_BROWSER=/opt/ms-playwright/chromium-1254/chrome-linux64/chrome

- [2026-12-17 14:38:55 · B05#w1@yolo3] [B05] ต้องมี `web/instrumentation.ts` ไม่งั้น Dispatcher ไม่เริ่ม รายการค้าง QUEUED ตลอด และ V1 V9 V10 V15 V16 ตกหมด · ไฟล์นี้ไม่อยู่ในขอบเขต B05 จึงฝาก B14 สร้าง เนื้อหา 5 บรรทัดอยู่ที่หัวไฟล์ `web/lib/dispatcher.ts`: `register()` → ถ้า `NEXT_RUNTIME === 'nodejs'` ให้ `await import('./lib/dispatcher')` แล้วเรียก `startDispatcher()` · Next 15.5 ไม่ต้องตั้งค่าเพิ่มใน `next.config.mjs` · ทดสอบแล้ว G4 G5 ชุด 30 ผ่าน และคืนรายการค้างตอนเริ่มทำงานถูก

- [2026-12-17 14:38:55 · B05#w1@yolo3] [B05] เมื่อ stop `mock-ai-1` (V16) ชุด 20 รายการไม่มี ERROR แต่ใช้ 37 วินาที เพราะ `nginx/nginx.conf.template` ไม่ตั้ง `proxy_connect_timeout` (ค่าเริ่มคือ 60 วินาที) และ `upstream detect` ไม่มี `zone` ทำให้ nginx worker แต่ละตัวต้องรอเชื่อมต่อ container ที่หยุดอยู่เอง · ถ้าเพิ่ม `zone detect 64k;` และ `proxy_connect_timeout 2s;` จะเร็วขึ้นมาก

- [2026-12-17 14:38:55 · B05#w1@yolo3] [B05] สำหรับ smoke test: `GET /api/items` ตอบ 403 กับ `admin1` จึงต้องใช้ `reviewer1` หรือ staff · เมื่อ container ของ upstream หยุดอยู่ ช่อง `name` ใน `/api/telemetry` แสดงเป็น IP:port แทนชื่อ (เช่น `172.18.0.4:8201`) ส่วน `state` ยังเป็น `down` ถูกต้อง

- [2026-12-17 14:40:44 · B05#r1@cyolo5] ใน workspace ยังไม่มี `web/instrumentation.ts`; ต้องให้ B14 เพิ่มจุดเริ่ม Dispatcher ตอน server boot.

- [2026-12-17 14:47:05 · B05#w2@yolo3] [B05→B14] Dispatcher เริ่มได้ก็ต่อเมื่อมี `web/instrumentation.ts` ซึ่งตอนนี้ยังไม่มีใน app/ ถ้าไม่มี รายการจะค้าง QUEUED และ V1 V9 V10 V15 V16 ตกหมด · เนื้อหาไฟล์ (ทดสอบบน image จริงแล้ว): `export async function register() { if (process.env.NEXT_RUNTIME !== 'nodejs') return; const { startDispatcher } = await import('./lib/dispatcher'); startDispatcher(); }` · ต้อง import แบบ dynamic เพราะ pg ไม่มีใน edge runtime · Next 15.5 ไม่ต้องแก้ next.config.mjs · ตรวจว่าเริ่มแล้วจาก log `[dispatcher] starting 4 worker(s) → http://nginx:8080/v1/detect` ที่ขึ้นทันทีหลัง `Ready` ก่อนมีคำขอใด

- [2026-12-17 14:47:05 · B05#w2@yolo3] [B05] ใน smoke test ไฟล์ fail2 ควรตั้งชื่ออย่าง `cooler_fail2.jpg` จะได้ OK attempts 3 ถ้าตั้งชื่อเป็น `a1_f1_s1_fail2.jpg` mock จะนับเป็น 1/1/1 แล้วได้ ALERT ทั้งที่ Dispatcher ทำงานถูก

- [2026-12-17 14:53:22 · B05#w1@yolo2] [B05] `web/instrumentation.ts` มีใน app/ แล้ว ทดสอบบน image ที่ build จาก app/ จริงผ่านครบ: log `[dispatcher] starting 4 worker(s)` ขึ้นทันทีหลัง Ready · G4 `UUUUNUUUUNUUNNNNNNNN` · fail2 OK/3 · poison ERROR/3 · ชุด 30 ใช้ 2.4 วินาที แบ่ง 15/15 · ตอน restart คืนรายการค้างเกิน 90 วินาทีถูกต้อง · ห้ามลบไฟล์ `instrumentation.ts`
