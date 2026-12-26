import type { AdminGraphqlClient } from "./issuance.server";

/**
 * M6.1 — Resolve target-product framing once (at rule creation) so the Wallet
 * can show "₹349 of ₹800 toward A2 Ghee" without a per-view Admin call.
 */

export interface Framing {
  productId: string;
  title: string;
  price: number;
  currency: string;
  handle: string;
  url: string;
}

const PRODUCTS_QUERY = `#graphql
  query FramingProducts($ids: [ID!]!) {
    nodes(ids: $ids) {
      __typename
      ... on Product {
        id
        title
        handle
        onlineStoreUrl
        priceRangeV2 { minVariantPrice { amount currencyCode } }
      }
    }
  }
`;

/** Resolve title/price/handle/url for the given product GIDs. Best-effort. */
export async function resolveProductFraming(
  admin: AdminGraphqlClient,
  productGids: string[],
): Promise<Framing[]> {
  const ids = productGids.filter((g) => g.startsWith("gid://shopify/Product/"));
  if (ids.length === 0) return [];
  try {
    const response = await admin.graphql(PRODUCTS_QUERY, { variables: { ids } });
    const body = await response.json();
    const nodes = body?.data?.nodes ?? [];
    const framings: Framing[] = [];
    for (const n of nodes) {
      if (!n || n.__typename !== "Product") continue;
      const price = n.priceRangeV2?.minVariantPrice;
      framings.push({
        productId: n.id,
        title: n.title ?? "",
        price: price ? Number(price.amount) : 0,
        currency: price?.currencyCode ?? "INR",
        handle: n.handle ?? "",
        url: n.onlineStoreUrl ?? "",
      });
    }
    return framings;
  } catch {
    return [];
  }
}
