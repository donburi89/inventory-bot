# 📦 Inventory Discord Bot

A full-stack inventory tracking system with an HTML submission form, Discord bot (forum posts + interactive buttons/modals), Supabase database, and Google Sheets logging.

---

## Architecture Overview

```
Browser Form  →  POST /api/submit  →  Express Server
                                           │
                              ┌────────────┼────────────┐
                              ▼            ▼            ▼
                         Discord Bot   Supabase    Google Sheets
                       (Forum thread)  (Registry)  (Apps Script)
```

---

## Prerequisites

- Node.js 18+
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
   - Bot Permissions: `Send Messages`, `Read Message History`, `Manage Threads`, `Embed Links`, `Attach Files`
6. Open the generated URL and invite the bot to your server

### 1b. Enable Developer Mode & Copy IDs
In Discord: **Settings → Advanced → Developer Mode ON**

- **Guild ID**: Right-click your server name → Copy Server ID → `DISCORD_GUILD_ID`
- **Forum Channel ID**: Create a Forum channel (e.g. `#inventory-log`), right-click it → Copy Channel ID → `DISCORD_FORUM_CHANNEL_ID`
- **Role IDs**: Server Settings → Roles → right-click each role → Copy Role ID
  - `DISCORD_OPS_ROLE_ID`
  - `DISCORD_MANAGEMENT_ROLE_ID`
  - `DISCORD_SALES_ROLE_ID`

---

## Step 2 — Supabase Setup

1. Go to https://supabase.com → create a new project
2. Note your **Project URL** → `SUPABASE_URL`
3. Go to **Settings → API** → copy the **service_role** key → `SUPABASE_SERVICE_ROLE_KEY`
4. Go to **SQL Editor** → paste contents of `supabase_schema.sql` → Run

---

## Step 3 — Google Sheets via Apps Script

No Google Cloud Console. No service accounts. No JSON keys.

### 3a. Create the Spreadsheet
1. Create a new Google Sheet
2. Rename the first tab to: `LOGBOOK`
3. Add these headers in row 1:
   ```
   A: ID  B: Date  C: Time  D: Department  E: Name  F: SKU  G: QTY  H: Notes  I: Status
   ```

### 3b. Add the Apps Script
1. In your Sheet, go to **Extensions → Apps Script**
2. Delete any existing code in `Code.gs`
3. Paste the entire contents of `apps-script/Code.gs` from this project
4. Change the `SECRET` variable at the top to any random string you choose
   (e.g. `var SECRET = 'my-super-secret-123';`)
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
8. Set URL: Paste your Apps Script Web App URL and append `?secret=my-super-secret-123` (matching the `SECRET` in `Code.gs`)
   - Example: `https://script.google.com/macros/s/YOUR_ID/exec?secret=my-super-secret-123`
9. Set Headers: Add `Content-Type: application/json`
10. Click **Create Webhook**

> ⚠️ Any time you edit Code.gs, you must create a **New Deployment** (not "Manage deployments") for changes to take effect.

---

## Step 4 — Project Setup

```bash
cd inventory-bot
npm install
cp .env.example .env
# Fill in all values in .env
```

---

## Step 5 — Run

```bash
npm run dev    # development (auto-restart)
npm start      # production
```

Open http://localhost:3000 to see the form.

---

## Button Permission Matrix

| Button | Ops/Management | Sales |
|---|---|---|
| TRANSFERRED (Stage 1) | ✅ Direct (no proof) | ✅ Modal required |
| TECH | ✅ | ❌ |
| TECHTIME | ✅ | ❌ |
| CANCELLED | ✅ | ❌ |
| SOLD | ❌ | ✅ Modal required |
| RETURNED | ❌ | ✅ Modal required |
| REPAIRED | ❌ | ✅ Modal required |
| Change Status | ✅ (reverts to Stage 1) | ❌ |
| Confirm / Cancel | ✅ | ❌ |

---

## Status Flow

```
PENDING
  │
  ├─ Ops clicks directly ──────────────► TRANSFERRED / TECH / TECHTIME / CANCELLED
  │                                           │
  │                                           ▼
  │                                      Stage 2 buttons shown
  │
  └─ Sales clicks (with proof modal)
        │
        ▼
   PENDING CONFIRMATION: [ACTION]
        │
        ├─ Ops: Confirm ────────────────► CONFIRMED: [ACTION]  (Sheets updated)
        └─ Ops: Cancel ─────────────────► Stage 2 buttons restored
```

---

## File Structure

```
inventory-bot/
├── apps-script/
│   └── Code.gs                   # Paste into Google Apps Script editor
├── src/
│   ├── index.js                  # Express app + bot startup
│   ├── bot/
│   │   ├── client.js             # Discord client, forum post logic
│   │   ├── interactions.js       # Button + modal handlers
│   │   ├── messages.js           # Embed + button row builders
│   │   ├── modals.js             # Modal definitions
│   │   └── permissions.js        # Role checks
│   ├── routes/
│   │   └── submit.js             # POST /api/submit
│   └── services/
│       └── supabase.js           # DB read/write
├── public/
│   └── index.html                # Submission form
├── supabase_schema.sql           # Run once in Supabase SQL Editor
├── .env.example                  # Copy to .env and fill in
└── package.json
```
