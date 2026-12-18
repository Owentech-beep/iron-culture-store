import assert from "node:assert/strict";
import express from "express";

import { createOzowReturnRouter } from "../routes/ozowReturnRoutes.js";

const refreshed = [];

const app = express();
app.use(
  "/payments/ozow",
  createOzowReturnRouter({
    refresh: async (orderId) => {
      refreshed.push(orderId);
      return { outcome: "completed" };
    },
    logger: { log() {}, error() {} },
  }),
);

const server = app.listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

try {
  // Ozow may return by GET with query parameters...
  let response = await fetch(
    `${base}/payments/ozow/return/42?status=Complete&forged=paid`,
    { redirect: "manual" },
  );
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/orders/42/payment");
  assert.equal(response.headers.get("cache-control"), "no-store");

  // ...or by a cross-site form POST, with no session cookie or CSRF token.
  response = await fetch(`${base}/payments/ozow/return/42`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "Status=Complete&TransactionId=abc",
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/orders/42/payment");
  assert.deepEqual(refreshed, [42, 42]);
  console.log("PASS: GET and POST returns forward the customer to the order.");

  for (const bad of ["0", "abc", "99999999999", "1.5"]) {
    response = await fetch(`${base}/payments/ozow/return/${bad}`, {
      redirect: "manual",
    });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("location"), "/orders");
  }
  assert.equal(refreshed.length, 2, "Invalid IDs never trigger a lookup.");
  console.log("PASS: invalid order IDs go to My Orders without a lookup.");

  console.log("Only a temporary localhost server was contacted.");
} finally {
  server.close();
}
