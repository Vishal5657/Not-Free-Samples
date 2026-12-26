import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState, useEffect } from "preact/hooks";

// M6 — Profile block (customer-account.profile.block.render).
// Compact "You have ₹X credit → View wallet" card on the account profile page.
// Links to the full-page Wallet extension (handle: credit-wallet).
export default async () => {
  render(<ProfileCard />, document.body);
};

const API_VERSION = "2026-07";
const WALLET_EXTENSION_HANDLE = "credit-wallet";

const BALANCE_QUERY = `query WalletCard {
  customer {
    storeCreditAccounts(first: 10) {
      edges { node { balance { amount currencyCode } } }
    }
  }
}`;

function formatMoney(amount, currency) {
  const n = Number(amount || 0);
  if (currency === "INR") {
    return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  }
  return `${n.toFixed(2)} ${currency}`;
}

function ProfileCard() {
  const [state, setState] = useState({ loading: true, balance: 0, currency: "INR" });

  useEffect(() => {
    fetch(`shopify://customer-account/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: BALANCE_QUERY }),
    })
      .then((res) => res.json())
      .then(({ data }) => {
        const edges = data?.customer?.storeCreditAccounts?.edges ?? [];
        let total = 0;
        let currency = "INR";
        for (const e of edges) {
          const bal = e?.node?.balance;
          if (bal) {
            total += Number(bal.amount);
            currency = bal.currencyCode || currency;
          }
        }
        setState({ loading: false, balance: total, currency });
      })
      .catch(() => setState({ loading: false, balance: 0, currency: "INR" }));
  }, []);

  // Nothing to show while loading or when the customer has no credit.
  if (state.loading || state.balance <= 0) return null;

  return (
    <s-box padding="base" borderWidth="base" borderRadius="base">
      <s-stack direction="block" gap="small-200">
        <s-text type="strong">
          You have {formatMoney(state.balance, state.currency)} in store credit
        </s-text>
        <s-link href={`extension:${WALLET_EXTENSION_HANDLE}/`}>
          View wallet
        </s-link>
      </s-stack>
    </s-box>
  );
}
