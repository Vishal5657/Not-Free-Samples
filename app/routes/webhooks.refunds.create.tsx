import type { ActionFunctionArgs } from "@remix-run/node";
import { Prisma } from "@prisma/client";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  clawbackForRefund,
  type RefundCreatePayload,
} from "../models/clawback.server";

// M4 — Refund clawback. Unspent grant → debit remainder, mark clawed_back;
// spent grant → manual-review queue. Idempotent via ProcessedWebhook (refund id).
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, admin, payload } = await authenticate.webhook(request);
  const refund = payload as RefundCreatePayload;
  const dedupeId = `refund:${refund.id}:${topic}`;

  try {
    await prisma.processedWebhook.create({ data: { id: dedupeId } });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return new Response();
    }
    throw err;
  }

  try {
    const result = await clawbackForRefund(admin, shop, refund);
    if (result.clawedBack || result.manualReview || result.errors.length) {
      console.log(
        `refunds/create on ${shop}: clawedBack=${result.clawedBack} ` +
          `manualReview=${result.manualReview} errors=${result.errors.length}`,
      );
    }
    if (result.errors.length > 0) {
      await prisma.processedWebhook
        .delete({ where: { id: dedupeId } })
        .catch(() => {});
      throw new Error(result.errors.join("; "));
    }
  } catch (err) {
    console.error(`refunds/create handler failed on ${shop}:`, err);
    throw err;
  }

  return new Response();
};
