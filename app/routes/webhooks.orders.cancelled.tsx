import type { ActionFunctionArgs } from "@remix-run/node";
import { Prisma } from "@prisma/client";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  clawbackForCancel,
  type OrderCancelledPayload,
} from "../models/clawback.server";

// M4 — Clawback on full order cancellation: claw back every live grant tied to
// the order. Idempotent via ProcessedWebhook (order id + topic).
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, admin, payload } = await authenticate.webhook(request);
  const order = payload as OrderCancelledPayload;
  const dedupeId = `${order.id}:${topic}`;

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
    const result = await clawbackForCancel(admin, shop, order);
    if (result.clawedBack || result.manualReview || result.errors.length) {
      console.log(
        `orders/cancelled on ${shop}: clawedBack=${result.clawedBack} ` +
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
    console.error(`orders/cancelled handler failed on ${shop}:`, err);
    throw err;
  }

  return new Response();
};
