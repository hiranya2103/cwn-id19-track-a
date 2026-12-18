#!/usr/bin/env bash
# CoolerCheck · GPU serving · run ON the rented machine (DESIGN.md section 3 and 7 · tag hw-19a-c1ox9l)
#
#   cluster.sh up c1|c2|c3   stop everything -> start detector processes -> wait for /health ready -> start NGINX :8080
#        c1 : 1 process  GPU 0  port 8101            MAX_BATCH=1            (nginx_c1.conf)
#        c2 : 1 process  GPU 0  port 8101            MAX_BATCH=32 wait 5 ms (nginx_c2.conf)
#        c3 : 4 processes GPU 0 ports 8101-8104 + 4 processes GPU 1 ports 8201-8204 · micro-batching (nginx.conf)
#   cluster.sh stop-gpu1     kill -9 every process of GPU 1 (ports 82xx) - failover test; NGINX keeps running
#   cluster.sh status        processes, /health of every port, NGINX
#   cluster.sh down          stop NGINX and every detector process
#
# Environment (or put the same lines in $HW_ENV, default /root/hw/.env - never committed):
#   AI_API_KEY        required. Written to /etc/nginx/hw_api_key.conf (mode 600) and passed to the detectors.
#   MODEL_PATH        default /root/hw/results/train/weights/best.pt (use baseline.pt for the Baseline run)
#   TRAIN_CONFIG      default /root/hw/results/train/train-config.json (gives imgsz + conf_threshold)
#   MAX_BATCH MAX_WAIT_MS   micro-batching for c2/c3 (default 32 / 5) · c1 always uses MAX_BATCH=1
#   PER_GPU           processes per GPU in c3 (default 4, allowed 1-4)
#   GPU_MEM_FRACTION  per process in c3 (default 0.22) · c1/c2 default 0 (no limit)
#   SERVING_DIR       logs (default /root/hw/results/serving): server_<port>.log · cluster.log
#   SKIP_NGINX=1      start only the detectors (local smoke test without nginx)
#   READY_TIMEOUT     seconds to wait for warm-up (default 600)
# Extra variables (IMGSZ CONF_THRESHOLD DEVICE HALF WARMUP_BATCHES MAX_UPLOAD_MB) pass through to server.py.
set -u
CODE=$(cd "$(dirname "$0")" && pwd)
HW_ENV=${HW_ENV:-/root/hw/.env}
if [ -f "$HW_ENV" ]; then set -a; . "$HW_ENV"; set +a; fi

SERVING_DIR=${SERVING_DIR:-/root/hw/results/serving}
RUN_DIR=${RUN_DIR:-/root/hw/run/serve}
MODEL_PATH=${MODEL_PATH:-/root/hw/results/train/weights/best.pt}
TRAIN_CONFIG=${TRAIN_CONFIG:-/root/hw/results/train/train-config.json}
KEY_CONF=${KEY_CONF:-/etc/nginx/hw_api_key.conf}
NGINX_PID=/run/nginx-hw.pid
READY_TIMEOUT=${READY_TIMEOUT:-600}
PYTHON=${PYTHON:-python3}
mkdir -p "$SERVING_DIR" "$RUN_DIR"

ts()  { date -u +%Y-%m-%dT%H:%M:%S.%3NZ; }
say() { echo "[cluster $(ts)] $*" | tee -a "$SERVING_DIR/cluster.log"; }
die() { say "ERROR: $*" >&2; exit 1; }
health_code() { curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:$1/health" 2>/dev/null; }

# ---------------------------------------------------------------- detectors
pid_alive() { [ -n "$1" ] && kill -0 "$1" 2>/dev/null; }
port_pid()  { [ -s "$RUN_DIR/server_$1.pid" ] && cat "$RUN_DIR/server_$1.pid"; }
all_ports() { ls "$RUN_DIR"/server_*.pid 2>/dev/null | sed 's/.*server_\([0-9]*\)\.pid/\1/'; }

kill_port() {   # kill_port <port> <signal>
  local p; p=$(port_pid "$1")
  if pid_alive "$p"; then kill "-$2" -- "-$p" 2>/dev/null || kill "-$2" "$p" 2>/dev/null; fi
}

stop_servers() {   # stop_servers <ports...> (TERM, then KILL after 10 s)
  local port p n
  for port in "$@"; do kill_port "$port" TERM; done
  for _ in $(seq 1 20); do
    n=0; for port in "$@"; do pid_alive "$(port_pid "$port")" && n=$((n + 1)); done
    [ "$n" = 0 ] && break; sleep 0.5
  done
  for port in "$@"; do kill_port "$port" KILL; rm -f "$RUN_DIR/server_$port.pid"; done
}

start_server() {   # start_server <gpu> <port> <max_batch> <mem_fraction>
  local gpu=$1 port=$2 mb=$3 frac=$4
  local pidf="$RUN_DIR/server_$port.pid"
  rm -f "$pidf"
  # the pid is written from INSIDE the new session, then python exec's that same pid:
  # pid == session id == process group, so `kill -- -pid` (stop / stop-gpu1) really kills the detector
  # exec: no bash stays behind holding the caller's stdout (else `ssh host cluster.sh up` never returns)
  ( cd "$CODE" || exit 1
    export CUDA_VISIBLE_DEVICES=$gpu GPU_GROUP=$gpu PORT=$port HOST=127.0.0.1 SERVER_ID="gpu$gpu-$port" \
      MAX_BATCH=$mb MAX_WAIT_MS="${MAX_WAIT_MS:-5}" MODEL_PATH="$MODEL_PATH" TRAIN_CONFIG="$TRAIN_CONFIG" \
      API_KEY="$AI_API_KEY" GPU_MEM_FRACTION="$frac" PYTHONUNBUFFERED=1 PIDF="$pidf" PY="$PYTHON" SRV="$CODE/server.py"
    exec nohup setsid sh -c 'echo $$ > "$PIDF"; exec "$PY" "$SRV"'
  ) >> "$SERVING_DIR/server_$port.log" 2>&1 < /dev/null &
  for _ in $(seq 1 50); do [ -s "$pidf" ] && break; sleep 0.1; done
  say "start gpu$gpu port $port MAX_BATCH=$mb pid $(port_pid "$port") log server_$port.log"
}

wait_ready() {   # wait_ready <ports...>
  local deadline=$(( $(date +%s) + READY_TIMEOUT )) port pending
  while :; do
    pending=""
    for port in "$@"; do
      pid_alive "$(port_pid "$port")" || { tail -20 "$SERVING_DIR/server_$port.log" >&2; die "port $port died during start"; }
      [ "$(health_code "$port")" = 200 ] || pending="$pending $port"
    done
    [ -z "$pending" ] && { say "ready: $*"; return 0; }
    [ "$(date +%s)" -ge "$deadline" ] && die "not ready after ${READY_TIMEOUT}s:$pending"
    sleep 2
  done
}

# ---------------------------------------------------------------- nginx
nginx_running() { [ -s "$NGINX_PID" ] && pid_alive "$(cat "$NGINX_PID")"; }

write_key_conf() {   # the only place the real key is written; never inside the repository
  mkdir -p "$(dirname "$KEY_CONF")"
  ( umask 077; printf 'if ($http_authorization != "Bearer %s") { return 401; }\n' "$AI_API_KEY" > "$KEY_CONF.tmp" )
  mv -f "$KEY_CONF.tmp" "$KEY_CONF"; chmod 600 "$KEY_CONF"
}

stop_nginx() {
  if nginx_running; then
    nginx -c "$1" -s quit 2>/dev/null || kill -QUIT "$(cat "$NGINX_PID")"
    for _ in $(seq 1 20); do nginx_running || break; sleep 0.5; done
    nginx_running && kill -9 "$(cat "$NGINX_PID")" 2>/dev/null
    say "nginx stopped"
  fi
}

start_nginx() {   # start_nginx <conf>  (access/error log are appended, never truncated)
  command -v nginx >/dev/null || { say "installing nginx"; apt-get update -qq && apt-get install -y -qq nginx >/dev/null; } \
    || die "nginx is not installed"
  write_key_conf
  nginx -t -c "$1" >> "$SERVING_DIR/cluster.log" 2>&1 || { nginx -t -c "$1"; die "nginx -t failed for $1"; }
  stop_nginx "$1"
  # no inherited stdio: the nginx daemon would keep the caller's pipe open (failover.py / ssh would wait forever)
  nginx -c "$1" >> "$SERVING_DIR/cluster.log" 2>&1 < /dev/null || die "nginx did not start (see cluster.log)"
  for _ in $(seq 1 20); do
    [ "$(curl -s -o /dev/null -m 2 -w '%{http_code}' http://127.0.0.1:8080/nginx_health)" = 200 ] && break; sleep 0.5
  done
  say "nginx :8080 up with $(basename "$1")"
}

# ---------------------------------------------------------------- commands
cmd_up() {
  local layout=${1:-} conf mb gpu k port ports=() frac per
  [ -n "${AI_API_KEY:-}" ] || die "AI_API_KEY is not set (env or $HW_ENV)"
  [ -f "$MODEL_PATH" ] || [ -n "${ALLOW_HUB_MODEL:-}" ] || die "MODEL_PATH $MODEL_PATH not found"
  case "$layout" in
    c1) conf=$CODE/nginx_c1.conf; mb=1;                  per=1; gpus="0"; frac=${GPU_MEM_FRACTION:-0};;
    c2) conf=$CODE/nginx_c2.conf; mb=${MAX_BATCH:-32};   per=1; gpus="0"; frac=${GPU_MEM_FRACTION:-0};;
    c3) conf=$CODE/nginx.conf;    mb=${MAX_BATCH:-32};   per=${PER_GPU:-4}; gpus="0 1"; frac=${GPU_MEM_FRACTION:-0.22};;
    *)  die "usage: cluster.sh up c1|c2|c3";;
  esac
  [ "$per" -ge 1 ] && [ "$per" -le 4 ] || die "PER_GPU must be 1-4"
  say "up $layout model=$MODEL_PATH train_config=$TRAIN_CONFIG max_batch=$mb max_wait_ms=${MAX_WAIT_MS:-5} per_gpu=$per"
  # $(all_ports) is unquoted on purpose: one word per port
  # shellcheck disable=SC2046
  stop_servers $(all_ports)
  for gpu in $gpus; do
    for k in $(seq 1 "$per"); do
      port=$(( 8101 + 100 * gpu + k - 1 ))
      ports+=("$port")
      start_server "$gpu" "$port" "$mb" "$frac"
    done
  done
  wait_ready "${ports[@]}"
  if [ -z "${SKIP_NGINX:-}" ]; then start_nginx "$conf"; fi
  echo "$layout" > "$RUN_DIR/layout"
  say "READY $layout ports ${ports[*]}"
}

cmd_stop_gpu1() {
  local ports=() port
  for port in 8201 8202 8203 8204; do pid_alive "$(port_pid "$port")" && ports+=("$port"); done
  [ ${#ports[@]} -gt 0 ] || die "no GPU 1 process is running"
  for port in "${ports[@]}"; do kill_port "$port" KILL; done
  say "STOP-GPU1 kill -9 ports ${ports[*]} at $(ts)"
  for port in "${ports[@]}"; do rm -f "$RUN_DIR/server_$port.pid"; done
}

cmd_status() {
  local port p
  echo "layout: $(cat "$RUN_DIR/layout" 2>/dev/null || echo -)"
  for port in $(all_ports); do
    p=$(port_pid "$port")
    printf '  port %s pid %-8s alive=%s health=%s\n' "$port" "$p" "$(pid_alive "$p" && echo yes || echo no)" "$(health_code "$port")"
  done
  if nginx_running; then echo "  nginx :8080 pid $(cat "$NGINX_PID")"; else echo "  nginx: not running"; fi
}

cmd_down() {
  stop_nginx "$CODE/nginx.conf"
  # shellcheck disable=SC2046
  stop_servers $(all_ports)
  rm -f "$RUN_DIR/layout"
  say "down"
}

case "${1:-}" in
  up)        cmd_up "${2:-}";;
  stop-gpu1) cmd_stop_gpu1;;
  status)    cmd_status;;
  down)      cmd_down;;
  *)         echo "usage: cluster.sh up c1|c2|c3 | stop-gpu1 | status | down" >&2; exit 2;;
esac
