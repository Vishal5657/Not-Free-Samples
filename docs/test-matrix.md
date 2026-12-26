# Test Matrix — Definition of Done (§9)

How each acceptance item is verified. **Offline** = `npm test` (real SQLite + mock Admin
client). **Native** = Shopify platform behavior we rely on (not our code). **Live** =
requires the app installed on the dev store (`shopify app dev`) — can't run in this
sandbox (no Partner login / tunnel).

Run offline suites: `npm test` → `test-issuance.ts` (64 assertions) +
`test-anti-loop.mjs` (7 assertions). Also `npm run typecheck` and `npm run build`.

| # | DoD item | How verified | Where / status |
|---|----------|--------------|----------------|
| 1 | Paid sample → credit + native email + grant row | Offline (credit mutation + grant + `notify:true`); email is Native | `test-issuance` T1 ✅ · live email = Native |
| 2 | Duplicate `orders/paid` → exactly one grant | Offline | `test-issuance` T6 (ProcessedWebhook P2002) ✅ |
| 3 | Guest sample order → rescue issues on account creation | Offline | `test-issuance` T3, T7 ✅ |
| 4 | COD / `orders/paid` timing → credit only when paid | Native (we only subscribe to `orders/paid`, which fires when paid) | by design ✅ |
| 5 | Refund unspent sample → debit | Offline | `test-issuance` T10 ✅ |
| 6 | Refund after spend → manual-review / no crash | Offline | `test-issuance` T11 ✅ |
| 7 | Two of the SAME sample SKU → one grant | Offline | `test-issuance` T2 ✅ |
| 8 | Two DIFFERENT samples → two grants, balances pool | Offline (two SKUs → two grants; Shopify pools balance natively) | `test-issuance` T5 + Native ✅ |
| 9 | Store credit + discount code both apply | Native (credit is a payment method applied after discounts) | Native — see platform-constraints §4 |
| 10 | Credit > order total → order paid, remainder persists | Native | Native — platform-constraints §3 |
| 11 | Expiry passes → native expiration txn, Wallet reflects it | Native (we pass `expiresAt`; Shopify FIFO-expires) | Native — platform-constraints §5; Wallet reads live balance |
| 12 | Gift-card product in cart → credit blocked, app doesn't error | Native block; app has no code path that errors on it | Native + app no-op ✅ |
| 13 | Shop-app purchase → no credit surface; messaging present | Native (online store only); Wallet copy present | Native + M6 copy |
| 14 | Anti-loop guard blocks a 2nd sample while credit outstanding | Offline (Function run logic) + Live (Wasm/checkout) | `test-anti-loop` 7/7 ✅ · live block = Live |

## Additional offline coverage (beyond the matrix)
- Redemption attribution (store-credit order → grant redeemed, FIFO) — `test-issuance` T15/T16.
- Manual issue/debit with reason logging — T17/T18.
- KPI computation incl. avg days-to-redeem + never-redeemed>21d — T19.
- QR scan logging + login-redirect building — T13/T14.
- Reminder selection windows + send-once idempotency + failure-retry — T20/T21/T22.

## Live-only checklist (run once installed via `shopify app dev` on Avikta Farms)
1. Buy a `sample-pack` as a signed-in test customer → credit appears on the account +
   native "store credit issued" email fires + a `CreditGrant` row is created.
2. Guest sample order → create account with the same email → credit issued.
3. Refund an unspent sample → balance debited; refund a spent one → lands in Manual review.
4. Open the customer account → Wallet shows the balance; profile card links to it.
5. Scan a QR `/r/:token` → routes through login to the account/Wallet; scan logged.
6. With outstanding credit, add a sample to cart → checkout blocked with the friendly
   message; a full-size-only cart is unaffected.
7. Dashboard KPIs populate; never-redeemed CSV downloads.
8. `npm run reminders` (or cron) logs due reminders; wire a real transport for prod.
