import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

// M4 (clawback): unspent grant → storeCreditAccountDebit remainder, mark
// clawed_back; spent grant → manual-review queue. Idempotent via ProcessedWebhook.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop} (clawback handled in M4)`);
  return new Response();
};
