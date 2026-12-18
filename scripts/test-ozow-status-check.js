import assert from "node:assert/strict";

import {
  createOzowStatusChecker,
  ozowAmountToCents,
} from "../services/payments/ozowStatus.js";

const config = Object.freeze({
  enabled: true,
  mode: "staging",
  provider: "ozow_staging",
  clientId: "client",
  clientSecret: "secret",
  siteCode: "SITE-1",
  baseUrl: "https://example.com",
  apiOrigin: "https://stagingone.ozow.com",
});

const reference = "3c10197d-8de8-4235-b302-14cf6f5e9c49";
const transactionId = "20C553EA-E09F-4DEC-A38D-5D3BA645949D";

const payment = {
  id: 7,
  provider: "ozow_staging",
  idempotency_key: reference,
  provider_request_started_at: new Date().toISOString(),
};

// Matches the shape Ozow's live /v1/transactions returned on 2026-12-18.
function transaction(overrides = {}) {
  return {
    id: transactionId,
    amount: { currency: "ZAR", value: 418 },
    merchantReference: reference.toUpperCase(),
    siteCode: "SITE-1",
    status: "Successful",
    ...overrides,
  };
}

function fakeFetch(pages) {
  const calls = [];

  const fetchImpl = async (url, options) => {
    calls.push({ url: new URL(url), options });
    const page = pages[calls.length - 1];

    return {
      ok: true,
      status: 200,
      json: async () => page,
    };
  };

  return { fetchImpl, calls };
}

function checker({ pages, complete, reconcile }) {
  const { fetchImpl, calls } = fakeFetch(pages);
  const completed = [];
  const reconciled = [];

  const instance = createOzowStatusChecker({
    config,
    fetchImpl,
    getAccessToken: async () => "token",
    complete: async (confirmation) => {
      completed.push(confirmation);
      return complete ? complete(confirmation) : { orderId: 3 };
    },
    reconcile: async (confirmation) => {
      reconciled.push(confirmation);
      if (reconcile) await reconcile(confirmation);
    },
    logger: { error() {}, log() {} },
  });

  return { instance, calls, completed, reconciled };
}

// Amount parsing: numbers and strings, never fractional cents.
assert.equal(ozowAmountToCents(418), 41800);
assert.equal(ozowAmountToCents(418.5), 41850);
assert.equal(ozowAmountToCents(0.1 + 0.2), 30);
assert.equal(ozowAmountToCents("418.00"), 41800);
assert.equal(ozowAmountToCents("418.5"), 41850);
assert.equal(ozowAmountToCents(418.005), null);
assert.equal(ozowAmountToCents(-1), null);
assert.equal(ozowAmountToCents("1e3"), null);
console.log("PASS: Ozow amounts convert to exact cents.");

// A successful matching transaction confirms the payment.
{
  const t = checker({
    pages: [
      { results: [transaction({ merchantReference: "other" })], links: { next: "/v1/transactions?offset=50" } },
      { results: [transaction()], links: { next: null } },
    ],
  });

  const result = await t.instance.checkPayment(payment);

  assert.equal(result.outcome, "completed");
  assert.deepEqual(t.completed, [
    {
      provider: "ozow_staging",
      paymentReference: reference,
      providerPaymentId: transactionId.toLowerCase(),
      amountCents: 41800,
      paymentStatus: "COMPLETE",
    },
  ]);
  assert.equal(t.calls.length, 2, "Follows pagination.");
  assert.equal(t.calls[0].url.origin, "https://stagingone.ozow.com");
  assert.equal(t.calls[0].url.searchParams.get("siteCode"), "SITE-1");
  assert.equal(t.calls[0].options.headers.Authorization, "Bearer token");
  console.log("PASS: a successful transaction confirms the payment.");
}

// A repeat check after the webhook is idempotent.
{
  const t = checker({
    pages: [{ results: [transaction()], links: { next: null } }],
    complete: () => ({ orderId: 3, alreadyProcessed: true }),
  });

  assert.equal((await t.instance.checkPayment(payment)).outcome, "already_processed");
  assert.equal(t.reconciled.length, 0);
  console.log("PASS: a repeat confirmation is idempotent.");
}

// A mismatch the store cannot apply is kept for admin review.
{
  const t = checker({
    pages: [
      {
        results: [transaction({ amount: { currency: "ZAR", value: 1 } })],
        links: { next: null },
      },
    ],
    complete: () => {
      const error = new Error("mismatch");
      error.status = 409;
      throw error;
    },
  });

  assert.equal((await t.instance.checkPayment(payment)).outcome, "reconciled");
  assert.equal(t.reconciled[0].amountCents, 100);
  console.log("PASS: a mismatched amount is filed for reconciliation.");
}

// Non-successful, missing and foreign transactions change nothing.
for (const [pages, outcome] of [
  [[{ results: [transaction({ status: "Cancelled" })], links: {} }], "not_successful"],
  [[{ results: [], links: {} }], "not_found"],
  [[{ results: [transaction({ siteCode: "OTHER" })], links: {} }], "rejected"],
  [[{ results: [transaction({ amount: { currency: "USD", value: 418 } })], links: {} }], "rejected"],
]) {
  const t = checker({ pages });
  assert.equal((await t.instance.checkPayment(payment)).outcome, outcome);
  assert.equal(t.completed.length, 0);
  assert.equal(t.reconciled.length, 0);
}
console.log("PASS: unsuccessful, missing or foreign transactions change nothing.");

// The successful try wins when a reference also has failed tries.
{
  const t = checker({
    pages: [
      {
        results: [transaction({ status: "Cancelled", id: "11111111-1111-4111-8111-111111111111" }), transaction()],
        links: {},
      },
    ],
  });

  assert.equal((await t.instance.checkPayment(payment)).outcome, "completed");
  assert.equal(t.completed[0].providerPaymentId, transactionId.toLowerCase());
  console.log("PASS: the successful try is used over failed tries.");
}

// Another provider's attempt and off-origin pagination are refused.
{
  const t = checker({ pages: [] });
  assert.equal(
    (await t.instance.checkPayment({ ...payment, provider: "ozow_live" })).outcome,
    "not_applicable",
  );

  const evil = checker({
    pages: [{ results: [], links: { next: "https://evil.example/v1/transactions" } }],
  });
  await assert.rejects(() => evil.instance.checkPayment(payment), /pagination/);
  console.log("PASS: wrong providers and unsafe pagination are refused.");
}

console.log("No network requests were sent or database records changed.");
