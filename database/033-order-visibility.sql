BEGIN;

SET LOCAL lock_timeout = '5s';

-- customer_hidden_at: the customer removed the order from their history.
-- The admin still sees it; the record is kept.
-- admin_archived_at: the admin archived the order. It is hidden from the
-- default admin list but kept for payment, stock-cost and tax records.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS customer_hidden_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS admin_archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS orders_user_visible_idx
  ON orders (user_id, created_at DESC)
  WHERE customer_hidden_at IS NULL;

COMMIT;
