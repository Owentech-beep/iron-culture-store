import { pool } from "../../config/database.js";
import { getOzowConfig } from "../../config/ozow.js";
import { completePayment } from "../../models/Payment.js";
import { recordPaymentReconciliation } from "../../models/PaymentReconciliation.js";
import { createOzowTokenProvider } from "./ozowToken.js";

// Confirms an Ozow payment by asking Ozow directly, as a fallback for a
// missed or delayed transaction.complete webhook. Only a Successful
// transaction can confirm an order, and it goes through the same
// completePayment path the webhook uses, so either may run first.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAGES = 20;
const MAX_LOOKBACK_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Ozow returns amount.value as a JSON number (for example 418 or 418.5).
// Accept decimal strings too. Never trust a value with fractional cents.
export function ozowAmountToCents(value) {
  if (typeof value === "string") {
    if (!/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/.test(value)) return null;

    const [rand, cents = ""] = value.split(".");
    const total = BigInt(rand) * 100n + BigInt(cents.padEnd(2, "0") || "0");

    return total > 0n && total <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(total)
      : null;
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }

  const cents = Math.round(value * 100);

  if (!Number.isSafeInteger(cents) || Math.abs(value * 100 - cents) > 1e-6) {
    return null;
  }

  return cents;
}

export function getOzowStatusConfig(env = process.env) {
  // Payments already sent to Ozow must still be confirmable after new
  // Ozow checkouts are switched off, so ignore OZOW_CHECKOUT_ENABLED here.
  return getOzowConfig({ ...env, OZOW_CHECKOUT_ENABLED: "true" });
}

export function createOzowStatusChecker({
  config,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  getAccessToken,
  complete = completePayment,
  reconcile = recordPaymentReconciliation,
  logger = console,
} = {}) {
  if (!config?.enabled) {
    throw new Error("Ozow status checks need a valid Ozow configuration.");
  }

  const tokenProvider =
    getAccessToken ?? createOzowTokenProvider(config, { fetchImpl, now });

  async function listTransactions(fromMs) {
    const token = await tokenProvider();
    const query = new URLSearchParams({
      fromDate: isoDate(fromMs),
      toDate: isoDate(now() + DAY_MS),
      siteCode: config.siteCode,
      limit: "50",
      offset: "0",
    });

    let url = new URL(`/v1/transactions?${query}`, config.apiOrigin);
    const visited = new Set();
    const results = [];

    while (url) {
      if (
        url.origin !== config.apiOrigin ||
        url.pathname !== "/v1/transactions" ||
        url.username ||
        url.password ||
        url.hash ||
        visited.has(url.href) ||
        visited.size >= MAX_PAGES
      ) {
        throw new Error("Unexpected Ozow transaction pagination.");
      }

      visited.add(url.href);

      let response;

      try {
        response = await fetchImpl(url, {
          method: "GET",
          redirect: "error",
          signal: AbortSignal.timeout(15_000),
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });
      } catch (cause) {
        throw new Error("Ozow transaction lookup could not be reached.", {
          cause,
        });
      }

      if (!response.ok) {
        throw new Error(
          `Ozow transaction lookup returned HTTP ${response.status}.`,
        );
      }

      let page;

      try {
        page = await response.json();
      } catch {
        throw new Error("Ozow returned an unreadable transaction listing.");
      }

      if (!Array.isArray(page?.results)) {
        throw new Error("Unexpected Ozow transaction listing format.");
      }

      results.push(...page.results);
      url = page.links?.next ? new URL(page.links.next, url) : null;
    }

    return results;
  }

  async function findTransaction(payment) {
    const reference = String(payment.idempotency_key).toLowerCase();
    const startedMs = new Date(
      payment.provider_request_started_at ?? payment.created_at,
    ).getTime();

    const fromMs = Math.max(
      Number.isFinite(startedMs) ? startedMs - DAY_MS : now() - DAY_MS,
      now() - MAX_LOOKBACK_DAYS * DAY_MS,
    );

    const matches = (await listTransactions(fromMs)).filter(
      (transaction) =>
        typeof transaction?.merchantReference === "string" &&
        transaction.merchantReference.toLowerCase() === reference,
    );

    // A reference can carry failed tries before the successful one.
    return (
      matches.find((transaction) => transaction.status === "Successful") ??
      matches[0] ??
      null
    );
  }

  async function checkPayment(payment) {
    if (
      payment?.provider !== config.provider ||
      typeof payment.idempotency_key !== "string" ||
      !UUID.test(payment.idempotency_key)
    ) {
      return { outcome: "not_applicable" };
    }

    const transaction = await findTransaction(payment);

    if (!transaction) {
      return { outcome: "not_found" };
    }

    if (transaction.status !== "Successful") {
      return { outcome: "not_successful", providerStatus: transaction.status };
    }

    const amountCents = ozowAmountToCents(transaction.amount?.value);

    if (
      typeof transaction.id !== "string" ||
      !UUID.test(transaction.id) ||
      transaction.siteCode !== config.siteCode ||
      transaction.amount?.currency !== "ZAR" ||
      amountCents === null
    ) {
      logger.error("Ozow status check rejected a transaction:", {
        paymentId: payment.id,
        siteMatches: transaction.siteCode === config.siteCode,
        currency: transaction.amount?.currency,
        amountValid: amountCents !== null,
      });

      return { outcome: "rejected" };
    }

    const confirmation = {
      provider: config.provider,
      paymentReference: payment.idempotency_key.toLowerCase(),
      providerPaymentId: transaction.id.toLowerCase(),
      amountCents,
      paymentStatus: "COMPLETE",
    };

    try {
      const result = await complete(confirmation);

      return {
        outcome: result?.alreadyProcessed ? "already_processed" : "completed",
        orderId: result?.orderId,
      };
    } catch (error) {
      if (error.status !== 409 && error.code !== "23505") {
        throw error;
      }

      // Money moved but the order could not be updated automatically:
      // keep the verified evidence for admin review.
      await reconcile(confirmation);

      return { outcome: "reconciled" };
    }
  }

  return { findTransaction, checkPayment };
}

let cachedChecker = null;
let cachedKey = null;

function defaultChecker() {
  const config = getOzowStatusConfig();
  const key = [
    config.mode,
    config.clientId,
    config.clientSecret,
    config.siteCode,
  ].join("|");

  if (!cachedChecker || cachedKey !== key) {
    cachedChecker = createOzowStatusChecker({ config });
    cachedKey = key;
  }

  return cachedChecker;
}

// Unresolved Ozow attempts an admin can check with Ozow.
export async function listOzowCheckableAttempts(orderId, db = pool) {
  const { rows } = await db.query(
    `SELECT p.id, p.provider, p.status, p.idempotency_key, p.amount_cents,
            p.provider_request_started_at
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE p.order_id = $1
       AND p.provider IN ('ozow_live', 'ozow_staging')
       AND p.status IN ('created', 'pending')
       AND p.provider_request_started_at IS NOT NULL
       AND p.provider_payment_id IS NULL
       AND o.payment_status = 'unpaid'
     ORDER BY p.created_at DESC, p.id DESC`,
    [orderId],
  );

  return rows;
}

const recentChecks = new Map();
const inFlight = new Map();
const MIN_INTERVAL_MS = 30_000;

// Finds the order's unresolved Ozow attempt and asks Ozow about it.
// Pass userId to restrict the lookup to that customer's order.
// Pass force (admin only) to skip the 30-second rate limit.
export async function refreshOzowPaymentForOrder(
  orderId,
  { userId = null, force = false, paymentId = null, db = pool } = {},
) {
  const { rows } = await db.query(
    `SELECT p.id, p.provider, p.status, p.idempotency_key,
            p.provider_request_started_at, p.created_at
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE p.order_id = $1
       AND ($2::INTEGER IS NULL OR o.user_id = $2)
       AND ($3::INTEGER IS NULL OR p.id = $3)
       AND p.provider IN ('ozow_live', 'ozow_staging')
       AND p.status IN ('created', 'pending')
       AND p.provider_request_started_at IS NOT NULL
       AND p.provider_payment_id IS NULL
       AND o.payment_status = 'unpaid'
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT 1`,
    [orderId, userId, paymentId],
  );

  const payment = rows[0];

  if (!payment) return { outcome: "no_open_attempt" };

  if (inFlight.has(payment.id)) return inFlight.get(payment.id);

  const last = recentChecks.get(payment.id);

  if (!force && last && Date.now() - last < MIN_INTERVAL_MS) {
    return { outcome: "rate_limited" };
  }

  recentChecks.set(payment.id, Date.now());

  // Keep the map small on a long-running process.
  if (recentChecks.size > 1000) {
    const cutoff = Date.now() - MIN_INTERVAL_MS;
    for (const [id, at] of recentChecks) {
      if (at < cutoff) recentChecks.delete(id);
    }
  }

  const check = (async () => {
    const result = await defaultChecker().checkPayment(payment);

    console.log("Ozow status check:", {
      orderId,
      paymentId: payment.id,
      outcome: result.outcome,
      providerStatus: result.providerStatus,
    });

    return result;
  })().finally(() => inFlight.delete(payment.id));

  inFlight.set(payment.id, check);

  return check;
}

// Customer-facing callers must never fail or hang because Ozow is slow.
export async function tryRefreshOzowPayment(orderId, options = {}) {
  const { timeoutMs = 8_000, ...rest } = options;
  let timer;

  try {
    return await Promise.race([
      refreshOzowPaymentForOrder(orderId, rest),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ outcome: "timed_out" }), timeoutMs);
      }),
    ]);
  } catch (error) {
    console.error("Ozow status check failed:", {
      orderId,
      message: error.message,
      code: error.code,
    });

    return { outcome: "error" };
  } finally {
    clearTimeout(timer);
  }
}
