# Progress Log

Append at the end of every work session. Newest entry at the top.

---

## 2026-07-03 — Session 1 (cont.) — M1 scaffold (code side complete & verified)

**Decision:** `shopify app init` requires interactive Partner-account login, and this
remote environment's proxy blocks that OAuth (HTTP 403). So the CLI scaffolder can't run
headless here. Chose to **build the Remix + Prisma scaffold by hand**, faithful to the
official template, so `shopify app dev` runs the moment an authenticated CLI + dev store
is pointed at it. (Shopify CLI v4.3.0 *did* install successfully via npm.)

**Done (M1):**
- Full Remix app scaffold: `package.json`, `vite.config.ts`, `tsconfig.json`,
  `shopify.app.toml` (scopes §4 + all webhook subscriptions, api 2026-07),
  `shopify.web.toml`, `.gitignore`, `.env.example`, `README.md`, `.eslintrc.cjs`.
- Core server: `app/shopify.server.ts` (shopifyApp + Prisma session storage; API version
  kept as `"2026-07"` string cast to avoid depending on an unreleased enum member),
  `app/db.server.ts`, `app/entry.server.tsx`, `app/root.tsx`, `app/routes.ts`.
- Routes: `_index` (splash), `auth.$`, `auth.login`, `app` (embedded shell + NavMenu),
  `app._index` (KPI dashboard), `app.grants`, `app.rules`, `app.review` (M8 placeholders).
- Webhook handlers: `app/uninstalled`, `app/scopes_update` (full), plus authenticated
  HMAC stubs for `orders/paid` (M2), `refunds/create` + `orders/cancelled` (M4),
  `customers/create` (M3).
- Models: `money.server.ts`, `analytics.server.ts` (KPIs), `reminders.server.ts` (M9
  send-path interface with console/whatsapp channels + idempotent job) +
  `scripts/run-reminders.ts`.
- Prisma schema (§6) + `PendingGrant` (for M3 guest rescue). Initial migration
  `20260703174435_init` created and applied to SQLite.

**Verified locally (green):** `npm install` (929 pkgs) · `prisma generate` ·
`prisma migrate dev` · `tsc --noEmit` (0 errors) · `remix vite:build` (0 errors; only a
benign Polaris-internal CSS `@media ... and print` warning).

**Not verifiable here (needs your machine):** the live half of M1's acceptance test —
"app opens embedded in admin; scopes granted." That requires Partner login + dev store +
tunnel, which the remote proxy blocks. Run `shopify app config link` then
`shopify app dev` locally to complete it.

**Next:** M2 — issuance path. Implement `webhooks.orders.paid`: match line items to
`SampleRule` → `storeCreditAccountCredit(notify:true)` → persist `CreditGrant` + txn id →
`EventLog`; idempotency via `ProcessedWebhook`. **Verify the exact
`storeCreditAccountCredit` mutation shape against the 2026-07 schema before wiring it**
(Shopify Dev MCP tools are available this session).

**Open question for the human:** please confirm §0 prerequisites 1–4 (Partner account,
new Customer Accounts, store-credit toggle ON, seeded sample/parent/test-order) so M2's
live acceptance test can pass on your dev store.

---

## 2026-07-03 — Session 1 — STEP 0 (project-context bootstrap)

**Done:**
- Confirmed repo state: fresh, empty repo on branch
  `claude/shopify-sample-credit-app-pdt8a8` (no commits yet).
- Environment probe: Node v22.22.2 ✓, npm 10.9.7 ✓, git 2.43.0 ✓,
  **Shopify CLI: MISSING** (not installed in this environment).
- Created the seven `/docs` context files (STEP 0 complete):
  `AGENTS.md`, `project-overview.md`, `architecture-context.md`,
  `platform-constraints.md`, `api-surface.md`, `implementation-plan.md`,
  `progress-log.md`.

**Open questions / blockers (need human confirmation before M1):**
1. **Shopify Partner account + development store** created? (§0.1)
2. Dev store on **new Customer Accounts** (not legacy)? (§0.2 — hard blocker)
3. **Store credit toggle ON**? (§0.3)
4. Dev store **seeded**: a `sample-pack`-tagged product, its full-size parent, and a
   test customer with a placed+paid test order? (§0.4)
5. **Shopify CLI** — not present in this environment. M1 (`shopify app init`,
   `shopify app dev`) needs it. How do we want to proceed:
   - install the CLI here, OR
   - scaffold the Remix app structure manually / offline and run `shopify app dev`
     from a machine that has the CLI + tunnel + dev store?
6. Confirm the **API version** the CLI offers (target 2026-07 or latest stable).

**Next:** Await human confirmation of prerequisites 1–4 and a decision on 5.
Then start **M1 — Scaffold + install**.

**Decisions made:** none yet (bootstrap only).
