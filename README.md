# 📦 Inventory Discord Bot

A full-stack inventory tracking system with an HTML submission form, Discord bot (forum posts + step dropdowns, buttons and modals), Supabase database, and Google Sheets logging.

> **Status: live in production on [Railway](https://railway.com).** Every push to `main` redeploys automatically. See [Hosting (Railway)](#hosting-railway).

> **Google Sheets is deprecated (decided 2026-12-22).** Going forward, requests are looked up in
> [`inventory-dashboard`](https://github.com/donburi89/inventory-dashboard) (private repo), and new features go there, not into the LOGBOOK Sheet.
> **Don't switch the Sheet sync off yet:** the stock file "TrendeTech Inventory" still imports the LOGBOOK.
> Remaining steps: [HANDOVER.md](HANDOVER.md#suggested-order).

---

## Architecture Overview

```
Browser Form  →  POST /api/submit  →  Express Server + Discord Bot  (one Railway service)
                                           │
                              ┌────────────┴────────────┐
                              ▼                         ▼
                         Discord Forum              Supabase
                         (thread + menus)           (threads table)
                                                        │  Database Webhook
                                                        ▼
                                                   Google Sheets
                                                   (Apps Script)
```

---

## Hosting (Railway)

The bot and the form run as one Node process on Railway.

| | |
|---|---|
| Project / service | `inventory-system` / `inventory-bot` |
| Environment | `production` |
| Source | GitHub `donburi89/inventory-bot`, branch `main` (auto-deploy on push) |
| Region | Southeast Asia (Singapore), 1 replica |
| Build | Railpack (detects Node, runs `npm install`, starts with `npm start`) |
| Port | Railway sets `PORT`; the app reads it (`src/index.js`) |
| Public URL | Railway-generated domain, shown under the service's **Settings → Networking** |

### Deploying a change
1. Test it locally against the beta bot first (see [README_BETA.md](README_BETA.md)).
2. Merge `beta` into `main` locally and push (no pull requests).
3. Railway builds and swaps in the new deployment. Watch it under the service's **Deployments** tab.

### Environment variables
Set in Railway under the service's **Variables** tab, not in a file. Changing a variable triggers a redeploy.

| Variable | Used for |
|---|---|
| `DISCORD_TOKEN` | Bot login |
| `DISCORD_GUILD_ID` | Your server |
| `DISCORD_FORUM_CHANNEL_ID` | Forum channel where submissions are posted |
| `DISCORD_OPS_ROLE_ID`, `DISCORD_MANAGEMENT_ROLE_ID`, `DISCORD_SALES_ROLE_ID`, `DISCORD_TX_ROLE_ID` | Button permissions (TX = TrendeNex staff) |
| `DISCORD_TAG_PENDING_ID`, `DISCORD_TAG_SALES_ID`, `DISCORD_TAG_TECH_ID`, `DISCORD_TAG_TECHTIME_ID`, `DISCORD_TAG_DONE_ID` | Forum tags per status |
| `DISCORD_ADMIN_USER_IDS` | Comma-separated users who get admin DMs |
| `DISCORD_PQC_WEBHOOK_ID` | ID of the webhook that posts PQC's "Claimed in PQC" cards: the number in its address, right after `/webhooks/`. Never the whole address, it is a secret. Empty: no "Claimed By" box on the request card |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Database |

`PORT` is provided by Railway; don't set it yourself.

### Logs, restarts, rollbacks
- **Logs**: service → **Deployments** → pick a deployment → **View logs**. A healthy start prints `🚀 Server running at ...`.
- **Restart**: on the active deployment, use **Restart** (no rebuild).
- **Roll back**: on an earlier successful deployment, use **Redeploy** / **Rollback**. Don't go back to a version from before the dropdowns: it can't read posts with the new cards, so those requests get stuck. Fix forward instead.

If the bot is down, follow [EMERGENCY_GUIDE.md](EMERGENCY_GUIDE.md) for manual logbook operation.

---

## Prerequisites

- Node.js 20+
- A Discord server where you have Admin rights
- A Supabase project (free tier works)
- A Google account with access to Google Sheets

---

## Step 1 — Discord Setup

### 1a. Create the Bot
1. Go to https://discord.com/developers/applications → **New Application**
2. Navigate to **Bot** → click **Add Bot**
3. Under **Privileged Gateway Intents**, enable:
   - ✅ Server Members Intent
   - ✅ Message Content Intent
4. Click **Reset Token** → copy and save the token → `DISCORD_TOKEN`
5. Go to **OAuth2 → URL Generator**:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Send Messages`, `Read Message History`, `Manage Threads`, `Manage Messages` (to delete PQC's older claim cards), `Embed Links`, `Attach Files`
6. Open the generated URL and invite the bot to your server

### 1b. Enable Developer Mode & Copy IDs
In Discord: **Settings → Advanced → Developer Mode ON**

- **Guild ID**: Right-click your server name → Copy Server ID → `DISCORD_GUILD_ID`
- **Forum Channel ID**: Create a Forum channel (e.g. `#inventory-log`), right-click it → Copy Channel ID → `DISCORD_FORUM_CHANNEL_ID`
- **Role IDs**: Server Settings → Roles → right-click each role → Copy Role ID
  - `DISCORD_OPS_ROLE_ID`
  - `DISCORD_MANAGEMENT_ROLE_ID`
  - `DISCORD_SALES_ROLE_ID`
  - `DISCORD_TX_ROLE_ID`

---

## Step 2 — Supabase Setup

1. Go to https://supabase.com → create a new project
2. Note your **Project URL** → `SUPABASE_URL`
3. Go to **Settings → API Keys** → create a **secret key** (`sb_secret_...`) → `SUPABASE_SERVICE_ROLE_KEY`. Don't use the legacy `service_role` key: Supabase is retiring it
4. In **SQL Editor**, run these in order: `supabase_schema.sql`, `supabase_products.sql`, `supabase_products_data.sql`, then each file in `supabase/migrations/` in name order
5. In **Table Editor**, add your staff to `employees` (`department`, `name`, `discord_id`): the form offers these names. `department` must be exactly one of: Sales, Tech, Operations, TechTime, TrendeNex, Creatives, Marketing, Management

> These steps are for a **new** project. Never run `supabase db push` on the live database: apply a change there as one file on its own in the SQL Editor.

---

## Step 3 — Google Sheets via Apps Script

No Google Cloud Console. No service accounts. No JSON keys.

### 3a. Create the Spreadsheet
1. Create a new Google Sheet
2. Rename the first tab to: `LOGBOOK`
3. Add these headers in row 2 (the script treats rows 1 and 2 as headers):
   ```
   A: ID  B: Date and time  C: Department  D: Name  E: SKU  F: Item name  G: QTY  H: Notes  I: Status  J: Date completed  K: Checked by  L: Ops note
   ```

### 3b. Add the Apps Script
1. In your Sheet, go to **Extensions → Apps Script**
2. Delete any existing code in `Code.gs`
3. Paste the entire contents of `apps-script/Code.gs` from this project, unchanged (it holds no secrets)
4. Go to **Project Settings** (gear) → **Script Properties** → add `WEBHOOK_SECRET` = a long random string you choose.
   Until it is set, the script refuses every call.
5. Click **Save** (floppy disk icon)

### 3c. Deploy as a Web App
1. Click **Deploy → New Deployment**
2. Click the gear icon next to "Type" → select **Web App**
3. Set:
   - **Execute as**: Me
   - **Who has access**: Anyone
4. Click **Deploy** → copy the Web App URL

### 3d. Configure Supabase Webhook
1. Go to your Supabase Dashboard → **Database** → **Webhooks**
2. Click **Create Webhook**
3. Set Name: `Sync to Google Sheets`
4. Set Table: `threads`
5. Select Events: `Insert` and `Update`
6. Set Type: `HTTP Request`
7. Set HTTP Method: `POST`
8. Set URL: Paste your Apps Script Web App URL and append `?secret=` plus your `WEBHOOK_SECRET`
   - Example: `https://script.google.com/macros/s/YOUR_ID/exec?secret=YOUR_WEBHOOK_SECRET`
9. Set Headers: Add `Content-Type: application/json`
10. Click **Create Webhook**

> ⚠️ To release a change to Code.gs, use **Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy**.
> This keeps the same URL. "New deployment" creates a new URL that the Supabase webhook doesn't call.
>
> Before releasing, run `node apps-script/check.js apps-script/Code.gs`: it replays real webhook sequences against a fake sheet.

---

## Step 4 — Local Setup

Production runs on Railway (see [Hosting](#hosting-railway)). These steps are for developing on your own machine.

```bash
cd inventory-bot
npm install
```

Create `.env` (or `.env.beta` for the test bot) with the variables listed under [Environment variables](#environment-variables).

> ⚠️ Don't run locally with the **production** `DISCORD_TOKEN` while Railway is live: two copies of the bot would both answer the same buttons. Use the beta bot and `npm run dev:beta` instead.

---

## Step 5 — Run Locally

```bash
npm run dev:beta   # test bot, reads .env.beta (auto-restart)
npm run dev        # reads .env (auto-restart)
npm start          # what Railway runs
```

Open http://localhost:3000 to see the form (with `.env.beta.example`, `PORT` is 3001: http://localhost:3001).

---

## Step Permission Matrix

| Choice | Ops/Management | Sales |
|---|---|---|
| TRANSFERRED (Stage 1) | ✅ Direct (no proof) | ✅ Only on a Sunday, on a Sales request submitted on a Sunday, modal required |
| TECH (not on Sales requests) | ✅ | ❌ |
| TECHTIME | ✅ | ❌ |
| CANCELLED | ✅ | ❌ |
| SOLD | ✅ Direct, not on Sales requests | ✅ Modal required |
| RETURNED | ✅ Direct, not on Sales requests | ✅ Modal required |
| REPAIRED | ✅ Direct, not on Sales requests | ❌ |
| SPLIT (some sold, some returned) | ❌ | ✅ Modal required |
| SOLD after TECH | ❌ not offered | ❌ |
| Change Status | ✅ not on Sales requests (reverts to Stage 1) | ❌ |
| Confirm / Cancel | ✅ | ❌ |

TrendeNex requests differ: Ops can only choose TRANSFERRED or CANCELLED, then TrendeNex (`DISCORD_TX_ROLE_ID`) chooses RECEIVED with proof, and Ops chooses Confirm or Cancel on that proof.

---

## Status Flow

```
PENDING
  │
  ├─ Ops chooses CANCELLED ─────────────► CANCELLED (closed)
  │
  └─ Ops chooses TRANSFERRED / TECH / TECHTIME
        │
        ├─ Not Sales or TrendeNex: Ops chooses SOLD / RETURNED / REPAIRED ─► CONFIRMED:[ACTION]
        │
        └─ Sales chooses SOLD / RETURNED / SPLIT, or TrendeNex chooses RECEIVED (with proof modal)
              │
              ▼
           [ACTION]_PENDING  (SPLIT is saved as RESOLVED)
              │
              ├─ Ops: Confirm ──────────► CONFIRMED:[ACTION]  (Sheets updated)
              └─ Ops: Cancel ───────────► REJECTED_BY_OPS, proof menu restored
```

---

## File Structure

```
inventory-bot/
├── apps-script/
│   ├── Code.gs                   # Sheets sync web app (paste into the LOGBOOK sheet's Apps Script)
│   ├── appsscript.json           # Its manifest
│   └── check.js                  # Replay test: node apps-script/check.js apps-script/Code.gs
├── supabase/migrations/          # Database changes, each run in the SQL Editor (no db push on live)
├── test/                         # Checks for PQC's claims and the steps in a post: npm test
├── src/
│   ├── index.js                  # Express app + bot startup (reads PORT)
│   ├── bot/
│   │   ├── client.js             # Login, forum post logic
│   │   ├── discord-client.js     # Shared Discord client
│   │   ├── interactions.js       # Routes buttons/modals to handlers/
│   │   ├── handlers/             # buttons.js, modals.js
│   │   ├── messages.js           # Card + step menu builders
│   │   ├── columns.js            # Aligned columns on the request card
│   │   ├── claims.js             # PQC's claims and steps, from its cards in the post
│   │   ├── modals.js             # Modal definitions
│   │   ├── permissions.js        # Role checks
│   │   ├── thread-title.js       # Thread titles + forum tags
│   │   ├── sunday-mode.js        # Sunday sales flow
│   │   ├── admin-notify.js       # Admin DMs
│   │   └── utils/helpers.js
│   ├── routes/
│   │   ├── submit.js             # POST /api/submit
│   │   ├── products.js           # Product lookup for the form
│   │   └── employees.js          # Employee lookup for the form
│   └── services/
│       └── supabase.js           # DB read/write
├── public/
│   └── index.html                # Submission form
├── scripts/                      # import-products, sync-discord-ids
├── supabase_schema.sql           # Base database schema, for a new project
├── supabase_products*.sql        # Product table + data
└── package.json
```

Other `.sql` files are kept out of git (see `.gitignore`). Secrets never go in the repo: the Apps Script reads its secret from Script Properties.
