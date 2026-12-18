import { pool } from "../config/database.js";

// A customer may remove an order from their history once it is finished
// (delivered or cancelled) or abandoned (never paid). Orders being paid
// for, packed or shipped stay visible so they can be tracked.
// Any payment still in progress, active stock reservation or open payment
// review keeps the order visible. Expects the order aliased as "o".
export const CUSTOMER_REMOVABLE_SQL = `(
  (
    o.status IN ('delivered', 'cancelled')
    OR (o.status = 'pending' AND o.payment_status = 'unpaid')
  )
  AND NOT EXISTS (
    SELECT 1 FROM payments p
    WHERE p.order_id = o.id
      AND (
        p.status IN ('created', 'pending')
        OR (p.status = 'succeeded' AND o.payment_status = 'unpaid')
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM stock_reservations r
    JOIN payments p ON p.id = r.payment_id
    WHERE p.order_id = o.id AND r.status = 'active'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM payment_reconciliation_alerts a
    JOIN payments p ON p.id = a.payment_id
    WHERE p.order_id = o.id AND a.status = 'open'
  )
)`;

export async function findOrdersForUser(userId) {
  const { rows } = await pool.query(
    `SELECT
       o.id,
       o.order_number,
       o.status,
       o.payment_status,
       o.shipping_rate_status,
       o.subtotal_cents,
       o.total_cents,
       o.is_demo,
       o.created_at,
       ${CUSTOMER_REMOVABLE_SQL} AS can_remove
     FROM orders o
     WHERE o.user_id = $1
       AND o.customer_hidden_at IS NULL
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT 50`,
    [userId]
  );

  return rows;
}

// Hides the order from the customer's history only. The admin still sees
// it and nothing else about the order changes. Returns false when the
// order is not the customer's, is already hidden or is not removable.
export async function hideOrderForUser(orderId, userId) {
  const { rowCount } = await pool.query(
    `UPDATE orders o
     SET customer_hidden_at = NOW()
     WHERE o.id = $1
       AND o.user_id = $2
       AND o.customer_hidden_at IS NULL
       AND ${CUSTOMER_REMOVABLE_SQL}`,
    [orderId, userId]
  );

  return rowCount === 1;
}

export async function findOrderForUser(orderId, userId) {
  // Still finds orders the customer hid, so links and payments keep working.
  const { rows } = await pool.query(
    `SELECT o.*, ${CUSTOMER_REMOVABLE_SQL} AS can_remove
     FROM orders o
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId]
  );

  const order = rows[0];

  if (!order) return null;

  const itemsResult = await pool.query(
    `SELECT *
     FROM order_items
     WHERE order_id = $1
     ORDER BY id`,
    [order.id]
  );

  return {
    ...order,
    items: itemsResult.rows,
  };
}

export async function acceptDeliveryQuote(orderId, userId, quoteVersion) {
  const { rows } = await pool.query(
    `UPDATE orders
     SET quote_accepted_at = COALESCE(quote_accepted_at, NOW())
     WHERE id = $1
       AND user_id = $2
       AND quote_version = $3
       AND shipping_rate_status = 'quoted'
       AND status = 'pending'
       AND payment_status = 'unpaid'
       AND delivery_cents IS NOT NULL
       AND total_cents IS NOT NULL
     RETURNING id`,
    [orderId, userId, quoteVersion]
  );

  return rows[0] ?? null;
}