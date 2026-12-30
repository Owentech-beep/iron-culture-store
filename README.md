# Iron Culture

An online store for a South African sports nutrition retailer, built as client work. Customers browse, order and pay; the owner runs products, stock, orders and marketing from an admin area.

**Website:** [ironculturesubs.co.za](https://ironculturesubs.co.za)

![Iron Culture design board showing the shop, checkout, account and admin screens](.github/cover.webp)

*Design board of the main screens, with sample data.*

## What it does

**For customers**
- Product catalogue with brands, goals, sizes, flavours and nutrition labels
- Accounts, password reset, cart and order history
- Checkout with PayFast, Ozow and Stitch
- Free, flat-rate or quoted delivery, where the customer accepts the quote before paying

**For the owner**
- Products, variants, prices, sale badges, images, brand logos and home page slides
- Stock with reservations and FIFO stock costs
- Orders, delivery quotes, dispatch emails, customers and newsletter
- A review queue for any payment that could not be matched to an order

## Engineering notes

Taking real money is the hard part of a store, so most of the care went there.

- **One path confirms a payment.** Every provider ends in [`completePayment`](models/Payment.js). It locks the order, payment, reservations and inventory in a fixed order, then deducts stock, records costs and queues the email in a single transaction. Running it twice changes nothing.
- **Stock is reserved when a payment starts**, so two customers cannot buy the last item.
- **Uncertain payments are never guessed.** After a timeout the stock stays held and the case goes to an admin, because the provider may already have taken the money.
- **Webhooks are verified** against the raw request body before anything else reads it.
- **Emails use an outbox.** They are saved with the order and sent by a separate worker, so a mail outage cannot lose one.
- **Money is stored as whole cents**, never as decimals.

## Built with

Node.js, Express 5, EJS, PostgreSQL (plain SQL, no ORM), Bootstrap 5, GSAP, Motion and Three.js. Cloudinary stores images and Resend sends email.

## Run it locally

You need Node.js and PostgreSQL.

```bash
git clone https://github.com/Owentech-beep/iron-culture-store.git
cd iron-culture-store
npm install
cp .env.example .env    # fill in your own values
```

Create the database, run `database/schema.sql`, then the numbered files in `database/` in order. After that:

```bash
npm run dev             # http://localhost:3000
```

Tests are standalone scripts, for example `node scripts/test-ozow-payment.js`.

## Where things are

| Folder | What is in it |
|---|---|
| `routes/`, `controllers/` | Pages, forms and webhooks |
| `models/` | SQL and the order, stock and payment rules |
| `services/` | Payment providers, checkout, shipping and email |
| `database/` | The schema and its numbered migrations |
| `views/`, `public/` | Templates, styles and browser scripts |
| `scripts/` | Tests and admin tools |

---

Built by **[Owen Makhuwila](https://github.com/Owentech-beep)** · [Portfolio](https://owentech-official-portfolio.vercel.app/projects/iron-culture) · [LinkedIn](https://www.linkedin.com/in/owen-makhuwila-3772a5428/)
