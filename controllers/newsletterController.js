import {
  normalizeNewsletterEmail,
  isNewsletterConfirmationValid,
  confirmNewsletterSubscription,
  isNewsletterUnsubscribeValid,
  unsubscribeNewsletter,
} from "../models/Newsletter.js";
import {
  sendNewsletterConfirmation,
} from "../services/newsletterService.js";

// tone: "info" (envelope), "success" (tick) or "warning" (alert).
function renderPage(res, options = {}) {
  return res.status(options.status ?? 200).render("newsletter", {
    pageTitle: "Newsletter | Iron Culture",
    metaDescription: "Iron Culture newsletter subscription.",
    activePage: "newsletter",
    tone: options.tone ?? "info",
    heading: options.heading ?? "Stay in the loop",
    message: options.message ?? "",
    tips: options.tips ?? [],
    action: options.action ?? "",
    buttonLabel: options.buttonLabel ?? "",
    token: options.token ?? "",
    signupForm: options.signupForm ?? false,
    email: options.email ?? "",
    links: options.links ?? [{ href: "/shop", label: "Back to the Shop" }],
  });
}

export function newsletterHeaders(req, res, next) {
  res.set("Cache-Control", "no-store");
  res.set("Referrer-Policy", "no-referrer");
  res.set("X-Robots-Tag", "noindex, nofollow");
  next();
}

export async function subscribeNewsletter(req, res) {
  const email = normalizeNewsletterEmail(req.body.email);

  if (!email || req.body.consent !== "yes") {
    // Show the form again with what they typed, so only the fix is needed.
    return renderPage(res, {
      status: 400,
      tone: "warning",
      heading: "Almost there",
      message: !email
        ? "That email address doesn't look right. Check it and try again."
        : "Tick the box to agree to receive newsletter emails.",
      signupForm: true,
      email: typeof req.body.email === "string" ? req.body.email.slice(0, 254) : "",
      links: [],
    });
  }

  try {
    await sendNewsletterConfirmation(email);
  } catch (error) {
    console.error("Newsletter signup failed:", {
      name: error.name,
      code: error.code ?? null,
    });
  }

  // Same response for existing, restricted and newly requested addresses,
  // so the page never reveals who is already subscribed.
  return renderPage(res, {
    heading: "Check your inbox",
    message:
      "We've sent a confirmation link. Open it within 24 hours to finish " +
      "signing up. You're not subscribed until you confirm.",
    tips: [
      "Can't find it? Look in your spam or promotions folder.",
      "Already subscribed? You won't get another email.",
      "Still nothing? Try again in a few minutes.",
    ],
  });
}

export async function showNewsletterConfirmation(req, res) {
  const token = req.query.token;

  if (!(await isNewsletterConfirmationValid(token))) {
    return renderPage(res, {
      status: 400,
      tone: "warning",
      heading: "This link has expired",
      message:
        "Confirmation links last 24 hours and work once. If you've already " +
        "confirmed, you're subscribed. Otherwise, sign up again for a new link.",
      links: [{ href: "/#newsletter", label: "Sign Up Again" }],
    });
  }

  return renderPage(res, {
    heading: "Confirm your subscription",
    message:
      "You'll get Iron Culture product launches, restocks and offers by " +
      "email. Every email has an unsubscribe link.",
    action: "/newsletter/confirm",
    buttonLabel: "Yes, Subscribe Me",
    token,
    links: [],
  });
}

export async function confirmNewsletter(req, res) {
  const confirmed = await confirmNewsletterSubscription(req.body.token);

  if (!confirmed) {
    return renderPage(res, {
      status: 400,
      tone: "warning",
      heading: "This link has expired",
      message: "This confirmation link is no longer valid. Sign up again for a new one.",
      links: [{ href: "/#newsletter", label: "Sign Up Again" }],
    });
  }

  return renderPage(res, {
    tone: "success",
    heading: "You're in",
    message:
      "Your subscription is confirmed. Watch your inbox for new products, " +
      "restocks and deals.",
    links: [
      { href: "/#deals", label: "See Today's Deals" },
      { href: "/shop", label: "Shop Supplements" },
    ],
  });
}

export async function showNewsletterUnsubscribe(req, res) {
  const token = req.query.token;

  if (!(await isNewsletterUnsubscribeValid(token))) {
    return renderPage(res, {
      status: 400,
      tone: "warning",
      heading: "Link not recognised",
      message:
        "This unsubscribe link isn't valid. Use the link in your most recent " +
        "Iron Culture email, or contact us and we'll remove you.",
    });
  }

  return renderPage(res, {
    heading: "Unsubscribe from the newsletter?",
    message:
      "You'll stop getting newsletter emails, and any pending signup is " +
      "cancelled. Order and account emails will still arrive.",
    action: "/newsletter/unsubscribe",
    buttonLabel: "Unsubscribe",
    token,
    links: [{ href: "/", label: "Keep Me Subscribed" }],
  });
}

export async function submitNewsletterUnsubscribe(req, res) {
  const unsubscribed = await unsubscribeNewsletter(req.body.token);

  if (!unsubscribed) {
    return renderPage(res, {
      status: 400,
      tone: "warning",
      heading: "Link not recognised",
      message: "This unsubscribe link is no longer valid.",
    });
  }

  return renderPage(res, {
    tone: "success",
    heading: "You're unsubscribed",
    message:
      "You won't get any more newsletter emails. Changed your mind? You can " +
      "sign up again from the homepage at any time.",
    links: [{ href: "/#newsletter", label: "Sign Up Again" }],
  });
}
