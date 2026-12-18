# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Iron Culture is a South African supplements store (live at https://ironculturesubs.co.za): a server-rendered Express 5 + EJS app (ES modules) on PostgreSQL, with PayFast, Ozow and Stitch Express payments.

## Commands

- `npm run dev`: start with nodemon (`npm start` for plain node). On startup the app checks the DB connection and spawns the email worker when email sending is enabled.
- There is no build step, linter or test runner (`npm test` is a stub). Tests are standalone scripts that run with node and exit non-zero on failure:
  - Single test: `node scripts/test-ozow-status-check.js`
  - Pure tests (stubbed fetch, no DB): `test-ozow-payment`, `test-ozow-notification*`, `test-ozow-status-check`, `test-ozow-return`, `test-payment-methods`.
  - DB tests (`test-order-visibility`, `test-payment-reconciliation`, `test-ozow-completion`, …) refuse to run unless `NODE_ENV=development`, `DATABASE_URL` is unset and the DB is the local `iron_culture_store`. They copy local demo **order 18** as a fixture and delete what they create. Some also require `PAYFAST_MODE=sandbox`.
  - Anything that calls `getOzowConfig()` (for example `test-ozow-token.js`) fails locally while `.env` has `OZOW_MODE=live` with `NODE_ENV=development`. `config/ozowEnvironment.js` only allows live with production and staging with development/test.
- Migrations are numbered SQL files in `database/` (`schema.sql` is the base, then `002-…` onward) and are applied by hand. There is no migration runner. Production Postgres is on **Neon**: run a new migration in Neon's SQL Editor on the production branch **before** merging code that depends on it.
- Deploys: Render auto-deploys `main`. Ship via PR into `main`, and confirm the deploy by fetching the live HTML.

## Architecture

**Request pipeline (`app.js`): order matters.** Provider webhooks (`/payments/payfast|ozow|stitch/notify`) and the Ozow customer return (`/payments/ozow/return/:orderId`) are mounted **before** the body parsers, session and CSRF. Webhooks need the raw body for signature verification (Ozow and Stitch use Svix). The return route must work for a cross-site POST, where the `SameSite=lax` session cookie isn't sent. Everything after that point gets the session (connect-pg-simple, table `user_sessions`), `loadCurrentUser`, CSRF and cart count. CSRF is a session token: every POST form needs `<input type="hidden" name="_csrf" value="<%= csrfToken %>">`.

**Layers:** `routes/` → `controllers/` (validate params, render EJS, map `error.status`/`error.publicMessage` to error pages) → `models/` (raw SQL through the shared `pg` pool in `config/database.js`, no ORM) and `services/` (payments, checkout, shipping, email). `config/*.js` validate environment variables strictly and throw on bad values. Third-party frontend libraries (Bootstrap, GSAP, Motion, three) are served straight from `node_modules` under `/vendor/*`. `public/js` is vanilla JS.

**Money and orders:** all amounts are integer cents in ZAR. Orders carry three independent states: `status` (pending → paid → processing → shipped → delivered / cancelled), `payment_status` (unpaid/paid/failed/refunded) and `shipping_rate_status` (free, flat_rate, or quote_required → quoted, where the admin sets a quote and the customer accepts a specific `quote_version` before paying). `is_demo` marks test orders and must match the provider type (sandbox/staging/test providers only for demo orders). `completePayment` enforces this.

**Payment lifecycle (the core invariant):**
1. Starting a payment creates a `payments` row whose `idempotency_key` UUID is the provider's merchant reference, plus `stock_reservations` that hold inventory (`inventory.reserved_quantity`).
2. Hosted providers (Ozow, Stitch) "claim" the attempt (`provider_request_started_at`) **before** calling the provider. Uncertain outcomes (timeouts, non-2xx) are never retried automatically and never release stock: the provider may already have created the request. Admins resolve these in `models/LivePaymentRecovery.js`.
3. `models/Payment.js#completePayment` is the single confirmation path for webhooks and for the Ozow status fallback (`services/payments/ozowStatus.js`, which queries Ozow `/v1/transactions`). It locks rows in a fixed order (**order → payment → reservations → inventory**), consumes reservations, deducts stock, records FIFO stock costs, writes `order_status_history`, clears the purchased cart items and queues the confirmation email, all in one transaction. It is idempotent.
4. Verified payments that can't be applied (amount mismatch, closed attempt, …) are stored as `payment_reconciliation_alerts` for admin review instead of failing silently.
Follow the same lock order in any new transaction that touches these tables.

**Email** uses a transactional outbox. Code inserts into `email_outbox` inside the same DB transaction (`services/orderEmailService.js#queueOrderEmail`). A child process (`scripts/watch-email-worker.js`, spawned by `services/emailWorkerProcess.js`) sends through Resend.

**Records with history are kept:** catalogue deletion retires products that have orders or stock history instead of deleting them (`models/AdminDeletion.js`). Orders work the same way: customers hide orders (`customer_hidden_at`); admins permanently delete only orders no money ever moved for and archive the rest (`admin_archived_at`). `payments` and `email_outbox` reference `orders` without `ON DELETE CASCADE`.

## Repo notes

- The `*-context.txt` files in the root are untracked scratch notes. Don't commit them, or `.env.ozow-webhook.local` (it holds the Ozow webhook signing secret).
- Local `.env` holds **live** Ozow credentials with `OZOW_CHECKOUT_ENABLED=false`. Use them only for read-only API lookups.
