import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { getWalletCards } from "../models/wallet.server";

/**
 * M6.1 — Wallet framing endpoint for the customer-account extension.
 * Authenticated with the extension's session token (authenticate.public.
 * customerAccount). Returns per-grant framing (progress toward a full-size
 * product) for the signed-in customer. CORS-enabled for the extension origin.
 *
 * The balance + credit ledger (amounts, remaining, expiry) are read by the
 * extension directly from the Customer Account API; this endpoint adds only the
 * app-owned framing (target product title/price/url) our DB holds.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { sessionToken, cors } = await authenticate.public.customerAccount(request);

  const shop = sessionToken.dest;
  const rawSub = (sessionToken.sub ?? "").toString();
  if (!rawSub) return cors(json({ cards: [] }));
  const customerGid = rawSub.startsWith("gid://")
    ? rawSub
    : `gid://shopify/Customer/${rawSub}`;

  const cards = await getWalletCards(shop, customerGid);
  return cors(json({ cards }));
};
