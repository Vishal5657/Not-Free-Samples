import type { ActionFunctionArgs } from "@remix-run/node";
import { Prisma } from "@prisma/client";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  issueCreditForOrder,
  attributeRedemption,
  type OrdersPaidPayload,
} from "../models/issuance.server";

// M2 — Issuance path.
// Match line items to SampleRule → storeCreditAccountCredit(notify:true)
// → persist CreditGrant + txn id → EventLog. Idempotent via ProcessedWebhook.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, admin, payload } = await authenticate.webhook(request);
  const order = payload as OrdersPaidPayload;
  const dedupeId = `${order.id}:${topic}`;

  // Idempotency: atomically claim this (order, topic) by inserting its primary
  // key. A replay hits the unique-id constraint (P2002) → we skip. Works on
  // SQLite and Postgres (createMany skipDuplicates is unsupported on SQLite).
  try {
    await prisma.processedWebhook.create({ data: { id: dedupeId } });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      console.log(
        `Duplicate ${topic} for order ${order.id} on ${shop} — skipped`,
      );
      return new Response();
    }
    throw err;
  }

  try {
    const result = await issueCreditForOrder(admin, shop, order);
    // Approximate redemption attribution when this order spent store credit.
    const redemption = await attributeRedemption(admin, shop, order);
    console.log(
      `orders/paid ${order.id} on ${shop}: issued=${result.issued} ` +
        `skipped=${result.skipped} pending=${result.pending} ` +
        `redeemed=${redemption.redeemed} errors=${result.errors.length}`,
    );
    if (result.errors.length > 0) {
      console.error(`Issuance errors for ${order.id}:`, result.errors);
    }
  } catch (err) {
    // On failure, release the idempotency claim so Shopify's retry can re-process.
    await prisma.processedWebhook
      .delete({ where: { id: dedupeId } })
      .catch(() => {});
    console.error(`orders/paid handler failed for ${order.id}:`, err);
    throw err; // non-2xx → Shopify retries
  }

  return new Response();
};
