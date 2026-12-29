const express = require('express');
const { processSubmission } = require('../bot/client');
const { getNextRequestId, getAllProducts } = require('../services/supabase');

const router = express.Router();
const TEXT_MAX = 100;

/**
 * POST /api/submit
 * Body: { department, name, notes, items: [{ sku, item_name, qty }] }
 */
router.post('/submit', async (req, res) => {
  try {
    const { department, name, notes, items } = req.body;

    if (!department) return res.status(400).json({ error: 'Missing field: department' });
    if (!name)       return res.status(400).json({ error: 'Missing field: name' });
    // The longest real one has 23 characters. A huge one would make a post whose card can't be updated.
    if (![department, name].every(t => typeof t === 'string' && t.length <= TEXT_MAX))
      return res.status(400).json({ error: `Department and name can have at most ${TEXT_MAX} characters.` });
    if (!Array.isArray(items) || items.length === 0)
      return res.status(400).json({ error: 'At least one item is required.' });

    const validItems = items.filter(i => i.sku && String(i.sku).trim());
    if (validItems.length === 0)
      return res.status(400).json({ error: 'At least one valid SKU is required.' });

    if (validItems.some(i => String(i.sku).length > TEXT_MAX))
      return res.status(400).json({ error: `A SKU can have at most ${TEXT_MAX} characters.` });

    for (const i of validItems) {
      const q = Number(i.qty);
      if (!Number.isFinite(q) || !Number.isInteger(q) || q <= 0) {
        return res.status(400).json({
          error: `Invalid qty for SKU ${i.sku}: must be a positive integer.`,
        });
      }
    }

    // Only what's in the product list. A laptop waiting for the Admin isn't in it yet.
    const known = new Set((await getAllProducts()).map(p => p.sku.trim()));
    const unknown = validItems.find(i => !known.has(String(i.sku).trim()));
    if (unknown) return res.status(400).json({ error: `SKU ${unknown.sku} is not in the product list. Reload the page and pick it again.` });

    // Sequential REQ-001 style ID from Supabase counter
    const submissionId = await getNextRequestId();

    const now      = new Date();
    const date     = now.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });

    const result = await processSubmission({
      submissionId, date, department, name,
      items: validItems, notes: notes || '',
    });

    res.json({ success: true, submissionId, ...result });
  } catch (err) {
    console.error('Submission error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
