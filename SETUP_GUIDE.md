# 🚀 Inventory Bot — Beginner Setup Guide

Don't worry if you've never done this before. Every step is explained in plain language.
The whole setup takes about 30–45 minutes.

---

## What you'll need before starting
- A computer running Windows, Mac, or Linux
- An internet connection
- Your Discord server with a `#test-forum` channel already created ✅
- A Google account (Gmail is fine)

---

## PART 1 — Install Node.js on your computer

Node.js is the engine that runs the bot. You only do this once.

1. Go to **https://nodejs.org**
2. Click the big green button that says **"LTS"** (it says "Recommended for most users")
3. Download and run the installer — click Next through all the steps, keep all defaults
4. When it finishes, open a **Terminal** (Mac/Linux) or **Command Prompt** (Windows):
   - **Windows**: Press `Win + R`, type `cmd`, press Enter
   - **Mac**: Press `Cmd + Space`, type `Terminal`, press Enter
5. Type this and press Enter:
   ```
   node --version
   ```
   You should see something like `v22.0.0`. If you do, Node.js is installed. ✅

---

## PART 2 — Put the project files on your computer

1. Download the project from GitHub (**Code → Download ZIP**), unzip it and name the folder `inventory-bot`
2. Put it somewhere easy to find — for example:
   - Windows: `C:\Users\YourName\inventory-bot`
   - Mac: `/Users/YourName/inventory-bot`
3. Open your Terminal / Command Prompt and navigate into that folder:
   ```
   cd C:\Users\YourName\inventory-bot
   ```
   (Replace the path with wherever you put it. On Mac use forward slashes.)
4. Install all the packages the bot needs by running:
   ```
   npm install
   ```
   You'll see a lot of text scroll by — that's normal. Wait for it to finish.
   When you see your cursor blinking again, it's done. ✅

---

## PART 3 — Create your .env file

The `.env` file is where all your secret keys and settings go.
It never gets shared — it stays only on your computer.

1. Inside the `inventory-bot` folder you'll see a file called `.env.beta.example`
2. Make a copy of it, name the copy exactly `.env`, and change `PORT=3001` in it to `PORT=3000`
   - Windows: right-click → Copy → Paste → rename to `.env`
   - Mac: duplicate the file → rename to `.env`
3. Open `.env` with any text editor (Notepad on Windows, TextEdit on Mac)
4. You'll see it looks like this:
   ```
   DISCORD_TOKEN=
   DISCORD_GUILD_ID=
   ...
   ```
5. **Leave it open** — you'll fill it in as you go through the steps below.

---

## PART 4 — Discord Setup

### 4A. Enable Developer Mode in Discord
This lets you copy IDs from Discord (you need this to fill in the .env file).

1. Open Discord
2. Click the **gear icon** ⚙️ at the bottom left (User Settings)
3. Scroll down the left sidebar and click **"Advanced"**
4. Turn on **"Developer Mode"**
5. Close settings

### 4B. Get your Server ID
1. In Discord, find your server name in the top left
2. **Right-click** the server name
3. Click **"Copy Server ID"**
4. Paste that number into your `.env` file:
   ```
   DISCORD_GUILD_ID=paste_the_number_here
   ```

### 4C. Get your Forum Channel ID
1. In Discord, find your `#test-forum` channel in the left sidebar
2. **Right-click** it
3. Click **"Copy Channel ID"**
4. Paste it into your `.env` file:
   ```
   DISCORD_FORUM_CHANNEL_ID=paste_the_number_here
   ```

### 4D. Create your Roles (if you don't have them yet)
The bot needs 4 roles: **Operations**, **Management**, **Sales**, and **TrendeNex** (TrendeNex staff).
If you already have them, skip to step 4E.

1. Click your server name at the top left → **"Server Settings"**
2. Click **"Roles"** in the left sidebar
3. Click the **"+"** button to create a new role
4. Name it **Operations** → Save
5. Repeat for **Management**, **Sales**, and **TrendeNex**

### 4E. Get your Role IDs
1. In Server Settings → Roles, click on the **Operations** role
2. At the top right, you'll see three dots `···` → click it → **"Copy Role ID"**
3. Paste into `.env`:
   ```
   DISCORD_OPS_ROLE_ID=paste_the_number_here
   ```
4. Do the same for **Management** → `DISCORD_MANAGEMENT_ROLE_ID`
5. Do the same for **Sales** → `DISCORD_SALES_ROLE_ID`, and for the **TrendeNex** staff role → `DISCORD_TX_ROLE_ID`

### 4F. Create the Discord Bot
1. Go to **https://discord.com/developers/applications**
2. Log in with your Discord account
3. Click the **"New Application"** button (top right)
4. Give it a name like `Inventory Bot` → click **"Create"**
5. In the left sidebar, click **"Bot"**
6. Scroll down to **"Privileged Gateway Intents"**
7. Turn ON all three:
   - ✅ Presence Intent
   - ✅ Server Members Intent
   - ✅ Message Content Intent
8. Click **"Save Changes"**

### 4G. Get the Bot Token
1. Still on the Bot page, find the **"Token"** section
2. Click **"Reset Token"** → confirm
3. Click **"Copy"** to copy the token
4. Paste it into `.env`:
   ```
   DISCORD_TOKEN=paste_the_token_here
   ```
   > ⚠️ **Keep this secret.** Never share this token with anyone. If you accidentally share it, come back here and click "Reset Token" again.

### 4H. Invite the Bot to your Server
1. In the left sidebar, click **"OAuth2"**
2. Click **"URL Generator"**
3. Under **"Scopes"**, check:
   - ✅ `bot`
   - ✅ `applications.commands`
4. Under **"Bot Permissions"** (scroll down), check:
   - ✅ Send Messages
   - ✅ Read Message History
   - ✅ Manage Threads
   - ✅ Manage Messages
   - ✅ Embed Links
   - ✅ Attach Files
5. Scroll down and copy the **Generated URL**
6. Paste that URL into your browser and press Enter
7. Choose your server from the dropdown → click **"Authorise"**
8. Complete the captcha if it shows one

Your bot should now appear in your server's member list (it will show as offline for now). ✅

---

## PART 5 — Supabase Setup

Supabase is a free database that stores your submission records and your product list.

### 5A. Create a Supabase account and project
1. Go to **https://supabase.com**
2. Click **"Start your project"** → sign up with GitHub or email
3. Click **"New project"**
4. Fill in:
   - **Name**: `inventory-bot` (or anything you like)
   - **Database Password**: make something strong and save it somewhere
   - **Region**: pick the one closest to you
5. Click **"Create new project"**
6. Wait about 1–2 minutes for it to set up (you'll see a loading screen)

### 5B. Get your Supabase keys
1. In your Supabase project, click **"Settings"** (gear icon, bottom left sidebar)
2. Click **"API"**
3. You'll see two things you need:

   **Project URL** — copy it:
   ```
   SUPABASE_URL=paste_the_url_here
   ```

   **Secret key** — go to **Settings → API Keys**, create a **secret key** (it starts with `sb_secret_`), then copy it. Don't use the legacy "service_role" key, Supabase is retiring it:
   ```
   SUPABASE_SERVICE_ROLE_KEY=paste_the_key_here
   ```
   > ⚠️ Keep this key secret — it has full database access.

### 5C. Create the database tables — Step 1 (Requests and staff)
1. In Supabase, click **"SQL Editor"** in the left sidebar
2. Click **"New query"**
3. Open the file `supabase_schema.sql` from your project folder in a text editor
4. Select ALL the text (Ctrl+A / Cmd+A) and copy it
5. Paste it into the Supabase SQL editor
6. Click the green **"Run"** button
7. You should see: `Success. No rows returned` — that means it worked ✅

### 5D. Create the database tables — Step 2 (Products table)
1. Click **"New query"** again in Supabase SQL Editor
2. Open `supabase_products.sql` from your project folder
3. Copy all the text and paste it into the SQL editor
4. Click **"Run"**
5. You should see `Success` again ✅
6. Do the same with `supabase_products_data.sql` — it adds the product list ✅
7. Do the same with each file in `supabase/migrations/`, one at a time, in name order ✅

### 5E. Verify your tables were created
1. Click **"Table Editor"** in the left sidebar
2. You should see the **threads** and **products** tables, among others
3. Click on **products** — you should see the product rows ✅
4. Click on **employees** → **Insert row** and add yourself: `department`, `name` and `discord_id` (your Discord user ID). The form only offers names from this table, and `department` must be exactly one of: Sales, Tech, Operations, TechTime, TrendeNex, Creatives, Marketing, Management

---

## PART 6 — Google Sheets + Apps Script Setup

> **Deprecated (2026-12-22):** requests are now looked up in `inventory-dashboard`. The Sheet sync is kept only until
> the stock file stops importing the LOGBOOK, see [HANDOVER.md](HANDOVER.md#suggested-order).

This is where all submission logs get recorded automatically.

### 6A. Create the Google Sheet
1. Go to **https://sheets.google.com**
2. Click the **"+"** button to create a blank new spreadsheet
3. Click on the tab at the bottom that says **"Sheet1"**
4. **Double-click** it and rename it to exactly: `LOGBOOK`
5. Click on cell **A1** and type these headers across row 1 (one per cell), then copy them into row 2 too (the script reads data from row 3 down):

   | A | B | C | D | E | F | G | H | I | J | K | L |
   |---|---|---|---|---|---|---|---|---|---|---|---|
   | ID | Date / Time | Department | Name | SKU | Item Name | QTY | Notes | Status | Date Completed | Checked By | Ops Note |

6. Save the sheet (it saves automatically in Google Sheets)

### 6B. Open Apps Script
1. In your Google Sheet, click the menu: **Extensions → Apps Script**
2. A new tab will open with a code editor
3. You'll see some existing code like `function myFunction() {}`
4. **Select all of it** (Ctrl+A / Cmd+A) and **delete it**
5. Open `apps-script/Code.gs` from your project folder in a text editor
6. Copy all the text and paste it into the Apps Script editor

### 6C. Set your secret
1. In Apps Script, click **Project Settings** (the gear on the left)
2. Under **Script Properties**, add `WEBHOOK_SECRET` = any long random string you make up. Don't edit the code. Until this is set, the script refuses every call
3. Write down or remember that string — you'll need it in step 6E

### 6D. Save and Deploy
1. Click the **floppy disk icon 💾** (or press Ctrl+S / Cmd+S) to save
2. Click the blue **"Deploy"** button (top right)
3. Click **"New deployment"**
4. Click the **gear icon ⚙️** next to "Select type"
5. Choose **"Web app"**
6. Fill in the settings:
   - **Description**: `Inventory Bot v1`
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
7. Click **"Deploy"**
8. Google will ask you to authorise — click **"Authorise access"**
9. Choose your Google account
10. You may see a warning saying "Google hasn't verified this app" — click **"Advanced"** → **"Go to [your project name] (unsafe)"** → **"Allow"**
    > This is safe — it's your own script accessing your own sheet.
11. After authorising, you'll see a URL that looks like:
    `https://script.google.com/macros/s/ABCDEF.../exec`
12. Click **"Copy"** to copy it

### 6E. Connect Supabase to the sheet
1. In Supabase, go to **Database** → **Webhooks** → create a new webhook
2. Name: `Sync to Google Sheets`, Table: `threads`, Events: **Insert** and **Update**
3. Type: **HTTP Request**, Method: **POST**
4. URL: your Web App URL with `?secret=` and your `WEBHOOK_SECRET` on the end
5. Header: `Content-Type: application/json`
6. Save it

Nothing about the sheet goes in `.env`.

---

## PART 7 — Final .env Check

Open your `.env` file and make sure the lines below are filled in. It should include something like this (with your real values):

```
DISCORD_TOKEN=MTIzNDU2Nzg5...
DISCORD_GUILD_ID=987654321098765432
DISCORD_FORUM_CHANNEL_ID=123456789012345678
DISCORD_OPS_ROLE_ID=111222333444555666
DISCORD_MANAGEMENT_ROLE_ID=222333444555666777
DISCORD_SALES_ROLE_ID=333444555666777888
DISCORD_TX_ROLE_ID=444555666777888999
SUPABASE_URL=https://abcdefghijk.supabase.co
SUPABASE_SERVICE_ROLE_KEY=sb_secret_...
PORT=3000
```

None of the lines shown above should be empty. If one is, go back to the relevant part above. (The `DISCORD_TAG_*`, `DISCORD_ADMIN_USER_IDS` and `DISCORD_PQC_WEBHOOK_ID` lines from the template can stay empty.)

---

## PART 8 — Run the Bot

1. Go back to your Terminal / Command Prompt
2. Make sure you're still inside the `inventory-bot` folder:
   ```
   cd C:\Users\YourName\inventory-bot
   ```
3. Start the bot:
   ```
   npm run dev
   ```
4. Watch the output. Within a few seconds you should see both of these lines:
   ```
   ✅ Discord bot ready as Inventory Bot#1234
   🚀 Server running at http://localhost:3000
   ```
   If you see both of those — **everything is running!** ✅

> If you see an error instead, read the error message and check Part 9 (Troubleshooting) below.

---

## PART 9 — Test Everything

Now let's make sure every part works.

### Test 1: The Form
1. Open your browser and go to: **http://localhost:3000**
2. You should see the "New Submission" form
3. Try searching for a SKU — click the `SKU` field. You should see a dropdown appear with products.
4. Pick one — both SKU and Item Name should fill in automatically.

### Test 2: Submit a Test Entry
1. Fill in the form:
   - Department: Sales
   - Name: pick one from the list (it comes from the `employees` table)
   - Add 2 items from the dropdown
   - Notes: "This is a test"
2. Click **"Submit to Discord"**, then **"Confirm & Submit"**
3. You should see a green success toast with a submission ID like `REQ-001`
4. Go to your Discord server → `#test-forum` channel
5. A new thread should have appeared with your submission details and a status menu ✅
6. Go to your Google Sheet → LOGBOOK tab — new rows should have appeared ✅

### Test 3: Discord Menus
Make sure your Discord account has one of the roles (Ops, Management, or Sales).
To assign a role to yourself:
1. Server Settings → Members → find yourself → click the **"+"** next to your name → add the role

Then in the Discord forum thread:
- **If you have Ops/Management role**: Choose TRANSFERRED from the menu — the request card should update and a new card with the Stage 2 menu should appear
- **If you have Sales role**: After TRANSFERRED, choose SOLD from the Sales menu — a popup should ask for a proof photo (notes are optional). Send it. A proof message should appear in the thread, with a Confirm/Cancel menu for Ops.

---

## PART 10 — Stopping and Restarting

- To **stop** the bot: click in your Terminal and press `Ctrl + C`
- To **start** it again: run `npm run dev` from the `inventory-bot` folder

> **Important**: The bot only runs while your Terminal is open and `npm run dev` is running. If you close the Terminal, the bot stops. This is fine for testing — the live bot is hosted on Railway, see [README.md](README.md#hosting-railway).

---

## PART 11 — Troubleshooting Common Errors

**"Cannot find module..."**
→ You're probably not inside the `inventory-bot` folder. Run `cd path/to/inventory-bot` first, then `npm install`, then `npm run dev`.

**"Error: Used disallowed intents"**
→ Go back to Part 4F and make sure all three Privileged Gateway Intents are turned ON.

**"Invalid token"**
→ Your `DISCORD_TOKEN` in `.env` is wrong or has extra spaces. Go back to Part 4G and copy it again.

**"DISCORD_FORUM_CHANNEL_ID must point to a Forum channel"**
→ The channel ID you used is not a Forum channel. Make sure your `#test-forum` is set to type "Forum" (not Text). Right-click the channel → Edit Channel → check the channel type.

**"Supabase error"**
→ Check that `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are correct and have no extra spaces.

**Form submits but no Discord thread appears**
→ Check your Terminal for error messages. Usually means the Forum Channel ID is wrong.

**Autocomplete doesn't show products**
→ Make sure `supabase_products_data.sql` was run successfully. Go to Supabase → Table Editor → products and check rows exist.

**Apps Script error / Sheets not updating**
→ The webhook URL in Supabase may be wrong, or the secret doesn't match. Check that the URL is your Web App URL and that its `?secret=` matches `WEBHOOK_SECRET` in Apps Script's Script Properties.

---

## You're done! 🎉

Here's a summary of what you set up:

| Component | What it does |
|---|---|
| **Node.js server** | Runs at localhost:3000, handles form submissions |
| **HTML Form** | Lets staff submit inventory items with SKU autocomplete |
| **Discord Bot** | Posts to your #test-forum with menus for Ops and Sales |
| **Supabase** | Stores submission records and your product/SKU list |
| **Google Sheets** | Logs every submission row for record-keeping |

To add or change products, go to Supabase → Table Editor → products.
