/* ==================================================================
   Settings, read from environment variables (Railway → Variables).
   Missing values are reported by NAME only, never by value.
   ================================================================== */
function read(name) {
  const v = process.env[name];
  return v && String(v).trim() ? String(v).trim() : '';
}

const trimSlash = s => s.replace(/\/+$/, '');

// Public values: the same Supabase project as astranova2k27.com (publishable key is safe in browsers).
const DEFAULT_SUPABASE_URL = 'https://nasvvqpfdhkjzovettlv.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_y04IyRa4G5uK9K2YIdtqKg_b0X2knnD';

// Round 1 (online) closes 3 January 2027, 9:00 PM India time.
// OPEN NOW FOR TESTING: the form and statements are open from 18 Dec 2026.
// Before the event, change this back to '2027-01-03T09:00:00+05:30'
// (or set HACKATHON_OPEN_AT in Railway), so it opens at 9:00 AM on 3 Jan.
const DEFAULT_OPEN_AT = '2026-12-18T00:00:00+05:30';
const DEFAULT_CLOSE_AT = '2027-01-03T21:00:00+05:30';

function time(name, fallback) {
  const v = read(name);
  if (!v) return fallback ? new Date(fallback) : null;
  const d = new Date(v);
  if (isNaN(d)) {
    console.warn(`[config] ${name} is not a date (use e.g. 2027-01-03T09:00:00+05:30); using the default`);
    return fallback ? new Date(fallback) : null;
  }
  return d;
}

module.exports = {
  port: () => Number(read('PORT')) || 8080,

  databaseUrl: () => read('DATABASE_URL'),
  databaseSsl: () => /^(1|true|yes)$/i.test(read('DATABASE_SSL')),

  supabaseUrl: () => trimSlash(read('SUPABASE_URL') || DEFAULT_SUPABASE_URL),
  supabaseKey: () => read('SUPABASE_PUBLISHABLE_KEY') || DEFAULT_SUPABASE_KEY,

  sheetUrl: () => read('SHEET_WEBHOOK_URL'),
  sheetSecret: () => read('SHEET_SECRET'),

  mainSite: () => trimSlash(read('MAIN_SITE_URL') || 'https://astranova2k27.com'),
  // This site's own address (for the one-address redirect). Empty = no redirect.
  siteUrl: () => trimSlash(read('SITE_URL')),

  adminEmails: () => read('ADMIN_EMAILS').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),

  // Round times. Leave unset for the real event; set them only to test before 3 Jan.
  openAt: () => time('HACKATHON_OPEN_AT', DEFAULT_OPEN_AT),
  closeAt: () => time('HACKATHON_CLOSE_AT', DEFAULT_CLOSE_AT),
  // When problem statements become visible. Default: when the round opens.
  revealAt: () => time('HACKATHON_REVEAL_AT', null),

  // Which paid passes may enter. Default: only the Hackathon Pass.
  // For testing you can allow more, e.g. HACKATHON_PASS_IDS=hackathon,tech
  passIds: () => (read('HACKATHON_PASS_IDS') || read('HACKATHON_PASS_ID') || 'hackathon')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
};
