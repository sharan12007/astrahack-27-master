/* ==================================================================
   Background work, every minute:
   - copy any saved rows the sheet has not got yet (retries)
   - once, after the close time: the FINAL sheet update with every
     Hackathon Pass team (submitted → FROZEN (FINAL), others → NOT SUBMITTED)
   ================================================================== */
const db = require('./db');
const round = require('./round');
const sheet = require('./sheet');
const subs = require('./submissions');

const LOCK_ID = 27270103; // stops two copies of the site doing the final update together

let running = false;

async function tick() {
  if (running || !sheet.configured()) return;
  running = true;
  try {
    await subs.syncPending();
    // The FINAL update belongs to the real close time only (switch on "auto"),
    // so tests with UNLOCK / LOCK before the event never use it up.
    const close = round.times().close;
    const done = async () => {
      const at = await db.getState('final_sync_at');
      return !!at && new Date(at) >= close;
    };
    if ((await round.mode()) === 'auto' && round.timerStatus() === 'closed' && !(await done())) {
      const c = await db.getPool().connect();
      try {
        const got = (await c.query('select pg_try_advisory_lock($1) as ok', [LOCK_ID])).rows[0].ok;
        if (got) {
          try {
            if (!(await done())) {
              const n = await subs.syncAll();
              await db.setState('final_sync_at', new Date().toISOString());
              console.log(`[jobs] final sheet update done: ${n} teams`);
            }
          } finally {
            await c.query('select pg_advisory_unlock($1)', [LOCK_ID]);
          }
        }
      } finally {
        c.release();
      }
    }
    await db.setState('last_sheet_error', '').catch(() => {});
  } catch (err) {
    console.error('[jobs] sheet update failed, will retry:', err.message);
    await db.setState('last_sheet_error', `${new Date().toISOString()} ${err.message}`.slice(0, 300)).catch(() => {});
  } finally {
    running = false;
  }
}

function start() {
  setTimeout(tick, 5000);
  setInterval(tick, 60000).unref();
}

module.exports = { start, tick };
