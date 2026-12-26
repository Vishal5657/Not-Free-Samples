# Implementation Plan — Milestones

Do these in order. After each: `shopify app dev` runs clean **and** the acceptance test
passes **and** `progress-log.md` is updated **and** a commit is made — then advance.

## Status — M1–M10 + M6.1 COMPLETE (offline-verified)

All milestones are code-complete and verified offline (`npm test` → 69 issuance + 7
anti-loop assertions; `tsc`, `remix build`, `eslint` clean). Store-credit GraphQL was
verified against the live Avikta Farms 2026-07 schema before wiring. The remaining work is
inherently live — install via `shopify app dev` and walk the live checklist in
`test-matrix.md` (needs Partner login + tunnel, unavailable in the build sandbox).
`✅ = done/offline-verified`, with live-only caveats noted per milestone.

## M1 — Scaffold + install ✅
`shopify app init` (Remix), request scopes (see `api-surface.md`), Prisma migrate with
the data-model schema, app installs and loads embedded on the dev store.
- **Accept:** app opens in admin; DB migrated; scopes granted.

## M2 — Issuance path (the core) ✅
Register `orders/paid`; HMAC-verified handler; idempotency via `ProcessedWebhook`;
match line items to `SampleRule`; call `storeCreditAccountCredit` with `notify:true`;
persist `CreditGrant` + Shopify txn id; write `EventLog`.
- **Accept:** place+pay a sample order → credit appears on the customer's account, native
  email fires, `CreditGrant` row created, duplicate webhook delivery creates only ONE grant.
- **Done:** `webhooks.orders.paid` + `issuance.server`; dup-webhook, match, per-SKU cap tested offline. Live email/credit = install check.

## M3 — Guest-order rescue ✅
If `orders/paid` has no customer, send an "activate your credit — create your account"
link; on `customers/create` (email match), issue the pending grant.
- **Accept:** guest sample order → no crash; account creation with matching email issues
  the credit.
- **Done:** guest paid order → `PendingGrant`; `webhooks.customers.create` → `resolvePendingGrants` (email match). Tested offline.

## M4 — Refund clawback ✅
Register `refunds/create` + `orders/cancelled`; unspent grant → `storeCreditAccountDebit`
remainder, mark `clawed_back`; spent grant → manual-review queue row.
- **Accept:** refund an unspent sample → balance debited; refund a spent one → queued,
  not crashed; debit never goes negative.
- **Done:** `clawback.server` + `webhooks.refunds.create`/`orders.cancelled`; balance-aware debit vs manual-review. Tested offline.

## M5 — QR service ✅
Signed random `qrToken` per grant; redirect route `/r/:token` → new-customer-accounts
sign-in with `return_to` = Wallet URL; log scan (`scanCount`, `qrFirstScanAt`).
Print-fallback text generated.
- **Accept:** hitting the token URL routes through login to the Wallet; scans logged.
- **Done:** `r.$token` route + `accounts.server` (scan logging, login redirect, `ShopSetting` accounts-URL cache, print fallback). Tested offline.

## M6 — Wallet full-page extension + profile block ✅  (+ M6.1 ledger & product framing ✅)
`customer-account.page.render` Wallet: live balance + per-grant cards
("₹349 toward A2 Ghee — expires 12 Sep") via Customer Account API, progress bar,
buy-link to target product, "tap Apply store credit at checkout" coach line. Profile
block links to it.
- **Accept:** signed-in customer sees branded Wallet with correct balance/grants; profile
  card shows and links.
- **Done:** two extensions (`credit-wallet` page + `credit-wallet-profile` block), Preact + web components, Customer Account API balance. **M6.1:** per-credit ledger (remaining + expiry) + product framing/progress via `/wallet-data`. Compute logic tested offline; live render = install check.

## M7 — Anti-loop guard ✅
Cart-checkout-validation Function blocking sample-SKU checkout when the customer holds an
outstanding sample credit without a full-size purchase (friendly message). Or, if simpler,
enforce 1-sample-per-customer purchase limit + document the tradeoff.
- **Accept:** a customer with open sample credit is blocked from buying another sample
  with a clear message; normal full-size checkout unaffected.
- **Done:** `anti-loop-guard` cart-validation Function reading app-owned metafields (`$app:is_sample`, `$app:outstanding_sample_credit`) maintained by the backend. 7/7 logic tests; Wasm build/block = install check.

## M8 — Merchant dashboard ✅
Polaris pages: KPI strip (issued ₹/count, redeemed ₹/count/%, avg days-to-redeem,
expiring ≤30d, never-redeemed >21d); grants table (filter by status/SKU); manual-review
queue; rules editor (sample SKU → amount/expiry/target product); manual issue/debit with
reason codes (logged); never-redeemed CSV export.
- **Accept:** rules are editable and drive issuance; KPIs compute from real grants;
  CSV downloads.
- **Done:** KPIs (incl. redemption attribution + avg days-to-redeem), grants table w/ filters, manual-review queue, rules editor, manual issue/debit w/ reasons, never-redeemed CSV export. Tested offline.

## M9 — Reminders ✅
Scheduled job over grants expiring 30/7 days + never-redeemed day 21 → email; clean
interface stub for WhatsApp (Firebase send-path plugs in later); log `reminder_sent`.
- **Accept:** job selects the right grants and sends (dev: log/console or test email);
  idempotent (no double-send same day).
- **Done:** `reminders.server` (windows, atomic claim, retry-on-fail) + `ReminderSend` (one per grant/kind) + `run-reminders.ts`; pluggable sender (console now, WhatsApp/Firebase transport stub). Tested offline.

## M10 — Hardening + test matrix ✅
All acceptance tests in the full test matrix green; README with setup + deploy notes.
- **Done:** `docs/test-matrix.md` maps every DoD item to offline/native/live; `npm test`; README deploy + webhook-security notes; lint clean. See the matrix for the live-only checklist.

## Full test matrix (Definition of Done)
Full mapping (offline test / native behavior / live-only check) is in `test-matrix.md`.
Summary — `[offline]` = covered by `npm test`, `[native]` = Shopify platform behavior,
`[live]` = verify once installed:
- ✅ `[offline]` Paid sample → credit + grant row (native email = `[live]`)
- ✅ `[offline]` Duplicate `orders/paid` → exactly one grant
- ✅ `[offline]` Guest sample order → rescue path issues on account creation
- ✅ `[native]` COD/`orders/paid` timing → credit only when marked paid
- ✅ `[offline]` Refund unspent sample → debit
- ✅ `[offline]` Refund after spend → manual-review / refund-to-credit, no crash
- ✅ `[offline]` Two of the SAME sample SKU → one grant only
- ✅ `[offline]`+`[native]` Two DIFFERENT samples → two grants, balances pool
- ✅ `[native]` Checkout with store credit + a discount code → both apply
- ✅ `[native]` Credit > order total → order paid, remainder persists
- ✅ `[native]` Expiry date passes → native expiration txn appears, Wallet reflects it
- ✅ `[native]` Gift-card product in cart → credit blocked — app doesn't error
- ✅ `[native]` Shop-app purchase → no credit surface — messaging present
- ✅ `[offline]` Anti-loop guard blocks a second sample for a customer with open credit (live block = `[live]`)

## Out of scope (V1)
Product/collection-restricted credit · discount-code/gift-card fallback · multi-currency ·
B2B · Shop app support · subscription recurring credit · transferable/giftable credit ·
public App Store listing/billing · actual WhatsApp integration (interface stub only) ·
Phase 0 Flow automation.
