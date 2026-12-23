const express = require('express');
const { processSubmission } = require('../bot/client');
const { getNextRequestId, getAllProducts } = require('../services/supabase');

const router = express.Router();

/**
 * POST /api/submit
 * Body: { department, name, notes, items: [{ sku, item_name, qty }] }
 */
router.post('/submit', async (req, res) => {
  try {
    const { department, name, notes, items } = req.body;

    if (!department) return res.status(400).json({ error: 'Missing field: department' });
    if (!name)       return res.status(400).json({ error: 'Missing field: name' });
    if (!Array.isArray(items) || items.length === 0)
      return res.status(400).json({ error: 'At least one item is required.' });

    const validItems = items.filter(i => i.sku && String(i.sku).trim());
    if (validItems.length === 0)
      return res.status(400).json({ error: 'At least one valid SKU is required.' });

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
    const time     = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
    const skus     = validItems.map(i => String(i.sku).trim());
    const totalQty = validItems.reduce((sum, i) => sum + (Number(i.qty) || 0), 0);

    const result = await processSubmission({
      submissionId, date, time, department, name,
      skus, items: validItems, qty: totalQty, notes: notes || '',
    });

    res.json({ success: true, submissionId, ...result });
  } catch (err) {
    console.error('Submission error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

module.exports = router;
