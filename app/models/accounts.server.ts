import prisma from "../db.server";
import type { AdminGraphqlClient } from "./issuance.server";

/**
 * M5 — QR deep-link + customer-accounts URL handling.
 *
 * New customer accounts live at Shop.customerAccountsV2.url (not the myshopify
 * domain). We cache that root per shop (ShopSetting) so QR links can deep-link
 * straight to the account/Wallet. Fallback: the storefront `/account` entry,
 * which redirects into new customer accounts when enabled.
 */

const ACCOUNTS_URL_QUERY = `#graphql
  query AccountsUrl {
    shop {
      customerAccountsV2 { url customerAccountsVersion }
    }
  }
`;

/** Fetch + cache the new customer-accounts root URL for a shop. */
export async function refreshAccountsUrl(
  admin: AdminGraphqlClient,
  shop: string,
): Promise<string | null> {
  try {
    const response = await admin.graphql(ACCOUNTS_URL_QUERY);
    const body = await response.json();
    const url: string | null = body?.data?.shop?.customerAccountsV2?.url ?? null;
    await prisma.shopSetting.upsert({
      where: { shop },
      create: { shop, accountsUrl: url },
      update: { accountsUrl: url },
    });
    return url;
  } catch {
    return null;
  }
}

/** Read the cached accounts root URL (no network). */
export async function getAccountsUrl(shop: string): Promise<string | null> {
  const row = await prisma.shopSetting.findUnique({ where: { shop } });
  return row?.accountsUrl ?? null;
}

/** Storefront fallback entry that redirects to new customer accounts login. */
export function storefrontAccountUrl(shop: string): string {
  return `https://${shop}/account`;
}

/**
 * Build the login/landing URL a QR scan redirects to. Prefer the cached new
 * customer-accounts root; otherwise the storefront `/account` entry.
 */
export async function buildLoginRedirect(shop: string): Promise<string> {
  const root = await getAccountsUrl(shop);
  return root || storefrontAccountUrl(shop);
}

/** Public QR URL encoded on the printed card for a grant. */
export function qrLink(token: string): string {
  const base = (process.env.SHOPIFY_APP_URL || "").replace(/\/$/, "");
  return `${base}/r/${token}`;
}

/** Printed fallback copy (spec M5). */
export function printFallback(shop: string): string {
  return `Scan the code, or sign in at ${storefrontAccountUrl(
    shop,
  )} — your credit is already there.`;
}

/** Log a QR scan on a grant (idempotent-ish: first-scan timestamp set once). */
export async function logScan(grant: {
  id: string;
  shop: string;
  qrFirstScanAt: Date | null;
}): Promise<void> {
  await prisma.$transaction([
    prisma.creditGrant.update({
      where: { id: grant.id },
      data: {
        scanCount: { increment: 1 },
        ...(grant.qrFirstScanAt ? {} : { qrFirstScanAt: new Date() }),
      },
    }),
    prisma.eventLog.create({
      data: {
        shop: grant.shop,
        type: "scan",
        actor: "customer",
        payload: JSON.stringify({ grantId: grant.id }),
      },
    }),
  ]);
}
