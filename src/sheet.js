/* ==================================================================
   Google Sheet (through the Apps Script web app in sheet/).
   Every call carries SHEET_SECRET; the script refuses calls without it.
     upsert      one row per team, found by Team ID
     statements  rows of the "Problem Statements" tab
   ================================================================== */
const config = require('./config');
const { fetchWithTimeout } = require('./auth');

const configured = () => !!(config.sheetUrl() && config.sheetSecret());

async function call(action, extra, ms = 20000) {
  if (!configured()) throw new Error('sheet not configured (SHEET_WEBHOOK_URL, SHEET_SECRET)');
  const res = await fetchWithTimeout(config.sheetUrl(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // Apps Script reads the body as text
    body: JSON.stringify({ secret: config.sheetSecret(), action, ...extra }),
    redirect: 'follow'
  }, ms);
  const text = await res.text();
  let out;
  try {
    out = JSON.parse(text);
  } catch (e) {
    throw new Error(`sheet answered ${res.status} with no JSON (is the web app deployed for "Anyone"?)`);
  }
  if (!out.ok) throw new Error(`sheet refused: ${out.error || 'unknown error'}`);
  return out;
}

const upsert = rows => call('upsert', { rows });
const statements = () => call('statements', {}, 10000).then(o => (Array.isArray(o.statements) ? o.statements : []));
const ping = () => call('ping', {}, 10000);

module.exports = { configured, upsert, statements, ping };
