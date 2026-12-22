# Goals

Every change approved so far, each with a check that says when it is done.
Status as of 2026-12-16. Work happens on `beta`, is tested with the beta bot, then is
merged into `main` (no PRs). A push to `main` redeploys production on Railway.

Legend: ✅ done · 🟡 in progress · ⬜ not started

---

## A. Done

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| A1 | README describes the live Railway setup | README has the Hosting (Railway) section, on `main` (`c8a928a`) | ✅ |
| A2 | Work on a `beta` branch, no PRs | `beta` exists on GitHub, merged up to date with `main` (`62b2155`) | ✅ |
| A3 | Sheets sync script kept in the repo, without keys | `apps-script/Code.gs` committed; no secret or deployment URL in git (`9ea6e5e`) | ✅ |

## B. Bug fixes (approved: "do the fixes first")

Code is committed on `beta` (`35dfca6`). Nothing here is live until B9, except B3 and the awaited handlers from B1, released early on 2026-12-16 (`d4ed78d`).

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| B1 | A failing button or popup never crashes the bot | Handlers are awaited in `client.js`; on beta, a forced Supabase error shows "An error occurred" and the bot keeps running | ✅ tested with the test bot 2026-12-16, not live yet |
| B2 | Save to Supabase before editing Discord | A failed save leaves the buttons in place; after a final save, Discord updates still finish | ✅ tested with the test bot 2026-12-16, not live yet |
| B3 | "Change Status" really resets the request | After a revert, `threads.status` is `PENDING` and the Sheet row says PENDING | ✅ live since 2026-12-16 10:56 AM Manila; checked in real Discord with REQ-3200 |
| B4 | Proof messages never ping @everyone, roles or users | Writing `@everyone` in proof notes on beta sends no notification | ✅ tested with the test bot 2026-12-16, not live yet |
| B5 | Proof notes can't break the 2000-char message limit | Notes are capped at 1000 chars; an over-long proof is refused before anything is saved | ✅ tested with the test bot 2026-12-16, not live yet |
| B6 | Beta runs can never use production settings | `npm run dev:beta` loads only `.env.beta` (tested: a key only in `.env` stays unset) | ✅ |
| B7 | Finished requests are final | Clicking an old button on a CONFIRMED or CANCELLED request shows "already finalised" and changes nothing. Rule is in `supabase/migrations/20261216120000_finished_requests_are_final.sql` | 🟡 tested with the test bot 2026-12-16 (REQ-014, REQ-017 on beta); not in production. Production so far only refuses finished → PENDING (`20261216110000_keep_first_stage1.sql`) |
| B8 | Confirm no longer reads and rewrites "who did stage 1" | Confirm functions don't touch `stage1_by` / `stage1_at` (the trigger owns them) | ✅ tested with the test bot 2026-12-16, not live yet |
| B9 | All of B goes live | (1) `.env.beta` created, (2) the click-through in section F passes on beta, (3) `beta` merged into `main` and Railway deploy is SUCCESS, (4) **then** the B7 migration is applied to production, never before (3) | 🟡 (1) and (2) done 2026-12-16; release waits for approval |

## C. Google Sheet sync (approved: "let's find a way to fix this")

Missed updates: a status change that arrives right after a request is created was dropped,
so the Sheet stayed PENDING (REQ-3185, 3189, 3192 on 2026-12-15).

Main cause, found 2026-12-16: a conditional formatting rule, `=ISODD(COUNTUNIQUE($A$3:$A3))`, recounted every ID
above each cell. On 9,200 rows, adding a request took an estimated 2 minutes; messages arriving meanwhile waited
30 s (`LOCK_TIMEOUT_MS`) and were dropped. Never use a rule or formula in LOGBOOK that reads a whole column per row.

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| C1 | Fixed `Code.gs` handles out-of-order updates | `node apps-script/check.js apps-script/Code.gs` passes all 9 checks | ✅ |
| C2 | Fixed script runs on the beta Sheet | Beta script has `WEBHOOK_SECRET` in Script Properties, new code released with **Manage deployments → New version**, and a request clicked to TECH within seconds of creation shows TECH in "LOGBOOK - BETA BRANCH" | ✅ version 5, 2026-12-16: ops note, create-then-TECH, and status-before-rows (`{"created":1}`) all correct; test data removed |
| C3 | Fixed script runs on the production Sheet | Same as C2 on "LOGBOOK - IN PRODUCTION", with production's own secret; deployment URL unchanged | ✅ released 2026-12-16 ~7:25 AM Manila; Drive copy confirmed to be the new code. First real replies still to be checked (C4) |
| C5 | Adding a request is fast again | Shading rule replaced with `=ISODD(VALUE(RIGHT($A3,1)))`; new requests take seconds, not minutes | ✅ 2026-12-16: 51 adds took 3-8 s each |
| C6 | Sheet repaired from Supabase | A full comparison shows only requests staff must confirm | 🟡 2026-12-16: 51 missing added, 21 statuses corrected, 2 splits broken down (REQ-2100, REQ-2104); 21 wait for staff. Undo copy: tab "LOGBOOK backup 2026-12-16" |
| C4 | No new missed updates | For a week after C3, Sheet statuses match `threads.status` for every new request | ⬜ |

## D. Ways of working (approved)

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| D1 | No Docker | Database changes are SQL files in `supabase/migrations/`, applied with `supabase db push --remote` or the Supabase SQL editor; nothing requires Docker | 🟡 first migration follows this |
| D2 | Database changes go to beta first | Every migration is applied and tested on the beta project before production | 🟡 followed for B7 |

## E. Approved idea, design still to choose

| # | Goal | Open decision | Status |
|---|------|---------------|--------|
| E1 | Simpler split flow for Sales (your idea: use the new Discord components), after the B fixes are live | A: one screen with a dropdown per item (no batches, no typing) · B: number boxes in the existing popups | ⬜ waiting on your choice |

## G. Dashboard to replace the LOGBOOK Sheet (approved)

Build steps and their checks are in [HANDOVER.md](HANDOVER.md), "Suggested order".

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| G1 | The "Change Status" fix (B3) is live, so the dashboard and the Sheet don't keep an old status after the button is pressed | On a production test request in TECH, pressing Change Status makes `threads.status` PENDING before a new status is picked | ✅ 2026-12-16 (`d4ed78d`, released without the rest of B). REQ-3200: after the press, Supabase, the Sheet and the dashboard views all said PENDING, and S1 kept its first time |
| G2 | Work on the bot never breaks the live dashboard | Its objects stay in place (list in [HANDOVER.md](HANDOVER.md#the-live-dashboard)), and after every production database change the dashboard still loads | 🟡 ongoing. The B fixes and the B7 rule don't touch these objects |

## H. PQC and the new Supabase keys (approved 2026-12-22)

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| H1 | The bot uses a new Supabase secret key | The Supabase log shows no bot call with the legacy key | ✅ live since 2026-12-22; checked with REQ-3339 |
| H2 | PQC's Claim Tasks page shows the requests in Tech | On beta, pressing Tech on an Operations request makes it appear in PQC, and claiming it posts a card in the request's Discord thread. Then the same on live | 🟡 our part is on beta (function `pqc-open-requests`, trigger `tell_pqc_about_tech`); waits for PQC's part |
| H3 | The legacy Supabase keys are switched off | The log shows nothing uses them | ⬜ the reservations page still uses one |

---

## Not approved yet (proposed, waiting on a decision)

- Raise `LOCK_TIMEOUT_MS` in `Code.gs` from 30000 to 300000 as a backup (one line, then release a new version).
- Automatic check that compares Supabase with the Sheet and repairs differences (two December losses were never explained).
- Rotate the Sheet webhook secret (the production value is in the public `SETUP_GUIDE.md` and git history) and remove it from the guide.
- Redesign the forum posts with Components V2, and draw them from the database ("render from DB").
- Put the full database schema in the repo (one-time `pg_dump --schema-only`, no Docker) and remove the beta/production drift.
- Testing setup: `node --test` for the split parser, Sunday mode and button routing; `npm run check:beta` to validate beta IDs; a written beta checklist.
- Clean shutdown on deploy (SIGTERM) and a `/health` check.
- Remaining audit items (unreachable Operations split code, unused `uuid`/`cors`, stray `src/bot/package.json`, README permission table).

## Declined

- Form access key for the public web form ("we don't need it"). The form and `/api/employees` stay open.

---

## F. Beta click-through for B9

Run with `npm run dev:beta`; tick every row before merging to `main`.

- [x] Submit the form: thread created with the Pending tag; Sheet row PENDING
- [x] Ops: TRANSFERRED / TECH / TECHTIME / CANCELLED each update the post, the database and the Sheet *(TRANSFERRED and TECH pressed on beta, CANCELLED on production; TECHTIME not pressed, same code as TECH)*
- [ ] Sales clicking an Ops button gets a private "only Ops" reply, nothing changes *(not tested in Discord: the test account has both roles; passes in the simulated test)*
- [x] Change Status: post shows Stage 1 buttons, `threads.status` = PENDING *(checked on production, REQ-3200)*
- [x] Sales SOLD with proof (notes containing `@everyone`): nobody is pinged; Confirm finalises it
- [x] Reject (Cancel on the proof): status REJECTED_BY_OPS, Sales buttons come back
- [x] Split with more than 5 items, then proof and Confirm: Sheet shows the SOLD/RETURNED rows
- [x] Click an old button on a finished request: "already finalised", nothing changes
- [x] Proof with very long notes and 5 photos: refused with "too long", nothing saved
- [x] Stop Supabase access (wrong key in `.env.beta`), click a button: error reply, bot still running *(tested as a save the database refuses: the bot replied and kept running)*
