import type { ActionFunctionArgs } from "@remix-run/node";
import { Prisma } from "@prisma/client";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { resolvePendingGrants } from "../models/issuance.server";

interface CustomersCreatePayload {
  id: number | string;
  admin_graphql_api_id?: string;
  email?: string | null;
}

// M3 — Guest-order rescue.
// On account creation, match held PendingGrant rows by email and issue the credit.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, admin, payload } = await authenticate.webhook(request);
  const customer = payload as CustomersCreatePayload;
  const dedupeId = `${customer.id}:${topic}`;

  // Idempotency: claim this (customer, topic) once.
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

  const email = customer.email ?? null;
  const custGid =
    customer.admin_graphql_api_id ?? `gid://shopify/Customer/${customer.id}`;

  if (!email) {
    console.log(`customers/create on ${shop}: no email, nothing to rescue`);
    return new Response();
  }

  try {
    const result = await resolvePendingGrants(admin, shop, email, custGid);
    if (result.issued > 0 || result.skipped > 0 || result.errors.length > 0) {
      console.log(
        `customers/create rescue on ${shop}: issued=${result.issued} ` +
          `skipped=${result.skipped} errors=${result.errors.length}`,
      );
    }
    if (result.errors.length > 0) {
      // Release the claim so a retry can re-attempt the failed grants.
      await prisma.processedWebhook
        .delete({ where: { id: dedupeId } })
        .catch(() => {});
      console.error(`Rescue errors on ${shop}:`, result.errors);
      throw new Error(result.errors.join("; "));
    }
  } catch (err) {
    console.error(`customers/create handler failed on ${shop}:`, err);
    throw err;
  }

  return new Response();
};
