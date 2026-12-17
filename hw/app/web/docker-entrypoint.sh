#!/bin/sh
# รอ db → migration + seed (idempotent) → เปิด Next.js
set -e
node db/migrate.mjs
exec node server.js
