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

async function saveThread({ submissionId, threadId, messageId, department, items, submitterName, notes }) {
  const { error } = await supabase.from('threads').insert({
    submission_id:  submissionId,
    thread_id:      threadId,
    message_id:     messageId,
    department,
    items:          items ?? [],
    submitter_name: submitterName,
    notes:          notes ?? '',
    created_at:     new Date().toISOString(),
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
  
  if (batchIndex === 1 || !draft) {
    draft = { user_id: userId, started_at: new Date().toISOString(), entries: [] };
  }
  
  if (draft.user_id && draft.user_id !== userId) {
    const startedAt = new Date(draft.started_at).getTime();
    if (Date.now() - startedAt < 10 * 60 * 1000) {
      throw new Error(`Currently being split by another user.`);
    }
    // Reclaim stale draft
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

async function getDueTitleUpdates() {
  const { data, error } = await supabase
    .from('title_updates')
    .select('submission_id')
    .lte('next_try_at', new Date().toISOString())
    .order('next_try_at');
  if (error) throw error;
  return data.map(row => row.submission_id);
}

async function getTitleUpdate(submissionId) {
  const { data, error } = await supabase
    .from('title_updates')
    .select('*')
    .eq('submission_id', submissionId)
    .maybeSingle();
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
  saveThread,
  updateThreadStatus,
  setPendingAction,
  getPendingAction,
  confirmPendingAction,
  setOpsNote,
  getAllProducts,
  getAllEmployees,
  saveResolutionDraft,
  getResolutionDraft,
  clearResolutionDraft,
  setPendingResolution,
  confirmPendingResolution,
  getDueTitleUpdates,
  getTitleUpdate,
  deleteTitleUpdate,
  postponeTitleUpdate,
};
