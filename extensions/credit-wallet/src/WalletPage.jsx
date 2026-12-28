import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useState, useEffect } from "preact/hooks";

// M6 / M6.1 — Full-page Wallet (customer-account.page.render).
//  - Headline balance + per-credit ledger (amount, remaining, expiry) from the
//    Customer Account API.
//  - Product framing / progress ("₹349 of ₹800 toward A2 Ghee") from the app
//    backend (/wallet-data), authenticated with the session token. Degrades
//    gracefully if unavailable.
// Platform truths in the copy: credit is store-wide; it is NOT auto-applied —
// the customer taps "Apply store credit" at checkout.
export default async () => {
  render(<WalletPage />, document.body);
};

const API_VERSION = "2026-07";

// Set to your deployed app URL (SHOPIFY_APP_URL) to enable product framing /
// progress bars. In dev, the `shopify app dev` tunnel URL. Empty → the Wallet
// still shows balance + ledger, just without the per-product progress.
const APP_URL = "https://sample-to-credit.onrender.com";

const BALANCE_QUERY = `query WalletBalance {
  customer {
    storeCreditAccounts(first: 10) {
      edges { node { id balance { amount currencyCode } } }
    }
  }
}`;

const LEDGER_QUERY = `query WalletLedger {
  customer {
    storeCreditAccounts(first: 10) {
      edges {
        node {
          transactions(first: 50) {
            edges {
              node {
                __typename
                ... on StoreCreditAccountCreditTransaction {
                  id
                  amount { amount currencyCode }
                  remainingAmount { amount currencyCode }
                  expiresAt
                  createdAt
                }
              }
            }
          }
        }
      }
    }
  }
}`;

function money(amount, currency) {
  const n = Number(amount || 0);
  if (currency === "INR") return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  return `${n.toFixed(2)} ${currency}`;
}

function formatDate(iso) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return null;
  }
}

async function caApi(query) {
  const res = await fetch(`shopify://customer-account/api/${API_VERSION}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  return res.json();
}

function WalletPage() {
  const [state, setState] = useState({
    loading: true,
    error: false,
    balance: 0,
    currency: "INR",
    ledger: [], // [{ id, amount, remaining, currency, expiresAt }]
    cards: [], // framing cards from /wallet-data, keyed loosely by amount
  });

  useEffect(() => {
    (async () => {
      try {
        // 1) Balance (reliable — core).
        const balResp = await caApi(BALANCE_QUERY);
        if (!balResp?.data?.customer) {
          setState((s) => ({ ...s, loading: false, error: true }));
          return;
        }
        const accEdges = balResp.data.customer.storeCreditAccounts?.edges ?? [];
        let balance = 0;
        let currency = "INR";
        for (const e of accEdges) {
          const b = e?.node?.balance;
          if (b) {
            balance += Number(b.amount);
            currency = b.currencyCode || currency;
          }
        }

        // 2) Ledger (best-effort — may require the transactions scope).
        let ledger = [];
        try {
          const ledResp = await caApi(LEDGER_QUERY);
          const edges = ledResp?.data?.customer?.storeCreditAccounts?.edges ?? [];
          for (const acc of edges) {
            const txns = acc?.node?.transactions?.edges ?? [];
            for (const t of txns) {
              const n = t?.node;
              if (!n || n.__typename !== "StoreCreditAccountCreditTransaction") continue;
              const remaining = Number(n.remainingAmount?.amount ?? 0);
              if (remaining <= 0) continue;
              ledger.push({
                id: n.id,
                amount: Number(n.amount?.amount ?? 0),
                remaining,
                currency: n.amount?.currencyCode || currency,
                expiresAt: n.expiresAt || null,
              });
            }
          }
          ledger.sort((a, b) => {
            if (!a.expiresAt) return 1;
            if (!b.expiresAt) return -1;
            return new Date(a.expiresAt) - new Date(b.expiresAt);
          });
        } catch {
          ledger = [];
        }

        // 3) Product framing from the app backend (best-effort).
        let cards = [];
        if (APP_URL) {
          try {
            const token = await shopify.sessionToken.get();
            const resp = await fetch(`${APP_URL.replace(/\/$/, "")}/wallet-data`, {
              headers: { Authorization: `Bearer ${token}` },
            });
            const data = await resp.json();
            cards = data?.cards ?? [];
          } catch {
            cards = [];
          }
        }

        setState({ loading: false, error: false, balance, currency, ledger, cards });
      } catch {
        setState((s) => ({ ...s, loading: false, error: true }));
      }
    })();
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
        <s-text>We couldn't load your store credit right now. Please refresh in a moment.</s-text>
      </s-section>
    );
  }

  const hasCredit = state.balance > 0;
  // Pick the best framing card (first with a goal) for the headline progress.
  const framed = state.cards.find((c) => c && c.coveredPct != null && c.target);

  return (
    <s-section heading="Your credit wallet">
      <s-stack direction="block" gap="base">
        <s-box padding="base" borderWidth="base" borderRadius="base">
          <s-stack direction="block" gap="small-200">
            <s-text type="strong">Available store credit</s-text>
            <s-heading>{money(state.balance, state.currency)}</s-heading>
          </s-stack>
        </s-box>

        {!hasCredit ? (
          <s-text>
            You don't have any store credit yet. Try a sample pack — the amount you pay
            comes back to you as credit toward a full-size order.
          </s-text>
        ) : (
          <s-stack direction="block" gap="base">
            {framed ? (
              <s-box padding="base" borderWidth="base" borderRadius="base">
                <s-stack direction="block" gap="small-200">
                  <s-text type="strong">
                    {money(framed.amount, framed.currency)} toward {framed.target.title}
                  </s-text>
                  <s-text>
                    Covers about {framed.coveredPct}% of {framed.target.title}
                    {framed.goal ? ` (${money(framed.goal, framed.currency)})` : ""}.
                  </s-text>
                  {/* Text progress bar — web components keep styling minimal. */}
                  <s-text>
                    {"█".repeat(Math.round(framed.coveredPct / 10))}
                    {"░".repeat(10 - Math.round(framed.coveredPct / 10))} {framed.coveredPct}%
                  </s-text>
                  {framed.target.url ? (
                    <s-link href={framed.target.url}>Shop {framed.target.title}</s-link>
                  ) : null}
                </s-stack>
              </s-box>
            ) : (
              <s-text type="strong">Put it toward your next full-size order</s-text>
            )}

            {state.ledger.length > 0 ? (
              <s-stack direction="block" gap="small-200">
                <s-text type="strong">Your credits</s-text>
                {state.ledger.map((c) => {
                  const exp = formatDate(c.expiresAt);
                  return (
                    <s-box key={c.id} padding="base" borderWidth="base" borderRadius="base">
                      <s-stack direction="inline" gap="base">
                        <s-text type="strong">{money(c.remaining, c.currency)}</s-text>
                        <s-text>{exp ? `expires ${exp}` : "no expiry"}</s-text>
                      </s-stack>
                    </s-box>
                  );
                })}
              </s-stack>
            ) : null}

            <s-box padding="base" borderWidth="base" borderRadius="base">
              <s-text type="strong">How to use it</s-text>
              <s-text>
                At checkout, sign in and tap “Apply store credit”. Your balance is applied
                to the order total — no code needed.
              </s-text>
            </s-box>
          </s-stack>
        )}
      </s-stack>
    </s-section>
  );
}
