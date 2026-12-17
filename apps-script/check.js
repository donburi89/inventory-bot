// Replays real webhook sequences against Code.gs with a fake LOGBOOK sheet.
// Usage: node apps-script/check.js apps-script/Code.gs   (exits 1 if any scenario fails)
// Scenarios come from production on 2026-12-15 (e.g. REQ-3189: TECH clicked 4 s after
// the request was created, and the Sheet stayed PENDING).
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const src = fs.readFileSync(process.argv[2], 'utf8');
const SECRET = 'test-secret';

function makeSheet(rows) {
  // rows: 12-column data rows; the 2 header rows are added here.
  const grid = [new Array(12).fill('hdr'), new Array(12).fill('hdr'), ...rows.map(r => r.slice())];
  return {
    grid,
    getLastRow: () => grid.length,
    getRange(row, col, nRows = 1, nCols = 1) {
      return {
        getValues: () => grid.slice(row - 1, row - 1 + nRows).map(r => r.slice(col - 1, col - 1 + nCols)),
        getValue: () => grid[row - 1][col - 1],
        setValues(vals) {
          assert.strictEqual(vals.length, nRows, 'setValues row count');
          vals.forEach((v, i) => {
            assert.strictEqual(v.length, nCols, 'setValues col count');
            const r = row - 1 + i;
            while (grid.length <= r) grid.push(new Array(12).fill(''));
            v.forEach((cell, j) => { grid[r][col - 1 + j] = cell; });
          });
        },
        setBorder() {},
      };
    },
    deleteRows(start, count) { grid.splice(start - 1, count); },
  };
}

// Loads Code.gs into a sandbox with fake Apps Script services; returns post(type, record, old, secret).
function load(sheet, { scriptSecret = SECRET } = {}) {
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => sheet }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k === 'WEBHOOK_SECRET' ? scriptSecret : null) }) },
    ContentService: { createTextOutput: s => ({ setMimeType: () => JSON.parse(s) }), MimeType: { JSON: 'json' } },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return (type, record, old, secret = SECRET) => ctx.doPost({
    parameter: secret === undefined ? {} : { secret },
    postData: { contents: JSON.stringify({ type, record, old_record: old || null }) },
  });
}

const rec = (id, status, extra = {}) => ({
  submission_id: id, status, created_at: '2026-12-15T08:18:27Z', department: 'Sales', submitter_name: 'Tester',
  items: [{ sku: 'A', item_name: 'Item A', qty: 2 }, { sku: 'B', item_name: 'Item B', qty: 1 }],
  notes: '', ops_note: null, ...extra,
});
const statuses = (sheet, id) => sheet.grid.slice(2).filter(r => r[0] === id).map(r => r[8]);

const results = [];
function scenario(name, fn) {
  try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', `${name} -> ${e.message}`]); }
}

scenario('REQ-3189 case: TECH update lands before the INSERT', () => {
  const s = makeSheet([]); const post = load(s);
  post('UPDATE', rec('REQ-1', 'TECH'), rec('REQ-1', 'PENDING'));
  post('INSERT', rec('REQ-1', 'PENDING'));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['TECH', 'TECH']);
});

scenario('normal order: INSERT then TECH', () => {
  const s = makeSheet([]); const post = load(s);
  post('INSERT', rec('REQ-1', 'PENDING'));
  post('UPDATE', rec('REQ-1', 'TECH'), rec('REQ-1', 'PENDING'));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['TECH', 'TECH']);
});

scenario('rows split into two blocks (like REQ-3004) are all updated', () => {
  const row = (id, sku) => [id, 'd', 'Sales', 'T', sku, 'n', 1, '', 'PENDING', '', '', ''];
  const s = makeSheet([row('REQ-1', 'A'), row('REQ-2', 'X'), row('REQ-1', 'B')]); const post = load(s);
  post('UPDATE', rec('REQ-1', 'TRANSFERRED'), rec('REQ-1', 'PENDING'));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['TRANSFERRED', 'TRANSFERRED']);
  assert.deepStrictEqual(statuses(s, 'REQ-2'), ['PENDING']);
});

scenario('split confirm arrives before RESOLVED_PENDING: split rows keep SOLD/RETURNED', () => {
  const s = makeSheet([]); const post = load(s);
  post('INSERT', rec('REQ-1', 'PENDING'));
  const res = { item_resolutions: [{ sku: 'A', item_name: 'Item A', sold: 1, returned: 1 }, { sku: 'B', item_name: 'Item B', sold: 1, returned: 0 }] };
  post('UPDATE', rec('REQ-1', 'CONFIRMED:RESOLVED', res), rec('REQ-1', 'RESOLVED_PENDING', res));
  post('UPDATE', rec('REQ-1', 'RESOLVED_PENDING', res), rec('REQ-1', 'TRANSFERRED', res));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['SOLD', 'RETURNED', 'SOLD']);
});

scenario('RESOLVED replaces rows from both blocks', () => {
  const row = (id, sku) => [id, 'd', 'Sales', 'T', sku, 'n', 1, '', 'TRANSFERRED', '', '', ''];
  const s = makeSheet([row('REQ-1', 'A'), row('REQ-2', 'X'), row('REQ-1', 'B')]); const post = load(s);
  const res = { item_resolutions: [{ sku: 'A', item_name: 'Item A', sold: 1, returned: 0 }] };
  post('UPDATE', rec('REQ-1', 'CONFIRMED:RESOLVED', res), rec('REQ-1', 'RESOLVED_PENDING', res));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['SOLD']);
  assert.deepStrictEqual(statuses(s, 'REQ-2'), ['TRANSFERRED']);
});

scenario('ops note on a finished request still updates column L only', () => {
  const s = makeSheet([]); const post = load(s);
  post('INSERT', rec('REQ-1', 'PENDING'));
  post('UPDATE', rec('REQ-1', 'CONFIRMED:SOLD'), rec('REQ-1', 'SOLD_PENDING'));
  post('UPDATE', rec('REQ-1', 'CONFIRMED:SOLD', { ops_note: 'checked' }), rec('REQ-1', 'CONFIRMED:SOLD'));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['SOLD', 'SOLD']);
  assert.deepStrictEqual(s.grid.slice(2).map(r => r[11]), ['checked', 'checked']);
});

scenario('duplicate INSERT delivery does not add rows twice', () => {
  const s = makeSheet([]); const post = load(s);
  post('INSERT', rec('REQ-1', 'PENDING'));
  post('INSERT', rec('REQ-1', 'PENDING'));
  assert.strictEqual(statuses(s, 'REQ-1').length, 2);
});

scenario('wrong ?secret= is refused and writes nothing', () => {
  const s = makeSheet([]); const post = load(s);
  assert.deepStrictEqual(post('INSERT', rec('REQ-1', 'PENDING'), null, 'wrong'), { error: 'Unauthorized' });
  assert.strictEqual(statuses(s, 'REQ-1').length, 0);
});

scenario('TrendeNex: a late RECEIVED_PENDING does not undo RECEIVED', () => {
  const s = makeSheet([]); const post = load(s);
  post('INSERT', rec('REQ-1', 'PENDING', { department: 'TrendeNex' }));
  post('UPDATE', rec('REQ-1', 'CONFIRMED:RECEIVED', { department: 'TrendeNex' }), rec('REQ-1', 'RECEIVED_PENDING'));
  post('UPDATE', rec('REQ-1', 'RECEIVED_PENDING', { department: 'TrendeNex' }), rec('REQ-1', 'TRANSFERRED'));
  assert.deepStrictEqual(statuses(s, 'REQ-1'), ['RECEIVED', 'RECEIVED']);
});

scenario('WEBHOOK_SECRET not set: even a call without ?secret= is refused', () => {
  const s = makeSheet([]); const post = load(s, { scriptSecret: null });
  assert.deepStrictEqual(post('INSERT', rec('REQ-1', 'PENDING'), null, undefined), { error: 'Unauthorized' });
  assert.strictEqual(statuses(s, 'REQ-1').length, 0);
});

for (const [r, n] of results) console.log(r, n);
process.exit(results.some(([r]) => r === 'FAIL') ? 1 : 0);
