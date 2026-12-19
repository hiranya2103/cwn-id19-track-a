#!/usr/bin/env bash
# รันทุก Test Case ใน TEST-PLAN.md กับเว็บที่เปิดด้วย docker compose จากโฟลเดอร์ ../app (Git Bash)
#   bash run.sh          BUG_MODE=0 → TEST-REPORT.md + ../evidence/gif/TC-*.gif
#   bash run.sh bug      BUG_MODE=1 → evidence/bughunt/ แล้วคืนเว็บเป็นปกติ
#   bash run.sh -g TC-G4 เลือกเฉพาะบางข้อ (ไม่เขียนรายงาน)
#   HEADED=1 bash run.sh เปิดหน้าต่างเบราว์เซอร์ให้ดูระหว่างรัน
# ต้องมี: node · python · ffmpeg · docker · npm ci (ครั้งแรก) · python ../app/test/fixtures/make_fixtures.py
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
export PYTHONUTF8=1
PW=(node node_modules/@playwright/test/cli.js test ${HEADED:+--headed})
PORT="$(grep -E '^WEB_PORT=' ../app/.env | tail -1 | cut -d= -f2)"
web() { (cd ../app && BUG_MODE="$1" docker compose up -d --no-deps web) && for _ in $(seq 60); do curl -fsS -m 3 "http://localhost:${PORT}/api/health" >/dev/null 2>&1 && return; sleep 2; done; }

case "${1:-}" in
  bug)
    mkdir -p evidence/bughunt
    web 1
    E2E_JSON=test-results/bughunt.json "${PW[@]}" | tee evidence/bughunt/run.log
    web 0
    python report.py bug ;;
  "")
    E2E_JSON=test-results/results.json "${PW[@]}"
    python report.py ;;
  *) "${PW[@]}" "$@" ;;
esac
