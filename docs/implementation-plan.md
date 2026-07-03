# Implementation Plan — Milestones

Do these in order. After each: `shopify app dev` runs clean **and** the acceptance test
passes **and** `progress-log.md` is updated **and** a commit is made — then advance.

## M1 — Scaffold + install
`shopify app init` (Remix), request scopes (see `api-surface.md`), Prisma migrate with
the data-model schema, app installs and loads embedded on the dev store.
- **Accept:** app opens in admin; DB migrated; scopes granted.

## M2 — Issuance path (the core)
Register `orders/paid`; HMAC-verified handler; idempotency via `ProcessedWebhook`;
match line items to `SampleRule`; call `storeCreditAccountCredit` with `notify:true`;
persist `CreditGrant` + Shopify txn id; write `EventLog`.
- **Accept:** place+pay a sample order → credit appears on the customer's account, native
  email fires, `CreditGrant` row created, duplicate webhook delivery creates only ONE grant.

## M3 — Guest-order rescue
If `orders/paid` has no customer, send an "activate your credit — create your account"
link; on `customers/create` (email match), issue the pending grant.
- **Accept:** guest sample order → no crash; account creation with matching email issues
  the credit.

## M4 — Refund clawback
Register `refunds/create` + `orders/cancelled`; unspent grant → `storeCreditAccountDebit`
remainder, mark `clawed_back`; spent grant → manual-review queue row.
- **Accept:** refund an unspent sample → balance debited; refund a spent one → queued,
  not crashed; debit never goes negative.

## M5 — QR service
Signed random `qrToken` per grant; redirect route `/r/:token` → new-customer-accounts
sign-in with `return_to` = Wallet URL; log scan (`scanCount`, `qrFirstScanAt`).
Print-fallback text generated.
- **Accept:** hitting the token URL routes through login to the Wallet; scans logged.

## M6 — Wallet full-page extension + profile block
`customer-account.page.render` Wallet: live balance + per-grant cards
("₹349 toward A2 Ghee — expires 12 Sep") via Customer Account API, progress bar,
buy-link to target product, "tap Apply store credit at checkout" coach line. Profile
block links to it.
- **Accept:** signed-in customer sees branded Wallet with correct balance/grants; profile
  card shows and links.

## M7 — Anti-loop guard
Cart-checkout-validation Function blocking sample-SKU checkout when the customer holds an
outstanding sample credit without a full-size purchase (friendly message). Or, if simpler,
enforce 1-sample-per-customer purchase limit + document the tradeoff.
- **Accept:** a customer with open sample credit is blocked from buying another sample
  with a clear message; normal full-size checkout unaffected.

## M8 — Merchant dashboard
Polaris pages: KPI strip (issued ₹/count, redeemed ₹/count/%, avg days-to-redeem,
expiring ≤30d, never-redeemed >21d); grants table (filter by status/SKU); manual-review
queue; rules editor (sample SKU → amount/expiry/target product); manual issue/debit with
reason codes (logged); never-redeemed CSV export.
- **Accept:** rules are editable and drive issuance; KPIs compute from real grants;
  CSV downloads.

## M9 — Reminders
Scheduled job over grants expiring 30/7 days + never-redeemed day 21 → email; clean
interface stub for WhatsApp (Firebase send-path plugs in later); log `reminder_sent`.
- **Accept:** job selects the right grants and sends (dev: log/console or test email);
  idempotent (no double-send same day).

## M10 — Hardening + test matrix
All acceptance tests in the full test matrix green; README with setup + deploy notes.

## Full test matrix (Definition of Done)
- Paid sample → credit + native email + grant row
- Duplicate `orders/paid` → exactly one grant
- Guest sample order → rescue path issues on account creation
- COD/`orders/paid` timing → credit only when marked paid
- Refund unspent sample → debit
- Refund after spend → manual-review / refund-to-credit, no crash
- Two of the SAME sample SKU → one grant only
- Two DIFFERENT samples → two grants, balances pool
- Checkout with store credit + a discount code → both apply
- Credit > order total → order paid, remainder persists
- Expiry date passes → native expiration txn appears, Wallet reflects it
- Gift-card product in cart → credit blocked (native) — app doesn't error
- Shop-app purchase → no credit surface (expected) — messaging present
- Anti-loop guard blocks a second sample for a customer with open credit

## Out of scope (V1)
Product/collection-restricted credit · discount-code/gift-card fallback · multi-currency ·
B2B · Shop app support · subscription recurring credit · transferable/giftable credit ·
public App Store listing/billing · actual WhatsApp integration (interface stub only) ·
Phase 0 Flow automation.
