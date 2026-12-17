#!/usr/bin/env bash
# make_mp4.sh · timelapse frames -> train.mp4 / eval.mp4 (README · ระบบหลักฐาน ขั้นที่ 4 ข้อ 5)
# Run ON THE RENTED MACHINE before `echo teardown > ~/hw/PHASE`:
#     bash app/dashboard/make_mp4.sh                 # both phases, in ~/evidence/evidence/live/timelapse
#     bash app/dashboard/make_mp4.sh train           # one phase
#     TIMELAPSE_DIR=/tmp/t FFMPEG=/path/ffmpeg bash app/dashboard/make_mp4.sh
# Encoding = the README command: 1 fps · scale=1280:-2 · libx264 -crf 28 -preset slow · yuv420p.
# The README fallback is applied by itself when a file is over 10 MB: -crf 32, then width 960.
# Frames are read by glob (train_*.jpg in name order), so one frame missing from the chain does not cut the
# video short the way the %04d pattern would. It writes <phase>.mp4.part first and renames when it is done.
set -euo pipefail

DIR="${TIMELAPSE_DIR:-$HOME/evidence/evidence/live/timelapse}"
FFMPEG="${FFMPEG:-ffmpeg}"
FFPROBE="${FFPROBE:-ffprobe}"
CAP=${MP4_CAP_BYTES:-$((10 * 1024 * 1024))}   # override only for testing the fallback
MAX_SECONDS=180
PHASES=("$@")
[ ${#PHASES[@]} -eq 0 ] && PHASES=(train eval)

command -v "$FFMPEG" >/dev/null 2>&1 || { echo "ffmpeg not found (apt-get install -y ffmpeg, or set FFMPEG=)" >&2; exit 2; }
cd "$DIR"

encode() {  # phase crf width
  local phase="$1" crf="$2" width="$3"
  "$FFMPEG" -hide_banner -loglevel error -y -framerate 1 -pattern_type glob -i "frames/${phase}_*.jpg" \
    -vf "scale=${width}:-2" -c:v libx264 -crf "$crf" -preset slow -pix_fmt yuv420p -movflags +faststart \
    -f mp4 "${phase}.mp4.part"
}

status=0
for phase in "${PHASES[@]}"; do
  n=$(find frames -maxdepth 1 -name "${phase}_*.jpg" 2>/dev/null | wc -l)
  if [ "$n" -eq 0 ]; then
    echo "[$phase] no frames in $DIR/frames - skipped"
    continue
  fi
  [ "$n" -gt "$MAX_SECONDS" ] && echo "[$phase] WARNING: $n frames = $n s at 1 fps, README limit is ${MAX_SECONDS} s"
  done_ok=0
  for setting in "28 1280" "32 1280" "32 960"; do
    set -- $setting
    encode "$phase" "$1" "$2"
    size=$(stat -c %s "${phase}.mp4.part")
    echo "[$phase] $n frames · crf $1 · width $2 · $((size / 1024)) KB"
    if [ "$size" -le "$CAP" ]; then
      mv -f "${phase}.mp4.part" "${phase}.mp4"
      done_ok=1
      break
    fi
  done
  if [ "$done_ok" -ne 1 ]; then
    mv -f "${phase}.mp4.part" "${phase}.mp4"
    echo "[$phase] WARNING: still over 10 MB at crf 32 / width 960" >&2
    status=1
  fi
  if command -v "$FFPROBE" >/dev/null 2>&1; then
    "$FFPROBE" -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate:format=duration \
      -of compact=p=0 "${phase}.mp4" | sed "s/^/[$phase] /"
  fi
  echo "[$phase] -> $DIR/${phase}.mp4"
done
exit "$status"
