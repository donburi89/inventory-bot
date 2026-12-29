const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// ─── Sequential Request ID ────────────────────────────────────────────────────

/**
 * Atomically increments the counter and returns the next REQ-XXX id.
 * Uses a single-row counter table to guarantee sequential, collision-free IDs.
 */
async function getNextRequestId() {
  // Increment and return in one atomic operation
  const { data, error } = await supabase.rpc('increment_request_counter');
  if (error) throw error;
  const num = String(data).padStart(3, '0');
  return `REQ-${num}`;
}

// ─── Threads ──────────────────────────────────────────────────────────────────

async function getThread(submissionId) {
  const { data, error } = await supabase
    .from('threads')
    .select('*')
    .eq('submission_id', submissionId)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data ?? null;
}

async function getThreadByPost(threadId) {
  const { data, error } = await supabase.from('threads').select('*').eq('thread_id', threadId).maybeSingle();
  if (error) throw error;
  return data;
}

async function saveThread({ submissionId, threadId, messageId, department, items, submitterName, notes, createdAt }) {
  const { error } = await supabase.from('threads').insert({
    submission_id:  submissionId,
    thread_id:      threadId,
    message_id:     messageId,
    department,
    items:          items ?? [],
    submitter_name: submitterName,
    notes:          notes ?? '',
    created_at:     createdAt.toISOString(),
  });
  if (error) throw error;
}

async function updateThreadStatus(submissionId, status, updatedBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      status,
      updated_by: updatedBy,
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

async function setPendingAction(submissionId, action, pendingBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      pending_action: action,
      pending_by:     pendingBy,
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

async function getPendingAction(submissionId) {
  const { data, error } = await supabase
    .from('threads')
    .select('pending_action, pending_by')
    .eq('submission_id', submissionId)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data ?? null;
}

// stage1_by/stage1_at are set by the set_thread_stage_completion trigger, and the
// Sheets webhook receives the full row, so they are never written from here.
async function confirmPendingAction(submissionId, confirmedStatus, confirmedBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      status:         `CONFIRMED:${confirmedStatus}`,
      updated_by:     confirmedBy,
      stage2_by:      confirmedBy,
      stage2_at:      new Date().toISOString(),
      pending_action: null,
      pending_by:     null,
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

// Who holds the units in PQC (see bot/claims.js). A list older than the saved one is left out.
async function saveClaim(submissionId, { claimedBy, claimedAt }) {
  const { error } = await supabase
    .from('threads')
    .update({ claimed_by: claimedBy, claimed_at: claimedAt })
    .eq('submission_id', submissionId)
    .or(`claimed_at.is.null,claimed_at.lt."${claimedAt}"`);
  if (error) throw error;
}

// The steps on PQC's card. Each has its own number there: one that is already saved is left out.
async function saveClaimSteps(submissionId, steps) {
  if (steps.length === 0) return;
  const { error } = await supabase.from('thread_history').upsert(
    steps.map(({ number, type, value, at }) => ({
      submission_id: submissionId, change_type: type, new_value: value, changed_by: 'PQC', changed_at: at, pqc_step: number,
    })),
    { onConflict: 'pqc_step', ignoreDuplicates: true },
  );
  if (error) throw error;
}

// The open requests that Technicians can claim in PQC.
async function getClaimPosts() {
  const { data, error } = await supabase.from('threads').select('submission_id, thread_id')
    .in('status', ['PENDING', 'TECH']).ilike('department', 'operations');
  if (error) throw error;
  return data;
}

// Nobody holds a claim any more. Changes nothing, and returns false, if the row changed since `record` was read.
async function undoTech({ submission_id, claimed_at, units_given_at }) {
  let update = supabase.from('threads').update({ status: 'PENDING', updated_by: 'PQC' })
    .match({ submission_id, claimed_at, status: 'TECH' }).is('claimed_by', null);
  update = units_given_at ? update.eq('units_given_at', units_given_at) : update.is('units_given_at', null);
  const { data, error } = await update.select('id');
  if (error) throw error;
  return data.length > 0;
}

// Units handed over on a request that is already in Tech. Returns false if it left Tech.
async function setUnitsGiven(submissionId, opsBy) {
  const { data, error } = await supabase
    .from('threads')
    .update({ units_given_at: new Date().toISOString(), updated_by: opsBy })
    .match({ submission_id: submissionId, status: 'TECH' })
    .select('id');
  if (error) throw error;
  return data.length > 0;
}

async function setOpsNote(submissionId, note, opsBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      ops_note:    note,
      ops_note_by: opsBy,
      ops_note_at: new Date().toISOString(),
      updated_by:  opsBy,
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

// ─── Products ─────────────────────────────────────────────────────────────────

// Returns the full product catalog. Cheap for our scale (~hundreds of rows);
// the frontend caches this once on page load and filters client-side.
async function getAllProducts() {
  const { data, error } = await supabase
    .from('products')
    .select('sku, item_name')
    .order('sku');
  if (error) throw error;
  return data ?? [];
}

// ─── Employees ────────────────────────────────────────────────────────────────
async function getAllEmployees() {
  const { data, error } = await supabase
    .from('employees')
    .select('department, name')
    .order('department')
    .order('name');
  if (error) throw error;
  return data ?? [];
}

// ─── Split Resolution Functions ───────────────────────────────────────────────

async function saveResolutionDraft(submissionId, userId, entries, batchIndex) {
  const { data, error } = await supabase
    .from('threads')
    .select('resolutions_draft')
    .eq('submission_id', submissionId)
    .single();
    
  if (error && error.code !== 'PGRST116') throw error;
  
  let draft = data?.resolutions_draft;
  
  // Checked before batch 1 restarts anything: starting a split must not wipe someone else's.
  const othersRecent = draft?.user_id && draft.user_id !== userId
    && Date.now() - new Date(draft.started_at).getTime() < 10 * 60 * 1000;
  if (othersRecent) throw new Error('Someone else started a split on this request in the last 10 minutes. Please try again later.');
  
  if (!draft || batchIndex === 1 || draft.user_id !== userId) {
    draft = { user_id: userId, started_at: new Date().toISOString(), entries: [] };
  }
  
  if (batchIndex !== 1 && draft.batch_index !== batchIndex - 1) {
    throw new Error(`Out of sync sequence. Please close this and click the original Split button to restart.`);
  }
  
  draft.batch_index = batchIndex;
  draft.entries = draft.entries.concat(entries);
  
  const { error: updateError } = await supabase
    .from('threads')
    .update({ resolutions_draft: draft })
    .eq('submission_id', submissionId);
    
  if (updateError) throw updateError;
}

async function getResolutionDraft(submissionId) {
  const { data, error } = await supabase
    .from('threads')
    .select('resolutions_draft')
    .eq('submission_id', submissionId)
    .single();
  if (error && error.code !== 'PGRST116') throw error;
  return data?.resolutions_draft ?? null;
}

async function clearResolutionDraft(submissionId) {
  const { error } = await supabase
    .from('threads')
    .update({ resolutions_draft: null })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

async function setPendingResolution(submissionId, resolutions, pendingBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      status: 'RESOLVED_PENDING',
      item_resolutions: resolutions,
      pending_action: 'RESOLVED',
      pending_by: pendingBy,
      updated_by: pendingBy,
      resolutions_draft: null,
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

// This person's proof did not reach Ops: without a name, anyone in the team can send it again.
async function releaseProof(submissionId, pendingBy) {
  const { error } = await supabase
    .from('threads')
    .update({ pending_by: null })
    .eq('submission_id', submissionId)
    .eq('pending_by', pendingBy);
  if (error) throw error;
}

async function confirmPendingResolution(submissionId, confirmedBy) {
  const { error } = await supabase
    .from('threads')
    .update({
      status: 'CONFIRMED:RESOLVED',
      updated_by: confirmedBy,
      stage2_by: confirmedBy,
      stage2_at: new Date().toISOString(),
      pending_action: null,
      pending_by: null
    })
    .eq('submission_id', submissionId);
  if (error) throw error;
}

// ─── Logbook Manager Helpers ──────────────────────────────────────────────────

// ─── Titles that still need a rename ──────────────────────────────────────────

// A database trigger on threads.status adds the rows (migration 20261216170000_title_updates.sql).

async function getTitleUpdates() {
  const { data, error } = await supabase.from('title_updates').select('*').order('next_try_at');
  if (error) throw error;
  return data;
}

// Both leave the row alone if a newer status change has touched it since it was read.
async function deleteTitleUpdate({ submission_id, next_try_at }) {
  const { error } = await supabase.from('title_updates').delete().match({ submission_id, next_try_at });
  if (error) throw error;
}

async function postponeTitleUpdate({ submission_id, next_try_at }, delayMs) {
  const { error } = await supabase
    .from('title_updates')
    .update({ next_try_at: new Date(Date.now() + delayMs).toISOString() })
    .match({ submission_id, next_try_at });
  if (error) throw error;
}

module.exports = {
  getNextRequestId,
  getThread,
  getThreadByPost,
  saveThread,
  updateThreadStatus,
  setPendingAction,
  getPendingAction,
  confirmPendingAction,
  saveClaim,
  saveClaimSteps,
  getClaimPosts,
  undoTech,
  setUnitsGiven,
  setOpsNote,
  getAllProducts,
  getAllEmployees,
  saveResolutionDraft,
  getResolutionDraft,
  clearResolutionDraft,
  setPendingResolution,
  confirmPendingResolution,
  releaseProof,
  getTitleUpdates,
  deleteTitleUpdate,
  postponeTitleUpdate,
};
