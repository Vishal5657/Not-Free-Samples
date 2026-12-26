import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState, useEffect } from "preact/hooks";

// M6 — Full-page Wallet (customer-account.page.render).
// Reads the signed-in customer's native store-credit balance via the Customer
// Account API and frames it as a wallet/investment, not a coupon.
//
// Platform truths reflected in the copy (see docs/platform-constraints.md):
//  - credit is store-wide (product targeting is framing only)
//  - it is NOT auto-applied — the customer taps "Apply store credit" at checkout
export default async () => {
  render(<WalletPage />, document.body);
};

const API_VERSION = "2026-07";

const BALANCE_QUERY = `query Wallet {
  customer {
    storeCreditAccounts(first: 10) {
      edges { node { id balance { amount currencyCode } } }
    }
  }
}`;

function formatMoney(amount, currency) {
  const n = Number(amount || 0);
  const symbol = currency === "INR" ? "₹" : "";
  const formatted = symbol
    ? n.toLocaleString("en-IN", { maximumFractionDigits: 2 })
    : n.toFixed(2);
  return symbol ? `${symbol}${formatted}` : `${formatted} ${currency}`;
}

function WalletPage() {
  const [state, setState] = useState({ loading: true, balance: 0, currency: "INR", error: false });

  useEffect(() => {
    fetch(`shopify://customer-account/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: BALANCE_QUERY }),
    })
      .then((res) => res.json())
      .then(({ data, errors }) => {
        if (errors || !data || !data.customer) {
          setState((s) => ({ ...s, loading: false, error: true }));
          return;
        }
        const edges = data.customer.storeCreditAccounts?.edges ?? [];
        let total = 0;
        let currency = "INR";
        for (const e of edges) {
          const bal = e?.node?.balance;
          if (bal) {
            total += Number(bal.amount);
            currency = bal.currencyCode || currency;
          }
        }
        setState({ loading: false, balance: total, currency, error: false });
      })
      .catch(() => setState((s) => ({ ...s, loading: false, error: true })));
  }, []);

  if (state.loading) {
    return (
      <s-section heading="Your credit wallet">
        <s-text>Loading your balance…</s-text>
      </s-section>
    );
  }

  if (state.error) {
    return (
      <s-section heading="Your credit wallet">
        <s-text>
          We couldn't load your store credit right now. Please refresh in a moment.
        </s-text>
      </s-section>
    );
  }

  const hasCredit = state.balance > 0;

  return (
    <s-section heading="Your credit wallet">
      <s-stack direction="block" gap="base">
        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="small-200">
            <s-text type="strong">Available store credit</s-text>
            <s-heading>{formatMoney(state.balance, state.currency)}</s-heading>
          </s-stack>
        </s-box>

        {hasCredit ? (
          <s-stack direction="block" gap="small-200">
            <s-text type="strong">Put it toward your next full-size order</s-text>
            <s-text>
              Your sample paid you back. This balance is yours to spend on any
              full-size product in the store.
            </s-text>
            <s-box padding="base" borderWidth="base" borderRadius="base">
              <s-text type="strong">How to use it</s-text>
              <s-text>
                At checkout, sign in and tap “Apply store credit”. Your balance
                is applied to the order total — no code needed.
              </s-text>
            </s-box>
            <s-link href="shopify:customer-account/orders">View your orders</s-link>
          </s-stack>
        ) : (
          <s-stack direction="block" gap="small-200">
            <s-text>
              You don't have any store credit yet. Try a sample pack — the amount
              you pay comes back to you as credit toward a full-size order.
            </s-text>
          </s-stack>
        )}
      </s-stack>
    </s-section>
  );
}
