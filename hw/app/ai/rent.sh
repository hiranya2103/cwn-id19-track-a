#!/usr/bin/env bash
# rent.sh · every 【L】 command of RUNBOOK.md, runnable from Git Bash on Windows (no rsync / jq needed).
#   export RENT_SSH=root@<HOST> RENT_SSH_PORT=<PORT> RENT_SSH_KEY=~/.ssh/<key> VAST_ID=<ID>   # capture.py reads the RENT_* names too
#   rent.sh json start|end        vast_instance_<start|end>.json without secrets, copied to the machine
#   rent.sh put FILE...           copy files to ~/ of the machine
#   rent.sh push HIDDEN_DIR DEST  app/ai + app/dashboard -> ~/hw/app, hidden set -> DEST (relative to ~)
#   rent.sh tunnel | untunnel     127.0.0.1:8765 of the machine -> 127.0.0.1:8765 here
#   rent.sh pull                  ~/hw/results -> hw/results, then compare every sha256
#   rent.sh run CMD               run one command on the machine
set -euo pipefail
APP="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY="${PYTHON:-python}"; VAST="${VASTAI:-vastai}"
PIDF="$APP/dashboard/runtime/tunnel.pid"
O=(-o ConnectTimeout=15 -o ServerAliveInterval=15 -o StrictHostKeyChecking=accept-new)
[ -n "${RENT_SSH_KEY:-}" ] && O+=(-i "$RENT_SSH_KEY")
r() { ssh "${O[@]}" -p "${RENT_SSH_PORT:?}" "${RENT_SSH:?}" "$@"; }

case "${1:-}" in
  json)
    f="vast_instance_${2:?start or end}.json"
    "$VAST" show instance "${VAST_ID:?}" --raw | "$PY" -c '
import json, sys
d = json.load(sys.stdin.buffer)
for k in ("extra_env", "jupyter_token", "onstart", "ssh_key"):
    d.pop(k, None)
sys.stdout.reconfigure(encoding="utf-8", newline="\n")
json.dump(d, sys.stdout, indent=2, ensure_ascii=False)' > "$f"
    [ -s "$f" ] || { echo "$f is empty" >&2; exit 1; }
    if [ "$2" = end ]; then r 'cat > ~/evidence/evidence/live/vast_instance_end.json' < "$f"
    else r "cat > ~/$f" < "$f"; fi
    echo "$f copied" ;;
  put)
    shift; for f in "$@"; do r "cat > ~/'$(basename "$f")'" < "$f"; echo "$f copied"; done ;;
  push)
    src="${2:?hidden set dir}"; dest="${3:?dest relative to ~}"
    tar -C "$APP" --exclude=runtime --exclude=__pycache__ -cf - ai dashboard | r 'mkdir -p ~/hw/app && tar -C ~/hw/app --no-same-owner -xf -'
    tar -C "$src" -cf - . | r "mkdir -p ~/$dest && tar -C ~/$dest --no-same-owner -xf -"
    echo "pushed · hidden files here $(find "$src" -type f | wc -l) · there $(r "find ~/$dest -type f | wc -l")" ;;
  tunnel)
    mkdir -p "$(dirname "$PIDF")"
    ssh "${O[@]}" -o ExitOnForwardFailure=yes -N -p "${RENT_SSH_PORT:?}" -L 8765:127.0.0.1:8765 "${RENT_SSH:?}" >/dev/null 2>&1 &
    echo $! > "$PIDF"; sleep 5
    kill -0 "$(cat "$PIDF")" 2>/dev/null || { echo "tunnel failed" >&2; exit 1; }
    echo "tunnel up (pid $(cat "$PIDF"))" ;;
  untunnel) kill "$(cat "$PIDF")" && echo "tunnel closed" ;;
  pull)
    out="$(cd "$APP/.." && pwd)/results"; mkdir -p "$out"
    r 'tar -C ~/hw/results -czf - .' | tar -C "$out" -xzf -
    r 'cd ~/hw/results && find . -type f -exec sha256sum {} +' | tr -d '*' > "$APP/dashboard/runtime/pull.sha256"
    [ -s "$APP/dashboard/runtime/pull.sha256" ] || { echo "no checksums" >&2; exit 1; }
    (cd "$out" && sha256sum -c --quiet "$APP/dashboard/runtime/pull.sha256") && echo "pull OK · $(wc -l < "$APP/dashboard/runtime/pull.sha256") files, every sha256 matches" ;;
  run) shift; r "$@" ;;
  *) sed -n 2,10p "$0"; exit 2 ;;
esac
