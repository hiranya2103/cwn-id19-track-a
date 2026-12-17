#!/bin/bash
# CoolerCheck · smoke test V1–V17 (DESIGN.md §6.5) · ป้ายเครื่อง hw-19a-c1ox9l
#
#   test/run-smoke.sh 0   → web ใช้ BUG_MODE=0 · คาดว่าผ่านครบ 17 ข้อ
#   test/run-smoke.sh 1   → web ใช้ BUG_MODE=1 · คาดว่าตก ≥ 3 กติกา (V2 R1 · V5 R4 · V11 G6)
#
# ต้องเปิดระบบก่อน: cd app && cp .env.example .env && docker compose up -d --build
# สคริปต์สร้าง web ใหม่ด้วย BUG_MODE ที่เลือก (ไม่แก้ .env) รันชุดทดสอบ แล้วคืน web ตามค่าใน .env
# ผล: test/test-results/smoke-bug<MODE>.json · test/test-results/smoke-bug<MODE>.log
set -euo pipefail

MODE="${1:-0}"
case "$MODE" in 0|1) ;; *) echo "usage: $0 [0|1]" >&2; exit 2 ;; esac

HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
BASE="${SMOKE_BASE_URL:-http://127.0.0.1:3430}"
cd "$HERE"

[ -f fixtures/out/cooler.jpg ] || python3 fixtures/make_fixtures.py
[ -d node_modules/@playwright/test ] || npm ci --no-audit --no-fund

wait_health() {
  i=0
  until [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$BASE/api/health" || true)" = "200" ]; do
    i=$((i + 1))
    [ "$i" -gt 180 ] && { echo "[smoke] $BASE/api/health ไม่ตอบ 200 ภายใน 180 วินาที" >&2; exit 1; }
    sleep 1
  done
}

echo "[smoke] web → BUG_MODE=$MODE"
(cd "$APP" && BUG_MODE="$MODE" docker compose up -d --no-deps web)
wait_health

mkdir -p test-results
set +e
BUG_MODE="$MODE" SMOKE_COMPOSE_DIR="$APP" SMOKE_JSON="test-results/smoke-bug$MODE.json" \
  npx playwright test smoke.spec.ts 2>&1 | tee "test-results/smoke-bug$MODE.log"
rc=$?
set -e

echo "[smoke] คืน web ตามค่าใน .env"
(cd "$APP" && env -u BUG_MODE docker compose up -d --no-deps web)
wait_health
exit "$rc"
