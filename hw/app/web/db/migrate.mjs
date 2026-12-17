// รอ db พร้อม → รัน db/schema.sql (idempotent) → seed 4 บัญชี (DESIGN §6.2)
// ใช้ตอน container เริ่ม (docker-entrypoint.sh) · deps อยู่ใน db/node_modules
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const here = path.dirname(fileURLToPath(import.meta.url));

const SEED_USERS = [
  { username: 'staff1', role: 'staff', unit: 'U1' },
  { username: 'staff2', role: 'staff', unit: 'U2' },
  { username: 'reviewer1', role: 'reviewer', unit: null },
  { username: 'admin1', role: 'admin', unit: null },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  for (let i = 1; ; i++) {
    const client = new pg.Client({ connectionString: url, application_name: 'coolercheck-migrate' });
    try {
      await client.connect();
      return client;
    } catch (e) {
      await client.end().catch(() => {});
      if (i >= 60) throw e;
      console.log(`[migrate] waiting for db (${i}): ${e.message}`);
      await sleep(2000);
    }
  }
}

async function main() {
  const client = await connect();
  try {
    const sql = await readFile(path.join(here, 'schema.sql'), 'utf8');
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(19001)');
    await client.query(sql);
    const password = process.env.SEED_PASSWORD || 'Hw-test-pass';
    for (const u of SEED_USERS) {
      const hash = await bcrypt.hash(password, 10);
      // ไม่ทับบัญชีที่มีอยู่ (รันซ้ำได้)
      await client.query(
        `INSERT INTO users (username, password_hash, role, unit) VALUES ($1, $2, $3, $4)
         ON CONFLICT (username) DO NOTHING`,
        [u.username, hash, u.role, u.unit],
      );
    }
    await client.query('COMMIT');
    const r = await client.query('SELECT count(*)::int AS n FROM users');
    console.log(`[migrate] schema ok · users = ${r.rows[0].n}`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error('[migrate] failed:', e);
  process.exit(1);
});
