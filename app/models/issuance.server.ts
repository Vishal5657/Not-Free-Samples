import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { randomToken } from "./token.server";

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
    oneCreditPerCustomer: boolean;
  };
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

    try {
      const response = await admin.graphql(CREDIT_MUTATION, {
        variables: {
          id: custGid,
          input: {
            creditAmount: {
              amount: rule.creditAmount.toString(),
              currencyCode: rule.currency,
            },
            expiresAt: expiresAt.toISOString(),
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
        result.errors.push(`Credit failed for ${sku}: ${msg}`);
        await prisma.eventLog.create({
          data: {
            shop,
            type: "issue_error",
            actor: "system",
            payload: JSON.stringify({ orderId, sku, userErrors }),
          },
        });
        continue;
      }

      const txn = data?.storeCreditAccountTransaction;
      await prisma.creditGrant.create({
        data: {
          shop,
          shopifyCustomerId: custGid,
          orderId,
          orderLineId: String(line.id),
          sampleSku: sku,
          amount: rule.creditAmount,
          currency: rule.currency,
          shopifyCreditTransactionId: txn?.id ?? null,
          targetProductIds: rule.targetProductIds,
          qrToken: randomToken(),
          status: "issued",
          expiresAt,
        },
      });

      // Maintain a lightweight customer index for fraud/velocity (M6).
      await prisma.customerIndex.upsert({
        where: { shopifyCustomerId: custGid },
        create: {
          shop,
          shopifyCustomerId: custGid,
          totalGranted: rule.creditAmount,
          grantCountBySku: JSON.stringify({ [sku]: 1 }),
        },
        update: {
          totalGranted: { increment: rule.creditAmount },
        },
      });

      await prisma.eventLog.create({
        data: {
          shop,
          type: "issue",
          actor: "system",
          payload: JSON.stringify({
            orderId,
            sku,
            customer: custGid,
            amount: rule.creditAmount.toString(),
            txnId: txn?.id ?? null,
          }),
        },
      });
      result.issued += 1;
    } catch (err) {
      result.errors.push(`Credit threw for ${sku}: ${(err as Error).message}`);
    }
  }

  return result;
}
