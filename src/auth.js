/* ==================================================================
   Who is calling? The browser signs in with Google through the same
   Supabase project as astranova2k27.com and sends its access token as
   "Authorization: Bearer <token>". We ask Supabase who that is.
   ================================================================== */
const config = require('./config');
const db = require('./db');
const { HttpError } = require('./errors');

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
  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(req.get('authorization') || '');
  if (!m) throw new HttpError(401, 'please sign in first');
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
  return { id: String(u.id).toLowerCase(), email: String(u.email).trim().toLowerCase() };
}

// Admins: ADMIN_EMAILS, or staff role "admin" in the main database.
async function isAdmin(user) {
  if (config.adminEmails().includes(user.email)) return true;
  try {
    const { rows } = await db.query(`select 1 from staff where lower(email) = $1 and role = 'admin'`, [user.email]);
    return rows.length > 0;
  } catch (e) {
    return false; // no staff table: only ADMIN_EMAILS
  }
}

async function requireAdmin(req) {
  const user = await requireUser(req);
  if (!(await isAdmin(user))) throw new HttpError(403, 'admins only');
  return user;
}

module.exports = { requireUser, isAdmin, requireAdmin, fetchWithTimeout };
