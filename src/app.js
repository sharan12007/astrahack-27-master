/* ==================================================================
   The web app: the page (public/) and its API, on one address.
   GET  /api/health
   GET  /api/config            public sign-in settings for the page
   GET  /api/round             times, status, problem statements (after reveal)
   GET  /api/me                signed in: my Hackathon Pass teams + submissions
   PUT  /api/submission        signed in: save (only while the round is open)
   GET  /api/admin/summary     admin
   POST /api/admin/sync        admin: write every team to the sheet now
   ================================================================== */
const path = require('path');
const express = require('express');
const config = require('./config');
const auth = require('./auth');
const round = require('./round');
const subs = require('./submissions');
const db = require('./db');
const { HttpError } = require('./errors');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Railway sits behind a proxy

const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

// One address only (sign-in belongs to one address). Set SITE_URL to use it.
app.use((req, res, next) => {
  const site = config.siteUrl();
  if (!site || req.path === '/api/health') return next();
  let want;
  try { want = new URL(site).host; } catch (e) { return next(); }
  if (req.headers.host && req.headers.host !== want && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host)) {
    return res.redirect(301, site + req.originalUrl);
  }
  next();
});

app.use((req, res, next) => {
  const supa = config.supabaseUrl();
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      `connect-src 'self' ${supa}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data:",
      "script-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join('; ')
  });
  if (req.secure || req.get('x-forwarded-proto') === 'https') {
    res.set('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});

app.use('/api', express.json({ limit: '8kb' }));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/config', (req, res) => {
  res.json({ supabaseUrl: config.supabaseUrl(), supabaseKey: config.supabaseKey(), mainSite: config.mainSite() });
});

app.get('/api/round', wrap(async (req, res) => {
  const { open, close, reveal } = round.times();
  const now = Date.now();
  const cur = await round.current(now);
  // Statements: from the reveal time, or while an organiser has unlocked submissions.
  const shown = round.revealed(now) || cur.mode === 'open';
  const list = shown ? await round.statements() : [];
  res.json({
    now: new Date(now).toISOString(),
    open_at: open.toISOString(),
    close_at: close.toISOString(),
    reveal_at: reveal.toISOString(),
    status: cur.status,
    mode: cur.mode,
    statements_shown: shown,
    statements: list.map(s => ({ id: s.id, title: s.title, theme: s.theme, description: s.description, sponsor: s.sponsor, sample: !!s.sample }))
  });
}));

app.get('/api/me', wrap(async (req, res) => {
  const user = await auth.requireUser(req);
  res.json({ email: user.email, is_admin: await auth.isAdmin(user), teams: await subs.myView(user) });
}));

// A few saves a minute per account is plenty.
const recent = new Map();
function limit(key, max = 12, perMs = 60000) {
  const now = Date.now();
  const list = (recent.get(key) || []).filter(t => now - t < perMs);
  if (list.length >= max) throw new HttpError(429, 'too many tries, please wait a minute');
  list.push(now);
  recent.set(key, list);
  if (recent.size > 5000) recent.clear();
}

app.put('/api/submission', wrap(async (req, res) => {
  const user = await auth.requireUser(req);
  limit(user.id);
  res.json({ ok: true, submission: await subs.save(user, req.body) });
}));

app.get('/api/admin/summary', wrap(async (req, res) => {
  await auth.requireAdmin(req);
  res.json(await subs.summary());
}));

app.post('/api/admin/sync', wrap(async (req, res) => {
  const user = await auth.requireAdmin(req);
  limit('admin-sync:' + user.id, 4);
  try {
    const n = await subs.syncAll();
    res.json({ ok: true, teams: n });
  } catch (err) {
    console.error('[admin] sheet update failed:', err.message);
    throw new HttpError(502, 'could not update the sheet: ' + err.message);
  }
}));

// Organiser switch: auto (clock) | open (test now) | locked
app.post('/api/admin/mode', wrap(async (req, res) => {
  const user = await auth.requireAdmin(req);
  const mode = String((req.body && req.body.mode) || '');
  if (!round.MODES.includes(mode)) throw new HttpError(400, 'mode: auto, open or locked');
  await db.setState('submit_mode', mode);
  console.log('[admin] submissions switch', { mode, by: user.email });
  res.json({ ok: true, mode });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders(res, file) {
    res.set('Cache-Control', /index\.html$/.test(file) ? 'no-cache' : 'public, max-age=300');
  }
}));

app.use((req, res) => res.status(404).sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// Every API error leaves as { error: "..." } with the right status.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON body' });
  const known = err instanceof HttpError;
  if (!known) console.error('[server] unexpected error:', err && err.message);
  const body = { error: known ? err.message : 'server error' };
  if (known && err.extra && typeof err.extra === 'object') Object.assign(body, err.extra);
  res.status(known ? err.status : 500).json(body);
});

module.exports = app;
