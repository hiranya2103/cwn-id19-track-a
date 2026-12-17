#!/bin/bash
# B14: จับเวลา 3 คำสั่งจาก clone ใหม่ จนถึง GET /api/health = 200
cd "$1"
ms() { date +%s%3N; }
T0=$(ms); echo "start $(date -Is) in $PWD"
cp .env.example .env
docker compose build --no-cache 2>&1 | grep -E "Built|ERROR|error" ; docker compose up -d 2>&1 | tail -3
T1=$(ms); echo "compose up returned after $(( (T1-T0)/1000 )).$(( (T1-T0)%1000 )) s"
code=000
while :; do
  code=$(curl -s -o /tmp/b14_health.json -w '%{http_code}' --max-time 3 http://127.0.0.1:3430/api/health || true)
  [ "$code" = "200" ] && break
  (( $(ms) - T0 > 900000 )) && { echo TIMEOUT; break; }
  sleep 1
done
T2=$(ms)
echo "health $code $(cat /tmp/b14_health.json 2>/dev/null) after $(( (T2-T0)/1000 )).$(( (T2-T0)%1000 )) s · end $(date -Is)"
