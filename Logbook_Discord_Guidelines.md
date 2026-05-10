# 📘 Logbook Operational Guidelines & Protocols
Standard Operating Procedures for inventory requests and lifecycle management.

> ### ✨ Core Principle
> Every request begins digitally via the HTML Form. Physical movement follows the digital record. 
> **For Sales: No photo proof, no movement.**

---

## 📊 Departmental Access Matrix
Permissions are strictly enforced based on department.

### 💼 Sales Department
*   **Allowed Actions:** Sold, Returned
*   **Sunday Special:** Transferred (Sundays Only)
*   **Mandatory:** Photo Proof is required for **ALL** actions.
*   **Approval:** Requires Operations Approval (Except Sunday Stage 1).

### 🛠️ Operations
*   **Allowed Actions:** All Assignment & Resolution buttons, Overrides, & Finalization.
*   **Approval:** **Instant Approval** (Operations is the final authority).

---

## 🔄 Step-by-Step Flow

1️⃣ **HTML Form Request**
All requests must first be submitted through the HTML form to generate a #logbook-forum thread.

2️⃣ **Assignment Stage**
Assign status (e.g., Transferred / TechTime). 
*Note: Sales must attach photo proof for Transferred on Sundays.*

3️⃣ **Resolution Stage**
*   **Sales:** Click Sold/Returned & upload evidence. **Awaits Ops approval.**
*   **Other Depts:** Ops handles resolution directly.

4️⃣ **Final Step**
Operations must approve and close the ticket — including Sunday submissions (approved the next day).

---

## ☀️ The "Sunday Exception" Protocol
*Operations is unavailable on Sundays. Sales is granted temporary permissions:*

🔹 **Stage 1 (Assignment):** Sales can click **TRANSFERRED** themselves with photo proof (**Approved immediately**, no Ops needed).
🔹 **Stage 2 (Resolution):** Sales clicks Sold/Returned/Split + photo proof. **Ops will approve the following day.**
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
*   Clicking Sold/Returned buttons if you aren't Sales or Ops.
*   Returning incomplete quantities to Operations (Tech).

---

# 🚨 EMERGENCY MANUAL OPERATIONS
*Use this protocol ONLY if the Bot or Dashboard is completely down.*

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
Since there are no buttons, reply to your own thread to log actions:
*   Reply: `--- TRANSFERRED ---` when moving items.
*   Reply: `--- SOLD ---` when items are sold.
*   **Photos:** Upload proof photos directly into the thread as normal messages.

---

## 🟢 Phase 2: System Recovery (Backfilling)
*Once the system is back online, manual logs must be synced.*

### For Staff (1-2 threads):
1.  Open the **Web Dashboard Form**.
2.  Fill it out exactly like your manual thread and submit.
3.  In the **new** official thread, click the buttons until the status matches reality.
4.  **Delete** your old manual thread.

### For Admins (Large Outages):
1.  **Staff:** Leave manual threads as they are.
2.  **Admin:** Review manual threads and enter data directly into **Supabase**.
3.  **Automatic Sync:** The system will automatically push data from Supabase to Google Sheets.

