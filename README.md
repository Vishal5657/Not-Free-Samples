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
- Store credit: `write_store_credit_account_transactions`, `read_store_credit_account_transactions`
- Reads: `read_customers`, `read_orders`, `read_products`
- Anti-loop metafields: `write_customers`, `write_products`
- Wallet extensions (Customer Account API): `customer_read_customers`,
  `customer_read_store_credit_accounts`, `customer_read_store_credit_account_transactions`

## Scripts
- `npm run dev` — `shopify app dev`
- `npm run build` — production build
- `npm run typecheck` — `tsc --noEmit`
- `npm run setup` — prisma generate + migrate deploy
- `npm test` — offline suites (issuance + anti-loop) against real SQLite + a mock Admin client
- `npm run reminders` — run the expiry-reminder job (M9)

## Testing
Business logic is verified offline (no live store needed) with real Prisma SQLite and a
mock Admin GraphQL client:
- `npm run test:issuance` — 64 assertions: issuance, idempotency, guest rescue, clawback,
  redemption attribution, QR scans, reminders, KPIs.
- `npm run test:anti-loop` — 7 assertions: the cart-validation Function's decision logic.

See `docs/test-matrix.md` for how every Definition-of-Done item maps to an offline test,
native Shopify behavior, or a live-only check (run once installed).

## Deploy to production
1. **Database:** switch `prisma/schema.prisma` datasource `provider` to `postgresql` and
   set `DATABASE_URL` to your Postgres URL; run `npm run setup` (migrate deploy).
2. **App config:** `shopify app deploy` pushes the app config, webhook subscriptions,
   extensions, and the Function to your Partner app. Set `application_url` + `auth.redirect_urls`
   to your production host (do not keep the `example.com` placeholders).
3. **Secrets:** provide `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`,
   `SCOPES`, `DATABASE_URL`, and `QR_TOKEN_SECRET` via your host's env (never commit `.env`).
4. **Protected customer data:** request + get approval (customer webhooks and the Wallet
   extension read customer data). Required before the app can go live.
5. **Wallet:** after deploy, add the full-page Wallet in the checkout & accounts editor
   (see below). The profile block appears automatically.
6. **Function:** the anti-loop guard reads app-owned metafields (`$app:is_sample` on sample
   variants, `$app:outstanding_sample_credit` on customers) the backend maintains. Create
   your sample rules (which mark variants) before relying on the block.
7. **Reminders:** schedule `npm run reminders` (cron/worker) and swap the console sender for
   your real transport via `createTransportSender(...)` in `app/models/reminders.server.ts`
   (the existing Firebase/WhatsApp send-path plugs in here).

## Webhook security
All webhook routes authenticate via `authenticate.webhook` (HMAC verification by the
framework); each handler then dedupes on `ProcessedWebhook` (`<id>:<topic>`), so Shopify
retries and replays are idempotent. Handlers release their dedupe claim and rethrow on
failure so a genuine error triggers Shopify's retry.


## Milestones
See `docs/implementation-plan.md` (M1–M10) and `docs/progress-log.md` for current status.

## Repo layout
```
app/
  routes/                 Remix routes (embedded admin + webhook handlers)
  models/                 server-side domain logic (issuance, clawback, accounts,
                          metafields, manual, reminders, analytics, money, token)
  shopify.server.ts       shopifyApp() config
  db.server.ts            Prisma client
extensions/
  credit-wallet/          full-page Wallet (customer-account.page.render)
  credit-wallet-profile/  profile-block card
  anti-loop-guard/        cart-checkout-validation Function (M7)
prisma/schema.prisma      data model (§6)
scripts/
  test-issuance.ts        offline suite (issuance → reminders → KPIs)
  test-anti-loop.mjs      Function logic unit test
  run-reminders.ts        reminders entrypoint
docs/                     eight-file project context (source of truth) + test-matrix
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

### Wallet ledger + product framing (M6.1)
The Wallet shows a **per-credit ledger** (remaining amount + expiry) read from the
Customer Account API's `storeCreditAccount.transactions` — this needs the
`customer_read_store_credit_account_transactions` scope; the ledger query degrades
gracefully (balance still shows) if the scope isn't granted.

The **product framing / progress bar** ("₹349 of ₹800 toward A2 Ghee") comes from the
app backend route `/wallet-data`, authenticated with the extension's session token
(`authenticate.public.customerAccount`). Framing is resolved once at rule-creation
(target product title/price/url) and stored on each grant, so the endpoint is a pure DB
read. **Set `APP_URL` at the top of `extensions/credit-wallet/src/WalletPage.jsx`** to the
deployed app URL (the `shopify app dev` tunnel URL in dev) to enable it — left empty, the
Wallet still shows balance + ledger, just without the progress bar.
