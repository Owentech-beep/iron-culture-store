import { tryRefreshOzowPayment } from "../services/payments/ozowStatus.js";

function readOrderId(value) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return null;

  const id = Number(value);

  return Number.isSafeInteger(id) && id <= 2147483647 ? id : null;
}

export function createOzowReturnHandler({
  refresh = tryRefreshOzowPayment,
  logger = console,
} = {}) {
  // Ozow sends the customer here after checkout, by GET or POST.
  // This route runs without the session, so a cross-site POST cannot
  // lose the login cookie or fail CSRF. Nothing in the query or body is
  // trusted as proof of payment: only Ozow's API or webhook can do that.
  const info =
    typeof logger.log === "function" ? logger.log.bind(logger) : () => {};

  return async function receiveOzowReturn(req, res) {
    res.set("Cache-Control", "no-store");

    const orderId = readOrderId(req.params.orderId);

    if (!orderId) {
      return res.redirect(303, "/orders");
    }

    info("Ozow return received:", {
      orderId,
      method: req.method,
      queryKeys: Object.keys(req.query ?? {}).slice(0, 20),
      bodyKeys:
        req.body && typeof req.body === "object"
          ? Object.keys(req.body).slice(0, 20)
          : [],
    });

    await refresh(orderId, { timeoutMs: 8_000 });

    // A fresh same-site GET, so the SameSite=lax session cookie is sent.
    return res.redirect(303, `/orders/${orderId}/payment`);
  };
}

export const receiveOzowReturn = createOzowReturnHandler();
