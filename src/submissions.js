/* ==================================================================
   Teams and submissions.
   Who may enter: an accepted member (captain or member) of a team that
   has a PAID Hackathon Pass on astranova2k27.com (orders.pass_id).
   Any member of that team may submit or edit while the round is open;
   the last saved version counts. After the close time nothing changes.
   ================================================================== */
const config = require('./config');
const db = require('./db');
const round = require('./round');
const sheet = require('./sheet');
const { HttpError } = require('./errors');

const TEAM_ID_RE = /^[A-Za-z0-9_-]{4,40}$/;

/* ---------------- reading ---------------- */

// The user's teams that have the Hackathon Pass.
async function myTeamIds(user) {
  const { rows } = await db.query(
    `select t.id
       from team_people tp join teams t on t.id = tp.team_id
      where tp.status = 'accepted' and (tp.email = $1 or tp.user_id = $2::uuid)
        and exists (select 1 from orders o where o.team_id = t.id and o.pass_id = any($3::text[]) and o.status = 'paid')
      order by (tp.role = 'captain') desc, t.created_at`, [user.email, user.id, config.passIds()]);
  return rows.map(r => r.id);
}

// Every team with the Hackathon Pass (for the final sheet update).
async function allTeamIds() {
  const { rows } = await db.query(
    `select t.id from teams t
      where exists (select 1 from orders o where o.team_id = t.id and o.pass_id = any($1::text[]) and o.status = 'paid')
      order by t.created_at`, [config.passIds()]);
  return rows.map(r => r.id);
}

// { id → { id, name, people:[…], submission } }
async function loadTeams(ids) {
  if (!ids.length) return {};
  const teams = (await db.query('select id, name from teams where id = any($1)', [ids])).rows;
  const people = (await db.query(
    `select tp.team_id, tp.email, tp.role,
            coalesce(tp.full_name, p.full_name) as full_name, coalesce(tp.phone, p.phone) as phone,
            coalesce(tp.college, p.college) as college
       from team_people tp left join participants p on p.user_id = tp.user_id
      where tp.team_id = any($1) and tp.status = 'accepted'
      order by tp.team_id, (tp.role = 'captain') desc, tp.invited_at`, [ids])).rows;
  const subs = (await db.query('select * from hackathon_submissions where team_id = any($1)', [ids])).rows;
  const out = {};
  teams.forEach(t => { out[t.id] = { id: t.id, name: t.name, people: [], submission: null }; });
  people.forEach(p => {
    if (out[p.team_id]) {
      out[p.team_id].people.push({
        email: p.email, role: p.role, name: p.full_name || '', phone: p.phone || '', college: p.college || ''
      });
    }
  });
  subs.forEach(s => { if (out[s.team_id]) out[s.team_id].submission = s; });
  return out;
}

const publicSubmission = s => s && ({
  statement_id: s.statement_id,
  statement_title: s.statement_title,
  project_title: s.project_title,
  live_url: s.live_url,
  repo_url: s.repo_url,
  ppt_url: s.ppt_url,
  submitted_by: s.submitted_by,
  first_submitted_at: s.first_submitted_at,
  updated_at: s.updated_at,
  edits: s.edits,
  in_sheet: !!(s.sheet_synced_at && new Date(s.sheet_synced_at) >= new Date(s.updated_at))
});

// Round 1 results, only once the admin has released them (event_rounds.published_at).
async function releasedResults(ids) {
  if (!ids.length) return {};
  try {
    const { rows } = await db.query(
      `select e.team_id, r.result
         from entries e
         join entry_rounds r on r.entry_id = e.id and r.round_no = 1
         join event_rounds er on er.event_id = e.event_id and er.round_no = 1 and er.published_at is not null
        where e.event_id = 'hackathon' and e.team_id = any($1) and r.result is not null`, [ids]);
    const out = {};
    rows.forEach(r => { out[r.team_id] = r.result; });
    return out;
  } catch (e) {
    return {};
  }
}

// What the signed-in player sees: only their own hackathon teams.
async function myView(user) {
  const ids = await myTeamIds(user);
  const teams = await loadTeams(ids);
  const results = await releasedResults(ids);
  return ids.filter(id => teams[id]).map(id => {
    const t = teams[id];
    return {
      id: t.id,
      name: t.name,
      people: t.people.map(p => ({ name: p.name, email: p.email, role: p.role })),
      submission: publicSubmission(t.submission),
      result: results[id] || null
    };
  });
}

/* ---------------- checking what was typed ---------------- */

const text = (v, field, label, min, max) => {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  if (!s) throw new HttpError(400, `${label}: please fill this in`, { field });
  if (s.length < min) throw new HttpError(400, `${label}: at least ${min} characters`, { field });
  if (s.length > max) throw new HttpError(400, `${label}: at most ${max} characters`, { field });
  return s;
};

function link(v, field, label) {
  const s = String(v == null ? '' : v).trim();
  if (!s) throw new HttpError(400, `${label}: please paste the link`, { field });
  if (s.length > 300) throw new HttpError(400, `${label}: the link is too long`, { field });
  let u;
  try { u = new URL(s); } catch (e) { throw new HttpError(400, `${label}: this is not a full link (start with https://)`, { field }); }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) {
    throw new HttpError(400, `${label}: the link must start with https://`, { field });
  }
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || /^(127\.|10\.|192\.168\.|0\.)/.test(host)) {
    throw new HttpError(400, `${label}: use a public link, not a local one`, { field });
  }
  return { url: u, host, s: u.toString() };
}

function checkForm(body, statements) {
  const b = body || {};
  const sid = String(b.statement_id || '').trim().toUpperCase();
  const st = statements.find(x => x.id === sid);
  if (!st) throw new HttpError(400, 'problem statement: please choose one', { field: 'statement_id' });

  const project = text(b.project_title, 'project_title', 'project title', 3, 80);
  const live = link(b.live_url, 'live_url', 'live link').s;

  const repo = link(b.repo_url, 'repo_url', 'GitHub repo');
  if (repo.url.protocol !== 'https:' || !/^(www\.)?github\.com$/.test(repo.host) ||
      !/^\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}(\.git)?\/?$/.test(repo.url.pathname)) {
    throw new HttpError(400, 'GitHub repo: paste the repo link, like https://github.com/your-name/your-project', { field: 'repo_url' });
  }
  const repoUrl = 'https://github.com' + repo.url.pathname.replace(/\.git\/?$|\/$/g, '');

  const ppt = link(b.ppt_url, 'ppt_url', 'PPT link');
  if (ppt.url.protocol !== 'https:' || !/^(drive|docs)\.google\.com$/.test(ppt.host)) {
    throw new HttpError(400, 'PPT link: paste a Google Drive or Google Slides link', { field: 'ppt_url' });
  }

  return { st, project, live, repo: repoUrl, ppt: ppt.s };
}

/* ---------------- saving ---------------- */

async function save(user, body) {
  const teamId = String((body && body.team_id) || '');
  if (!TEAM_ID_RE.test(teamId)) throw new HttpError(400, 'team: invalid');
  const mine = await myTeamIds(user);
  if (!mine.includes(teamId)) throw new HttpError(403, 'this team has no Hackathon Pass, or you are not in it');

  const cur = await round.current();
  const st = cur.status;
  if (st === 'before') throw new HttpError(409, 'submissions open at 9:00 AM on 3 January');
  if (st === 'closed') throw new HttpError(409, 'submissions are closed right now');

  const f = checkForm(body, await round.statements());
  const { open, close } = cur;

  // Checked again inside the database (admin switch, then the clock),
  // so nothing slips in after the close or after LOCK NOW on the admin page.
  const OPEN_NOW = `(case coalesce((select value from hackathon_state where key = 'submit_mode'), 'auto')
                       when 'open' then true when 'locked' then false
                       else now() >= $9::timestamptz and now() < $10::timestamptz end)`;
  const { rows } = await db.query(
    `insert into hackathon_submissions as h
       (team_id, statement_id, statement_title, project_title, live_url, repo_url, ppt_url, submitted_by)
     select $1, $2, $3, $4, $5, $6, $7, $8
      where ${OPEN_NOW}
     on conflict (team_id) do update set
       statement_id = excluded.statement_id, statement_title = excluded.statement_title,
       project_title = excluded.project_title, live_url = excluded.live_url, repo_url = excluded.repo_url,
       ppt_url = excluded.ppt_url, submitted_by = excluded.submitted_by,
       updated_at = now(), edits = h.edits + 1
      where ${OPEN_NOW}
     returning *`,
    [teamId, f.st.id, f.st.title, f.project, f.live, f.repo, f.ppt, user.email, open.toISOString(), close.toISOString()]);
  if (!rows[0]) throw new HttpError(409, 'submissions are closed right now');
  console.log('[submit] saved', { team_id: teamId, edits: rows[0].edits });

  // Copy to the sheet now; if the sheet is slow or down, the background loop retries.
  let inSheet = false;
  try {
    await syncTeams([teamId]);
    inSheet = true;
  } catch (err) {
    console.error('[sheet] will retry:', err.message);
  }
  const sub = publicSubmission(rows[0]);
  sub.in_sheet = inSheet;
  return sub;
}

/* ---------------- Google Sheet ---------------- */

const IST = d => d ? new Date(d).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
}) : '';

function sheetRow(t, closed) {
  const s = t.submission;
  const cap = t.people.find(p => p.role === 'captain') || t.people[0] || {};
  const others = t.people.filter(p => p !== cap);
  const row = {
    'Team ID': t.id,
    'Team name': t.name,
    'Status': s ? (closed ? 'FROZEN (FINAL)' : 'SUBMITTED') : 'NOT SUBMITTED',
    'Problem statement': s ? `${s.statement_id} · ${s.statement_title}` : '',
    'Project title': s ? s.project_title : '',
    'Live link': s ? s.live_url : '',
    'GitHub repo': s ? s.repo_url : '',
    'PPT (Drive link)': s ? s.ppt_url : '',
    'Captain name': cap.name || '',
    'Captain email': cap.email || '',
    'Captain phone': cap.phone || '',
    'College': cap.college || '',
    'Submitted by': s ? s.submitted_by : '',
    'First submitted (IST)': s ? IST(s.first_submitted_at) : '',
    'Last updated (IST)': s ? IST(s.updated_at) : '',
    'Times edited': s ? String(s.edits) : ''
  };
  [2, 3, 4].forEach((n, i) => {
    const p = others[i] || {};
    row[`Member ${n} name`] = p.name || '';
    row[`Member ${n} email`] = p.email || '';
    row[`Member ${n} phone`] = p.phone || '';
  });
  return row;
}

// Writes these teams' rows to the sheet, then marks them as copied.
async function syncTeams(ids) {
  if (!ids.length) return 0;
  if (!sheet.configured()) throw new Error('sheet not configured (SHEET_WEBHOOK_URL, SHEET_SECRET)');
  const startedAt = new Date((await db.query('select now() as n')).rows[0].n);
  const teams = await loadTeams(ids);
  const closed = (await round.current()).status === 'closed';
  const rows = ids.filter(id => teams[id]).map(id => sheetRow(teams[id], closed));
  for (let i = 0; i < rows.length; i += 50) await sheet.upsert(rows.slice(i, i + 50));
  await db.query(
    `update hackathon_submissions set sheet_synced_at = $2
      where team_id = any($1) and updated_at <= $2`, [ids, startedAt]);
  return rows.length;
}

// Rows saved but not yet copied (sheet was down, or the save came during a sync).
async function syncPending() {
  const { rows } = await db.query(
    `select team_id from hackathon_submissions
      where sheet_synced_at is null or sheet_synced_at < updated_at
      order by updated_at limit 100`);
  return syncTeams(rows.map(r => r.team_id));
}

// Every Hackathon Pass team, submitted or not.
async function syncAll() {
  return syncTeams(await allTeamIds());
}

module.exports = { myView, save, syncTeams, syncPending, syncAll, checkForm };
