/* ==================================================================
   Who is calling? The browser signs in with Google through the same
   Supabase project as astranova2k27.com and sends its access token as
   "Authorization: Bearer <token>". We ask Supabase who that is.
   ================================================================== */
const config = require('./config');
const { HttpError } = require('./errors');

const crypto = require('crypto');

/* STRESS TEST LOGIN (test environment ONLY): on only when STRESS_TEST_SECRET is set.
   Bearer stress-<n> + X-Stress-Key → t<n>@astra.test (same users as the main backend). */
const stressSecret = () => String(process.env.STRESS_TEST_SECRET || '').trim();
const stressOn = () => stressSecret().length >= 16;
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
function stressUser(req) {
  if (!stressOn()) return null;
  const m = /^Bearer\s+stress-(admin|\d{1,6})$/.exec(req.get('authorization') || '');
  if (!m) return null;
  if (!crypto.timingSafeEqual(sha(req.get('x-stress-key') || ''), sha(stressSecret()))) throw new HttpError(401, 'wrong stress test key');
  const h = crypto.createHash('md5').update('astra-stress-' + m[1]).digest('hex');
  const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  return { id, email: m[1] === 'admin' ? 'stress-admin@astra.test' : `t${m[1]}@astra.test` };
}

// Sign-ins checked with Supabase are remembered for 60 seconds.
const seen = new Map();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchWithTimeout(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

// → { id, email }   or throws 401
async function requireUser(req) {
  const test = stressUser(req);
  if (test) return test;
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(req.get('authorization') || '');
  if (!m) throw new HttpError(401, 'please sign in first');
  const key = sha(m[1]).toString('base64');
  const hit = seen.get(key);
  if (hit && hit.until > Date.now()) return hit.user;
  let res;
  try {
    res = await fetchWithTimeout(config.supabaseUrl() + '/auth/v1/user', {
      headers: { apikey: config.supabaseKey(), Authorization: `Bearer ${m[1]}`, Accept: 'application/json' }
    });
  } catch (err) {
    console.error('[auth] supabase unreachable:', err.name === 'AbortError' ? 'timeout' : err.message);
    throw new HttpError(503, 'sign-in service unavailable, please try again');
  }
  if (res.status === 401 || res.status === 403) throw new HttpError(401, 'your sign-in has expired, please sign in again');
  if (!res.ok) {
    console.error('[auth] supabase /user answered', res.status);
    throw new HttpError(503, 'sign-in service unavailable, please try again');
  }
  const u = await res.json().catch(() => null);
  if (!u || !UUID_RE.test(String(u.id || '')) || !u.email) throw new HttpError(401, 'please sign in first');
  const user = { id: String(u.id).toLowerCase(), email: String(u.email).trim().toLowerCase() };
  if (seen.size >= 50000) seen.clear();
  seen.set(key, { user, until: Date.now() + 60000 });
  return user;
}

module.exports = { requireUser, fetchWithTimeout, stressOn };
