/**
 * PostgreSQL pool (DESIGN §1) · ใช้ร่วมกันทุก Route Handler และ Dispatcher ใน process เดียว
 * pool เก็บบน globalThis เพื่อให้ทุก bundle ของ Next.js ใช้ pool เดียวกัน
 */
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

const KEY = Symbol.for('coolercheck.db.pool');
const g = globalThis as unknown as Record<symbol, Pool | undefined>;

export function pool(): Pool {
  let p = g[KEY];
  if (!p) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    p = new Pool({
      connectionString: url,
      max: Number(process.env.DB_POOL_MAX ?? 20),
      application_name: 'coolercheck-web',
    });
    p.on('error', (err) => console.error('[db] idle client error:', err.message));
    g[KEY] = p;
  }
  return p;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const r = await pool().query<T>(text, params);
  return r.rows;
}

/** BEGIN … COMMIT (ROLLBACK เมื่อ fn โยน error) */
export async function withTransaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    try {
      await c.query('ROLLBACK');
    } catch {
      /* connection broken */
    }
    throw e;
  } finally {
    c.release();
  }
}
