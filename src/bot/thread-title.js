/**
 * Thread titles and tags.
 *
 * Discord allows 2 renames per post every 10 minutes. The database adds a title_updates row whenever
 * a status changes, and the row goes away only once the title and tag are right. syncTitles works
 * through the rows after every interaction and at startup, and sets one timer if a title has to wait.
 */
const { RateLimitError, DiscordAPIError } = require('discord.js');
const { client } = require('./discord-client');
const { getThread, getTitleUpdates, deleteTitleUpdate, postponeTitleUpdate } = require('../services/supabase');

const RETRY_DELAY_MS  = 10 * 60 * 1000;
const UNKNOWN_CHANNEL = 10003; // Discord error code: the post was deleted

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

async function applyTagsForStatus(thread, status) {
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

  await thread.setAppliedTags(final);
}

// The proof steps don't change the title: it keeps showing TRANSFERRED until Ops confirms.
function titleStatus(status) {
  return status.endsWith('_PENDING') || status === 'REJECTED_BY_OPS' || status === 'TRANSFERRED_SUNDAY'
    ? 'TRANSFERRED'
    : status;
}

async function syncPost(record) {
  const { submission_id: submissionId, department } = record;
  const thread = await client.channels.fetch(record.thread_id);
  const status = titleStatus(record.status);
  const title  = buildThreadTitle({
    status,
    name: record.submitter_name || 'Unknown',
    department,
    date: new Date(record.created_at).toLocaleDateString('en-US', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Manila',
    }),
    submissionId,
  });

  const wasArchived = thread.archived; // a closed post can't be edited
  if (wasArchived) await thread.setArchived(false);
  try {
    // Tags don't share the rename limit, so they are right even while the title has to wait.
    const tagError = await applyTagsForStatus(thread, status).catch(err => err);
    if (thread.name !== title) await thread.setName(title);
    if (tagError) throw tagError;
  } finally {
    if (wasArchived) await thread.setArchived(true);
  }
  console.log(`✅ [${submissionId}] Title: "${title}"`);
}

async function renameThread(row) {
  try {
    await syncPost(await getThread(row.submission_id));
    await deleteTitleUpdate(row);
  } catch (err) {
    if (err instanceof DiscordAPIError && err.code === UNKNOWN_CHANNEL) return deleteTitleUpdate(row);
    const delay = err instanceof RateLimitError ? err.retryAfter : RETRY_DELAY_MS;
    console.warn(`⏰ [${row.submission_id}] Title waits ${Math.ceil(delay / 60000)} min:`, err.message || 'Discord rename limit');
    await postponeTitleUpdate(row, delay);
  }
}

let timer;
async function runTitleUpdates() {
  let delay = RETRY_DELAY_MS; // if the database can't be reached
  try {
    const rows = await getTitleUpdates();
    for (const row of rows) {
      if (Date.parse(row.next_try_at) <= Date.now()) await renameThread(row);
    }
    const [next] = rows.length > 0 ? await getTitleUpdates() : [];
    delay = next ? Math.max(Date.parse(next.next_try_at) - Date.now(), 1000) : null;
  } catch (err) {
    console.error('Title updates failed:', err.message);
  }
  clearTimeout(timer);
  if (delay !== null) timer = setTimeout(syncTitles, delay);
}

/**
 * Brings the titles and tags of all listed posts in line with their saved status. One run at a time,
 * reading the current status of each post, so an older status can never win.
 */
let lastRun = Promise.resolve();
function syncTitles() {
  lastRun = lastRun.then(runTitleUpdates);
  return lastRun;
}

module.exports = { buildThreadTitle, tagsForStatus, syncTitles };
