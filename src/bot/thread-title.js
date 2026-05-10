/**
 * Thread title helpers with retry queue.
 *
 * Discord rate-limits thread renames to ~2 per 10 minutes per thread.
 * If a rename times out (rate-limited), we schedule a retry 10 minutes later.
 * If a new status comes in while a retry is pending, the new status replaces
 * the queued one — we always sync to the latest status, never an outdated one.
 */
const { client }    = require('./discord-client');
const { getThread } = require('../services/supabase');

const RENAME_TIMEOUT_MS = 5000;          // How long to wait before considering a rename stuck
const RETRY_DELAY_MS    = 10 * 60 * 1000; // 10 minutes — matches Discord's cooldown
const MAX_ATTEMPTS      = 3;              // Up to 3 tries (i.e. up to ~30 min total before giving up)

// In-memory map: submissionId → { timeout, status, attempt }
// One pending retry per submission max.
const pendingRetries = new Map();

function isClosedStatus(status) {
  return String(status).startsWith('CONFIRMED:') || String(status) === 'CANCELLED';
}

function buildThreadTitle({ status, name, department, date, submissionId }) {
  const rawStatus  = String(status);
  const safeStatus = rawStatus.replace(/:/g, ' ');
  // Closed = any CONFIRMED:* state (SOLD/RETURNED/REPAIRED/RESOLVED) + CANCELLED.
  // Everything else (PENDING, *_PENDING, REJECTED_BY_OPS, mid-Sunday TRANSFERRED) is in progress.
  const s = rawStatus.toUpperCase();
  let prefix = '🔴 '; // Default for PENDING and other in-progress states
  if (isClosedStatus(s) || s === 'CANCELLED') {
    prefix = '✅ ';
  } else if (s === 'TECH') {
    prefix = '🟣 ';
  } else if (s === 'TECHTIME') {
    prefix = '🔵 ';
  } else if (s === 'TRANSFERRED' || s.endsWith('_PENDING') || s === 'TRANSFERRED_SUNDAY' || s === 'REJECTED_BY_OPS') {
    prefix = '🟡 ';
  }

  const title  = `${prefix}[${safeStatus}] ${name} - ${department} - ${date} [${submissionId}]`;
  return title.length <= 100 ? title : title.substring(0, 97) + '...';
}

// All five tag env vars — order matters: we use this set for filtering.
const TAG_ENV_KEYS = [
  'DISCORD_TAG_PENDING_ID',
  'DISCORD_TAG_SALES_ID',
  'DISCORD_TAG_TECH_ID',
  'DISCORD_TAG_TECHTIME_ID',
  'DISCORD_TAG_DONE_ID',
];

/**
 * Returns the single forum-tag ID that should be applied for a given status.
 * Tags are mutually exclusive — only one is active at a time.
 *
 * Mapping:
 *   PENDING                        → 🔴 Pending
 *   TRANSFERRED / *_PENDING (Sales)→ 🟡 Sales
 *   TECH                           → 🟣 Tech
 *   TECHTIME                       → 🔵 TechTime
 *   CONFIRMED:* / CANCELLED        → ✅ Done
 */
function tagIdForStatus(status) {
  const s = String(status).toUpperCase();

  if (isClosedStatus(s) || s === 'CANCELLED')           return process.env.DISCORD_TAG_DONE_ID;
  if (s === 'TECHTIME')                                 return process.env.DISCORD_TAG_TECHTIME_ID;
  if (s === 'TECH')                                     return process.env.DISCORD_TAG_TECH_ID;
  if (s === 'TRANSFERRED' || s.endsWith('_PENDING') || s === 'TRANSFERRED_SUNDAY' || s === 'REJECTED_BY_OPS')
    return process.env.DISCORD_TAG_SALES_ID;
  // Default (new post, PENDING, or anything unrecognized)
  return process.env.DISCORD_TAG_PENDING_ID;
}

// Returns an array with exactly one tag ID, or [] if not configured.
function tagsForStatus(status) {
  const tagId = tagIdForStatus(status);
  return tagId ? [tagId] : [];
}

// All configured tag IDs (used to strip old tags before applying the new one).
function allConfiguredTagIds() {
  return TAG_ENV_KEYS.map(k => process.env[k]).filter(Boolean);
}

async function applyTagsForStatus(thread, status, submissionId) {
  const desired = tagsForStatus(status);
  if (desired.length === 0) return; // tag not configured — skip silently

  // Build the new tag list: keep any tags that aren't part of our managed set,
  // then add the one desired tag. This ensures mutual exclusivity.
  const managed = new Set(allConfiguredTagIds());
  const current = thread.appliedTags ?? [];
  const kept    = current.filter(t => !managed.has(t)); // preserve non-managed tags
  const final   = [...kept, ...desired];

  const same = current.length === final.length && final.every(t => current.includes(t));
  if (same) return;

  try {
    await thread.setAppliedTags(final);
    console.log(`🏷️  [${submissionId}] Applied tag for status: ${status}`);
  } catch (err) {
    console.error(`❌ [${submissionId}] Tag update failed:`, err.message || err);
  }
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout after ${ms}ms: ${label}`)), ms)
    ),
  ]);
}

/**
 * Schedules a retry for a failed rename.
 * If a retry is already pending for this submission, cancel it and replace with the latest status.
 */
function scheduleRetry(submissionId, newStatus, attempt) {
  // Cancel any existing retry for this submission — we always sync to the latest status
  const existing = pendingRetries.get(submissionId);
  if (existing) {
    clearTimeout(existing.timeout);
    console.log(`♻️  [${submissionId}] Replacing pending retry with new status: ${newStatus}`);
  }

  if (attempt >= MAX_ATTEMPTS) {
    console.warn(`🛑 [${submissionId}] Max retry attempts reached (${MAX_ATTEMPTS}). Giving up on title update.`);
    pendingRetries.delete(submissionId);
    return;
  }

  const minutesLater = RETRY_DELAY_MS / 60000;
  console.log(`⏰ [${submissionId}] Retry #${attempt + 1} scheduled in ${minutesLater} minutes for status: ${newStatus}`);

  const timeout = setTimeout(() => {
    pendingRetries.delete(submissionId);
    console.log(`🔁 [${submissionId}] Executing scheduled retry #${attempt + 1}`);
    updateThreadTitle(submissionId, newStatus, attempt + 1);
  }, RETRY_DELAY_MS);

  pendingRetries.set(submissionId, { timeout, status: newStatus, attempt });
}

/**
 * Updates the Discord thread title.
 * If rate-limited, schedules a retry in 10 minutes.
 *
 * @param {string} submissionId
 * @param {string} newStatus
 * @param {number} attempt - retry counter (0 for first call, increments on each retry)
 */
async function updateThreadTitle(submissionId, newStatus, attempt = 0) {
  const attemptLabel = attempt > 0 ? ` (retry ${attempt})` : '';
  console.log(`🔄 [${submissionId}]${attemptLabel} Attempting title update to status: ${newStatus}`);

  try {
    const record = await getThread(submissionId);
    if (!record || !record.thread_id) {
      console.warn(`⚠️  [${submissionId}] No thread record / thread_id`);
      return;
    }

    const thread = await client.channels.fetch(record.thread_id);
    if (!thread) return;

    const createdAt = record.created_at ? new Date(record.created_at) : new Date();
    const datePart  = createdAt.toLocaleDateString('en-US', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila',
    });

    const newTitle = buildThreadTitle({
      status:       newStatus,
      name:         record.submitter_name || 'Unknown',
      department:   record.department,
      date:         datePart,
      submissionId,
    });

    // Tags are independent of the title rename rate limit — apply them eagerly
    // so filters stay accurate even if the title rename is rate-limited.
    await applyTagsForStatus(thread, newStatus, submissionId);

    if (thread.name === newTitle) {
      console.log(`↪️  [${submissionId}] Title already correct, skipping`);
      // If a retry was queued for this submission, cancel it — title is in sync
      const existing = pendingRetries.get(submissionId);
      if (existing) {
        clearTimeout(existing.timeout);
        pendingRetries.delete(submissionId);
        console.log(`✓  [${submissionId}] Cancelled pending retry — title already correct`);
      }
      return;
    }

    console.log(`📝 [${submissionId}] Renaming to: "${newTitle}"`);

    await withTimeout(thread.setName(newTitle), RENAME_TIMEOUT_MS, `setName for ${submissionId}`);

    console.log(`✅ [${submissionId}] Title updated successfully${attemptLabel}`);

    // Success — clear any pending retry (shouldn't be one but defensive)
    const existing = pendingRetries.get(submissionId);
    if (existing) {
      clearTimeout(existing.timeout);
      pendingRetries.delete(submissionId);
    }

  } catch (err) {
    if (err.message?.includes('Timeout')) {
      console.warn(`⏱️  [${submissionId}] Rename timed out — likely rate-limited by Discord.`);
      scheduleRetry(submissionId, newStatus, attempt);
    } else {
      console.error(`❌ [${submissionId}] Title update failed:`, err.message || err);
      // Other errors (auth, missing thread, etc.) are non-recoverable — don't retry
    }
  }
}

module.exports = { buildThreadTitle, updateThreadTitle, tagsForStatus };
