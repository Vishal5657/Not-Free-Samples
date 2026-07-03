import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";

// M2 (issuance) implements the body of this handler:
//   match line items to SampleRule → storeCreditAccountCredit(notify:true)
//   → persist CreditGrant + txn id → EventLog. Idempotent via ProcessedWebhook.
// M1 scaffold: authenticate (HMAC) and acknowledge so the subscription is valid.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { topic, shop } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop} (issuance handled in M2)`);
  return new Response();
};
