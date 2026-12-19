/* ==================================================================
   The SAME Railway Postgres as the main astranova2k27.com backend.
   Read only from the main tables (teams, team_people, orders,
   participants, staff). This site adds its own two tables:
     hackathon_submissions  one row per team (last saved version)
     hackathon_state        small key/value notes (sheet sync, cache)
   ================================================================== */
const { Pool } = require('pg');
const config = require('./config');
const { HttpError } = require('./errors');

let pool = null;
let ready = null;

function getPool() {
  if (!config.databaseUrl()) {
    console.error('[db] missing environment variable: DATABASE_URL');
    throw new HttpError(500, 'database not configured');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: config.databaseUrl(),
      max: Math.min(50, Math.max(2, Number(process.env.DB_POOL_MAX) || 20)),
      connectionTimeoutMillis: 10000,
      ssl: config.databaseSsl() ? { rejectUnauthorized: false } : undefined
    });
    pool.on('error', err => console.error('[db] idle connection error:', err.message));
  }
  return pool;
}

const SCHEMA = `
create table if not exists hackathon_submissions (
  team_id             text primary key references teams (id) on delete cascade,
  statement_id        text not null,
  statement_title     text not null,
  project_title       text not null,
  live_url            text not null,
  repo_url            text not null,
  ppt_url             text not null,
  submitted_by        text not null,
  first_submitted_at  timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  edits               integer not null default 0,
  sheet_synced_at     timestamptz
);
create table if not exists hackathon_state (
  key         text primary key,
  value       text not null,
  updated_at  timestamptz not null default now()
);`;

function ensureSchema() {
  if (!ready) {
    ready = (async () => {
      const p = getPool();
      const main = await p.query(`select to_regclass('public.teams') as t, to_regclass('public.orders') as o`);
      if (!main.rows[0].t || !main.rows[0].o) {
        throw new Error('the main AstraNova tables (teams, orders) are not in this database: check DATABASE_URL');
      }
      await p.query(SCHEMA);
      console.log('[db] hackathon tables ready');
    })().catch(err => {
      ready = null; // try again on the next request
      console.error('[db] not ready:', err.message);
      throw err instanceof HttpError ? err : new HttpError(503, 'database unavailable, please try again');
    });
  }
  return ready;
}

async function query(text, params) {
  await ensureSchema();
  return getPool().query(text, params);
}

async function tx(fn) {
  await ensureSchema();
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (err) {
    try { await c.query('ROLLBACK'); } catch (e) { /* connection gone */ }
    throw err;
  } finally {
    c.release();
  }
}

async function getState(key) {
  const { rows } = await query('select value from hackathon_state where key = $1', [key]);
  return rows[0] ? rows[0].value : null;
}

async function setState(key, value) {
  await query(
    `insert into hackathon_state (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, String(value)]);
}

module.exports = { ensureSchema, query, tx, getState, setState, getPool };
