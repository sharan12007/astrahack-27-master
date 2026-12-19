/* Start: `npm start`. Railway sets PORT. */
const app = require('./app');
const config = require('./config');
const db = require('./db');
const round = require('./round');
const sheet = require('./sheet');
const jobs = require('./jobs');

const missing = ['DATABASE_URL', 'SHEET_WEBHOOK_URL', 'SHEET_SECRET'].filter(n => !process.env[n] || !String(process.env[n]).trim());
if (missing.length) console.warn(`[startup] missing environment variables: ${missing.join(', ')}`);

if (config.databaseUrl()) {
  db.ensureSchema()
    .then(() => round.current())
    .then(c => console.log(`[startup] round 1: ${c.open.toISOString()} to ${c.close.toISOString()}, switch ${c.submit_mode}, statements ${c.statements_mode}`))
    .catch(() => { /* logged; retried on the next request */ });
}
if (sheet.configured()) {
  sheet.ping().then(() => console.log('[startup] Google Sheet: connected'),
    err => console.error('[startup] Google Sheet:', err.message));
}
if (require('./auth').stressOn()) console.warn('[startup] STRESS TEST LOGIN IS ON (STRESS_TEST_SECRET is set). Test environment only, never the live site.');
jobs.start();

app.listen(config.port(), () => console.log(`[startup] hackathon site on http://localhost:${config.port()}`));
