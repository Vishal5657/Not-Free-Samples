import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { redactCustomer, redactShop } from "../models/compliance.server";

/**
 * Mandatory privacy / GDPR compliance webhooks (required by Shopify for any app
 * that handles customer data). One endpoint handles all three topics:
 *   - customers/data_request — log the request (merchant fulfils the export).
 *   - customers/redact       — delete our customer-linked data.
 *   - shop/redact            — delete all data for the shop (48h after uninstall).
 * HMAC is verified by authenticate.webhook.
 */

interface CompliancePayload {
  shop_id?: number | string;
  shop_domain?: string;
  customer?: { id?: number | string; email?: string | null };
  data_request?: { id?: number | string };
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop, payload } = await authenticate.webhook(request);
  const body = payload as CompliancePayload;

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // We don't auto-export; record the request so the merchant can fulfil it.
      await prisma.eventLog.create({
        data: {
          shop,
          type: "gdpr_data_request",
          actor: "shopify",
          payload: JSON.stringify({
            customer: body.customer?.id ?? null,
            email: body.customer?.email ?? null,
            requestId: body.data_request?.id ?? null,
          }),
        },
      });
      break;

    case "CUSTOMERS_REDACT":
      await redactCustomer(shop, body.customer?.id ?? null, body.customer?.email ?? null);
      break;

    case "SHOP_REDACT":
      await redactShop(shop);
      break;

    default:
      console.log(`Unhandled compliance topic ${topic} for ${shop}`);
  }

  return new Response();
};
