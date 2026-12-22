# 🚨 Emergency Logbook Manual Operation Guide

> [!WARNING]
> Use this guide **only** when the request form or Bot is completely down (e.g., you see "Interaction Failed" or the form website will not load).

---

## 🛑 Phase 1: During the Outage (For All Staff)

When the automated systems are down, all inventory tracking moves to Discord manually.

### 1. Create a Manual Post
Go to the `#logbook-forum` channel and click **New Post**.

> [!IMPORTANT]
> **Title Format:** `[MANUAL] [Name] - [Department] - [Date]`
> *Example:* `[MANUAL] Eldon - Sales - May 4`

**Message Body:**
List out your items clearly. The Department is not needed here as it is in the title.
```text
SKU: 123456 | Qty: 2
SKU: 987654 | Qty: 1

Notes: Found on the bottom shelf.
```

### 2. Track Your Progress
Since there is no dropdown to use, you must reply to your own thread to log actions:
*   When items are moved, reply: `--- TRANSFERRED ---`
*   When items are sold, reply: `--- SOLD ---`
*   **Photos:** Upload proof photos directly into the thread as a normal message.

> [!TIP]
> **Double-Check SKUs:** Without the system autocomplete, exact spelling is critical!
> **One Thread per Request:** Do not bundle different submissions into one post. Create a new post for each batch.

---

## 🟢 Phase 2: System Recovery (For Staff & Admins)

Once the system is back online, the manual logs must be synchronized back into the permanent records (Supabase, shown on the inventory dashboard).

### Option A: Small Outages (1-2 threads)
*Best for Staff to quickly handle their own submissions.*

1.  Open the request form.
2.  Fill out the form exactly as you did in your manual thread.
3.  Submit to let the bot create a **new official thread**.
4.  Ask Operations to choose `TRANSFERRED` in the new thread. Sales then chooses `SOLD`, `RETURNED` or `SPLIT` and uploads the proof again. For TrendeNex, TrendeNex chooses `RECEIVED` with a photo and Operations confirms. For other departments, Operations chooses the result.
5.  **Delete** your old manual thread to avoid confusion.

### Option B: Large Outages (Many threads)
*To be performed by the System Admin.*

> [!CAUTION]
> **Do NOT manually type into the Google Sheet.** It is redundant and will cause duplicate or incorrectly formatted entries. Supabase handles this automatically.

1.  **Staff:** Leave your manual threads as they are.
2.  **Admin:** Review the manual threads and enter the data directly into the **Supabase Table Editor**.
3.  **Automatic Sync:** Once the Admin saves the row in Supabase, the system's webhooks will automatically push it to Google Sheets. A new row always arrives there as PENDING, so save it as PENDING first, then set the real status in a second save. For a split, fill in `item_resolutions` in that same second save.
