import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

// M4 (clawback): treat like a full refund of any sample lines on the order.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop} (clawback handled in M4)`);
  return new Response();
};
