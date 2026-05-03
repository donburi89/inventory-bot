const express = require('express');
const { getAllThreads, updateThreadDetails } = require('../services/supabase');

const router = express.Router();

/**
 * GET /api/logs
 * Returns all log entries
 */
router.get('/logs', async (req, res) => {
  try {
    const logs = await getAllThreads();
    res.json(logs);
  } catch (err) {
    console.error('Error fetching logs:', err);
    res.status(500).json({ error: 'Failed to fetch logs' });
  }
});

/**
 * PUT /api/logs/:id
 * Updates a specific log entry
 */
router.put('/logs/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    // Remove sensitive or read-only fields if any
    delete updates.id;
    delete updates.submission_id;
    delete updates.created_at;

    await updateThreadDetails(id, updates);
    res.json({ success: true });
  } catch (err) {
    console.error('Error updating log:', err);
    res.status(500).json({ error: 'Failed to update log' });
  }
});

module.exports = router;
