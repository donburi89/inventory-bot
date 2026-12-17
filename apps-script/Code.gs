// ─── Inventory Bot — Apps Script Web App ──────────────────────────────────────
// Receives the Supabase "threads" Database Webhook and mirrors it into the LOGBOOK sheet.
// This file holds no secrets: paste it into the script bound to the LOGBOOK spreadsheet as-is.
//
// One-time setup (per spreadsheet: production and beta each have their own):
//   Project Settings (gear) → Script Properties → add WEBHOOK_SECRET = the value after
//   ?secret= in that project's Supabase webhook URL. Without it every call is refused.
//
// Deploy: Deploy → Manage deployments → edit (pencil) → Version: "New version" → Deploy.
//         This keeps the same URL. Do NOT use "New deployment": that makes a new URL
//         the Supabase webhook doesn't call.
// Type: Web App | Execute as: Me | Who has access: Anyone
//
// Test locally: node apps-script/check.js apps-script/Code.gs

var SHEET_NAME      = 'LOGBOOK';
var SECRET          = PropertiesService.getScriptProperties().getProperty('WEBHOOK_SECRET');
var HEADER_ROWS     = 2;
var LOCK_TIMEOUT_MS = 30000;
var DEBUG_ENABLED   = false; // Set to true to re-enable debugging

var COL = { ID:1, DATETIME:2, DEPT:3, NAME:4, SKU:5, ITEM_NAME:6, QTY:7, NOTES:8, STATUS:9, DATE_COMPLETED:10, CHECKED_BY:11, OPS_NOTE:12 };

// Sheet statuses that mean the request is finished. A later webhook carrying a
// non-final status (it arrived out of order) must not overwrite them.
var FINAL_SHEET_STATUSES = ['SOLD', 'RETURNED', 'REPAIRED', 'CANCELLED', 'RESOLVED', 'RECEIVED', 'CONFIRMED'];

/**
 * Logs debug info to a 'DEBUG_LOG' sheet. Create this sheet manually or it auto-creates.
 */
function debugLog(label, data) {
  if (!DEBUG_ENABLED) return;
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var logSheet = ss.getSheetByName('DEBUG_LOG');
    if (!logSheet) {
      logSheet = ss.insertSheet('DEBUG_LOG');
      logSheet.appendRow(['Timestamp', 'Label', 'Data']);
    }
    logSheet.appendRow([new Date().toISOString(), label, JSON.stringify(data)]);
  } catch (e) { /* ignore logging errors */ }
}

function doPost(e) {
  // !SECRET: refuse everything until WEBHOOK_SECRET is set, rather than accept a missing ?secret=.
  if (!SECRET || !e || !e.parameter || e.parameter.secret !== SECRET) {
    return respond({ error: 'Unauthorized' });
  }

  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(LOCK_TIMEOUT_MS);
  } catch (lockErr) {
    return respond({ error: 'Server busy: could not acquire script lock within ' + LOCK_TIMEOUT_MS + 'ms' });
  }

  try {
    var payload = JSON.parse(e.postData.contents);

    // Log EVERY incoming webhook immediately
    debugLog('doPost payload', {
      type: payload.type,
      submission_id: payload.record ? payload.record.submission_id : 'N/A',
      status: payload.record ? payload.record.status : 'N/A',
      stage1_at: payload.record ? payload.record.stage1_at : 'N/A',
      stage1_by: payload.record ? payload.record.stage1_by : 'N/A',
      stage2_at: payload.record ? payload.record.stage2_at : 'N/A',
      stage2_by: payload.record ? payload.record.stage2_by : 'N/A',
      ops_note: payload.record ? payload.record.ops_note : 'N/A',
      record_keys: payload.record ? Object.keys(payload.record) : [],
      has_item_resolutions: payload.record ? !!payload.record.item_resolutions : false
    });

    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
    if (!sheet) return respond({ error: 'Sheet "' + SHEET_NAME + '" not found' });

    if (payload.type === 'INSERT') {
      return handleInsert(sheet, payload.record);
    } else if (payload.type === 'UPDATE') {
      return handleUpdate(sheet, payload.record, payload.old_record);
    }

    return respond({ ignored: true, reason: 'Unsupported payload type: ' + payload.type });
  } catch (err) {
    return respond({ error: err.message || String(err) });
  } finally {
    // Commit pending writes before the next queued webhook takes the lock,
    // otherwise it can read the sheet without this call's rows.
    try { SpreadsheetApp.flush(); } catch (flushErr) { /* nothing more to do */ }
    lock.releaseLock();
  }
}

function formatDatetime(isoString) {
  if (!isoString) return '';
  var d = new Date(isoString);
  var dateStr = d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  var timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return dateStr + ' | ' + timeStr;
}

function formatStageCompletion(stage1At, stage1By, stage2At, stage2By) {
  var parts = [];
  if (stage1At) {
    var s1Date = new Date(stage1At);
    var s1Str = s1Date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
                s1Date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    parts.push('S1: ' + s1Str);
  }
  if (stage2At) {
    var s2Date = new Date(stage2At);
    var s2Str = s2Date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' +
                s2Date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    parts.push('S2: ' + s2Str);
  }
  return parts.join(' / ');
}

function formatCheckedBy(stage1By, stage2By) {
  var parts = [];
  if (stage1By) parts.push(stage1By);
  if (stage2By && stage2By !== stage1By) parts.push(stage2By);
  return parts.join(' | ');
}

// Every sheet row (1-based) whose ID matches, wherever it is in the sheet.
// shortcut: reads the whole ID column on each call (~9k rows, well under a second);
// look up by a cached index instead if the sheet grows past ~50k rows.
function findRows(sheet, submissionId) {
  var lastRow = sheet.getLastRow();
  var firstDataRow = HEADER_ROWS + 1;
  if (lastRow < firstDataRow) return [];
  var ids = sheet.getRange(firstDataRow, COL.ID, lastRow - HEADER_ROWS, 1).getValues();
  var rows = [];
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(submissionId)) rows.push(i + firstDataRow);
  }
  return rows;
}

// Groups sorted row numbers into consecutive blocks: [3,4,5,9] -> [{start:3,count:3},{start:9,count:1}]
function toBlocks(rows) {
  var blocks = [];
  for (var i = 0; i < rows.length; i++) {
    var last = blocks[blocks.length - 1];
    if (last && rows[i] === last.start + last.count) last.count++;
    else blocks.push({ start: rows[i], count: 1 });
  }
  return blocks;
}

function isFinalStatus(rawStatus) {
  return rawStatus.indexOf('CONFIRMED:') === 0 || rawStatus === 'CANCELLED';
}

// One sheet row per item, all with the given status.
function itemRows(record, status) {
  var datetime = formatDatetime(record.created_at);
  var dateCompleted = formatStageCompletion(record.stage1_at, record.stage1_by, record.stage2_at, record.stage2_by);
  var checkedBy = formatCheckedBy(record.stage1_by, record.stage2_by);
  var opsNote = record.ops_note || '';

  return (record.items || []).filter(function(i) { return i.sku; }).map(function(i) {
    return [
      record.submission_id, datetime, record.department, record.submitter_name,
      String(i.sku).trim(), i.item_name || '', Number(i.qty) || 0, record.notes || '', status,
      dateCompleted, checkedBy, opsNote
    ];
  });
}

// One sheet row per SOLD / RETURNED / REPAIRED quantity of a split (RESOLVED) request.
function resolvedRows(record) {
  var datetime = formatDatetime(record.created_at);
  var dateCompleted = formatStageCompletion(record.stage1_at, record.stage1_by, record.stage2_at, record.stage2_by);
  var checkedBy = formatCheckedBy(record.stage1_by, record.stage2_by);
  var opsNote = record.ops_note || '';
  var resolutions = record.item_resolutions || [];
  var values = [];

  for (var j = 0; j < resolutions.length; j++) {
    var r = resolutions[j];
    var sku = String(r.sku).trim();
    var itemName = r.item_name || '';

    if (r.sold > 0) {
      values.push([record.submission_id, datetime, record.department, record.submitter_name, sku, itemName, r.sold, record.notes || '', 'SOLD', dateCompleted, checkedBy, opsNote]);
    }
    if (r.returned > 0) {
      values.push([record.submission_id, datetime, record.department, record.submitter_name, sku, itemName, r.returned, record.notes || '', 'RETURNED', dateCompleted, checkedBy, opsNote]);
    }
    if (r.repaired > 0) {
      values.push([record.submission_id, datetime, record.department, record.submitter_name, sku, itemName, r.repaired, record.notes || '', 'REPAIRED', dateCompleted, checkedBy, opsNote]);
    }
  }
  return values;
}

function appendRows(sheet, values) {
  if (values.length === 0) return;
  var range = sheet.getRange(sheet.getLastRow() + 1, 1, values.length, values[0].length);
  range.setValues(values);
  range.setBorder(true, true, true, true, true, true);
}

function handleInsert(sheet, record) {
  var items = record.items || [];
  if (items.length === 0) return respond({ ignored: true, reason: 'No items' });

  // Webhooks can arrive out of order: a status UPDATE that landed first has already added these rows.
  if (findRows(sheet, record.submission_id).length > 0) {
    return respond({ ignored: true, reason: 'Already in sheet' });
  }

  var values = itemRows(record, 'PENDING');
  appendRows(sheet, values);
  return respond({ appended: values.length });
}

function handleUpdate(sheet, record, oldRecord) {
  debugLog('handleUpdate called', {
    submission_id: record.submission_id,
    status: record.status,
    old_status: oldRecord ? oldRecord.status : 'N/A',
    stage1_at: record.stage1_at,
    stage1_by: record.stage1_by,
    stage2_at: record.stage2_at,
    stage2_by: record.stage2_by,
    ops_note: record.ops_note,
    item_resolutions: record.item_resolutions,
    all_keys: Object.keys(record)
  });

  var statusUnchanged = oldRecord && record.status === oldRecord.status;
  var opsNoteChanged = oldRecord && record.ops_note !== oldRecord.ops_note;
  if (statusUnchanged && !opsNoteChanged) return respond({ ignored: true, reason: 'Nothing changed' });

  var submissionId = record.submission_id;
  var rawStatus    = record.status || '';
  var status       = rawStatus.replace('CONFIRMED:', '');
  var isResolved   = rawStatus === 'CONFIRMED:RESOLVED';

  var rows = findRows(sheet, submissionId);

  // The INSERT webhook hasn't landed yet (webhooks can arrive out of order).
  // Add the rows now with the current status; the late INSERT will see them and skip.
  if (rows.length === 0) {
    var created = isResolved ? resolvedRows(record) : itemRows(record, status);
    appendRows(sheet, created);
    return respond({ created: created.length });
  }

  // A non-final status that arrives after the request was finished is stale: ignore it.
  var currentStatus = String(sheet.getRange(rows[0], COL.STATUS).getValue());
  if (FINAL_SHEET_STATUSES.indexOf(currentStatus) !== -1 && !isFinalStatus(rawStatus)) {
    return respond({ ignored: true, reason: 'Already final in sheet (' + currentStatus + ')' });
  }

  var blocks = toBlocks(rows);

  if (isResolved) {
    // Delete from the bottom up so earlier row numbers stay valid.
    for (var b = blocks.length - 1; b >= 0; b--) {
      sheet.deleteRows(blocks[b].start, blocks[b].count);
    }
    var values = resolvedRows(record);
    appendRows(sheet, values);
    return respond({ split: true, newRows: values.length });
  }

  var dateCompleted = formatStageCompletion(record.stage1_at, record.stage1_by, record.stage2_at, record.stage2_by);
  var checkedBy = formatCheckedBy(record.stage1_by, record.stage2_by);
  var opsNote = record.ops_note || '';

  for (var k = 0; k < blocks.length; k++) {
    var block = blocks[k];
    var updates = [];
    for (var n = 0; n < block.count; n++) {
      // Only the ops note changed: update column L only.
      updates.push(statusUnchanged ? [opsNote] : [status, dateCompleted, checkedBy, opsNote]);
    }
    if (statusUnchanged) {
      sheet.getRange(block.start, COL.OPS_NOTE, block.count, 1).setValues(updates);
    } else {
      sheet.getRange(block.start, COL.STATUS, block.count, 4).setValues(updates);
    }
  }
  return statusUnchanged ? respond({ updatedOpsNote: rows.length }) : respond({ updated: rows.length });
}

function respond(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
