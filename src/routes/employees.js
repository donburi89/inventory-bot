const express = require('express');
const { getAllEmployees } = require('../services/supabase');

const router = express.Router();

/**
 * GET /api/employees
 * Returns all employees.
 */
router.get('/employees', async (req, res) => {
  try {
    const employees = await getAllEmployees();
    res.set('Cache-Control', 'no-cache');
    res.json(employees);
  } catch (err) {
    console.error('Employees fetch error:', err);
    res.status(500).json({ error: 'Failed to load employees' });
  }
});

module.exports = router;
