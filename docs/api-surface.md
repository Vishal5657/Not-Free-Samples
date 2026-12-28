# Shopify API Surface

Target API version: **2026-07** (confirm against CLI at scaffold time).

## Access scopes (least privilege)
App scopes:
- `write_store_credit_account_transactions`
- `read_store_credit_account_transactions`
- `read_customers`
- `read_orders`
- `read_products`

Extension scope:
- `customer_read_store_credit_accounts`

## Admin GraphQL mutations
- **Issue credit:**
  `storeCreditAccountCredit(id: <CustomerGID>, creditInput: { creditAmount: { amount, currencyCode: "INR" }, expiresAt, notify: true })`
  — `id` may be a Customer GID; Shopify auto-creates the store-credit account.
- **Clawback / debit:**
  `storeCreditAccountDebit(id, debitInput: { debitAmount: { amount, currencyCode: "INR" } })`
  — cannot go below zero.
- **Refund-to-credit (policy paths):**
  `refundCreate` using `RefundMethodInput.storeCreditRefund { amount, expiresAt }`.
  **Verify exact wiring against the schema before use.**

## Admin GraphQL queries
- `customer(id) { storeCreditAccounts { ... balance transactions } }` — balance + history.
- order / lineItem lookups — match sample SKUs; detect store-credit payment on the
  full-size order (for redemption attribution).

## Customer Account API (inside the extension)
- Read the logged-in customer's own `StoreCreditAccount { balance transactions }`.
  Read-only. No mutations from the extension.

## Webhook topics to register
- `orders/paid`      — issuance trigger (M2)
- `refunds/create`   — clawback (M4)
- `orders/cancelled` — clawback (M4)
- `customers/create` — guest-order rescue (M3)
- **Mandatory privacy/compliance** (required for apps handling customer data):
  `customers/data_request`, `customers/redact`, `shop/redact` → `/webhooks/app/compliance`
  (declared via `compliance_topics` in `shopify.app.toml`; handled by
  `webhooks.app.compliance.tsx` → `compliance.server.ts` redaction).

Every handler: verify HMAC, reject stale timestamps, dedupe via `ProcessedWebhook`.

## Extension targets
- `customer-account.page.render` → full-page **Wallet**.
- profile block target → small "You have ₹X credit → View wallet" card.

## Verification workflow (before running ANY GraphQL)
1. `mcp__Shopify__search_docs_chunks` / `mcp__Shopify__graphql_schema` to confirm
   field/argument names for 2026-07.
2. `mcp__Shopify__validate_graphql_codeblocks` to validate the operation string.
3. Only then execute (server-side).

## Redemption note (no native webhook)
Shopify does not webhook per-credit redemption. Derive it: on `orders/paid`, inspect
the payment for store-credit usage and attribute FIFO to open grants. Accept approximate
attribution in V1; reconcile against Shopify's native store-credit transaction report.

## Live-schema findings (Avikta Farms, 2026-07 — verified this session)
- `storeCreditAccountCredit` input/return shapes match the spec exactly; the operation
  passes live schema validation.
- **`Customer.email` is DEPRECATED** in 2026-07 — use
  `Customer.defaultEmailAddress { emailAddress }` in any Admin GraphQL we write. (Our
  webhook handlers read email from the REST-shaped payload, so current code is unaffected;
  this matters for future GraphQL customer lookups.)
- The **MCP Admin connection is a limited grant** without `read/write_store_credit_account_transactions`.
  It cannot issue or read store credit — only the **installed app's own token** (which
  requests those scopes) can. ⇒ The live "pay a sample → credit issued" test can only be
  run with the app installed via `shopify app dev`; there is no MCP shortcut.
