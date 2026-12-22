-- ─── Products Table ───────────────────────────────────────────────────────────
-- Enable the pg_trgm extension for fast autocomplete search
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Run this in your Supabase SQL Editor after supabase_schema.sql

CREATE TABLE IF NOT EXISTS products (
  id          BIGSERIAL PRIMARY KEY,
  sku         TEXT NOT NULL UNIQUE,
  item_name   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index for fast SKU search/filter
CREATE INDEX IF NOT EXISTS idx_products_sku       ON products (sku);
CREATE INDEX IF NOT EXISTS idx_products_item_name ON products (item_name);

-- Full-text search index (powers the autocomplete)
CREATE INDEX IF NOT EXISTS idx_products_sku_trgm
  ON products USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_name_trgm
  ON products USING gin (item_name gin_trgm_ops);

-- Real product data is loaded via scripts/import-products.js (mirrors a CSV
-- exported from Google Sheets). No sample data is seeded here.

-- RLS — service role only (same pattern as threads table)
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service_role_only" ON products
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

-- The bot's access, for projects where new tables aren't granted to the API roles by default.
GRANT SELECT, INSERT, UPDATE, DELETE ON products TO service_role;
GRANT USAGE, SELECT ON SEQUENCE products_id_seq TO service_role;
