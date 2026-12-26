# Sample-to-Credit — Shopify App

Turn **paid sample packs** into **native Shopify store credit**. When a customer buys a
sample pack, they receive store credit equal to the sample price — a wallet balance they
redeem toward the full-size product. Built for a single-brand D2C grocery store (India, INR).

> The reward primitive is **native Shopify Store Credit** only
> (`storeCreditAccountCredit` / `storeCreditAccountDebit`). No discount codes, coupons, or
> gift cards. See `docs/` for the full spec and the settled platform constraints.

## Stack
- Shopify Remix app template (`@shopify/shopify-app-remix`) — OAuth, session tokens,
  embedded App Bridge, webhook HMAC verification, Admin GraphQL client.
- Prisma (SQLite dev / Postgres prod) + Prisma session storage.
- Polaris admin UI.
- Customer Account UI Extensions (Wallet) — added in M6.
- Cart-checkout-validation Function (anti-loop) — added in M7.
- Admin API version **2026-07**.

## Prerequisites (human-side — see `docs/platform-constraints.md`)
1. Shopify Partner account + a development store.
2. Dev store on **new Customer Accounts** (NOT legacy — store credit is invisible on legacy).
3. **Store credit toggle ON** (Settings → Customer accounts → Store credit).
4. Seed data: a `sample-pack`-tagged product, its full-size parent, a test customer with a
   paid test order.
5. Shopify CLI installed (`shopify version`) and Node.js LTS.

## Local setup
```bash
npm install
cp .env.example .env          # set DATABASE_URL (defaults to SQLite)
npm run setup                 # prisma generate + migrate deploy
shopify app config link       # link to your Partner app (fills client_id, URLs)
shopify app dev               # tunnel + install on your dev store
```

`shopify app dev` injects `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`, and
`SCOPES` from your linked app — you should not hardcode secrets.

## Scopes (least privilege)
`write_store_credit_account_transactions`, `read_store_credit_account_transactions`,
`read_customers`, `read_orders`, `read_products` (app) +
`customer_read_store_credit_accounts` (extension).

## Scripts
- `npm run dev` — `shopify app dev`
- `npm run build` — production build
- `npm run typecheck` — `tsc --noEmit`
- `npm run setup` — prisma generate + migrate deploy
- `npm run reminders` — run the expiry-reminder job (M9)

## Milestones
See `docs/implementation-plan.md` (M1–M10) and `docs/progress-log.md` for current status.

## Repo layout
```
app/
  routes/                 Remix routes (embedded admin + webhook handlers)
  models/                 server-side domain logic (money, analytics, reminders)
  shopify.server.ts       shopifyApp() config
  db.server.ts            Prisma client
prisma/schema.prisma      data model (§6)
scripts/run-reminders.ts  reminders entrypoint
docs/                     seven-file project context (source of truth)
```

## Customer-account Wallet (M6) — merchant setup step

The Wallet is delivered by two customer-account UI extensions in `extensions/`:
`credit-wallet` (full-page) and `credit-wallet-profile` (profile block). After
`shopify app deploy`, a merchant must **add the full-page Wallet in the checkout &
accounts editor** (Settings → Checkout → Customer accounts editor → add the page) — the
page does not load until it's added, even if something links to it. The profile block
appears automatically on the account profile and links to the Wallet.

Reading store-credit balances from the extension requires **protected customer data
access** to be approved for the app before it can go live.
