import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { pool } from "../config/database.js";
import {
  findOrdersForUser,
  findOrderForUser,
  hideOrderForUser,
} from "../models/Order.js";
import {
  listAdminOrders,
  getAdminOrderDeletionMode,
  deleteOrArchiveAdminOrder,
  unarchiveAdminOrder,
} from "../models/AdminOrder.js";

const fixtureOrderIds = [];

async function createOrder({ status = "pending", paymentStatus = "unpaid" }) {
  const { rows } = await pool.query(
    `INSERT INTO orders (
       user_id, order_number, checkout_key, status, payment_status,
       shipping_rate_status, shipping_address, subtotal_cents,
       discount_cents, delivery_cents, total_cents, is_demo
     )
     SELECT user_id, $1, $2, $3, $4, 'free', shipping_address,
            10000, 0, 0, 10000, TRUE
     FROM orders
     WHERE id = 18 AND is_demo
     RETURNING id, user_id`,
    [`TEST-${randomUUID()}`, randomUUID(), status, paymentStatus],
  );

  assert.equal(rows.length, 1, "Local demo order 18 is the fixture source.");
  fixtureOrderIds.push(rows[0].id);

  return rows[0];
}

async function addPayment(orderId, status, provider = "ozow_staging") {
  const { rows } = await pool.query(
    `INSERT INTO payments (
       order_id, provider, idempotency_key, amount_cents, currency, status
     )
     VALUES ($1, $2, $3, 10000, 'ZAR', $4)
     RETURNING id`,
    [orderId, provider, randomUUID(), status],
  );

  return rows[0].id;
}

try {
  if (process.env.NODE_ENV !== "development" || process.env.DATABASE_URL) {
    throw new Error("Run this test only against local development PostgreSQL.");
  }

  const { rows: connection } = await pool.query(
    `SELECT current_database() AS database,
            host(inet_server_addr()) AS server_address`,
  );

  assert.equal(connection[0].database, "iron_culture_store");
  assert.ok(
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      connection[0].server_address,
    ),
    "Expected a local PostgreSQL server.",
  );

  // 1. Abandoned order: the customer can hide it; the admin can erase it.
  const abandoned = await createOrder({});
  const userId = abandoned.user_id;

  let mine = await findOrdersForUser(userId);
  assert.equal(mine.find((o) => o.id === abandoned.id)?.can_remove, true);
  assert.equal(await hideOrderForUser(abandoned.id, userId), true);
  assert.equal(await hideOrderForUser(abandoned.id, userId), false);

  mine = await findOrdersForUser(userId);
  assert.ok(!mine.some((o) => o.id === abandoned.id), "Hidden from customer.");
  assert.ok(await findOrderForUser(abandoned.id, userId), "Still resolvable.");
  assert.ok(
    (await listAdminOrders()).some((o) => o.id === abandoned.id),
    "Admin still sees a customer-hidden order.",
  );
  assert.equal(await getAdminOrderDeletionMode(abandoned.id), "delete");
  assert.deepEqual(await deleteOrArchiveAdminOrder(abandoned.id, userId), {
    outcome: "deleted",
  });
  const { rowCount: left } = await pool.query(
    "SELECT 1 FROM orders WHERE id = $1",
    [abandoned.id],
  );
  assert.equal(left, 0);
  console.log("PASS: abandoned orders can be hidden and permanently deleted.");

  // 2. An open Ozow attempt blocks both hiding and erasing.
  const paying = await createOrder({});
  await addPayment(paying.id, "pending");
  assert.equal(await hideOrderForUser(paying.id, userId), false);
  assert.equal(await getAdminOrderDeletionMode(paying.id), "archive");
  console.log("PASS: a payment in progress blocks hiding and deletion.");

  // 3. A failed attempt with a released reservation is still erasable,
  //    and its dependent rows are removed with it.
  const failed = await createOrder({ status: "cancelled" });
  const failedPayment = await addPayment(failed.id, "cancelled");
  await pool.query(
    `INSERT INTO stock_reservations (
       payment_id, variant_id, quantity, status, expires_at, resolved_at
     )
     SELECT $1, oi.variant_id, 1, 'released',
            NOW() + INTERVAL '1 hour', NOW()
     FROM order_items oi
     JOIN inventory i ON i.variant_id = oi.variant_id
     WHERE oi.order_id = 18
     LIMIT 1`,
    [failedPayment],
  );
  assert.equal(await getAdminOrderDeletionMode(failed.id), "delete");
  assert.equal(
    (await deleteOrArchiveAdminOrder(failed.id, userId)).outcome,
    "deleted",
  );
  console.log("PASS: failed attempts and released reservations are cleaned up.");

  // 4. Paid and delivered: customer may hide; admin archives, never erases.
  const delivered = await createOrder({
    status: "delivered",
    paymentStatus: "paid",
  });
  await addPayment(delivered.id, "succeeded");
  assert.equal(await getAdminOrderDeletionMode(delivered.id), "archive");
  assert.equal(
    (await deleteOrArchiveAdminOrder(delivered.id, userId)).outcome,
    "archived",
  );
  assert.ok(!(await listAdminOrders()).some((o) => o.id === delivered.id));
  assert.ok(
    (await listAdminOrders({ archived: true })).some(
      (o) => o.id === delivered.id,
    ),
  );
  assert.equal(await unarchiveAdminOrder(delivered.id, userId), true);
  assert.ok((await listAdminOrders()).some((o) => o.id === delivered.id));
  assert.equal(await hideOrderForUser(delivered.id, userId), true);
  console.log("PASS: paid orders are archived, restorable and hideable.");

  // 5. Paid but still being processed: the customer cannot hide it.
  const processing = await createOrder({
    status: "processing",
    paymentStatus: "paid",
  });
  assert.equal(await hideOrderForUser(processing.id, userId), false);
  console.log("PASS: orders in progress stay in the customer's history.");

  console.log("Only fixture orders created by this test were changed.");
} finally {
  for (const orderId of fixtureOrderIds) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        `DELETE FROM stock_reservations
         WHERE payment_id IN (SELECT id FROM payments WHERE order_id = $1)`,
        [orderId],
      );
      await client.query("DELETE FROM payments WHERE order_id = $1", [
        orderId,
      ]);
      await client.query("DELETE FROM email_outbox WHERE order_id = $1", [
        orderId,
      ]);
      await client.query("DELETE FROM orders WHERE id = $1", [orderId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("Fixture cleanup failed for order", orderId, error.message);
    } finally {
      client.release();
    }
  }

  await pool.end();
}
