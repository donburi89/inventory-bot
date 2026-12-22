# Handover: replace the LOGBOOK Google Sheet with a dashboard

Written 2026-12-16 for whoever builds the dashboard, with no memory of earlier work.
Every number was measured on production that morning, up to REQ-3193.

**Update, 2026-12-16: the dashboard is live** and reads production. Before changing the production database, read
[The live dashboard](#the-live-dashboard).

**Goal:** Operations can look up any request and trust what they see, without the Google Sheet.

This repo is public, so this file has no keys, file IDs or staff names. Find things by name:

| Thing | Name |
|---|---|
| Production database | Supabase project `inventory-bot` |
| Test database | Supabase project `inventory-bot-beta`: 11 requests, no logins, none of the other apps' tables |
| Bot and request form | Railway project `inventory-system` (called `agile-endurance` before), service `inventory-bot` |
| The Sheet being replaced | Google Sheets "LOGBOOK - IN PRODUCTION", tab LOGBOOK |
| The stock file that reads it | Google Sheets "TrendeTech Inventory" |

---

## Read this first

1. **Supabase has every request the LOGBOOK tab shows.** One query rebuilds it ([below](#the-query-that-rebuilds-the-logbook)), so don't import data from the Sheet. It does not have stock numbers.
2. **The Sheet can't simply be switched off.** "TrendeTech Inventory" imports it. See [What breaks](#what-breaks-if-the-sheet-goes-away).
3. **Start read-only.** The bot never watches the database, so a status changed by the dashboard would leave the Discord post and its buttons out of date.
4. **Two other apps live in the same Supabase project** (schemas `rsv` and `trendenex`). Renaming or dropping columns on `threads`, `thread_history`, `products` or `employees` can break them and the dashboard.
5. **A login is not permission.** The other apps' users share the same login system. See [Logins and access](#logins-and-access) before writing any access rule.

---

## The live dashboard

It added these to the production database. **Don't remove them:**

| Object | What it is |
|---|---|
| `dashboard_read` | Read rule on `threads`, `thread_history` and `dashboard_names`. Lets only `admin` and `operations` logins read |
| `public.dashboard_lines` | View: one row per LOGBOOK line |
| `public.dashboard_requests` | View: one row per request, built on `dashboard_lines` |
| `public.dashboard_names` | Small table: the name as recorded, and the name to show |

**Check the dashboard first before you:**
- rename, drop or change the type of a column on `threads` or `thread_history`
- rename a status, a `change_type` value, or a key inside `items` or `item_resolutions`: the views look for the exact text
- change `public.rsv_my_role()` or `rsv.roster`: they decide who can read

Checked on 2026-12-16: `dashboard_lines` returned exactly the same lines as the query below (9,449 lines, 3,195 requests).
These objects exist only in production, not in `inventory-bot-beta`, and their SQL is not in this repo.

---

## How it works today

```
Request form → Express + Discord bot (Railway) → Supabase `threads`
                                                     │ database webhook
                                                     ▼
                                    Apps Script → LOGBOOK Sheet → TrendeTech Inventory
```

Why replace it: the Sheet is a copy that can miss updates. On 2026-12-16 a full comparison found 95 of 3,191 requests
wrong or missing. The cause and repair are in [GOALS.md](GOALS.md), section C.

---

## The data

3,192 requests since 2026-05-07, about 390 to 520 in a full month, 74 open now.

### `public.threads`: one row per request

| Column | Meaning |
|---|---|
| `id`, `created_at` | Row number, and when the request was submitted |
| `submission_id` | `REQ-001`, `REQ-002`… Unique. Sort by `id` instead: as text, REQ-1000 comes before REQ-999. REQ-132 was never saved |
| `status` | See [Statuses](#statuses) |
| `department` | Sales, Operations, Tech, TechTime, TrendeNex, Creatives, Marketing or Management |
| `submitter_name`, `notes` | From the form, which needs no login. Nothing links a name to a login |
| `items` | `[{ "sku", "item_name", "qty" }]`. The same SKU can appear twice in a request |
| `item_resolutions` | How a split was divided: `[{ "sku", "item_name", "sold", "returned" }]`. Use it only when `status` is `CONFIRMED:RESOLVED`; two other requests have leftovers |
| `stage1_by`, `stage1_at` | Who first moved it out of PENDING, and when. Set by a trigger |
| `stage2_by`, `stage2_at` | Who confirmed it or refused the proof, and when. Set by a trigger. Not reliable for CANCELLED, see [Traps](#traps) |
| `ops_note`, `ops_note_by`, `ops_note_at` | Note by Operations, written in Discord |
| `pending_action`, `pending_by` | What Sales asked Ops to confirm (SOLD, RETURNED or RESOLVED), and who asked |
| `thread_id` | Discord thread. Link: `https://discord.com/channels/<server id>/<thread_id>`. The server id is the bot's Railway variable `DISCORD_GUILD_ID` |

All times are `timestamptz`.

### Other tables

- `thread_history`: every status change since the first request. Joined on `submission_id`; columns `old_value`, `new_value`, `changed_by`, `changed_at`. For status changes only, use `change_type in ('INSERT', 'STATUS')`.
- `products`: 283 SKUs. Two SKUs used in requests (15 lines) are not in it, so don't hide a line because its SKU is unknown.
- `employees`: the names offered by the form.

### Statuses

A **split** is one request where part was sold and part returned.

| In Supabase | Show as | Meaning |
|---|---|---|
| `PENDING` | same | New, Ops hasn't acted |
| `TRANSFERRED` | same | Items handed over. Open |
| `TRANSFERRED_SUNDAY` | same | Sales took the items on a Sunday, with photo proof. Open. Only appears on Sundays, so none may be visible today |
| `TECH`, `TECHTIME` | same | With that department. Open |
| `SOLD_PENDING`, `RETURNED_PENDING`, `RESOLVED_PENDING` | same | Sales sent proof, waiting for Ops to confirm. Open |
| `REJECTED_BY_OPS` | same | Ops refused the proof, Sales must send it again. Open |
| `CONFIRMED:SOLD`, `CONFIRMED:RETURNED`, `CONFIRMED:REPAIRED` | SOLD, RETURNED, REPAIRED | Final |
| `CONFIRMED:RESOLVED` | separate SOLD and RETURNED lines | Final split. In a history list, call it "Split confirmed" |
| `CANCELLED` | same | Final |

Rules the business relies on:
- A Sales item is SOLD only after Ops confirms. Until then it is SOLD_PENDING.
- For other departments, Ops can mark an item sold directly, without the waiting step.
- Finished requests (`CONFIRMED:*`, `CANCELLED`) are never reopened. The production database so far only blocks going back to PENDING.

### The query that rebuilds the LOGBOOK

One row per LOGBOOK line. It runs in about 25 ms, so it needs no caching.

```sql
select t.submission_id, x.line_no, t.created_at, t.department, t.submitter_name,
       x.sku, x.item_name, x.qty, x.status, t.notes, t.ops_note, t.thread_id,
       t.stage1_at, t.stage1_by,
       t.stage2_at, t.stage2_by   -- wrong for some CANCELLED requests, see Traps
from public.threads t
cross join lateral (
  select i.line_no, i.item->>'sku' as sku, i.item->>'item_name' as item_name,
         (i.item->>'qty')::int as qty, replace(t.status, 'CONFIRMED:', '') as status
  from jsonb_array_elements(t.items) with ordinality i(item, line_no)
  where t.status <> 'CONFIRMED:RESOLVED'
  union all
  select r.line_no, r.item->>'sku', r.item->>'item_name', s.qty, s.status
  from jsonb_array_elements(t.item_resolutions) with ordinality r(item, line_no)
  cross join lateral (values ('SOLD',     (r.item->>'sold')::int),
                             ('RETURNED', (r.item->>'returned')::int)) s(status, qty)
  where t.status = 'CONFIRMED:RESOLVED' and s.qty > 0
) x
order by t.id, x.line_no, x.status;
```

`submission_id` + `line_no` + `status` is unique, so use it as the row key.

Compared with the live Sheet, up to REQ-3193:

| | Supabase | Sheet |
|---|---|---|
| Requests | 3,192 | 3,173 |
| Lines | 9,432 | 9,367 |
| SOLD lines | 4,751 | 4,736 |

- Items, quantities and statuses match for **every request except 21**, which wait for an answer from Operations: 19 are missing from the Sheet, and REQ-2754 and REQ-3004 differ. They are listed in the Google Sheet "LOGBOOK - Requests for Operations to confirm (Dec 16, 2026)".
- About 46 more differ only in a time or name. In about 29 the Sheet lacks the last time or name; in the rest someone seems to have typed over it. Supabase has what the bot recorded.
- There is no comparison script in the repo. Match by REQ number, then compare SKU, quantity and status.

### Traps

- **Time zone:** show and group times in `Asia/Manila`.
- **Cancelled requests:** if a request was cancelled after it left PENDING, `stage2_at` and `stage2_by` hold the stage 1 values (15 wrong times, 5 wrong names). Take both from `thread_history`. They are right for all `CONFIRMED:*` requests.
- **Filtering by status:** filter on the line status from the query, not on `threads.status`. Otherwise SOLD misses every split.
- **TOTAL (OUT)**, the number at the top of the Sheet, counts SOLD *lines*, not units. Ask Operations which one they need, and label it.
- **Row limit:** the Supabase API returns a limited number of rows per call, usually 1,000, with no error. Page through results or filter in the database.

---

## What breaks if the Sheet goes away

"TrendeTech Inventory" imports LOGBOOK columns A to K into a hidden tab, then shows three quantities per SKU:

| Column in TOTAL STOCKS | Adds up LOGBOOK lines with status |
|---|---|
| Tech items | TECH |
| Reserved | PENDING |
| Sales Item | TRANSFERRED |

- **Total Sellable on that tab does not use them.** It comes from the file's own INBOUND, OUTBOUND, warehouse and defective numbers.
- **SOLD does not reduce stock.** OUTBOUND is filled separately; under 2% of its last 11,029 rows mention a REQ number.
- A hidden older tab, TOTAL STOCKS (OLD), does subtract TECH. Its result feeds the SKU tab in the LOGBOOK file.
- No other status is counted, so items in TECHTIME or waiting for Ops appear in none of the three columns.
- The SKU tab's stock formulas are wrong. Don't copy them.

Not checked: whether any other file imports the LOGBOOK. Ask Operations before switching it off.

---

## Logins and access

**What exists.** Supabase Auth has 16 email logins, used by the two other apps:
- `rsv` (reservations): `rsv.roster` maps an email to a role and team. `public.rsv_my_role()` returns the role of the signed-in user, or null if they aren't in the roster.
- `trendenex` (receiving sign-offs): 5 members in `trendenex.profiles`. They read requests only through the view `trendenex.tx_requests`, which limits them to their own department.

**Rules for the dashboard:**
- **Only `admin` and `operations` can read requests**, through the rule `dashboard_read`. Don't simply add the `sales` role: half of its logins are TrendeNex staff, who should not see other departments.
- Keep every new access rule (RLS policy) on `threads` and `thread_history` **`for select` only**. A `for all` rule would let people change requests from the browser.
- Create any new view `with (security_invoker = true)`, as the two dashboard views are, or it ignores those rules.
- Use a **publishable key** in the browser, never the service role or a secret key.

**Don't break the other apps:**
- Leave `trendenex.tx_requests` as it is, even though Supabase's security check flags it. It does its own membership check.
- Don't turn off the legacy API keys yet: the reservations page still uses one. The bot and the reservations app's Discord function moved to new secret keys on 2026-12-22. Supabase plans to retire the legacy keys in early 2027.
- PQC (the quality check system) reads the requests in `TECH` through the Edge Function `pqc-open-requests`, and the trigger `tell_pqc_about_tech` on `threads` tells it when a request becomes `TECH`. On beta only so far. Check PQC before renaming the status `TECH` or changing `submission_id` or `thread_id`.
- For live updates, run `alter publication supabase_realtime add table public.threads`. Never drop and recreate that publication: the reservations app uses it.
- `threads` has an old read rule for signed-out visitors, `anon_read_tx`, which matches no rows today. Remove it before launch, after checking the TrendeNex app doesn't need it.

**Testing on beta:** its structure differs from production in places. First add `rsv.roster`, `rsv_my_role()` and a few test logins there.

---

## Suggested order

| Step | Done when |
|---|---|
| 1. **Live since 2026-12-16.** Read-only LOGBOOK page, one row per line. Search REQ number, SKU, item, submitter, notes and Ops note. Filter by status, department and date submitted. Open a request to see its history and Discord link | Operations answers real lookups without the Sheet, and a signed-out visitor and a TrendeNex login both get 0 rows |
| 2. Run beside the Sheet | For two weeks, every difference between the two is explained |
| 3. Move the three stock columns off the Sheet | "TrendeTech Inventory" no longer imports the LOGBOOK |
| 4. Make the Sheet view-only | Nobody needs it for two weeks |
| 5. Remove the sync: the `Sync to Google Sheets` webhook on `threads`, then the Apps Script deployment. Leave the reservations app's webhook on | New requests still work |

Recommended: give the dashboard **its own repository and its own service**. A push to `main` here redeploys the live bot.

If the dashboard later changes statuses, send the change through the bot so Discord stays correct.

## Decisions for the owner

The dashboard went live for `admin` and `operations` only.

1. Should anyone else see it? "Sales sees only their own" needs a new link between logins and submitter names.
2. Does the dashboard replace only the LOGBOOK, or the stock file too? This decides the size of the project.
3. Should proof photos be saved from now on? They exist only as Discord links, which expire. Saving them means copying the files to a new **private** storage bucket; the existing bucket is public.
4. How should Operations correct a mistake in a finished request? Today they type over the Sheet. The dashboard needs a way that records who changed what.
5. How should a duplicate request be marked? Several of the 21 open questions may be duplicates, and Supabase has no field for that.

---

## Unfinished work in this repo

Details and checks are in [GOALS.md](GOALS.md).

- **Bot fixes are on `beta`, not live.** They need a click-through with the test bot, then a merge to `main`. The "Change Status" fix was released early, on 2026-12-16. REQ-2074 and REQ-3145 may still show TECH from before it.
- **The rule that locks finished requests** (`supabase/migrations/`) is only in the beta database. It goes to production *after* the bot fixes, never before. Until then, don't run `supabase db push` on production: it would apply this rule too. Run dashboard SQL on its own in the SQL editor.
- **21 requests wait for Operations.** Their answers may change Supabase, the Sheet or both.
- **The Sheet sync** had its main cause of lost updates fixed on 2026-12-16. Still to prove: a week with none missed. Two earlier losses are unexplained. Never add a LOGBOOK formula or formatting rule that reads a whole column for every row: that was the cause.

Ways of working here: no pull requests (work on `beta`, merge to `main` locally), no Docker, test database changes on beta first,
and never commit keys.
