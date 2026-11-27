# LoyaltyAI

Multi-tenant loyalty, CRM, and retention platform. Customers join from a QR code in the mobile browser. Businesses record purchases against an append-only points and stamps ledger.

## What runs locally

- Next.js staff dashboard, customer join page, and loyalty card.
- Express API at `/api/v1`, with the browser calling it only through the Next.js cookie proxy.
- PostgreSQL with row-level security. The API connects as `loyalty_app`, which cannot bypass RLS.
- RFM segments, heuristic churn scores, campaign drafts, and an email console provider.
- A Postgres message queue. Redis and BullMQ are used only when `REDIS_URL` is set.

## What is not operational until you add credentials

WhatsApp delivery, SMS verification in production, Apple Wallet, Google Wallet, card checkout, and an external LLM. Those endpoints return a specific unavailable error instead of pretending to send or charge. See [docs/SETUP.md](docs/SETUP.md).

## Start

```powershell
npm install
npm run migrate
npm run dev
```

Open http://localhost:3000. Create a business, save a stamp program, and open the registration QR. The API listens on port 4000.

Tests:

```powershell
npm test
```

The test suite uses the `loyaltyai_test` database. Apply migrations to it before the first run; the commands are in [docs/SETUP.md](docs/SETUP.md).
