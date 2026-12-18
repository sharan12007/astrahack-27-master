/* ==================================================================
   Round 1: times, switches and problem statements.

   Controlled from the ADMIN page of astranova2k27.com (same database):
     times            event_rounds (hackathon, round 1): 3 Jan 2027, 9 AM–9 PM IST
     submit_mode      hackathon_state: auto (follow the times) | open | locked
     statements_mode  hackathon_state: auto (shown when submissions open) | released | hidden
   HACKATHON_OPEN_AT / _CLOSE_AT / _REVEAL_AT in Railway still override the times.

   Statements come from the sheet's "Problem Statements" tab. Until it has
   rows, the SAMPLE statements below are shown. Only the server decides
   when they are shown.
   ================================================================== */
const config = require('./config');
const db = require('./db');
const sheet = require('./sheet');

const SAMPLES = [1, 2, 3, 4].map(n => ({
  id: 'SAMPLE-' + n,
  title: 'Sample problem statement ' + n,
  theme: ['Open Innovation', 'Smart Campus', 'Health and Wellbeing', 'Sustainability'][n - 1],
  description: 'This is a sample. The real problem statement will be shown here when the round starts.',
  sponsor: '',
  sample: true
}));

const SUBMIT_MODES = ['auto', 'open', 'locked'];
const STATEMENT_MODES = ['auto', 'released', 'hidden'];

let saved = { at: 0, value: null };

// Times and switches, read from the database at most every 10 seconds.
async function settings() {
  if (saved.value && Date.now() - saved.at < 10000) return saved.value;
  let open = null, close = null;
  try {
    const { rows } = await db.query(
      `select starts_at, ends_at from event_rounds where event_id = 'hackathon' and round_no = 1`);
    if (rows[0]) { open = rows[0].starts_at; close = rows[0].ends_at; }
  } catch (e) { /* no event_rounds table: defaults */ }
  const state = {};
  try {
    const { rows } = await db.query(`select key, value from hackathon_state where key in ('submit_mode', 'statements_mode')`);
    rows.forEach(r => { state[r.key] = r.value; });
  } catch (e) { /* first start: defaults */ }
  const value = {
    open: config.openAtEnv() || (open ? new Date(open) : config.defaultOpen()),
    close: config.closeAtEnv() || (close ? new Date(close) : config.defaultClose()),
    revealEnv: config.revealAt(),
    submit_mode: SUBMIT_MODES.includes(state.submit_mode) ? state.submit_mode : 'auto',
    statements_mode: STATEMENT_MODES.includes(state.statements_mode) ? state.statements_mode : 'auto'
  };
  saved = { at: Date.now(), value };
  return value;
}

const forget = () => { saved = { at: 0, value: null }; };

// By the clock alone: 'before' | 'open' | 'closed'
function timerStatus(s, now = Date.now()) {
  if (now < s.open.getTime()) return 'before';
  if (now < s.close.getTime()) return 'open';
  return 'closed';
}

// Everything the page and the API need right now.
async function current(now = Date.now()) {
  const s = await settings();
  const timer = timerStatus(s, now);
  const status = s.submit_mode === 'open' ? 'open' : s.submit_mode === 'locked' ? 'closed' : timer;
  let shown;
  if (s.statements_mode === 'released') shown = true;
  else if (s.statements_mode === 'hidden') shown = false;
  else shown = !!(s.revealEnv && now >= s.revealEnv.getTime()) || status === 'open' || timer === 'closed';
  return {
    open: s.open, close: s.close,
    submit_mode: s.submit_mode, statements_mode: s.statements_mode,
    timer, status, statements_shown: shown
  };
}

const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

let cache = { at: 0, list: null };

// The live list (sheet → saved copy → samples). Cached for 60 seconds.
async function statements() {
  if (cache.list && Date.now() - cache.at < 60000) return cache.list;
  let list = null;
  if (sheet.configured()) {
    try {
      const rows = await sheet.statements();
      const seen = new Set();
      list = rows
        .map(r => ({
          id: clean(r.id, 20).toUpperCase(),
          title: clean(r.title, 140),
          theme: clean(r.theme, 60),
          description: String(r.description == null ? '' : r.description).trim().slice(0, 2000),
          sponsor: clean(r.sponsor, 80)
        }))
        .filter(r => r.id && r.title && !seen.has(r.id) && seen.add(r.id));
      await db.setState('statements_copy', JSON.stringify(list)).catch(() => {});
    } catch (err) {
      console.error('[round] could not read statements from the sheet:', err.message);
      const copy = await db.getState('statements_copy').catch(() => null);
      try { list = copy ? JSON.parse(copy) : null; } catch (e) { list = null; }
    }
  }
  if (!list || !list.length) list = SAMPLES;
  cache = { at: Date.now(), list };
  return list;
}

module.exports = { settings, current, timerStatus, statements, forget, SAMPLES };
