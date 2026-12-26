import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { creditCustomer, type AdminGraphqlClient } from "./issuance.server";
import { syncCustomerOutstandingFlag } from "./metafields.server";

/**
 * M8 — Merchant manual adjustments (store-credit mutations are server-side only).
 * Every manual action is logged to EventLog with a reason code + actor.
 */

const DEBIT_MUTATION = `#graphql
  mutation ManualDebit($id: ID!, $input: StoreCreditAccountDebitInput!) {
    storeCreditAccountDebit(id: $id, debitInput: $input) {
      storeCreditAccountTransaction { id }
      userErrors { field message }
    }
  }
`;

export interface ManualResult {
  ok: boolean;
  error?: string;
}

/** Manually issue store credit to a customer (no sample order). */
export async function manualIssue(
  admin: AdminGraphqlClient,
  shop: string,
  args: {
    customerGid: string;
    amount: string;
    currency?: string;
    expiryDays?: number;
    reason: string;
    actor: string;
  },
): Promise<ManualResult> {
  const currency = args.currency || "INR";
  const expiresAt = new Date(
    Date.now() + (args.expiryDays ?? 90) * 24 * 60 * 60 * 1000,
  );
  const res = await creditCustomer(admin, shop, {
    custGid: args.customerGid,
    amount: new Prisma.Decimal(args.amount),
    currency,
    expiresAt,
    targetProductIds: "[]",
    targetFraming: "[]",
    sampleSku: "manual",
    orderId: "manual",
    orderLineId: `manual-${Date.now()}`,
  });
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.eventLog.create({
    data: {
      shop,
      type: "manual_adjust",
      actor: args.actor,
      payload: JSON.stringify({
        direction: "credit",
        customer: args.customerGid,
        amount: args.amount,
        currency,
        reason: args.reason,
        grantId: res.grantId,
      }),
    },
  });
  return { ok: true };
}

/** Manually debit (claw back) store credit from a customer. */
export async function manualDebit(
  admin: AdminGraphqlClient,
  shop: string,
  args: {
    customerGid: string;
    amount: string;
    currency?: string;
    reason: string;
    actor: string;
  },
): Promise<ManualResult> {
  const currency = args.currency || "INR";
  try {
    const response = await admin.graphql(DEBIT_MUTATION, {
      variables: {
        id: args.customerGid,
        input: { debitAmount: { amount: args.amount, currencyCode: currency } },
      },
    });
    const body = await response.json();
    const errs = body?.data?.storeCreditAccountDebit?.userErrors ?? [];
    if (errs.length > 0) {
      return { ok: false, error: errs.map((e: { message: string }) => e.message).join("; ") };
    }
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }

  await prisma.eventLog.create({
    data: {
      shop,
      type: "manual_adjust",
      actor: args.actor,
      payload: JSON.stringify({
        direction: "debit",
        customer: args.customerGid,
        amount: args.amount,
        currency,
        reason: args.reason,
      }),
    },
  });
  await syncCustomerOutstandingFlag(admin, shop, args.customerGid);
  return { ok: true };
}
