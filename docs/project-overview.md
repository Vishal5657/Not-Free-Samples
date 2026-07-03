# Project Overview — Sample-to-Credit

## Mission
Build a working, installable Shopify app for a **single-brand D2C grocery store**
(India, INR). When a customer buys a **paid sample pack**, they receive **store credit
equal to the sample price**, redeemable toward a future full-size purchase.

The credit must feel like a **wallet balance / investment**, not a coupon.

## The non-negotiable
The reward primitive is **native Shopify Store Credit**
(`storeCreditAccountCredit` / `storeCreditAccountDebit`). We do **not** use discount
codes, coupons, gift cards, or price-rule discounts as the reward — ever.

## Target user
- A single-brand D2C grocery merchant in India.
- Their customers buy a low-cost "sample pack" (e.g. ₹349), then are nudged to buy the
  full-size "parent" product (e.g. A2 Ghee, ₹800) using their credit.

## Context
- **Currency:** INR only. No multi-currency.
- **Market:** India. Reminder send-path eventually plugs into an existing
  Firebase/WhatsApp channel (interface stub only in V1).
- **Store credit requires new Customer Accounts** and the store-credit toggle ON —
  invisible on legacy accounts (a hard blocker, human-side prerequisite).

## Why store credit (not coupons)
Store credit is a persistent wallet balance the customer "owns," creating an investment
/ sunk-cost feeling that drives return purchases. Coupons feel like a discount handout
and don't build the wallet narrative. Store credit also gives us native expiry (FIFO),
native issuance email, native ledger, and native reporting — Shopify does the heavy
lifting; we handle attribution, framing, and anti-fraud.

## What "product targeting" means here
Store credit **cannot** be restricted to specific products/collections (platform fact).
So "₹349 toward A2 Ghee" is **UX framing only** — the credit is store-wide underneath.
