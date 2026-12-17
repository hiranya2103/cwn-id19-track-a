-- CoolerCheck schema (DESIGN.md §2.2 ER) · idempotent: รันซ้ำได้ทุกครั้งที่ web เริ่ม ไม่ลบข้อมูล

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,                       -- bcrypt
  role          text NOT NULL CHECK (role IN ('staff', 'reviewer', 'admin')),
  unit          text CHECK (unit IN ('U1', 'U2'))     -- null = ไม่ผูกหน่วยงาน
);

CREATE TABLE IF NOT EXISTS batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     integer NOT NULL REFERENCES users(id),
  unit        text NOT NULL,
  urgent      boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Outbox: 1 แถวต่อ 1 ภาพ
CREATE TABLE IF NOT EXISTS items (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id     uuid NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  pos          integer NOT NULL CHECK (pos >= 1),     -- ลำดับในชุด เริ่ม 1
  filename     text NOT NULL,
  image        bytea NOT NULL,
  unit         text NOT NULL,
  urgent       boolean NOT NULL DEFAULT false,
  received_at  timestamptz NOT NULL DEFAULT now(),
  state        text NOT NULL DEFAULT 'QUEUED' CHECK (state IN ('QUEUED', 'PROCESSING', 'DONE')),
  seq          integer,                               -- เลขหยิบครั้งแรก · null = ยังไม่หยิบ
  attempts     integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  next_try_at  timestamptz NOT NULL DEFAULT now(),
  upstream     text,
  request_id   text,
  raw          jsonb,
  answer       jsonb,
  model_status text CHECK (model_status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
  status       text CHECK (status IN ('OK', 'WARN', 'ALERT', 'INVALID', 'ERROR')),
  error        text,
  picked_at    timestamptz,                           -- เวลาที่หยิบล่าสุด (คืนรายการค้าง PROCESSING > 90 วินาที)
  done_at      timestamptz
);
ALTER TABLE items ADD COLUMN IF NOT EXISTS picked_at timestamptz;
ALTER TABLE items ADD COLUMN IF NOT EXISTS done_at timestamptz;

CREATE INDEX IF NOT EXISTS items_queue_idx    ON items (urgent, received_at, pos) WHERE state = 'QUEUED';
CREATE INDEX IF NOT EXISTS items_pending_idx  ON items (state) WHERE state IN ('QUEUED', 'PROCESSING');
CREATE INDEX IF NOT EXISTS items_received_idx ON items (received_at DESC, pos);
CREATE INDEX IF NOT EXISTS items_unit_idx     ON items (unit, received_at);
CREATE INDEX IF NOT EXISTS items_batch_idx    ON items (batch_id);

CREATE TABLE IF NOT EXISTS overrides (
  id          serial PRIMARY KEY,
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reviewer_id integer NOT NULL REFERENCES users(id),
  old_status  text NOT NULL,
  new_status  text NOT NULL,
  reason      text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS overrides_item_idx ON overrides (item_id, at);

-- แถวเดียว (id = 1)
CREATE TABLE IF NOT EXISTS dispatcher_state (
  id            integer PRIMARY KEY CHECK (id = 1),
  paused        boolean NOT NULL DEFAULT false,
  last_seq      integer NOT NULL DEFAULT 0,
  urgent_streak integer NOT NULL DEFAULT 0
);
INSERT INTO dispatcher_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS upstream_stats (
  upstream   text PRIMARY KEY,
  count      integer NOT NULL DEFAULT 0,
  last_ok    boolean,
  last_ok_at timestamptz,
  last_at    timestamptz                              -- เวลาคำตอบล่าสุด (สำเร็จหรือไม่ก็ตาม)
);
ALTER TABLE upstream_stats ADD COLUMN IF NOT EXISTS last_at timestamptz;
