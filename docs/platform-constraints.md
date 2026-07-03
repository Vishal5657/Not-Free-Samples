# Platform Constraints — SETTLED FACTS (do not re-litigate)

These were confirmed against Shopify Admin API **2026-07** and current Shopify docs.
Build to them. **Re-read this file whenever tempted to add a product-restriction or
auto-apply behavior.**

1. **Store credit CANNOT be restricted to specific products or collections.** Not
   natively, not via Shopify Functions (Functions price the cart; credit is a *payment
   method* applied after pricing). Do **not** try. Product targeting is **UX framing only**
   (see the Wallet).

2. **Credit is NOT auto-applied.** A signed-in customer taps **"Apply store credit"** at
   checkout (one tap, balance shown inline). All UX copy must say "tap to apply," never
   "automatic."

3. **Partial application is impossible.** Shopify applies the full available balance
   (capped at order total); leftover persists on the account. Reflect in policy; don't
   fight it.

4. **Credit stacks with discount codes** (discount reduces total first, credit pays the
   rest). Fine.

5. **Expiry is native.** Pass `expiresAt` per credit. Shopify auto-expires remainders
   (creates a `StoreCreditAccountExpirationTransaction`) and spends **soonest-expiring
   credit first (FIFO)**. **Do NOT build an expiry cron for enforcement** — only for
   *reminders*.

6. **Native issued-credit email** fires when `notify: true`. Template editable at
   Settings → Notifications → Store credit. Use it; don't build your own issuance email.

7. **Requires sign-in at checkout.** Guest checkout won't surface credit. Accelerated
   buttons (Shop Pay straight from PDP) can skip it — standard signed-in checkout is the
   reliable path.

8. **Online store only** (not Shop app). **Blocked if cart contains a gift-card
   product.** **Subscriptions: first order only**, never recurring.

9. **Currency-matched.** We are INR-only. Do not add multi-currency.

10. **Shopify Flow has no native store-credit trigger/action** and can't read balances or
    expiry. (Irrelevant except that reminders MUST live in our backend.)

11. Native **reports** exist ("Store credit transactions", "Outstanding store credit
    balance") and **customer segments** by balance/expiry/last-credit-date. Reuse these;
    don't rebuild base reporting in V1.

## Human-side prerequisites that gate the platform (not app code)
- Dev store must use **new Customer Accounts** (not legacy/classic). Store credit is
  **invisible on legacy accounts — hard blocker.**
- **Store credit toggle ON** (Settings → Customer accounts → Store credit).
