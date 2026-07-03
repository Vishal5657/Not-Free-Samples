import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

// M3 (guest-order rescue): on account creation, match PendingGrant by email and
// issue the held credit.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop} (guest rescue handled in M3)`);
  return new Response();
};
