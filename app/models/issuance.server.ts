import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { randomToken } from "./token.server";
import { syncCustomerOutstandingFlag } from "./metafields.server";

/**
 * M2 — Issuance path.
 * On orders/paid: match line items to SampleRule → storeCreditAccountCredit
 * (notify:true) → persist CreditGrant + Shopify txn id → EventLog.
 * Idempotency is enforced by the caller via ProcessedWebhook.
 *
 * GraphQL verified against Admin API 2026-07:
 *   storeCreditAccountCredit(id: ID!, creditInput: StoreCreditAccountCreditInput!)
 *   StoreCreditAccountCreditInput { creditAmount: MoneyInput!, expiresAt, notify }
 *   MoneyInput { amount: Decimal!, currencyCode: CurrencyCode! }
 */

const CREDIT_MUTATION = `#graphql
  mutation IssueStoreCredit($id: ID!, $input: StoreCreditAccountCreditInput!) {
    storeCreditAccountCredit(id: $id, creditInput: $input) {
      storeCreditAccountTransaction {
        id
        amount { amount currencyCode }
        balanceAfterTransaction { amount currencyCode }
        expiresAt
        account { id }
      }
      userErrors { field message }
    }
  }
`;

// Minimal shapes we read off the orders/paid (REST) webhook payload.
interface WebhookLineItem {
  id: number | string;
  variant_id?: number | string | null;
  product_id?: number | string | null;
  sku?: string | null;
  title?: string | null;
  quantity?: number;
}
interface WebhookCustomer {
  id?: number | string;
  admin_graphql_api_id?: string;
  email?: string | null;
}
export interface OrdersPaidPayload {
  id: number | string;
  admin_graphql_api_id?: string;
  email?: string | null;
  customer?: WebhookCustomer | null;
  line_items?: WebhookLineItem[];
  payment_gateway_names?: string[];
}

// Admin GraphQL client surface we use (from authenticate.webhook / admin).
export interface AdminGraphqlClient {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<{ json: () => Promise<any> }>;
}

function variantGid(variantId: number | string): string {
  const s = String(variantId);
  return s.startsWith("gid://") ? s : `gid://shopify/ProductVariant/${s}`;
}

function customerGid(customer: WebhookCustomer): string | null {
  if (customer.admin_graphql_api_id) return customer.admin_graphql_api_id;
  if (customer.id) return `gid://shopify/Customer/${customer.id}`;
  return null;
}

interface MatchedLine {
  line: WebhookLineItem;
  rule: {
    id: string;
    creditAmount: Prisma.Decimal;
    currency: string;
    expiryDays: number;
    targetProductIds: string;
    targetFraming: string;
    oneCreditPerCustomer: boolean;
  };
}

interface CreditParams {
  custGid: string;
  amount: Prisma.Decimal;
  currency: string;
  expiresAt: Date;
  targetProductIds: string;
  targetFraming: string;
  sampleSku: string;
  orderId: string;
  orderLineId: string;
}

/**
 * Issue native store credit to one customer and persist the attribution.
 * Shared by direct order issuance (M2) and guest-order rescue (M3).
 * Returns the new CreditGrant id on success, or an error string.
 */
export async function creditCustomer(
  admin: AdminGraphqlClient,
  shop: string,
  p: CreditParams,
): Promise<{ ok: boolean; grantId?: string; error?: string }> {
  try {
    const response = await admin.graphql(CREDIT_MUTATION, {
      variables: {
        id: p.custGid,
        input: {
          creditAmount: { amount: p.amount.toString(), currencyCode: p.currency },
          expiresAt: p.expiresAt.toISOString(),
          notify: true,
        },
      },
    });
    const body = await response.json();
    const data = body?.data?.storeCreditAccountCredit;
    const userErrors = data?.userErrors ?? [];
    if (userErrors.length > 0) {
      const msg = userErrors
        .map((e: { message: string }) => e.message)
        .join("; ");
      await prisma.eventLog.create({
        data: {
          shop,
          type: "issue_error",
          actor: "system",
          payload: JSON.stringify({ orderId: p.orderId, sku: p.sampleSku, userErrors }),
        },
      });
      return { ok: false, error: `Credit failed for ${p.sampleSku}: ${msg}` };
    }

    const txn = data?.storeCreditAccountTransaction;
    const grant = await prisma.creditGrant.create({
      data: {
        shop,
        shopifyCustomerId: p.custGid,
        orderId: p.orderId,
        orderLineId: p.orderLineId,
        sampleSku: p.sampleSku,
        amount: p.amount,
        currency: p.currency,
        shopifyCreditTransactionId: txn?.id ?? null,
        targetProductIds: p.targetProductIds,
        targetFraming: p.targetFraming,
        qrToken: randomToken(),
        status: "issued",
        expiresAt: p.expiresAt,
      },
    });

    await prisma.customerIndex.upsert({
      where: { shopifyCustomerId: p.custGid },
      create: {
        shop,
        shopifyCustomerId: p.custGid,
        totalGranted: p.amount,
        grantCountBySku: JSON.stringify({ [p.sampleSku]: 1 }),
      },
      update: { totalGranted: { increment: p.amount } },
    });

    await prisma.eventLog.create({
      data: {
        shop,
        type: "issue",
        actor: "system",
        payload: JSON.stringify({
          orderId: p.orderId,
          sku: p.sampleSku,
          customer: p.custGid,
          amount: p.amount.toString(),
          txnId: txn?.id ?? null,
        }),
      },
    });

    // M7: customer now holds an unredeemed sample credit → set anti-loop flag.
    await syncCustomerOutstandingFlag(admin, shop, p.custGid);

    return { ok: true, grantId: grant.id };
  } catch (err) {
    return { ok: false, error: `Credit threw for ${p.sampleSku}: ${(err as Error).message}` };
  }
}

/** Match order line items against active SampleRules (by variant GID). */
export async function matchSampleLines(
  shop: string,
  payload: OrdersPaidPayload,
): Promise<MatchedLine[]> {
  const rules = await prisma.sampleRule.findMany({
    where: { shop, active: true },
  });
  const matched: MatchedLine[] = [];
  const seenRulePerLine = new Set<string>();

  for (const line of payload.line_items ?? []) {
    if (line.variant_id == null) continue;
    const gid = variantGid(line.variant_id);
    for (const rule of rules) {
      let variantIds: string[];
      try {
        variantIds = JSON.parse(rule.sampleVariantIds);
      } catch {
        variantIds = [];
      }
      const key = `${line.id}:${rule.id}`;
      if (variantIds.includes(gid) && !seenRulePerLine.has(key)) {
        seenRulePerLine.add(key);
        matched.push({ line, rule });
      }
    }
  }
  return matched;
}

export interface IssueResult {
  issued: number;
  skipped: number;
  pending: number;
  errors: string[];
}

/**
 * Process a paid order: issue store credit for each matched sample line.
 * Returns a summary. Safe to call once per order (caller dedupes via
 * ProcessedWebhook); internal per-SKU checks guard same-order duplicates.
 */
export async function issueCreditForOrder(
  admin: AdminGraphqlClient | undefined,
  shop: string,
  payload: OrdersPaidPayload,
): Promise<IssueResult> {
  const result: IssueResult = { issued: 0, skipped: 0, pending: 0, errors: [] };
  const matched = await matchSampleLines(shop, payload);
  if (matched.length === 0) return result;

  const orderId = String(payload.id);
  const custGid = payload.customer ? customerGid(payload.customer) : null;
  const email = payload.customer?.email ?? payload.email ?? null;

  for (const { line, rule } of matched) {
    const sku = line.sku || `variant:${line.variant_id}`;

    // One credit per sample SKU per customer (fraud cap / M2 dedupe).
    if (rule.oneCreditPerCustomer && custGid) {
      const existing = await prisma.creditGrant.findFirst({
        where: {
          shop,
          shopifyCustomerId: custGid,
          sampleSku: sku,
          status: { in: ["issued", "redeemed"] },
        },
      });
      if (existing) {
        result.skipped += 1;
        continue;
      }
    }

    const expiresAt = new Date(
      Date.now() + rule.expiryDays * 24 * 60 * 60 * 1000,
    );

    // Guest order (no customer): hold intent as PendingGrant for M3 rescue.
    if (!custGid) {
      if (!email) {
        result.skipped += 1;
        continue;
      }
      await prisma.pendingGrant.create({
        data: {
          shop,
          email: email.toLowerCase(),
          orderId,
          orderLineId: String(line.id),
          sampleSku: sku,
          amount: rule.creditAmount,
          currency: rule.currency,
          targetProductIds: rule.targetProductIds,
          targetFraming: rule.targetFraming,
          expiryDays: rule.expiryDays,
        },
      });
      await prisma.eventLog.create({
        data: {
          shop,
          type: "pending",
          actor: "system",
          payload: JSON.stringify({ orderId, sku, email: email.toLowerCase() }),
        },
      });
      result.pending += 1;
      continue;
    }

    if (!admin) {
      result.errors.push(`No admin client for ${shop} (app uninstalled?)`);
      continue;
    }

    const res = await creditCustomer(admin, shop, {
      custGid,
      amount: rule.creditAmount,
      currency: rule.currency,
      expiresAt,
      targetProductIds: rule.targetProductIds,
      targetFraming: rule.targetFraming,
      sampleSku: sku,
      orderId,
      orderLineId: String(line.id),
    });
    if (res.ok) result.issued += 1;
    else result.errors.push(res.error ?? "unknown credit error");
  }

  return result;
}

/**
 * Detect whether a paid order used store credit (approximate, from the REST
 * payload's gateway names) and, if so, attribute it to the customer's
 * soonest-expiring open grant (FIFO) — marking it redeemed. V1 approximation
 * per the spec; reconcile against Shopify's native store-credit report.
 */
export async function attributeRedemption(
  admin: AdminGraphqlClient | undefined,
  shop: string,
  payload: OrdersPaidPayload,
): Promise<{ redeemed: number }> {
  const gateways = (payload.payment_gateway_names ?? []).map((g) =>
    g.toLowerCase(),
  );
  const usedStoreCredit = gateways.some(
    (g) => g.includes("store credit") || g.includes("store_credit"),
  );
  const custGid = payload.customer ? customerGid(payload.customer) : null;
  if (!usedStoreCredit || !custGid) return { redeemed: 0 };

  // FIFO: soonest-expiring open grant first (matches Shopify's spend order).
  const open = await prisma.creditGrant.findFirst({
    where: { shop, shopifyCustomerId: custGid, status: "issued" },
    orderBy: [{ expiresAt: "asc" }, { issuedAt: "asc" }],
  });
  if (!open) return { redeemed: 0 };

  await prisma.creditGrant.update({
    where: { id: open.id },
    data: { status: "redeemed", redeemedAt: new Date() },
  });
  await prisma.eventLog.create({
    data: {
      shop,
      type: "redeem",
      actor: "system",
      payload: JSON.stringify({ orderId: String(payload.id), grantId: open.id }),
    },
  });
  // Outstanding flag may now be cleared.
  if (admin) await syncCustomerOutstandingFlag(admin, shop, custGid);
  return { redeemed: 1 };
}

export interface RescueResult {
  issued: number;
  skipped: number;
  errors: string[];
}

/**
 * M3 — Guest-order rescue.
 * When a customer account is created, match held PendingGrant rows by email,
 * issue the credit to the new customer, and mark each pending row resolved.
 */
export async function resolvePendingGrants(
  admin: AdminGraphqlClient | undefined,
  shop: string,
  email: string,
  custGid: string,
): Promise<RescueResult> {
  const result: RescueResult = { issued: 0, skipped: 0, errors: [] };
  const normalized = email.trim().toLowerCase();
  if (!normalized) return result;

  const pending = await prisma.pendingGrant.findMany({
    where: { shop, email: normalized, status: "pending" },
  });
  if (pending.length === 0) return result;

  if (!admin) {
    result.errors.push(`No admin client for ${shop} (app uninstalled?)`);
    return result;
  }

  for (const pg of pending) {
    // Respect one-credit-per-SKU-per-customer.
    const existing = await prisma.creditGrant.findFirst({
      where: {
        shop,
        shopifyCustomerId: custGid,
        sampleSku: pg.sampleSku,
        status: { in: ["issued", "redeemed"] },
      },
    });
    if (existing) {
      await prisma.pendingGrant.update({
        where: { id: pg.id },
        data: { status: "cancelled", resolvedAt: new Date() },
      });
      result.skipped += 1;
      continue;
    }

    const expiresAt = new Date(
      Date.now() + pg.expiryDays * 24 * 60 * 60 * 1000,
    );
    const res = await creditCustomer(admin, shop, {
      custGid,
      amount: pg.amount,
      currency: pg.currency,
      expiresAt,
      targetProductIds: pg.targetProductIds,
      targetFraming: pg.targetFraming,
      sampleSku: pg.sampleSku,
      orderId: pg.orderId,
      orderLineId: pg.orderLineId,
    });
    if (res.ok) {
      await prisma.pendingGrant.update({
        where: { id: pg.id },
        data: { status: "issued", resolvedAt: new Date() },
      });
      result.issued += 1;
    } else {
      result.errors.push(res.error ?? "unknown credit error");
    }
  }

  return result;
}
