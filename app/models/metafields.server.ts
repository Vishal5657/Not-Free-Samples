import prisma from "../db.server";
import type { AdminGraphqlClient } from "./issuance.server";

/**
 * M7 — Anti-loop guard support.
 * Shopify Functions are sandboxed (no DB/network), so the cart-checkout
 * validation Function reads two app-owned metafields that we maintain here:
 *   - variant `$app:is_sample` (boolean) — marks a sample variant
 *   - customer `$app:outstanding_sample_credit` (boolean) — set while the
 *     customer holds an unredeemed sample credit
 */

export const APP_NAMESPACE = "$app";
export const KEY_IS_SAMPLE = "is_sample";
export const KEY_OUTSTANDING = "outstanding_sample_credit";

const METAFIELDS_SET = `#graphql
  mutation SetFlag($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id }
      userErrors { field message }
    }
  }
`;

async function setBooleanMetafield(
  admin: AdminGraphqlClient,
  ownerId: string,
  key: string,
  value: boolean,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await admin.graphql(METAFIELDS_SET, {
      variables: {
        metafields: [
          {
            ownerId,
            namespace: APP_NAMESPACE,
            key,
            type: "boolean",
            value: value ? "true" : "false",
          },
        ],
      },
    });
    const body = await response.json();
    const errs = body?.data?.metafieldsSet?.userErrors ?? [];
    if (errs.length > 0) {
      return { ok: false, error: errs.map((e: { message: string }) => e.message).join("; ") };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Mark/unmark a variant as a sample (read by the validation Function). */
export function markSampleVariant(
  admin: AdminGraphqlClient,
  variantGid: string,
  isSample: boolean,
) {
  return setBooleanMetafield(admin, variantGid, KEY_IS_SAMPLE, isSample);
}

/** Set the customer's outstanding-sample-credit flag. */
export function setCustomerOutstandingFlag(
  admin: AdminGraphqlClient,
  customerGid: string,
  outstanding: boolean,
) {
  return setBooleanMetafield(admin, customerGid, KEY_OUTSTANDING, outstanding);
}

/**
 * Recompute and sync the customer's outstanding flag from our grant records.
 * Outstanding = the customer has at least one live, unredeemed sample grant.
 * Called after issuance and after clawback.
 */
export async function syncCustomerOutstandingFlag(
  admin: AdminGraphqlClient,
  shop: string,
  customerGid: string,
): Promise<boolean> {
  const liveCount = await prisma.creditGrant.count({
    where: { shop, shopifyCustomerId: customerGid, status: "issued" },
  });
  const outstanding = liveCount > 0;
  await setCustomerOutstandingFlag(admin, customerGid, outstanding);
  return outstanding;
}
