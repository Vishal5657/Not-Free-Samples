# Hosting the Sample-to-Credit app

## What you host vs. what Shopify hosts
- **You host:** the **Remix web backend** (a long-running Node server) + a **Postgres**
  database. This serves the embedded admin UI, OAuth, and all webhook handlers
  (`/webhooks/*`), the QR route (`/r/:token`), and the extension data endpoint
  (`/wallet-data`).
- **Shopify hosts (via `shopify app deploy`):** the customer-account **extensions**
  (Wallet + profile block) and the cart-validation **Function**. These are NOT on your
  server — `shopify app deploy` uploads them to Shopify's infrastructure.

So "hosting" = (1) deploy the Remix server somewhere with a stable HTTPS URL + Postgres,
(2) `shopify app deploy` the extensions/Function, (3) run a cron for reminders.

## Host requirements
- Node 20+ long-running process (Dockerfile provided), stable public **HTTPS URL**.
- **Postgres** (managed is easiest). Switch Prisma off SQLite (below).
- Env vars: `DATABASE_URL`, `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`
  (= your host URL), `SCOPES`, and for reminders `REMINDER_WEBHOOK_URL`
  (+ optional `REMINDER_WEBHOOK_TOKEN`), and `QR_TOKEN_SECRET`.
- A **scheduler/cron** to run `npm run reminders` (e.g. daily).

## Postgres on the host (automatic)
You do **not** need to hand-edit the schema. The container boot script
`scripts/start-prod.sh` (run by `npm run docker-start`) flips the Prisma datasource to
`postgresql` on the ephemeral container and runs `prisma db push` — which creates the
schema directly from the models (no SQLite-flavored migration SQL, which would fail on
Postgres). Local dev stays on SQLite. Just point `DATABASE_URL` at your Postgres.
(The Postgres schema is validated: `prisma validate` passes with `provider = postgresql`.)

## Recommended hosts

### Render (easiest — managed Postgres + built-in Cron)
1. Push this repo to GitHub (done).
2. New → **Blueprint**, point at this repo. `render.yaml` defines a Docker **web service**,
   a **Postgres** database, and a **cron job** for reminders. (Adjust plans/region.)
3. Set the secret env vars (`SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET`, `SHOPIFY_APP_URL`,
   `REMINDER_WEBHOOK_URL`, `QR_TOKEN_SECRET`) in the Render dashboard.
4. After first deploy, copy the service URL → set it as `application_url` +
   `auth.redirect_urls` in `shopify.app.toml` and as `SHOPIFY_APP_URL`, then
   `shopify app deploy`.

### Fly.io (Docker-native, global, managed Postgres)
```bash
fly launch           # detects the Dockerfile; creates app + fly.toml
fly postgres create  # managed Postgres
fly postgres attach <db>   # sets DATABASE_URL
fly secrets set SHOPIFY_API_KEY=... SHOPIFY_API_SECRET=... SHOPIFY_APP_URL=https://<app>.fly.dev \
  SCOPES="write_store_credit_account_transactions,read_store_credit_account_transactions,read_customers,write_customers,read_orders,read_products,write_products,customer_read_customers,customer_read_store_credit_accounts,customer_read_store_credit_account_transactions" \
  REMINDER_WEBHOOK_URL=... QR_TOKEN_SECRET=...
fly deploy
```
Reminders: a scheduled **Fly Machine** running `npm run reminders`, or an external cron
hitting a small protected endpoint.

### Also fine
- **Railway** — Postgres plugin + cron.
- **Heroku** — Postgres add-on + Scheduler add-on (`npm run reminders`).
- **Any VM (DigitalOcean/Hetzner/EC2) + Docker** — most control; add Postgres + a
  system `cron` entry for reminders.

### Not recommended for a first deploy
- **Vercel/Netlify (serverless):** Remix runs, but Prisma + Postgres needs connection
  pooling (Prisma Accelerate / PgBouncer / Neon), and persistent webhook/session semantics
  are fiddlier. Use a container host instead.

## Full go-live sequence
1. Pick a host, provision Postgres, set env vars (Postgres boot is automatic — see above).
2. Deploy the Remix server; note its HTTPS URL.
3. Set `application_url` + `auth.redirect_urls` (and `SHOPIFY_APP_URL`) to that URL.
4. `shopify app deploy` → pushes webhooks, extensions, and the Function.
5. In the dev/prod store: add the full-page **Wallet** in the checkout & accounts editor.
6. Request **protected customer data** access (for customer webhooks + Wallet).
7. Set `APP_URL` in `extensions/credit-wallet/src/WalletPage.jsx` to the host URL (for
   product framing) and redeploy extensions.
8. Schedule `npm run reminders` (cron) with `REMINDER_WEBHOOK_URL` pointing at your
   Firebase/WhatsApp/email send-path.
9. Walk the live checklist in `docs/test-matrix.md`.

## Note on API keys / scopes
This session's MCP connection to the store lacks store-credit scopes, so the credit
mutations can only run from the **installed app's own token** (granted at install via the
scopes in `shopify.app.toml`). That's expected — installing the deployed app is what grants
them.
