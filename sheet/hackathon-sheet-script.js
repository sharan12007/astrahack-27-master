/**
 * AstraNova 2K27 Hackathon  →  Google Sheet
 * ---------------------------------------------------------------
 * The hackathon website sends every team's submission here, and
 * reads the problem statements from the "Problem Statements" tab.
 *
 * SET UP (once):
 *  1. Open your Google Sheet → Extensions → Apps Script.
 *  2. Delete what is there, paste ALL of this file, click Save.
 *  3. Left side: Project Settings (gear) → Script Properties →
 *     Add property:  SECRET  =  your own long password.
 *     (Never write the password in this code, and never send it in chat.)
 *  4. Top bar: choose the function "setup" → Run → allow access.
 *     This makes the two tabs: "Submissions" and "Problem Statements".
 *  5. Deploy → New deployment → gear → Web app
 *       Execute as: Me      Who has access: Anyone
 *     → Deploy → copy the Web app URL (it ends with /exec).
 *  6. In Railway (hackathon service → Variables):
 *       SHEET_WEBHOOK_URL = that URL
 *       SHEET_SECRET      = the same password as step 3
 *
 * If you change this code later: Deploy → Manage deployments →
 * edit (pencil) → Version: New version → Deploy. The URL stays the same.
 */

var SUBMISSIONS = 'Submissions';
var STATEMENTS = 'Problem Statements';

var HEADERS = [
  'Team ID', 'Team name', 'Status', 'Problem statement', 'Project title',
  'Live link', 'GitHub repo', 'PPT (Drive link)',
  'Captain name', 'Captain email', 'Captain phone', 'College',
  'Member 2 name', 'Member 2 email', 'Member 2 phone',
  'Member 3 name', 'Member 3 email', 'Member 3 phone',
  'Member 4 name', 'Member 4 email', 'Member 4 phone',
  'Submitted by', 'First submitted (IST)', 'Last updated (IST)', 'Times edited', 'Sheet updated (IST)'
];

var STATEMENT_HEADERS = ['ID', 'Title', 'Theme', 'Description', 'Sponsor', 'Show (YES/NO)'];

/** Run once from the editor: makes both tabs with their header rows. */
function setup() {
  ensureSheets_();
}

/** Opening the URL in a browser only says the script is alive. It shows no data. */
function doGet() {
  return out_({ ok: true, service: 'astranova-hackathon-sheet' });
}

/** The hackathon website calls this. Every call must carry the SECRET. */
function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return out_({ ok: false, error: 'bad request' });
  }
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || !body || typeof body.secret !== 'string' || body.secret !== secret) {
    return out_({ ok: false, error: 'unauthorized' });
  }
  ensureSheets_();
  if (body.action === 'ping') return out_({ ok: true });
  if (body.action === 'statements') return out_({ ok: true, statements: readStatements_() });
  if (body.action === 'upsert') return out_(upsertRows_(Array.isArray(body.rows) ? body.rows : []));
  return out_({ ok: false, error: 'unknown action' });
}

/* ---------------- helpers ---------------- */

function ensureSheets_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  makeTab_(book, SUBMISSIONS, HEADERS);
  makeTab_(book, STATEMENTS, STATEMENT_HEADERS);
}

function makeTab_(book, name, headers) {
  var sh = book.getSheetByName(name) || book.insertSheet(name);
  var first = sh.getRange(1, 1, 1, headers.length);
  var now = first.getValues()[0];
  var same = headers.every(function (h, i) { return now[i] === h; });
  if (!same) {
    first.setValues([headers]).setFontWeight('bold').setBackground('#0e5e46').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** One row per team, found by Team ID: update it if it is there, add it if not. */
function upsertRows_(rows) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SUBMISSIONS);
    var last = sh.getLastRow();
    var ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
    var where = {};
    ids.forEach(function (id, i) { if (id) where[id] = i + 2; });
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'dd MMM yyyy, hh:mm:ss a');
    var done = 0;
    rows.forEach(function (r) {
      if (!r || !r['Team ID']) return;
      var values = HEADERS.map(function (h) {
        if (h === 'Sheet updated (IST)') return stamp;
        return safe_(r[h]);
      });
      var id = String(r['Team ID']);
      var at = where[id];
      if (!at) {
        at = sh.getLastRow() + 1;
        where[id] = at;
      }
      sh.getRange(at, 1, 1, HEADERS.length).setValues([values]);
      done++;
    });
    return { ok: true, updated: done };
  } finally {
    lock.releaseLock();
  }
}

/** Statements with an ID and a Title, except rows marked NO in the last column. */
function readStatements_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STATEMENTS);
  var last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, STATEMENT_HEADERS.length).getValues()
    .filter(function (r) { return String(r[0]).trim() && String(r[1]).trim() && String(r[5]).trim().toUpperCase() !== 'NO'; })
    .map(function (r) {
      return {
        id: String(r[0]).trim(),
        title: String(r[1]).trim(),
        theme: String(r[2]).trim(),
        description: String(r[3]).trim(),
        sponsor: String(r[4]).trim()
      };
    });
}

/** Text typed by teams must never run as a sheet formula. */
function safe_(v) {
  if (v === null || v === undefined) return '';
  var s = String(v).slice(0, 2000);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
