import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import type { AdminGraphqlClient } from "./issuance.server";
import { syncCustomerOutstandingFlag } from "./metafields.server";

/**
 * M4 — Refund clawback.
 * refunds/create + orders/cancelled → if a refunded sample line has a live
 * unspent grant, debit the remainder (storeCreditAccountDebit) and mark
 * clawed_back. If the credit was already (partly) spent — current balance can't
 * cover the grant — route to the manual-review queue instead of debiting.
 *
 * GraphQL verified against Admin API 2026-07:
 *   storeCreditAccountDebit(id: ID!, debitInput: { debitAmount: MoneyInput! })
 */

const DEBIT_MUTATION = `#graphql
  mutation DebitStoreCredit($id: ID!, $input: StoreCreditAccountDebitInput!) {
    storeCreditAccountDebit(id: $id, debitInput: $input) {
      storeCreditAccountTransaction {
        id
        amount { amount currencyCode }
        balanceAfterTransaction { amount currencyCode }
      }
      userErrors { field message }
    }
  }
`;

const BALANCE_QUERY = `#graphql
  query StoreCreditBalance($id: ID!) {
    customer(id: $id) {
      storeCreditAccounts(first: 20) {
        edges { node { balance { amount currencyCode } } }
      }
    }
  }
`;

interface RefundLineItem {
  line_item_id?: number | string;
  line_item?: { id?: number | string; sku?: string | null };
  quantity?: number;
}
export interface RefundCreatePayload {
  id: number | string;
  order_id?: number | string;
  refund_line_items?: RefundLineItem[];
}
export interface OrderCancelledPayload {
  id: number | string;
}

/** Read the customer's available store-credit balance in the given currency. */
export async function getBalance(
  admin: AdminGraphqlClient,
  custGid: string,
  currency: string,
): Promise<number> {
  const response = await admin.graphql(BALANCE_QUERY, {
    variables: { id: custGid },
  });
  const body = await response.json();
  const edges = body?.data?.customer?.storeCreditAccounts?.edges ?? [];
  let total = 0;
  for (const e of edges) {
    const bal = e?.node?.balance;
    if (bal && bal.currencyCode === currency) total += Number(bal.amount);
  }
  return total;
}

export interface ClawbackOutcome {
  grantId: string;
  result: "clawed_back" | "manual_review" | "error";
  detail?: string;
}

/** Claw back a single grant: debit if balance covers it, else queue for review. */
async function clawbackGrant(
  admin: AdminGraphqlClient,
  shop: string,
  grant: {
    id: string;
    shopifyCustomerId: string;
    amount: Prisma.Decimal;
    currency: string;
    sampleSku: string;
  },
): Promise<ClawbackOutcome> {
  const amount = grant.amount.toNumber();
  let balance: number;
  try {
    balance = await getBalance(admin, grant.shopifyCustomerId, grant.currency);
  } catch (err) {
    return { grantId: grant.id, result: "error", detail: (err as Error).message };
  }

  // Credit already (partly) spent → can't fully claw back → manual review.
  if (balance + 1e-9 < amount) {
    await prisma.$transaction([
      prisma.customerIndex.upsert({
        where: { shopifyCustomerId: grant.shopifyCustomerId },
        create: {
          shop,
          shopifyCustomerId: grant.shopifyCustomerId,
          manualReview: true,
        },
        update: { manualReview: true },
      }),
      prisma.eventLog.create({
        data: {
          shop,
          type: "manual_review",
          actor: "system",
          payload: JSON.stringify({
            grantId: grant.id,
            reason: "refund_after_spend",
            grantAmount: amount,
            balance,
          }),
        },
      }),
    ]);
    return { grantId: grant.id, result: "manual_review", detail: `balance ${balance} < ${amount}` };
  }

  try {
    const response = await admin.graphql(DEBIT_MUTATION, {
      variables: {
        id: grant.shopifyCustomerId,
        input: {
          debitAmount: { amount: amount.toString(), currencyCode: grant.currency },
        },
      },
    });
    const body = await response.json();
    const data = body?.data?.storeCreditAccountDebit;
    const userErrors = data?.userErrors ?? [];
    if (userErrors.length > 0) {
      const msg = userErrors.map((e: { message: string }) => e.message).join("; ");
      return { grantId: grant.id, result: "error", detail: msg };
    }
    const txn = data?.storeCreditAccountTransaction;
    await prisma.$transaction([
      prisma.creditGrant.update({
        where: { id: grant.id },
        data: { status: "clawed_back" },
      }),
      prisma.eventLog.create({
        data: {
          shop,
          type: "debit",
          actor: "system",
          payload: JSON.stringify({
            grantId: grant.id,
            sku: grant.sampleSku,
            amount: amount.toString(),
            txnId: txn?.id ?? null,
          }),
        },
      }),
    ]);
    // M7: recompute the customer's outstanding flag (may now have none left).
    await syncCustomerOutstandingFlag(admin, shop, grant.shopifyCustomerId);
    return { grantId: grant.id, result: "clawed_back" };
  } catch (err) {
    return { grantId: grant.id, result: "error", detail: (err as Error).message };
  }
}

export interface ClawbackSummary {
  clawedBack: number;
  manualReview: number;
  errors: string[];
}

function summarize(outcomes: ClawbackOutcome[]): ClawbackSummary {
  const summary: ClawbackSummary = { clawedBack: 0, manualReview: 0, errors: [] };
  for (const o of outcomes) {
    if (o.result === "clawed_back") summary.clawedBack += 1;
    else if (o.result === "manual_review") summary.manualReview += 1;
    else summary.errors.push(`${o.grantId}: ${o.detail ?? "error"}`);
  }
  return summary;
}

/** refunds/create → claw back grants tied to the refunded line items. */
export async function clawbackForRefund(
  admin: AdminGraphqlClient | undefined,
  shop: string,
  payload: RefundCreatePayload,
): Promise<ClawbackSummary> {
  const orderId = payload.order_id != null ? String(payload.order_id) : null;
  const lineIds = (payload.refund_line_items ?? [])
    .map((rli) => rli.line_item_id ?? rli.line_item?.id)
    .filter((v): v is number | string => v != null)
    .map(String);
  if (!orderId || lineIds.length === 0) {
    return { clawedBack: 0, manualReview: 0, errors: [] };
  }

  const grants = await prisma.creditGrant.findMany({
    where: {
      shop,
      orderId,
      orderLineId: { in: lineIds },
      status: "issued",
    },
  });
  if (grants.length === 0) return { clawedBack: 0, manualReview: 0, errors: [] };
  if (!admin) {
    return { clawedBack: 0, manualReview: 0, errors: ["no admin client"] };
  }

  const outcomes: ClawbackOutcome[] = [];
  for (const g of grants) outcomes.push(await clawbackGrant(admin, shop, g));
  return summarize(outcomes);
}

/** orders/cancelled → claw back every live grant tied to the order. */
export async function clawbackForCancel(
  admin: AdminGraphqlClient | undefined,
  shop: string,
  payload: OrderCancelledPayload,
): Promise<ClawbackSummary> {
  const orderId = String(payload.id);
  const grants = await prisma.creditGrant.findMany({
    where: { shop, orderId, status: "issued" },
  });
  if (grants.length === 0) return { clawedBack: 0, manualReview: 0, errors: [] };
  if (!admin) {
    return { clawedBack: 0, manualReview: 0, errors: ["no admin client"] };
  }

  const outcomes: ClawbackOutcome[] = [];
  for (const g of grants) outcomes.push(await clawbackGrant(admin, shop, g));
  return summarize(outcomes);
}
