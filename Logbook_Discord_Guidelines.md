# 📘 Logbook Operational Guidelines & Protocols
Standard Operating Procedures for inventory requests and lifecycle management.

> ### ✨ Core Principle
> Every request begins digitally via the HTML Form. Physical movement follows the digital record. 
> **For Sales: No photo proof, no movement.**

---

## 📊 Departmental Access Matrix
Permissions are strictly enforced based on department.

### 💼 Sales Department
*   **Allowed Actions:** Sold, Returned, Split
*   **Sunday Special:** Transferred (Sundays Only)
*   **Mandatory:** Photo Proof is required for **ALL** actions.
*   **Approval:** Requires Operations Approval (Except Sunday Stage 1).

### 🛠️ Operations
*   **Allowed Actions:** Assignment steps, results for non-Sales requests except TrendeNex, Change status on non-Sales requests, and confirming or rejecting Sales and TrendeNex proof.
*   **Approval:** **Instant Approval** (Operations is the final authority).

---

## 🧭 How a Request Post Works

*   **Top card:** the request itself, with the items, notes and current status.
*   **Claimed By (green box under the top card):** which Technicians claimed units in PQC, how many each, and when that last changed. The bot fills it in by itself. No box means nobody has claimed yet. Below, only PQC's newest "Claimed in PQC" card stays: the bot deletes the older ones.
*   **Units given (Operations, only in TECH):** choosing TECH already says that you gave the units. When some units came back and another Technician claimed them, choose **Units given** when you hand them over. PQC waits for it.
*   **Everyone unclaimed:** the request goes back to PENDING by itself, and the bot tags Operations. Choose TECH again when you give the units to the next Technician.
*   **Coloured cards below it:** one for each update. The name and date are on the last line.
*   **Dropdown:** there is only one in the post. For a new request, or one that is back to PENDING, it is on the top card. After that, it is on the latest step card. Each choice explains what it does.
*   **Finished steps stay readable:** when a step is done, its card loses its dropdown but stays in the post, so you can see who did what and when.
*   **Tags:** the card tags the team that has to act next (Sales, Operations or TrendeNex).

**Card colours**
*   🟡 Yellow: TRANSFERRED
*   🟣 Purple: TECH
*   🔵 Blue: TECHTIME
*   🟠 Orange: proof sent, waiting for Ops
*   🔴 Red: proof rejected, or back to PENDING
*   ✅ Green: confirmed and closed
*   🛑 Grey: cancelled, and Ops notes

> **Final means final.** Once a request is confirmed or cancelled, it can't be reopened. Operations can still add a note with **Add Ops Note** on the last card, for example why it was cancelled. Choices marked "Final, can't be undone" close the request right away.

> **Post titles can be up to 10 minutes late.** Discord limits how often a title can change. The top card is always up to date.

---

## 🔄 Step-by-Step Flow

1️⃣ **HTML Form Request**
All requests must first be submitted through the HTML form to generate a #logbook-forum thread.

2️⃣ **Assignment Stage**
Operations chooses a status from the dropdown (e.g., Transferred / TechTime). Sales requests can't go to TECH. 
*Note: Sales must attach photo proof for Transferred on Sundays.*

3️⃣ **Resolution Stage**
*   **Sales:** Choose SOLD, RETURNED or SPLIT from the dropdown & upload photo proof. **Awaits Ops approval.**
*   **Split:** type how many were sold and returned for each item, like `2 Sold, 1 Returned`, then press **Upload Proof to Finish**. With more than 5 items, press **Continue** to fill in the next ones first. Ops sees the numbers as a table.
*   **Proof rejected?** Sales is tagged. Check the proof and send it again from the new card.
*   **Sent the wrong proof?** Ask Operations to choose **Cancel**, then send it again.
*   **TrendeNex:** Ops chooses **TRANSFERRED** once the items are with the rider. When they arrive, TrendeNex chooses **RECEIVED** and uploads photo proof. Ops checks the photo and confirms.
*   **Other Depts:** Ops handles resolution directly. Items back from TECH can only be RETURNED or REPAIRED, not SOLD.

4️⃣ **Final Step**
Operations chooses **Confirm** to close the ticket, or **Cancel** to reject the proof and send it back to Sales (or to TrendeNex, for its own requests). This includes Sunday submissions (approved the next day).

---

## ☀️ The "Sunday Exception" Protocol
*Operations is unavailable on Sundays. Sales is granted temporary permissions:*

🔹 **Stage 1 (Assignment):** Sales can press the **TRANSFERRED** button themselves with photo proof (**Approved immediately**, no Ops needed). The button is only on requests submitted that Sunday.
🔹 **Stage 2 (Resolution):** Sales chooses Sold/Returned/Split + photo proof. **Ops will approve the following day.**
🔹 **Shelf Access:** Sales is permitted to pull items directly from the shelf (PROHIBITED on weekdays).
🔹 **Return Box:** DO NOT return items to the shelf. Use the designated box next to the Aircon.
🔹 **Re-borrowing:** You must get items from the shelf, not the return box (unless it is the last stock).

---

## 🛠️ Technical Department Rules
*   **Return Completeness:** Tech must return the **exact total quantity** received. 
    *   *Example: If 10 units are sent and 4 are broken, return all 10 (6 fixed + 4 broken).*
*   **Forum Communication:** Operations will provide a **Tech Forum Link** in the thread so Sales can monitor status.
*   **Follow-ups:** Always tag `@Operations` for immediate attention.

---

## ✅ Do's and Don'ts

### ✅ Allowed
*   Submit ALL requests via HTML Form first.
*   Tag Operations for urgent follow-ups in the forum.
*   **Sales:** Provide clear photo proof for every action.
*   **Sales (Sundays):** Return items to the AC box.

### ❌ Prohibited
*   Creating manual threads without using the HTML Form.
*   **Sales:** Returning items directly to the shelf.
*   Choosing Sold/Returned if you aren't Sales or Ops.
*   Returning incomplete quantities to Operations (Tech).

---

# 🚨 EMERGENCY MANUAL OPERATIONS
*Use this protocol ONLY if the Bot or HTML Form is completely down.*

## 🛑 Phase 1: During the Outage (For All Staff)
When automated systems are down, all tracking moves to Discord manually.

### 1. Create a Manual Post
Go to `#logbook-forum` and click **New Post**.

> **⚠️ Title Format:** `[MANUAL] [Name] - [Department] - [Date]`
> *Example:* `[MANUAL] Eldon - Sales - May 4`

**Message Body:**
```text
SKU: 123456 | Qty: 2
SKU: 987654 | Qty: 1

Notes: Manual entry due to system outage.
```

### 2. Track Your Progress
Since there is no dropdown, reply to your own thread to log actions:
*   Reply: `--- TRANSFERRED ---` when moving items.
*   Reply: `--- SOLD ---` when items are sold.
*   **Photos:** Upload proof photos directly into the thread as normal messages.

---

## 🟢 Phase 2: System Recovery (Backfilling)
*Once the system is back online, manual logs must be synced.*

### For Staff (1-2 threads):
1.  Open the **HTML Form**.
2.  Fill it out exactly like your manual thread and submit.
3.  Ask Operations to choose TRANSFERRED in the **new** official thread. Sales then chooses SOLD, RETURNED or SPLIT and uploads the proof again. For TrendeNex, TrendeNex chooses RECEIVED with a photo and Operations confirms. For other departments, Operations chooses the result.
4.  **Delete** your old manual thread.

### For Admins (Large Outages):
1.  **Staff:** Leave manual threads as they are.
2.  **Admin:** Review manual threads and enter data directly into **Supabase**.
3.  **Automatic Sync:** The system will automatically push data from Supabase to Google Sheets.

