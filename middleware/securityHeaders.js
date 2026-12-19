import crypto from "node:crypto";
import helmet from "helmet";

// Hosts the browser may submit a form to, or be redirected to after one.
// PayFast takes a direct form POST. Ozow and Stitch get a 303 redirect from
// our own checkout POST, and Chrome checks form-action on every redirect
// hop, so their hosted pages must be listed too. Wildcards cover the live
// and sandbox/staging hosts (www/sandbox.payfast.co.za, pay/stagingpay.ozow.com,
// express.stitch.money) and any subdomain move on the provider's side.
const paymentFormHosts = [
  "https://*.payfast.co.za",
  "https://*.ozow.com",
  "https://*.stitch.money",
];

// Product, brand, nutrition and home-slide media are uploaded to Cloudinary.
const mediaHosts = ["https://res.cloudinary.com"];

export function cspNonce(req, res, next) {
  res.locals.cspNonce = crypto.randomBytes(16).toString("base64");
  next();
}

export const securityHeaders = helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      objectSrc: ["'none'"],
      // The only inline scripts are the "js" class bootstraps in the page
      // heads; they carry the per-request nonce.
      scriptSrc: ["'self'", (req, res) => `'nonce-${res.locals.cspNonce}'`],
      scriptSrcAttr: ["'none'"],
      // A few views use style="" attributes, and the marquee sets a CSS
      // variable inline.
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", ...mediaHosts],
      mediaSrc: ["'self'", ...mediaHosts],
      fontSrc: ["'self'", "data:"],
      connectSrc: ["'self'"],
      // Google Maps embed on the store location section.
      frameSrc: ["https://www.google.com"],
      frameAncestors: ["'self'"],
      formAction: ["'self'", ...paymentFormHosts],
      // Upgrading would break plain-http localhost in development.
      upgradeInsecureRequests:
        process.env.NODE_ENV === "production" ? [] : null,
    },
  },
  // Keep the browser default so payment providers and the maps embed still
  // see our origin (helmet's default is no-referrer).
  referrerPolicy: { policy: "strict-origin-when-cross-origin" },
});

// Emails (newsletter confirmation) load the logo from /images, so those
// files must stay loadable from other origins.
export function allowCrossOriginImages(req, res, next) {
  res.set("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}
