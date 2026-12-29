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

All live since 2026-12-16 (`8e5410d`). B3 and the awaited handlers from B1 went first (`d4ed78d`). Still to watch: the Sunday proof step, which could not be tested on a weekday.

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| B1 | A failing button or popup never crashes the bot | Handlers are awaited in `client.js`; on beta, a forced Supabase error shows "An error occurred" and the bot keeps running | ✅ tested with the test bot, live since 2026-12-16 11:55 AM Manila |
| B2 | Save to Supabase before editing Discord | A failed save leaves the buttons in place; after a final save, Discord updates still finish | ✅ tested with the test bot, live since 2026-12-16 11:55 AM Manila |
| B3 | "Change Status" really resets the request | After a revert, `threads.status` is `PENDING` and the Sheet row says PENDING | ✅ live since 2026-12-16 10:56 AM Manila; checked in real Discord with REQ-3200 |
| B4 | Proof messages never ping @everyone, roles or users | Writing `@everyone` in proof notes on beta sends no notification | ✅ tested with the test bot, live since 2026-12-16 11:55 AM Manila |
| B5 | Proof notes can't break the 2000-char message limit | Notes are capped at 1000 chars; an over-long proof is refused before anything is saved | ✅ tested with the test bot, live since 2026-12-16 11:55 AM Manila |
| B6 | Beta runs can never use production settings | `npm run dev:beta` loads only `.env.beta` (tested: a key only in `.env` stays unset) | ✅ |
| B7 | Finished requests are final | Clicking an old button on a CONFIRMED or CANCELLED request shows "already finalised" and changes nothing. Rule is in `supabase/migrations/20261216120000_finished_requests_are_final.sql` | ✅ tested with the test bot, in production since 2026-12-16 11:56 AM Manila |
| B8 | Confirm no longer reads and rewrites "who did stage 1" | Confirm functions don't touch `stage1_by` / `stage1_at` (the trigger owns them) | ✅ tested with the test bot, live since 2026-12-16 11:55 AM Manila |
| B9 | All of B goes live | (1) `.env.beta` created, (2) the click-through in section F passes on beta, (3) `beta` merged into `main` and Railway deploy is SUCCESS, (4) **then** the B7 migration is applied to production, never before (3) | ✅ 2026-12-16, with one item of section F not testable (see there) |

## C. Google Sheet sync (approved: "let's find a way to fix this")

Missed updates: a status change that arrives right after a request is created was dropped,
so the Sheet stayed PENDING (REQ-3185, 3189, 3192 on 2026-12-15).

Main cause, found 2026-12-16: a conditional formatting rule, `=ISODD(COUNTUNIQUE($A$3:$A3))`, recounted every ID
above each cell. On 9,200 rows, adding a request took an estimated 2 minutes; messages arriving meanwhile waited
30 s (`LOCK_TIMEOUT_MS`) and were dropped. Never use a rule or formula in LOGBOOK that reads a whole column per row.

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| C1 | Fixed `Code.gs` handles out-of-order updates | `node apps-script/check.js apps-script/Code.gs` passes all 10 checks | ✅ |
| C2 | Fixed script runs on the beta Sheet | Beta script has `WEBHOOK_SECRET` in Script Properties, new code released with **Manage deployments → New version**, and a request clicked to TECH within seconds of creation shows TECH in "LOGBOOK - BETA BRANCH" | ✅ version 5, 2026-12-16: ops note, create-then-TECH, and status-before-rows (`{"created":1}`) all correct; test data removed |
| C3 | Fixed script runs on the production Sheet | Same as C2 on "LOGBOOK - IN PRODUCTION", with production's own secret; deployment URL unchanged | ✅ released 2026-12-16 ~7:25 AM Manila; Drive copy confirmed to be the new code. First real replies still to be checked (C4) |
| C5 | Adding a request is fast again | Shading rule replaced with `=ISODD(VALUE(RIGHT($A3,1)))`; new requests take seconds, not minutes | ✅ 2026-12-16: 51 adds took 3-8 s each |
| C6 | Sheet repaired from Supabase | A full comparison shows only requests staff must confirm | ✅ 2026-12-16 12:05 PM: all 3,203 requests match Supabase (items, quantities, statuses), including the 21 that staff confirmed. Undo copy: tab "LOGBOOK backup 2026-12-16" |
| C4 | No new missed updates | For a week after C3, Sheet statuses match `threads.status` for every new request | 🟡 counting from 2026-12-16, when everything matched. Ops used to switch TECH → TECHTIME → TECH to make a status show in the Sheet; that should no longer be needed |

## D. Ways of working (approved)

| # | Goal | Done when | Status |
|---|------|-----------|--------|
| D1 | No Docker | Database changes are SQL files in `supabase/migrations/`, each run on its own in the Supabase SQL editor (never `supabase db push` on the live database); nothing requires Docker | 🟡 first migration follows this |
| D2 | Database changes go to beta first | Every migration is applied and tested on the beta project before production | 🟡 followed for B7 |

## E. Split, dropdown and table

| # | Goal | Open decision | Status |
|---|------|---------------|--------|
| E1 | Simpler split popup for Sales | Dropped 2026-12-16: Discord popups can't show a table with number boxes beside the items, and the list and tap-a-button versions were confusing or took too many taps. The original typed popup stays | ❌ dropped |
| E2 | One dropdown per step instead of separate buttons; the post itself keeps its current format | Every step works from the dropdown, closing a popup lets you pick the same choice again, and old buttons on open posts still work | 🟡 on beta, tested with the test bot 2026-12-16 (REQ-018, REQ-019). Not live. Wrong role: passes in the simulated test. Not tested: the Sunday step |
| E3 | The split breakdown looks like a table (Components V2 card with SKU, sold, return, item), in its own message above the proof photos | Every row fits on one line on a desktop, SKUs are never cut, and the card survives the button cleanup | 🟡 on beta, tested in the test server 2026-12-16 (REQ-020, REQ-021). Not live. Not checked on a phone |
| E4 | Splits never mix up people or leave items out (bugs already live; no past split has missing items or wrong quantities) | Refused: a half-finished typed split, someone else's numbers, rejected numbers sent again, and a proof that replaces one Ops is still checking | 🟡 on beta, simulated checks pass 2026-12-16. Not live |
| E5 | Every update is a colour-coded card instead of a code block, with the tag and dropdown inside and the name and date on the last line | The right team is notified, old dropdowns go away but the text stays, rejecting a proof now notifies Sales, and posts opened before the release still work | 🟡 on beta, full runs in the test server pass 2026-12-16 (REQ-024 to REQ-029, clicks simulated); look approved by you. Not live. Not checked: phone, the Sunday step |
| E6 | Post titles always catch up with the status, although Discord allows only 2 renames per 10 minutes | The database lists every post whose title must change (`title_updates`). The bot works through it after every press and at startup, and sets one timer if a title has to wait (no regular checking). A restart loses nothing | 🟡 on beta, tested with a real limit, a restart and a closed post 2026-12-16 (REQ-031, REQ-032, REQ-033). Not live. **Release order: apply `20261216170000_title_updates.sql` to production first, then the code** |
| E7 | Only the current step has a dropdown | When a step is done its card loses the dropdown but stays in the post, so everyone can read who did what and when (first built as deleting the card; changed 2026-12-16 because that hid who transferred and who rejected) | 🟡 on beta, full runs in the test server pass 2026-12-16 (REQ-053, REQ-054). Not live |
| E8 | The staff guides describe the dropdowns and cards | `Logbook_Discord_Guidelines.md`, `EMERGENCY_GUIDE.md` and both HTML guides match the bot | 🟡 updated on beta 2026-12-16; share them with staff after the release |
| E9 | New secret between Supabase and the LOGBOOK script | The old value was public in `SETUP_GUIDE.md`. The new one is made by the database and stored in its Vault (`sheet_webhook_secret`). Done when it is in Script Properties (`WEBHOOK_SECRET`) and in the production webhook, a changed request reaches the Sheet, and the old value is refused | 🟡 prepared 2026-12-16; the switch is step 2 of the section E release order below |
| E10 | The request card at the top is a wide card with separators and lined-up columns | Always drawn from the database; older posts switch to it at their next step; the cleanup can never delete it | 🟡 on beta, clicked through by hand in Discord 2026-12-16 (REQ-044), older post converted (REQ-022). Not live. Checked on a phone 2026-12-16 (REQ-053): the columns wrap there, kept by choice because they read well on a computer |
| E11 | Ops can add a note after a request is closed | The last card of a confirmed or cancelled request has an Add Ops Note button; the status stays final and the note reaches the Sheet | 🟡 on beta, full runs pass 2026-12-16 (REQ-046 to REQ-048). Not live |
| E12 | Beta does everything the live bot does | `main` and `beta` compared feature by feature. Brought back: full item names, number of items, and a menu that survives two people acting at once. Also fixed: menus and the request card in archived posts, a note button after a rejection, and a crash (also in the live bot) when a form submission fails | 🟡 on beta, 71 simulated checks and real runs pass 2026-12-16 (REQ-049 to REQ-058, including posts archived before a bot restart). Not live. |
| E13 | Fixes from the outside audit (Cursor, 2026-12-16), all also in the live bot | 1. If Discord refuses the next step's card, its dropdown goes on the request card, so a request is never stuck. 4. Starting a split no longer wipes someone else's split from the last 10 minutes. 5. The split box refuses lines it can't read for sure ("Sold 3 Returned 0" was saved as 3 returned); write `2 Sold, 1 Returned` or `2 1`. 6. If the closing card is refused, the note button goes on the request card | 🟡 on beta 2026-12-17, 37 new simulated checks plus the 91 old ones pass, and an independent review found nothing left that the change introduced. Not live. Not done: 7 (Change status on Sales requests) and 8 (check SKUs and quantities on the form) wait for a decision |
| E14 | Menus follow the business rules | Sales requests: first menu is TRANSFERRED, TECHTIME, CANCELLED (no TECH). After TECH, the Ops menu is RETURNED, REPAIRED, Change status (no SOLD); after TECHTIME or TRANSFERRED it keeps SOLD. Old menus in existing posts are refused with a short message. In production, 26 finished requests went TECH then SOLD (list in files/, not in git) | 🟡 on beta 2026-12-17, simulated checks pass. Not live |
| E15 | TrendeNex flow (issue #7) | TrendeNex is a store outside the office. Ops: TRANSFERRED (to the rider) or CANCELLED. TrendeNex (role DISCORD_TX_ROLE_ID): RECEIVED with photo proof. Ops: Confirm, giving CONFIRMED:RECEIVED, or Cancel, sending it back to TrendeNex. Old menus refused. Sheet sync treats RECEIVED as final | 🟡 on beta 2026-12-17: simulated checks pass, and a real run on the test server passed (REQ-062: TRANSFERRED, RECEIVED with photo, Cancel, resend, Confirm; Supabase history and beta Sheet row RECEIVED). Not live. **Release needs:** DISCORD_TX_ROLE_ID (saved in Railway 2026-12-17)=1552210191208943626 in Railway; the new Code.gs pasted into both Sheets and deployed as a new version; dashboard (done, on its `main` since 2026-12-19): RECEIVED in the green tone and both new statuses in the filter |
| E16 | "Claimed By" box on the request card (PQC issue 15) | A green box under the card shows who claimed units in PQC and when. The bot reads PQC's own card in the post (only from the webhook in `DISCORD_PQC_WEBHOOK_ID`) and keeps the list on the request, so it survives every later step and a restart. Only PQC's newest card stays in the post; every change of the list is first saved in `thread_history` as a `CLAIM` line | 🟡 built 2026-12-22, `npm test` passes, and both migrations are on beta. Tried with the test bot: the real PQC card in REQ-063, and in REQ-064 claims, an unclaim, a claim at the same moment as TECH, a card missed while the bot was off, an archived post and a closed request (those cards were posted by the test bot in place of PQC). Clean-up and paper trail tried in REQ-065, and a real PQC card deleted in REQ-060. A real unclaim in PQC on REQ-063 (2026-12-22, 13:27) arrived while the bot ran: box, clean-up and history were right. Not live. **Release needs:** both migrations on production before the code (done 2026-12-22), the Manage Messages permission for the live bot, and `DISCORD_PQC_WEBHOOK_ID` in Railway (live has its own webhook, so another ID than beta) |
| E17 | Fixes from the audit before the release (2026-12-22) | 1. When Discord refuses a proof, a colleague can send it too, and Ops gets the Confirm menu before the request card is redrawn. 2. A Sunday popup sent late can't undo a newer step. 3. Every split door checks the role. 4. The form refuses names, departments and SKUs over 100 characters | 🟡 on beta, `npm test` passes and fails without each fix. Not live |
| E18 | PQC's steps in the logbook (PQC pull request 24, approved 2026-12-29) | 1. When the last claim is undone, the request goes from TECH back to PENDING, with the menu of a new request. While someone else still holds units it stays in TECH. 2. `thread_history` has a line for units given, received (`3 of 5`), back to Operations, and Ready to Return. 3. In TECH, Ops can choose **Units given** when units that came back go to the next Technician. 4. PQC sees the PENDING requests of Operations too, and hears about every change | 🟡 built 2026-12-29, not on beta yet. The checks run with stand-ins for Discord and Supabase. Not tried in Discord, or with a card from PQC that has steps. **Release needs, in this order:** `20261229100000_pqc_claim_steps.sql`, then the Edge Function `pqc-open-requests`, then the bot |

**Release order for section E (includes TrendeNex, E15, and Claimed By, E16):** 1. apply `20261216170000_title_updates.sql` to production (`20261222120000_claimed_by.sql` and `20261222130000_claim_history.sql` are there since 2026-12-22). 2. In the production LOGBOOK Apps Script (the user, about 2 minutes): paste the new `apps-script/Code.gs` (RECEIVED is final), set `WEBHOOK_SECRET` to the Vault value `sheet_webhook_secret`, and deploy as a **new version of the existing deployment** (not a new deployment). Then switch the webhook trigger to the Vault secret **within the same minute as the new `WEBHOOK_SECRET`** and check that the old secret is refused (E9). What is saved in between is refused and not sent again, so compare the requests changed in that time with the Sheet afterwards. 3. Check that `DISCORD_TX_ROLE_ID=1552210191208943626` (TX-Sales) is still in Railway (saved 2026-12-17). 4. At least 30 minutes after step 1, merge `beta` into `main` and push. 5. Done 2026-12-19: the dashboard branch `trendenex-received` is merged into its `main` and pushed. 6. Check: the bot is online, the form loads, a TrendeNex request shows TRANSFERRED or CANCELLED, and the logs are clean. If something is wrong, fix the new version, **never roll back**: the old one can't read the new cards. Then push `beta`. Pushing before step 2 would tell readers of this public repo that the old secret still works. Sooner than 30 minutes, renames the old version is still waiting to retry are lost.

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
| H2 | PQC's Claim Tasks page shows the requests in Tech | On beta, pressing Tech on an Operations request makes it appear in PQC, and claiming it posts a card in the request's Discord thread. Then the same on live | 🟡 our part is on beta (function `pqc-open-requests`, trigger `tell_pqc_about_tech`; E18 widens both to PENDING and every change); waits for PQC's part |
| H3 | The legacy Supabase keys are switched off | The log shows nothing uses them | ⬜ the reservations page still uses one |

---

## Not approved yet (proposed, waiting on a decision)

- Send a Sheet update again when Google can't be reached. Supabase waits 5 seconds and never retries: on 2026-12-16 a one-minute outage lost the updates of two requests on beta (REQ-037, REQ-038). On production 33 of 99 calls that afternoon took longer than 5 seconds, but Google finished them.
- Raise `LOCK_TIMEOUT_MS` in `Code.gs` from 30000 to 300000 as a backup (one line, then release a new version).
- A forum tag per status.
- Security updates of the packages (`npm audit fix`): tried in a copy on 2026-12-16, all simulated checks pass.
- Remove the beta/production drift. The bot's base schema is in `supabase_schema.sql` since 2026-12-22.
- Testing setup: `node --test` for the split parser, Sunday mode and button routing; `npm run check:beta` to validate beta IDs; a written beta checklist.
- Clean shutdown on deploy (SIGTERM) and a `/health` check.
- Once the bot is stable: remaining audit items (unreachable Operations split code, unused `uuid`/`cors`, stray `src/bot/package.json`, README permission table).

## Declined

- Automatic check between Supabase and the Sheet: the dashboard replaces the Sheet.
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
