/* ==================================================================
   Background work, every 30 seconds:
   - copy any saved rows the sheet has not got yet (retries)
   - "UPDATE SHEET NOW" on the astranova2k27.com admin page
     (hackathon_state 'sync_requested'): write every Hackathon Pass team
   - once, after the real close time (switch on TIMER): the FINAL update
     with every team (submitted → FROZEN (FINAL), others → NOT SUBMITTED)
   Results go back to the admin page: last_full_sync, last_sheet_error.
   ================================================================== */
const db = require('./db');
const round = require('./round');
const sheet = require('./sheet');
const subs = require('./submissions');

const LOCK_ID = 27270103; // stops two copies of the site doing a full update together

let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    if (!sheet.configured()) {
      await db.setState('last_sheet_error', 'the hackathon service has no SHEET_WEBHOOK_URL / SHEET_SECRET').catch(() => {});
      return;
    }
    await subs.syncPending();

    const cur = await round.current();
    const asked = await db.getState('sync_requested');
    const last = await db.getState('last_full_sync');
    const wantsAsked = !!asked && (!last || new Date(asked) > new Date(last));
    const finalAt = await db.getState('final_sync_at');
    const wantsFinal = cur.submit_mode === 'auto' && cur.timer === 'closed' && !(finalAt && new Date(finalAt) >= cur.close);

    if (wantsAsked || wantsFinal) {
      const c = await db.getPool().connect();
      try {
        const got = (await c.query('select pg_try_advisory_lock($1) as ok', [LOCK_ID])).rows[0].ok;
        if (got) {
          try {
            const n = await subs.syncAll();
            const at = new Date().toISOString();
            await db.setState('last_full_sync', at);
            if (wantsFinal) await db.setState('final_sync_at', at);
            console.log(`[jobs] full sheet update (${wantsFinal ? 'final' : 'asked on the admin page'}): ${n} teams`);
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
    await db.setState('last_sheet_error', `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC: ${err.message}`.slice(0, 300)).catch(() => {});
  } finally {
    running = false;
  }
}

function start() {
  setTimeout(tick, 5000);
  setInterval(tick, 30000).unref();
}

module.exports = { start, tick };
