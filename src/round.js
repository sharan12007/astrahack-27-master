/* ==================================================================
   Round 1 timing and problem statements.
   Times: HACKATHON_OPEN_AT / _CLOSE_AT (default 3 Jan 2027, 9 AM–9 PM IST).
   Statements: the sheet's "Problem Statements" tab. Until it has rows,
   the SAMPLE statements below are shown. They are hidden until the
   round opens (or HACKATHON_REVEAL_AT), and only the server decides.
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

function times() {
  const open = config.openAt();
  const close = config.closeAt();
  const reveal = config.revealAt() || open;
  return { open, close, reveal };
}

// By the clock alone: 'before' | 'open' | 'closed'
function timerStatus(now = Date.now()) {
  const { open, close } = times();
  if (now < open.getTime()) return 'before';
  if (now < close.getTime()) return 'open';
  return 'closed';
}

/* Organiser switch (admin console), kept in hackathon_state 'submit_mode':
     auto    follow the clock (default, use this for the real event)
     open    submissions open now, statements shown (for testing)
     locked  submissions closed now */
const MODES = ['auto', 'open', 'locked'];
async function mode() {
  const v = await db.getState('submit_mode').catch(() => null);
  return MODES.includes(v) ? v : 'auto';
}

// What counts right now, with the organiser switch: { mode, status }
async function current(now = Date.now()) {
  const m = await mode();
  const status = m === 'open' ? 'open' : m === 'locked' ? 'closed' : timerStatus(now);
  return { mode: m, status };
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
      const saved = await db.getState('statements_copy').catch(() => null);
      try { list = saved ? JSON.parse(saved) : null; } catch (e) { list = null; }
    }
  }
  if (!list || !list.length) list = SAMPLES;
  cache = { at: Date.now(), list };
  return list;
}

const revealed = (now = Date.now()) => now >= times().reveal.getTime();

module.exports = { times, timerStatus, current, mode, MODES, statements, revealed, SAMPLES };
