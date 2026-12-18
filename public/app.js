/* Astranova 2K27 Hackathon Round 1: countdown, problem statements, team submission. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var safeHref = function (u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : '#'; };
  var pad = function (n) { return String(n).padStart(2, '0'); };

  var IST = { timeZone: 'Asia/Kolkata' };
  var fmtTime = function (d) {
    return new Date(d).toLocaleTimeString('en-IN', Object.assign({ hour: 'numeric', minute: '2-digit', hour12: true }, IST)).toUpperCase();
  };
  var fmtDay = function (d) {
    return new Date(d).toLocaleDateString('en-IN', Object.assign({ day: '2-digit', month: 'short' }, IST)).toUpperCase();
  };
  var fmtFull = function (d) { return fmtDay(d) + ' · ' + fmtTime(d) + ' IST'; };

  var S = {
    cfg: null, sb: null, session: null,
    round: null, offset: 0, status: null,
    me: null, meState: 'idle', meError: '',
    teamId: null, saving: false, saveMsg: null, fieldErr: {}, drafts: {}
  };

  /* ---------------- api ---------------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { Accept: 'application/json' };
    if (opts.body) headers['Content-Type'] = 'application/json';
    if (opts.auth && S.session) headers.Authorization = 'Bearer ' + S.session.access_token;
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) {
            var e = new Error(data.error || ('error ' + res.status));
            e.status = res.status; e.field = data.field;
            throw e;
          }
          return data;
        });
      }, function () {
        var e = new Error('network error: check your internet and try again');
        e.status = 0;
        throw e;
      });
  }

  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 3800);
  }

  /* ---------------- stars ---------------- */
  function stars() {
    var sky = document.querySelector('.sky');
    var html = '';
    for (var i = 0; i < 28; i++) {
      html += '<i style="left:' + ((i * 37) % 100) + '%;top:' + ((i * 61 + 7) % 100) + '%;animation-delay:' + ((i * 0.37) % 4).toFixed(2) + 's"></i>';
    }
    sky.innerHTML = html;
  }

  /* ---------------- round + countdown ---------------- */
  function roundKey(r) {
    return [r.status, r.mode, r.statements_shown, r.open_at, r.close_at,
      r.statements.map(function (x) { return x.id + '|' + x.title + '|' + x.description; }).join('~')].join('#');
  }

  // Keep what someone is typing when the page redraws.
  function keepTyped() {
    var f = $('subForm'), t = team();
    if (!f || !t) return;
    var v = function (id) { var el = $('f_' + id); return el ? el.value : ''; };
    S.drafts[t.id] = { statement_id: v('statement_id'), project_title: v('project_title'), live_url: v('live_url'), repo_url: v('repo_url'), ppt_url: v('ppt_url') };
  }

  function loadRound() {
    return api('/api/round').then(function (r) {
      var changed = !S.round || roundKey(r) !== roundKey(S.round);
      S.round = r;
      S.offset = new Date(r.now).getTime() - Date.now();
      S.status = r.status;
      $('tOpen').textContent = fmtDay(r.open_at) + ' · ' + fmtTime(r.open_at) + ' · START';
      $('tClose').textContent = fmtTime(r.close_at) + ' · FREEZE';
      if (changed) {
        keepTyped();
        renderStatements();
        renderSubmit();
      }
      tick();
    });
  }

  function localStatus(now) {
    var r = S.round;
    if (now < new Date(r.open_at).getTime()) return 'before';
    if (now < new Date(r.close_at).getTime()) return 'open';
    return 'closed';
  }

  function tick() {
    var r = S.round;
    if (!r) return;
    var now = Date.now() + S.offset;
    var manual = r.mode && r.mode !== 'auto';
    var st = manual ? r.status : localStatus(now);
    var open = new Date(r.open_at).getTime(), close = new Date(r.close_at).getTime();
    var revealAt = new Date(r.reveal_at).getTime();
    var clock = document.querySelector('.clock');
    if (manual) {
      // An organiser switched submissions by hand (testing): no countdown.
      ['dD', 'dH', 'dM', 'dS'].forEach(function (id) { $(id).textContent = '--'; });
      clock.classList.toggle('closed', st === 'closed');
      $('clkLabel').textContent = st === 'open' ? 'UNLOCKED BY ORGANISER · TEST MODE' : 'SUBMISSIONS LOCKED BY ORGANISER';
      $('clkTag').textContent = st === 'open' ? 'STATUS · MANUAL OPEN' : 'STATUS · MANUAL LOCK';
      $('railFill').style.width = st === 'open' ? '50%' : '100%';
      $('railShip').style.left = st === 'open' ? '50%' : '100%';
      return;
    }
    if (st !== S.status || (!r.statements_shown && now >= revealAt)) {
      // The round moved on: ask the server again (it decides what to show).
      S.status = st;
      loadRound().then(function () { if (S.session) loadMe(); }).catch(function () {});
      return;
    }
    var target = st === 'before' ? open : st === 'open' ? close : now;
    var left = Math.max(0, Math.floor((target - now) / 1000));
    $('dD').textContent = pad(Math.floor(left / 86400));
    $('dH').textContent = pad(Math.floor(left % 86400 / 3600));
    $('dM').textContent = pad(Math.floor(left % 3600 / 60));
    $('dS').textContent = pad(left % 60);
    clock.classList.toggle('closed', st === 'closed');
    $('clkLabel').textContent = st === 'before' ? 'ROUND 1 STARTS IN' : st === 'open' ? 'SUBMISSIONS CLOSE IN' : 'SUBMISSIONS ARE FROZEN';
    $('clkTag').textContent = st === 'before' ? 'STATUS · WAITING FOR LAUNCH' : st === 'open' ? 'STATUS · LIVE' : 'STATUS · FROZEN';
    var p = st === 'before' ? 0 : st === 'closed' ? 1 : (now - open) / (close - open);
    $('railFill').style.width = (p * 100).toFixed(2) + '%';
    $('railShip').style.left = (p * 100).toFixed(2) + '%';
  }

  /* ---------------- statements ---------------- */
  function renderStatements() {
    var r = S.round;
    var grid = $('stGrid');
    if (!r.statements_shown) {
      $('stNote').textContent = 'The problem statements unlock at ' + fmtTime(r.reveal_at) + ' IST on ' +
        fmtDay(r.reveal_at) + '. This page shows them by itself; no need to refresh.';
      var locked = '';
      for (var i = 1; i <= 4; i++) {
        locked += '<div class="card locked" aria-label="Locked statement"><b>?</b><span>LOCKED · UNLOCKS ' + esc(fmtTime(r.reveal_at)) + '</span></div>';
      }
      grid.innerHTML = locked;
      return;
    }
    var sample = r.statements.some(function (s) { return s.sample; });
    $('stNote').textContent = sample
      ? 'These are SAMPLE statements. The real problem statements will appear here.'
      : 'Choose one problem statement for your team. Write its ID in your PPT too.';
    grid.innerHTML = r.statements.map(function (s) {
      return '<article class="card">' +
        '<div class="row"><span class="id">' + esc(s.id) + '</span>' +
        (s.sample ? '<span class="chip sample">SAMPLE</span>' : s.theme ? '<span class="chip">' + esc(s.theme.toUpperCase()) + '</span>' : '') + '</div>' +
        '<h3>' + esc(s.title) + '</h3>' +
        (s.description ? '<p>' + esc(s.description) + '</p>' : '') +
        (s.sample && s.theme ? '<p class="by">THEME · ' + esc(s.theme) + '</p>' : '') +
        (s.sponsor ? '<p class="by">BY ' + esc(s.sponsor) + '</p>' : '') +
        '</article>';
    }).join('');
  }

  /* ---------------- sign-in ---------------- */
  function renderWho() {
    var who = $('who');
    if (S.session) {
      who.innerHTML = '<span>' + esc(S.session.user.email) + '</span><button class="btn ghost small" id="outBtn" type="button">SIGN OUT</button>';
      $('outBtn').onclick = function () { S.sb.auth.signOut(); };
    } else {
      who.innerHTML = '<button class="btn small" id="inBtnTop" type="button">SIGN IN</button>';
      $('inBtnTop').onclick = signIn;
    }
  }

  function signIn() {
    if (!S.sb) return toast('SIGN-IN IS NOT READY, PLEASE REFRESH');
    S.sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } }
    }).then(function (r) { if (r.error) toast('SIGN-IN FAILED: ' + r.error.message); });
  }

  function onSession(session) {
    var before = S.session && S.session.user.id;
    S.session = session || null;
    renderWho();
    if (/[?&]code=/.test(location.search) && S.session) history.replaceState(null, '', location.pathname + location.hash);
    if (!S.session) { S.me = null; S.meState = 'idle'; renderSubmit(); renderAdmin(); return; }
    if (before !== S.session.user.id || S.meState === 'idle') loadMe();
  }

  function loadMe() {
    S.meState = 'loading';
    renderSubmit();
    return api('/api/me', { auth: true }).then(function (me) {
      S.me = me;
      S.meState = 'ready';
      if (!S.teamId || !me.teams.some(function (t) { return t.id === S.teamId; })) S.teamId = me.teams[0] ? me.teams[0].id : null;
      renderSubmit();
      renderAdmin();
    }, function (err) {
      S.meState = 'error';
      S.meError = err.status === 401 ? 'Your sign-in has expired. Please sign in again.' : err.message;
      if (err.status === 401) S.sb.auth.signOut();
      renderSubmit();
    });
  }

  /* ---------------- submission ---------------- */
  function team() {
    return S.me && S.me.teams.find(function (t) { return t.id === S.teamId; });
  }

  function summary(s) {
    var link = function (u) { return '<a href="' + esc(safeHref(u)) + '" target="_blank" rel="noopener noreferrer">' + esc(u) + '</a>'; };
    return '<dl class="sum">' +
      '<div><dt>STATEMENT</dt><dd>' + esc(s.statement_id + ' · ' + s.statement_title) + '</dd></div>' +
      '<div><dt>PROJECT</dt><dd>' + esc(s.project_title) + '</dd></div>' +
      '<div><dt>LIVE LINK</dt><dd>' + link(s.live_url) + '</dd></div>' +
      '<div><dt>GITHUB REPO</dt><dd>' + link(s.repo_url) + '</dd></div>' +
      '<div><dt>PPT</dt><dd>' + link(s.ppt_url) + '</dd></div>' +
      '<div><dt>SAVED BY</dt><dd>' + esc(s.submitted_by) + ' · ' + esc(fmtFull(s.updated_at)) + '</dd></div>' +
      '</dl>';
  }

  function teamCard(t) {
    var pick = S.me.teams.length > 1
      ? '<label class="field" style="margin:0 0 16px"><span>YOUR TEAM</span><select id="teamPick">' +
        S.me.teams.map(function (x) {
          return '<option value="' + esc(x.id) + '"' + (x.id === t.id ? ' selected' : '') + '>' + esc(x.name) + '</option>';
        }).join('') + '</select></label>'
      : '';
    return pick + '<div class="team"><p class="tn">' + esc(t.name) + '</p>' +
      '<ul class="people">' + t.people.map(function (p) {
        return '<li class="' + (p.role === 'captain' ? 'cap' : '') + '">' + (p.role === 'captain' ? '★ ' : '') + esc(p.name || p.email) + '</li>';
      }).join('') + '</ul><p class="tid">TEAM ID · ' + esc(t.id) + '</p></div>';
  }

  function field(name, label, value, opts) {
    opts = opts || {};
    var err = S.fieldErr[name];
    return '<label class="field"><span>' + label + '</span>' +
      '<input id="f_' + name + '" name="' + name + '" value="' + esc(value || '') + '" ' +
      (opts.type ? 'type="' + opts.type + '" ' : '') + 'maxlength="' + (opts.max || 300) + '" placeholder="' + esc(opts.ph || '') + '"' +
      ' autocomplete="off" spellcheck="false"' + (err ? ' aria-invalid="true"' : '') + ' required>' +
      (opts.help ? '<small>' + opts.help + '</small>' : '') +
      (err ? '<em class="err">' + esc(err) + '</em>' : '') + '</label>';
  }

  function form(t) {
    var s = S.drafts[t.id] || t.submission || {};
    var list = (S.round && S.round.statements) || [];
    var err = S.fieldErr.statement_id;
    var sel = '<label class="field"><span>PROBLEM STATEMENT</span><select id="f_statement_id"' + (err ? ' aria-invalid="true"' : '') + ' required>' +
      '<option value="">Choose one…</option>' +
      list.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === s.statement_id ? ' selected' : '') + '>' + esc(x.id + ' · ' + x.title) + '</option>';
      }).join('') + '</select>' + (err ? '<em class="err">' + esc(err) + '</em>' : '') + '</label>';
    var saved = t.submission
      ? '<p class="msg ' + (t.submission.in_sheet ? 'ok' : 'wait') + '">LAST SAVED ' + esc(fmtFull(t.submission.updated_at)) +
        ' by ' + esc(t.submission.submitted_by) + (t.submission.in_sheet ? ' · in the sheet ✓' : ' · the sheet updates within a minute') + '</p>'
      : '';
    return '<form class="form" id="subForm" novalidate>' + sel +
      field('project_title', 'PROJECT TITLE', s.project_title, { max: 80, ph: 'e.g. CampusFlow' }) +
      field('live_url', 'LIVE LINK', s.live_url, { type: 'url', ph: 'https://your-project.vercel.app', help: 'Where the judges can open your working prototype.' }) +
      field('repo_url', 'GITHUB REPO', s.repo_url, { type: 'url', ph: 'https://github.com/your-name/your-project', help: 'Make it public before 9:00 PM.' }) +
      field('ppt_url', 'PPT (GOOGLE DRIVE LINK)', s.ppt_url, { type: 'url', ph: 'https://drive.google.com/file/d/…', help: 'In Drive: Share → General access → <b>Anyone with the link</b>.' }) +
      (S.saveMsg ? '<p class="msg ' + S.saveMsg.kind + '" role="alert">' + esc(S.saveMsg.text) + '</p>' : '') +
      '<div class="actions"><button class="btn" id="saveBtn" type="submit"' + (S.saving ? ' disabled' : '') + '>' +
      (S.saving ? 'SAVING…' : t.submission ? '▶ UPDATE SUBMISSION' : '▶ SUBMIT') + '</button></div>' + saved + '</form>';
  }

  function renderSubmit() {
    var box = $('submitBox');
    var tag = $('panelTag');
    if (!S.round) return;
    var main = (S.cfg && S.cfg.mainSite) || 'https://astranova2k27.com';

    if (!S.session) {
      tag.textContent = 'PLAYER LOGIN';
      box.innerHTML = '<div class="empty"><p class="big">Sign in to submit</p>' +
        '<p>Use the same Google account you use on astranova2k27.com. Only teams with the <strong>Hackathon Pass</strong> can submit.</p>' +
        '<div class="actions"><button class="btn" id="inBtn" type="button">▶ SIGN IN WITH GOOGLE</button></div></div>';
      $('inBtn').onclick = signIn;
      return;
    }
    if (S.meState === 'loading' || S.meState === 'idle') {
      tag.textContent = 'CHECKING';
      box.innerHTML = '<p class="msg wait">Checking your Hackathon Pass…</p>';
      return;
    }
    if (S.meState === 'error') {
      tag.textContent = 'ERROR';
      box.innerHTML = '<p class="msg bad">' + esc(S.meError) + '</p><div class="actions" style="margin-top:16px"><button class="btn ghost" id="retryBtn" type="button">TRY AGAIN</button></div>';
      $('retryBtn').onclick = loadMe;
      return;
    }
    if (!S.me.teams.length) {
      tag.textContent = 'ACCESS DENIED';
      box.innerHTML = '<div class="empty"><p class="big">No Hackathon Pass found</p>' +
        '<p><strong>' + esc(S.me.email) + '</strong> is not in a team that has paid for the Hackathon Pass.</p>' +
        '<p>If your captain bought it, ask them to add this email to the team on astranova2k27.com, then accept the request there.</p>' +
        '<div class="actions"><a class="btn" href="' + esc(main) + '/passes.html?pass=hackathon">GET THE HACKATHON PASS</a>' +
        '<a class="btn ghost" href="' + esc(main) + '/team.html">MY TEAMS</a>' +
        '<button class="btn ghost" id="otherBtn" type="button">USE ANOTHER ACCOUNT</button></div></div>';
      $('otherBtn').onclick = function () { S.sb.auth.signOut().then(signIn); };
      return;
    }

    var t = team();
    var st = S.status;
    var html = teamCard(t);
    if (st === 'before') {
      tag.textContent = 'STANDBY';
      html += '<span class="stamp ok">PASS OK</span>' +
        '<p class="msg wait">Your team is in. The form opens at ' + esc(fmtFull(S.round.open_at)) + ', with the problem statements.</p>';
    } else if (st === 'open') {
      tag.textContent = 'UPLINK OPEN · ' + fmtTime(S.round.close_at) + ' FREEZE';
      html += form(t);
    } else {
      var byHand = S.round.mode === 'locked';
      tag.textContent = byHand ? 'LOCKED' : 'FROZEN';
      html += '<span class="stamp">' + (byHand ? 'LOCKED BY ORGANISER' : 'FROZEN · ' + esc(fmtTime(S.round.close_at))) + '</span>' +
        (t.submission ? summary(t.submission) + '<p class="msg ok">This is your final submission. Results come from the organisers.</p>'
                      : '<p class="msg bad">' + (byHand ? 'Submissions are locked right now.' : 'Your team did not submit before ' + esc(fmtTime(S.round.close_at)) + '.') + '</p>');
    }
    box.innerHTML = html;

    var pick = $('teamPick');
    if (pick) pick.onchange = function () { S.teamId = pick.value; S.saveMsg = null; S.fieldErr = {}; renderSubmit(); };
    var f = $('subForm');
    if (f) f.onsubmit = function (e) { e.preventDefault(); save(t); };
  }

  function save(t) {
    if (S.saving) return;
    var v = function (id) { var el = $('f_' + id); return el ? el.value.trim() : ''; };
    var body = {
      team_id: t.id,
      statement_id: v('statement_id'),
      project_title: v('project_title'),
      live_url: v('live_url'),
      repo_url: v('repo_url'),
      ppt_url: v('ppt_url')
    };
    S.drafts[t.id] = body; // keep what was typed while the page redraws
    S.saving = true; S.saveMsg = null; S.fieldErr = {};
    renderSubmit();
    api('/api/submission', { method: 'PUT', auth: true, body: body }).then(function (r) {
      t.submission = r.submission;
      delete S.drafts[t.id];
      S.saving = false;
      S.saveMsg = { kind: 'ok', text: r.submission.in_sheet ? 'SAVED ✓ Your submission is in.' : 'SAVED ✓ The sheet updates within a minute.' };
      toast('SUBMISSION SAVED ✓');
      renderSubmit();
    }, function (err) {
      S.saving = false;
      if (err.field) S.fieldErr[err.field] = err.message.replace(/^[^:]+:\s*/, '');
      S.saveMsg = { kind: 'bad', text: err.message.toUpperCase().slice(0, 1) + err.message.slice(1) };
      if (err.status === 409) { loadRound().catch(function () {}); }
      renderSubmit();
    });
  }

  /* ---------------- admin ---------------- */
  function renderAdmin() {
    var sec = $('admin');
    if (!S.me || !S.me.is_admin) { sec.hidden = true; return; }
    sec.hidden = false;
    var box = $('adminBox');
    box.innerHTML = '<p class="msg wait">Loading…</p>';
    api('/api/admin/summary', { auth: true }).then(function (s) {
      box.innerHTML = '<div class="stats">' +
        '<div><b>' + esc(s.teams_with_pass) + '</b><span>TEAMS WITH PASS</span></div>' +
        '<div><b>' + esc(s.submitted) + '</b><span>SUBMITTED</span></div>' +
        '<div><b>' + esc(s.waiting_for_sheet) + '</b><span>WAITING FOR SHEET</span></div></div>' +
        (s.sheet_configured ? '' : '<p class="msg bad">The sheet is not connected: set SHEET_WEBHOOK_URL and SHEET_SECRET in Railway.</p>') +
        (s.last_sheet_error ? '<p class="msg bad">Last sheet error: ' + esc(s.last_sheet_error) + '</p>' : '') +
        '<p class="msg ' + (s.final_sheet_update ? 'ok' : 'wait') + '">' +
        (s.final_sheet_update ? 'Final sheet update done: ' + esc(fmtFull(s.final_sheet_update)) : 'The final sheet update runs by itself after the freeze.') + '</p>' +
        '<div class="actions" style="margin-top:18px"><button class="btn" id="syncBtn" type="button">▶ UPDATE SHEET NOW</button>' +
        '<span class="note" style="margin:0">Writes every Hackathon Pass team to the sheet.</span></div>' +
        '<h3 class="sw-h">SUBMISSIONS SWITCH</h3>' +
        '<p class="msg ' + (s.submit_mode === 'auto' ? 'ok' : 'wait') + '">NOW: ' +
        ({ auto: 'TIMER (3 JAN, 9:00 AM TO 9:00 PM)', open: 'UNLOCKED BY HAND (TEST)', locked: 'LOCKED BY HAND' })[s.submit_mode] + '</p>' +
        '<div class="actions" style="margin-top:14px">' +
        '<button class="btn" type="button" data-mode="open"' + (s.submit_mode === 'open' ? ' disabled' : '') + '>UNLOCK SUBMIT</button>' +
        '<button class="btn ghost" type="button" data-mode="locked"' + (s.submit_mode === 'locked' ? ' disabled' : '') + '>LOCK SUBMIT</button>' +
        '<button class="btn ghost" type="button" data-mode="auto"' + (s.submit_mode === 'auto' ? ' disabled' : '') + '>BACK TO TIMER</button></div>' +
        '<p class="note" style="margin:12px 0 0">UNLOCK opens the form and the statements now, for testing. Before the event, press BACK TO TIMER.</p>';
      Array.prototype.forEach.call(box.querySelectorAll('[data-mode]'), function (b) {
        b.onclick = function () {
          var m = b.getAttribute('data-mode');
          b.disabled = true;
          api('/api/admin/mode', { method: 'POST', auth: true, body: { mode: m } }).then(function () {
            toast(m === 'open' ? 'SUBMISSIONS UNLOCKED' : m === 'locked' ? 'SUBMISSIONS LOCKED' : 'BACK TO THE TIMER');
            return loadRound();
          }).then(function () { renderAdmin(); }, function (err) {
            toast(err.message.toUpperCase());
            b.disabled = false;
          });
        };
      });
      $('syncBtn').onclick = function () {
        var b = $('syncBtn');
        b.disabled = true; b.textContent = 'UPDATING…';
        api('/api/admin/sync', { method: 'POST', auth: true }).then(function (r) {
          toast('SHEET UPDATED: ' + r.teams + ' TEAMS');
          renderAdmin();
        }, function (err) {
          toast(err.message.toUpperCase());
          b.disabled = false; b.textContent = '▶ UPDATE SHEET NOW';
        });
      };
    }, function (err) {
      box.innerHTML = '<p class="msg bad">' + esc(err.message) + '</p>';
    });
  }

  /* ---------------- start ---------------- */
  function start() {
    stars();
    api('/api/config').then(function (cfg) {
      S.cfg = cfg;
      ['mainLink', 'brandLink', 'footMain'].forEach(function (id) { $(id).href = cfg.mainSite; });
      if (window.supabase && cfg.supabaseUrl && cfg.supabaseKey) {
        S.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
          auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
      }
      return loadRound();
    }).then(function () {
      setInterval(tick, 1000);
      setInterval(function () { loadRound().catch(function () {}); }, 30000); // picks up LOCK / UNLOCK
      if (!S.sb) { renderWho(); return; }
      S.sb.auth.onAuthStateChange(function (ev, session) {
        setTimeout(function () { onSession(session); }, 0); // never await supabase inside its own callback
      });
      return S.sb.auth.getSession().then(function (r) { onSession(r.data.session); });
    }).catch(function (err) {
      $('clkLabel').textContent = 'COULD NOT CONNECT · REFRESH THE PAGE';
      $('submitBox').innerHTML = '<p class="msg bad">' + esc(err.message) + '</p>';
    });
  }

  start();
})();
