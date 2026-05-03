const express = require('express');
const { getAllProducts } = require('../services/supabase');

const router = express.Router();

/**
 * GET /api/products
 * Returns the full product catalog. The frontend caches this once on page load
 * and filters client-side — much faster than a server roundtrip per keystroke
 * at our scale.
 */
router.get('/products', async (req, res) => {
  try {
    const products = await getAllProducts();
    res.set('Cache-Control', 'no-cache'); // catalog can change between sessions
    res.json(products);
  } catch (err) {
    console.error('Product fetch error:', err);
    res.status(500).json({ error: 'Failed to load products' });
  }
});

module.exports = router;
