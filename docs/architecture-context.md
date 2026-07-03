# Architecture Context

## Stack (use exactly this unless told otherwise)
- **App shell:** Shopify Remix app template — `shopify app init` (Remix +
  `@shopify/shopify-app-remix`). Provides OAuth, session-token auth, embedded App Bridge,
  webhook registration, HMAC verification, authenticated Admin GraphQL client.
  **Do not hand-roll auth.**
- **Persistence + session storage:** Prisma. SQLite for dev, Postgres for prod. Prisma
  session storage is the template default — keep it.
- **Admin UI:** Polaris (ships with the template).
- **Customer-facing UI:** Customer Account UI Extensions (Preact + Shopify web
  components), scaffolded with
  `shopify app generate extension --template customer_account_ui`.
- **Anti-loop guard:** cart-checkout-validation Function
  (schema: `functions_cart_checkout_validation`).
- **Reminders (Phase 1.5):** scheduled job. Dev = simple cron/worker. Prod = clean
  interface into existing Firebase/WhatsApp send-path (interface stub only in V1).
- **API version:** target **2026-07** (or the latest stable the CLI offers — confirm).

## System diagram (text)

```
                         ┌─────────────────────────────────────────┐
   Shopify Storefront    │              REMIX APP (server)          │
   / Checkout            │                                          │
        │                │  Webhook handlers (HMAC + dedupe):       │
        │  orders/paid   │   • orders/paid    → issue credit  (M2)  │
        ├───────────────▶│   • customers/create → guest rescue(M3)  │
        │  refunds/create│   • refunds/create → clawback      (M4)  │
        ├───────────────▶│   • orders/cancelled → clawback    (M4)  │
        │                │                                          │
        │                │  Admin GraphQL client (server-only):     │
        │                │   • storeCreditAccountCredit             │
        │                │   • storeCreditAccountDebit              │
        │                │   • customer/order/product queries       │
        │                │                                          │
        │                │  Routes:                                 │
        │                │   • /r/:token  QR deep-link       (M5)   │
        │                │   • /app/*     Polaris dashboard  (M8)   │
        │                │                                          │
        │                │  Prisma DB: SampleRule, CreditGrant,     │
        │                │   CustomerIndex, EventLog,               │
        │                │   ProcessedWebhook, sessions             │
        │                │                                          │
        │                │  Scheduled job: expiry reminders  (M9)   │
        │                │   └── Firebase/WhatsApp stub interface   │
        │                └─────────────────┬────────────────────────┘
        │                                  │ reads balance (Customer Account API)
        │                                  ▼
   Customer Account  ◀──── Wallet full-page extension          (M6)
   (new accounts)         Profile block "You have ₹X credit"   (M6)
                                  │
   Checkout  ◀──── Cart-checkout-validation Function (anti-loop) (M7)
```

## Where each of the 7 capabilities lives
1. **Auto-issue on sample purchase** → Remix `orders/paid` webhook handler + Admin
   GraphQL `storeCreditAccountCredit`.
2. **Framing/Wallet UX** → Customer Account UI Extension (Wallet page + profile block).
3. **QR deep-link flow** → Remix route `/r/:token` → sign-in `return_to` Wallet.
4. **Refund clawback** → Remix `refunds/create` + `orders/cancelled` handlers +
   `storeCreditAccountDebit` / manual-review queue.
5. **Expiry reminders** → Remix scheduled job + send-path interface stub.
6. **Fraud caps** → Remix issuance logic (per-SKU / velocity caps) +
   cart-checkout-validation Function (anti-loop).
7. **Conversion analytics** → Remix Polaris dashboard + CSV export.

## Trust boundary
- **Server (Remix):** all credit mutations, all webhook processing, all DB writes.
- **Client (extensions/Functions):** read-only for balances; the Function only returns
  allow/block decisions. Never grant/debit from client code.

## What Shopify provides natively (we do NOT rebuild)
Balance ledger, checkout redemption, expiry enforcement (FIFO), issued-credit email,
account visibility, base reports/segments, non-transferability, refund-to-credit.
