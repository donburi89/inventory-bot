# Fix: Discord Button Interaction Timeouts (Railway + Internet Latency)

> **Obsolete (checked 2026-12-22).** This plan was applied on 2026-05-04 (`119e478`) and undone on 2026-05-06 (`fb9a11f`).
> The code does not follow it: `handleButton` reads the database before acknowledging, and there is no 2-second timeout.

## Background

Discord gives your bot exactly **3 seconds** to acknowledge every interaction (button click or modal submit) before it marks it as "Interaction Failed". The 3-second clock starts at Discord's servers — **not** when your Railway bot receives the event. So with a slow Railway ↔ Discord WebSocket connection or a sluggish Supabase query, your handler burns through that budget before it even calls `deferReply()` or `showModal()`.

## Root Causes Found

### 🚨 Critical: DB query fires BEFORE any acknowledgment in the button router

In `handlers/buttons.js` — `handleButton()` (lines 358–368):

```js
// ❌ THIS RUNS BEFORE deferReply/reply/showModal — eats your 3s budget!
if (['s2ops', 'confirm'].includes(stage)) {
  const record = await getThread(submissionId);   // DB query here!
  if (record) { ... }
}
// Only AFTER this does routing happen → handler calls deferReply()
```

If Supabase is slow (1–3s on Railway), the interaction is already dead by the time `handleStage2Ops` or `handleConfirm` calls `deferReply()`.

### ⚠️ High: `handleSplitInitiate` does a DB query before `showModal()`

```js
async function handleSplitInitiate(interaction, ...) {
  // role check...
  const record = await getThread(submissionId);  // ← DB query before showModal!
  // ...
  return interaction.showModal(...);
}
```

You cannot `deferReply()` before `showModal()` — they are mutually exclusive. So this query must complete within the remaining budget.

### ⚠️ High: `handleContinueSplit` same issue

```js
async function handleContinueSplit(interaction, customId) {
  const record = await getThread(realSubmissionId);  // ← DB query before showModal!
  // ...
  return interaction.showModal(...);
}
```

### ⚠️ Medium: `handleOpsNote` DB query before `showModal()`

```js
async function handleOpsNote(interaction, id) {
  const record = await getThread(id);  // ← fetches existing note to pre-fill modal
  return interaction.showModal(opsNoteModal(id, record?.ops_note ?? ''));
}
```

Pre-filling is a nice-to-have, not essential for functionality.

---

## Proposed Changes

### `src/bot/handlers/buttons.js`

#### Fix 1: Remove finalized guard from router → move into individual handlers post-`deferReply()`

**Router** (`handleButton`): Delete lines 358–368 (the guard clause).

**`handleStage2Ops`**: After `await interaction.deferReply(...)`, add:
```js
const record = await getThread(submissionId);
if (record?.status?.startsWith('CONFIRMED') || record?.status === 'CANCELLED') {
  try { await interaction.message.edit({ components: [] }); } catch (e) {}
  return interaction.editReply({ content: '🚫 This request has already been finalized.' });
}
```

**`handleConfirm`**: Same pattern after `await interaction.deferReply(...)`.

#### Fix 2: `handleOpsNote` — show modal immediately, skip pre-fetch

Drop the `getThread()` call. Show modal with empty prefill. This eliminates the DB round-trip before `showModal()`. The ops user types their note fresh (acceptable UX tradeoff vs. reliable interactions).

#### Fix 3: `handleSplitInitiate` — add hard timeout around `getThread()`

Wrap the `getThread()` call in a `Promise.race()` with a 2-second timeout. If the DB is slow, reply with an error message asking the user to try again rather than silently timing out.

```js
let record;
try {
  record = await Promise.race([
    getThread(submissionId),
    new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000)),
  ]);
} catch (e) {
  return interaction.reply({ content: '⚠️ Database is slow right now. Please try again in a moment.', flags: MessageFlags.Ephemeral });
}
```

#### Fix 4: `handleContinueSplit` — same timeout pattern

Same `Promise.race()` with 2-second timeout around `getThread()`.

---

## Verification Plan

### After pushing to GitHub / Railway:
1. Click a Stage 1 Ops button (TRANSFERRED / TECH / CANCELLED) → should defer and process cleanly
2. Click a Stage 2 Ops button (SOLD / RETURNED) → should defer, check finalized status, proceed
3. Click SPLIT button → modal should appear even if DB is slightly slow
4. Click OPS NOTE button → modal should open immediately
5. Click CONFIRM YES / NO → should check finalized status after deferred

### Railway logs to watch:
- No `Unknown Interaction` errors
- No `DiscordAPIError: Interaction has already been acknowledged` errors

> [!IMPORTANT]
> These fixes maximize the chance of acknowledging within 3s even under latency. However, if Railway ↔ Discord WebSocket latency itself is > 3s, no code fix can help — the underlying connection quality must be addressed (e.g., Railway region, bot reconnect handling).
