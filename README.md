# Astranova 2K27 · Hackathon Round 1

The online round of the Astranova 2K27 Hackathon:
**3 January 2027, 9:00 AM to 9:00 PM IST.**

- A countdown to the start, then to the 9:00 PM freeze.
- Problem statements, shown when the round opens. They come from the Google Sheet's **Problem Statements** tab. Until that tab has rows, four **SAMPLE** statements are shown.
- Team submission: problem statement, project title, live link, GitHub repo and PPT (Google Drive link).
- Only teams with a **paid Hackathon Pass** on astranova2k27.com can submit. Any member of the team may submit or edit; the last saved version counts.
- Every save is copied to the Google Sheet with the team name, captain and member names, emails, phones and college.
- At 9:00 PM the form freezes (checked again inside the database). A minute later the site writes **every** Hackathon Pass team to the sheet once more: `FROZEN (FINAL)` or `NOT SUBMITTED`.

It is one Node service: the page (`public/`) and its API (`src/`) on one address. It uses the **same Postgres** as the main astranova2k27.com backend. It reads the main tables (teams, team_people, orders, participants, staff) and adds two of its own: `hackathon_submissions` and `hackathon_state`.

## Railway

New service → GitHub repo → this repo. Railway reads `railway.json` (`npm start`, health check `/api/health`).

| Variable | Needed | What |
|---|---|---|
| `DATABASE_URL` | yes | The **same** database as the main backend. In Railway use a reference to your Postgres service, e.g. `${{Postgres.DATABASE_URL}}` |
| `SHEET_WEBHOOK_URL` | yes | The Apps Script web app URL (ends with `/exec`) |
| `SHEET_SECRET` | yes | The same password you saved as `SECRET` in the Apps Script's Script Properties |
| `SITE_URL` | after the domain works | e.g. `https://hackathon.astranova2k27.com`. Other addresses are sent there |
| `DATABASE_SSL` | optional | `true` only if the main backend uses it |
| `HACKATHON_OPEN_AT`, `HACKATHON_CLOSE_AT` | not needed | Override the times from the database. Use the admin page's OPEN NOW / LOCK NOW instead |
| `HACKATHON_REVEAL_AT` | optional | Show statements earlier than the start |
| `HACKATHON_PASS_IDS` | not needed | Passes that may enter. Default: `hackathon` only |

Never put real values in this repo.

## Sign-in (Supabase)

Same Google sign-in as astranova2k27.com. In Supabase → Authentication → URL Configuration → **Redirect URLs**, add this site's address with a slash at the end, e.g. `https://hackathon.astranova2k27.com/` (and the Railway address while testing).

## Google Sheet

`sheet/hackathon-sheet-script.js`: paste it into the sheet's Extensions → Apps Script. The steps are at the top of that file.

Tabs:
- **Submissions**: one row per team, found by Team ID.
- **Problem Statements**: `ID | Title | Theme | Description | Sponsor | Show (YES/NO)`. The site reads it every minute. A row with `NO` in the last column is hidden.

## Controls: the ADMIN page of astranova2k27.com

Everything is switched from **astranova2k27.com/admin.html → HACKATHON · ROUND 1**. This site reads the switches from the shared database within about 10 seconds:

- **Submissions:** TIMER (3 Jan, 9 AM to 9 PM, from the hackathon Round 1 row in `event_rounds`) · OPEN NOW · LOCK NOW
- **Problem statements:** WITH SUBMISSIONS · RELEASE NOW · HIDE
- **Qualifiers:** mark them on the results page (Hackathon · Round 1), then RELEASE QUALIFIERS. Teams see QUALIFIED / NOT QUALIFIED here and on their team page.
- **Google Sheet:** UPDATE SHEET NOW (done here within 30 seconds); the last update time and any sheet error are shown there.

After the real close (switch on TIMER) this site writes every team to the sheet once more: FROZEN (FINAL) or NOT SUBMITTED.
