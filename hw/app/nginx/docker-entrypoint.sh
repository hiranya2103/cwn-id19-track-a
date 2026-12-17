#!/bin/sh
# สร้าง /etc/nginx/hw_api_key.conf จาก AI_API_KEY (ไม่ commit key)
set -e
if [ -z "${AI_API_KEY}" ]; then
  echo "[hw] AI_API_KEY is empty" >&2
  exit 1
fi
printf 'if ($http_authorization != "Bearer %s") { return 401; }\n' "${AI_API_KEY}" > /etc/nginx/hw_api_key.conf
