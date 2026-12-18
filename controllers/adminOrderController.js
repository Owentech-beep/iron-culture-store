import {
  listAdminOrders,
  findAdminOrder,
  saveDeliveryQuote,
  availableOrderStatuses,
  changeAdminOrderStatus,
  getOrderStatusHistory,
  getAdminOrderDeletionMode,
  deleteOrArchiveAdminOrder,
  unarchiveAdminOrder,
} from "../models/AdminOrder.js";
import {
  listRecoverableSandboxAttempts,
  closeAbandonedSandboxAttempt,
} from "../models/SandboxRecovery.js";
import {
  listPaymentReconciliationAlerts,
  resolveSuccessfulPaymentAlert,
} from "../models/PaymentReconciliation.js";
import {
  listRecoverableLiveAttempts,
  closeVerifiedUnpaidLiveAttempt,
} from "../models/LivePaymentRecovery.js";
import {
  listOzowCheckableAttempts,
  refreshOzowPaymentForOrder,
} from "../services/payments/ozowStatus.js";

function formatMoney(cents) {
  return new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: "ZAR",
  }).format(Number(cents) / 100);
}

function formatDate(value) {
  return new Date(value).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  });
}

export async function showAdminOrders(req, res) {
  const showArchived = req.query.archived === "1";
  const orders = await listAdminOrders({ archived: showArchived });

  const notices = {
    deleted: "The order was permanently deleted.",
    archived:
      "The order was archived. Its payment and stock records were kept.",
  };
  const notice =
    typeof req.query.notice === "string" &&
    Object.hasOwn(notices, req.query.notice)
      ? notices[req.query.notice]
      : null;

  res.render("admin/orders", {
    pageTitle: "Orders | Iron Culture Admin",
    metaDescription: "Manage customer orders.",
    adminPage: "orders",
    orders,
    showArchived,
    notice,
    formatMoney,
    formatDate,
  });
}

export async function showAdminOrder(req, res) {
  const validId =
    /^[1-9]\d*$/.test(req.params.id) && Number(req.params.id) <= 2147483647;

  const order = validId ? await findAdminOrder(Number(req.params.id)) : null;

  if (!order) {
    return res.status(404).render("error", {
      pageTitle: "Order Not Found | Iron Culture",
      metaDescription: "This order could not be found.",
      activePage: "",
      statusCode: 404,
      message: "This order could not be found.",
    });
  }
  const history = await getOrderStatusHistory(order.id);
  const canRecoverSandbox =
    process.env.NODE_ENV === "development" &&
    process.env.PAYFAST_MODE?.trim() === "sandbox" &&
    order.is_demo;

  const recoverableAttempts = canRecoverSandbox
    ? await listRecoverableSandboxAttempts(order.id)
    : [];
  const reconciliationAlerts = await listPaymentReconciliationAlerts(order.id);
  const recoverableLiveAttempts =
    reconciliationAlerts.length === 0
      ? await listRecoverableLiveAttempts(order.id)
      : [];

  const allowedStatuses =
    reconciliationAlerts.length > 0 ? [] : availableOrderStatuses(order);
  const ozowCheckableAttempts = await listOzowCheckableAttempts(order.id);
  const deletionMode = await getAdminOrderDeletionMode(order.id);

  const ozowCheckMessages = {
    completed: "Ozow confirmed the payment. The order is now marked paid.",
    already_processed: "This payment was already confirmed.",
    reconciled:
      "Ozow confirmed a payment, but the order could not be updated automatically. It is listed under Payment Review Required.",
    not_found:
      "Ozow has no transaction for this merchant reference yet. The customer may not have paid. Leave the attempt open or check again later.",
    not_successful:
      "Ozow has a transaction for this reference, but it was not successful.",
    rejected:
      "Ozow returned a transaction that did not match this store (site or currency). Nothing was changed. Check Render logs.",
    no_open_attempt: "There is no unresolved Ozow attempt for this order.",
    error:
      "Ozow could not be reached or the check failed. Nothing was changed. Try again shortly.",
  };
  const ozowCheckNotice =
    typeof req.query.ozowCheck === "string" &&
    Object.hasOwn(ozowCheckMessages, req.query.ozowCheck)
      ? ozowCheckMessages[req.query.ozowCheck]
      : null;

  res.render("admin/order-details", {
    pageTitle: "Order Details | Iron Culture Admin",
    metaDescription: "View customer order details.",
    adminPage: "orders",
    order,
    formatMoney,
    formatDate,
    history,
    allowedStatuses,
    recoverableAttempts,
    reconciliationAlerts,
    recoverableLiveAttempts,
    ozowCheckableAttempts,
    ozowCheckNotice,
    deletionMode,
  });
}

export async function submitDeliveryQuote(req, res) {
  function reject(message, status = 400) {
    return res.status(status).render("error", {
      pageTitle: "Delivery Quote Not Saved | Iron Culture",
      metaDescription: "The delivery quote needs attention.",
      activePage: "",
      statusCode: status,
      message,
    });
  }

  const rawId = req.params.id;
  const rawAmount =
    typeof req.body.deliveryAmount === "string"
      ? req.body.deliveryAmount.trim()
      : "";

  const rawVersion =
    typeof req.body.quoteVersion === "string" ? req.body.quoteVersion : "";

  const courier =
    typeof req.body.courier === "string" ? req.body.courier.trim() : "";

  const service =
    typeof req.body.service === "string" ? req.body.service.trim() : "";

  if (!/^[1-9]\d*$/.test(rawId) || Number(rawId) > 2147483647) {
    return reject("Invalid order.");
  }

  if (!/^\d{1,9}$/.test(rawVersion) || Number(rawVersion) > 2147483646) {
    return reject("Invalid quote version. Refresh the order page.");
  }

  if (!/^\d{1,5}(\.\d{1,2})?$/.test(rawAmount)) {
    return reject(
      "Enter a delivery charge from R0 to R99,999.99, with up to two decimal places.",
    );
  }

  const [whole, fraction = ""] = rawAmount.split(".");
  const deliveryCents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));

  if (!["The Courier Guy", "Aramex"].includes(courier)) {
    return reject("Choose The Courier Guy or Aramex.");
  }

  if (!service || service.length > 120) {
    return reject("Enter a courier service description of 1–120 characters.");
  }

  const result = await saveDeliveryQuote({
    orderId: Number(rawId),
    adminId: req.user.id,
    deliveryCents,
    courier,
    service,
    expectedVersion: Number(rawVersion),
  });

  if (!result) {
    return reject(
      "The quote was not saved. The order changed, is no longer eligible, or already has free delivery. Refresh its admin page before trying again.",
      409,
    );
  }

  return res.redirect(303, `/admin/orders/${result.id}`);
}

export async function submitOrderStatus(req, res) {
  function text(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function reject(message, status = 400) {
    return res.status(status).render("error", {
      pageTitle: "Order Update Failed | Iron Culture",
      metaDescription: "The order status could not be updated.",
      activePage: "",
      statusCode: status,
      message,
    });
  }

  const rawId = req.params.id;
  const expectedStatus = text(req.body.expectedStatus);
  const nextStatus = text(req.body.nextStatus);
  const note = text(req.body.note);
  const courier = text(req.body.courier);
  const trackingNumber = text(req.body.trackingNumber);

  if (!/^[1-9]\d*$/.test(rawId) || Number(rawId) > 2147483647) {
    return reject("Invalid order.");
  }

  if (!note || note.length > 500) {
    return reject("Enter a brief reason or update note of 1–500 characters.");
  }

  if (
    !["cancelled", "processing", "shipped", "delivered"].includes(nextStatus)
  ) {
    return reject("Choose a valid next status.");
  }

  if (courier.length > 60 || trackingNumber.length > 120) {
    return reject("Courier or tracking details are too long.");
  }

  try {
    await changeAdminOrderStatus({
      orderId: Number(rawId),
      adminId: req.user.id,
      expectedStatus,
      nextStatus,
      note,
      courier,
      trackingNumber,
    });

    return res.redirect(303, `/admin/orders/${rawId}`);
  } catch (error) {
    if (error.publicMessage) {
      return reject(error.publicMessage, error.status);
    }

    throw error;
  }
}

export async function submitSandboxRecovery(req, res) {
  function reject(message, status = 400) {
    return res.status(status).render("error", {
      pageTitle: "Sandbox Recovery | Iron Culture",
      metaDescription: "Sandbox payment recovery needs attention.",
      activePage: "",
      statusCode: status,
      message,
    });
  }

  const validId = (value) =>
    typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number(value) <= 2147483647;

  if (!validId(req.params.id) || !validId(req.params.paymentId)) {
    return reject("Invalid order or payment.");
  }

  const note = typeof req.body.note === "string" ? req.body.note.trim() : "";

  if (req.body.confirmChecked !== "yes") {
    return reject(
      "Confirm that you checked the exact payment reference in PayFast sandbox.",
    );
  }

  if (note.length < 10 || note.length > 300) {
    return reject("Enter a recovery note of 10–300 characters.");
  }

  try {
    await closeAbandonedSandboxAttempt({
      orderId: Number(req.params.id),
      paymentId: Number(req.params.paymentId),
      adminId: req.user.id,
      note,
    });
  } catch (error) {
    if (error.status === 409) {
      return reject(error.publicMessage, 409);
    }

    throw error;
  }

  return res.redirect(303, `/admin/orders/${req.params.id}`);
}

export async function submitReconciliationResolution(req, res) {
  function reject(message, status = 400) {
    return res.status(status).render("error", {
      pageTitle: "Payment Review | Iron Culture",
      metaDescription: "Payment reconciliation needs attention.",
      activePage: "",
      statusCode: status,
      message,
    });
  }

  const validNumber = (value) =>
    typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number(value) <= 2147483647;

  if (
    !validNumber(req.params.id) ||
    !validNumber(req.params.alertId) ||
    !validNumber(req.body.occurrenceCount)
  ) {
    return reject("Invalid order or alert. Refresh the page.");
  }

  const note = typeof req.body.note === "string" ? req.body.note.trim() : "";

  if (note.length < 10 || note.length > 300) {
    return reject("Enter a resolution note of 10–300 characters.");
  }

  try {
    await resolveSuccessfulPaymentAlert({
      orderId: Number(req.params.id),
      alertId: Number(req.params.alertId),
      adminId: req.user.id,
      expectedOccurrenceCount: Number(req.body.occurrenceCount),
      note,
    });
  } catch (error) {
    if (error.status === 409) {
      return reject(error.publicMessage, 409);
    }

    throw error;
  }

  return res.redirect(303, `/admin/orders/${req.params.id}`);
}

export async function submitLiveRecovery(req, res) {
  const validId = (value) =>
    typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number(value) <= 2147483647;

  function reject(message, status = 400) {
    return res.status(status).render("error", {
      pageTitle: "Payment Recovery | Iron Culture",
      metaDescription: "Payment recovery needs attention.",
      activePage: "",
      statusCode: status,
      message,
    });
  }

  if (!validId(req.params.id) || !validId(req.params.paymentId)) {
    return reject("Invalid order or payment.");
  }

  const text = (value) => (typeof value === "string" ? value.trim() : "");

  try {
    await closeVerifiedUnpaidLiveAttempt({
      orderId: Number(req.params.id),
      paymentId: Number(req.params.paymentId),
      adminId: req.user.id,
      reference: text(req.body.reference),
      confirmChecked: req.body.confirmChecked === "yes",
      ozowFinalOutcome: req.body.ozowFinalOutcome,
      stitchFinalOutcome: text(req.body.stitchFinalOutcome),
      note: text(req.body.note),
    });
  } catch (error) {
    if (error.publicMessage) {
      return reject(error.publicMessage, error.status || 409);
    }

    throw error;
  }

  return res.redirect(303, `/admin/orders/${req.params.id}`);
}


export async function submitOzowStatusCheck(req, res) {
  const validId = (value) =>
    typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number(value) <= 2147483647;

  if (!validId(req.params.id) || !validId(req.params.paymentId)) {
    return res.status(400).render("error", {
      pageTitle: "Payment Check | Iron Culture",
      metaDescription: "The payment check could not run.",
      activePage: "",
      statusCode: 400,
      message: "Invalid order or payment.",
    });
  }

  const orderId = Number(req.params.id);
  let outcome;

  try {
    const result = await refreshOzowPaymentForOrder(orderId, {
      paymentId: Number(req.params.paymentId),
      force: true,
    });
    outcome = result.outcome;
  } catch (error) {
    console.error("Admin Ozow status check failed:", {
      orderId,
      message: error.message,
    });
    outcome = "error";
  }

  return res.redirect(
    303,
    `/admin/orders/${orderId}?ozowCheck=${encodeURIComponent(outcome)}`,
  );
}

function readAdminOrderId(value) {
  return typeof value === "string" &&
    /^[1-9]\d*$/.test(value) &&
    Number(value) <= 2147483647
    ? Number(value)
    : null;
}

function renderOrderProblem(res, message, status) {
  return res.status(status).render("error", {
    pageTitle: "Order Not Changed | Iron Culture",
    metaDescription: "The order could not be changed.",
    activePage: "",
    statusCode: status,
    message,
  });
}

export async function submitOrderDeletion(req, res) {
  const orderId = readAdminOrderId(req.params.id);

  if (!orderId) return renderOrderProblem(res, "Invalid order.", 400);

  if (req.body.confirmation !== "DELETE") {
    return renderOrderProblem(res, "Type DELETE exactly to confirm.", 400);
  }

  let result;

  try {
    result = await deleteOrArchiveAdminOrder(orderId, req.user.id);
  } catch (error) {
    if (error.publicMessage) {
      return renderOrderProblem(res, error.publicMessage, error.status);
    }

    throw error;
  }

  return res.redirect(303, `/admin/orders?notice=${result.outcome}`);
}

export async function submitOrderUnarchive(req, res) {
  const orderId = readAdminOrderId(req.params.id);

  if (!orderId) return renderOrderProblem(res, "Invalid order.", 400);

  await unarchiveAdminOrder(orderId, req.user.id);

  return res.redirect(303, `/admin/orders/${orderId}`);
}
