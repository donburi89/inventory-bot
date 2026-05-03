/**
 * Mirrors a CSV exported from Google Sheets into the Supabase `products` table.
 *
 *   Column A: "updated SKU"           → products.sku
 *   Column B: "UPDATED LAPTOP NAME"   → products.item_name
 *
 * Usage:
 *   node scripts/import-products.js path/to/products.csv
 *
 * Behavior:
 *   - Inserts new SKUs.
 *   - Updates item_name for existing SKUs whose name changed.
 *   - Deletes any SKU in the DB that is NOT in the CSV (mirrors exactly).
 *   - Skips empty rows and de-dups SKUs (keeps the first occurrence; warns).
 *
 * Run a dry-run first to preview changes without writing:
 *   node scripts/import-products.js path/to/products.csv --dry-run
 */
require('dotenv').config();
const fs   = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Minimal CSV parser — handles quoted fields, escaped quotes, and \r\n / \n line endings.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; continue; }
      if (c === '"') { inQuotes = false; continue; }
      field += c;
    } else {
      if (c === '"') { inQuotes = true; continue; }
      if (c === ',')  { row.push(field); field = ''; continue; }
      if (c === '\r') continue;
      if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows;
}

async function main() {
  const csvPath = process.argv[2];
  const dryRun  = process.argv.includes('--dry-run');

  if (!csvPath) {
    console.error('Usage: node scripts/import-products.js <path-to-csv> [--dry-run]');
    process.exit(1);
  }

  const text = fs.readFileSync(path.resolve(csvPath), 'utf8');
  const allRows = parseCsv(text).filter(r => r.some(c => (c || '').trim() !== ''));
  if (allRows.length < 2) {
    console.error('CSV has no data rows.');
    process.exit(1);
  }

  // Skip header row (row 1)
  const dataRows = allRows.slice(1);

  const items = [];
  const seen  = new Set();
  for (let idx = 0; idx < dataRows.length; idx++) {
    const sku  = (dataRows[idx][0] || '').trim();
    const name = (dataRows[idx][1] || '').trim();
    if (!sku) continue;
    if (seen.has(sku)) {
      console.warn(`⚠️  Duplicate SKU on CSV line ${idx + 2}: "${sku}" — keeping first occurrence.`);
      continue;
    }
    seen.add(sku);
    items.push({ sku, item_name: name });
  }
  console.log(`📄 Parsed ${items.length} unique products from CSV`);

  // Fetch existing rows so we can compute the diff and find SKUs to delete.
  const { data: existing, error: fetchErr } = await supabase
    .from('products')
    .select('sku, item_name');
  if (fetchErr) throw fetchErr;

  const existingMap = new Map(existing.map(r => [r.sku, r.item_name]));
  const incomingSkus = new Set(items.map(i => i.sku));

  const toInsert = items.filter(i => !existingMap.has(i.sku));
  const toUpdate = items.filter(i => existingMap.has(i.sku) && existingMap.get(i.sku) !== i.item_name);
  const toDelete = [...existingMap.keys()].filter(sku => !incomingSkus.has(sku));

  console.log(`📊 Diff vs DB:`);
  console.log(`     ${toInsert.length} new`);
  console.log(`     ${toUpdate.length} changed`);
  console.log(`     ${toDelete.length} to delete (not in CSV)`);
  console.log(`     ${items.length - toInsert.length - toUpdate.length} unchanged`);

  if (dryRun) {
    if (toInsert.length) console.log('\nNew (sample up to 10):',    toInsert.slice(0, 10));
    if (toUpdate.length) console.log('\nChanged (sample up to 10):', toUpdate.slice(0, 10));
    if (toDelete.length) console.log('\nWill delete (sample up to 10):', toDelete.slice(0, 10));
    console.log('\n(dry run — no changes written)');
    return;
  }

  // Upsert everything from the CSV (insert + update in one shot).
  const BATCH = 500;
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const { error } = await supabase
      .from('products')
      .upsert(batch, { onConflict: 'sku' });
    if (error) throw error;
  }
  console.log(`✅ Upserted ${items.length} rows`);

  if (toDelete.length > 0) {
    const { error } = await supabase
      .from('products')
      .delete()
      .in('sku', toDelete);
    if (error) throw error;
    console.log(`🗑️  Deleted ${toDelete.length} rows that were no longer in the CSV`);
  }

  console.log('\n✓ Import complete.');
}

main().catch(err => {
  console.error('❌ Import failed:', err);
  process.exit(1);
});
