import { randomUUID } from "node:crypto";

import { getEmailConfig } from "../config/email.js";
import {
  normalizeNewsletterEmail,
  requestNewsletterConfirmation,
} from "../models/Newsletter.js";
import { deliverQueuedEmail } from "./emailDeliveryService.js";

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Table layout and inline styles so it renders in Gmail, Outlook and
// Apple Mail. Dark header, light body for reading, one red button.
export function confirmationEmailHtml({ confirmationUrl, unsubscribeUrl, logoUrl }) {
  const confirm = escapeHtml(confirmationUrl);
  const unsubscribe = escapeHtml(unsubscribeUrl);
  const logo = escapeHtml(logoUrl);
  const font = "Arial, Helvetica, sans-serif";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<title>Confirm your Iron Culture subscription</title>
</head>
<body style="margin:0;padding:0;background:#ececec;">
<div style="display:none;max-height:0;overflow:hidden;">One tap to confirm. You're not subscribed until you do.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ececec;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;">
<tr><td style="background:#0d0d0d;border-bottom:4px solid #d90000;padding:22px 28px;">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px;"><img src="${logo}" width="40" height="40" alt="" style="display:block;border:0;"></td>
<td style="font-family:${font};color:#ffffff;font-size:18px;font-weight:800;letter-spacing:0.5px;">IRON CULTURE<br><span style="color:#d90000;font-size:10px;letter-spacing:4px;">SUPPLEMENTS</span></td>
</tr></table>
</td></tr>
<tr><td style="padding:32px 28px 8px;font-family:${font};color:#151515;">
<h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;font-weight:800;text-transform:uppercase;">Confirm your subscription</h1>
<p style="margin:0 0 24px;font-size:16px;line-height:1.6;color:#3a3a3a;">You asked to get Iron Culture product launches, restocks and offers by email. Tap the button to confirm.</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#d90000;">
<a href="${confirm}" style="display:inline-block;padding:15px 28px;font-family:${font};font-size:15px;font-weight:800;letter-spacing:1px;color:#ffffff;text-decoration:none;text-transform:uppercase;">Confirm Subscription</a>
</td></tr></table>
<p style="margin:24px 0 0;font-size:14px;line-height:1.6;color:#5a5a5a;">This link expires in 24 hours. Opening the email doesn't subscribe you: you have to confirm on the page that opens.</p>
<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#5a5a5a;">Button not working? Paste this link into your browser:<br><a href="${confirm}" style="color:#b80000;word-break:break-all;">${confirm}</a></p>
</td></tr>
<tr><td style="padding:24px 28px 28px;font-family:${font};">
<p style="margin:0;padding-top:18px;border-top:1px solid #e2e2e2;font-size:12px;line-height:1.6;color:#7a7a7a;">Didn't ask for this? Ignore this email and nothing happens, or <a href="${unsubscribe}" style="color:#7a7a7a;">cancel this request</a>.<br>Iron Culture Supplements · Ficksburg, South Africa</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

export async function sendNewsletterConfirmation(rawEmail) {
  const config = getEmailConfig();
  const email = normalizeNewsletterEmail(rawEmail);

  if (!config.enabled) {
    throw new Error("Newsletter sending is disabled.");
  }

  // Never redirect another person's confirmation to the test inbox.
  if (!email) return;

  // Test mode accepts only the configured test address.
  // Confirmation links always go to the requested subscriber.
  if (config.mode === "test" && email !== config.testRecipient.toLowerCase()) {
    return;
  }

  const baseUrl = new URL(process.env.NEWSLETTER_PUBLIC_BASE_URL?.trim() || "");

  if (
    baseUrl.protocol !== "https:" ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.pathname !== "/" ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    throw new Error("Set a valid HTTPS newsletter origin.");
  }

  const request = await requestNewsletterConfirmation(email);

  if (!request) return;

  const confirmationUrl = new URL("/newsletter/confirm", baseUrl.origin);
  confirmationUrl.searchParams.set("token", request.token);

  const unsubscribeUrl = new URL("/newsletter/unsubscribe", baseUrl.origin);
  unsubscribeUrl.searchParams.set("token", request.unsubscribeToken);

  const logoUrl = new URL("/images/logo.png", baseUrl.origin);

  const emailJob = {
    delivery_key: randomUUID(),
    attempt_count: 1,
    delivery_payload: {
      from: config.from,
      to: [request.email],
      subject:
        `${config.mode === "test" ? "[SANDBOX TEST] " : ""}` +
        "Confirm your Iron Culture subscription",
      html: confirmationEmailHtml({
        confirmationUrl: confirmationUrl.href,
        unsubscribeUrl: unsubscribeUrl.href,
        logoUrl: logoUrl.href,
      }),
      text: [
        "You requested Iron Culture product news and offers.",
        "Confirm your subscription using the link below:",
        confirmationUrl.href,
        "",
        "This confirmation link expires in 24 hours.",
        "Opening the link does not subscribe you automatically.",
        "",
        "If you did not request this, ignore this email.",
        "To cancel this request or unsubscribe:",
        unsubscribeUrl.href,
        "",
        "Iron Culture Supplements",
      ].join("\n"),
    },
  };

  const result = await deliverQueuedEmail(emailJob, config);

  if (result.status !== "sent") {
    console.error("Newsletter delivery result:", {
      status: result.status,
      message: result.message,
    });

    throw new Error("Newsletter confirmation was not confirmed accepted.");
  }
}
