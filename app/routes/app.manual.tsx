import type { ActionFunctionArgs } from "@remix-run/node";
import { useActionData, Form, useNavigation } from "@remix-run/react";
import {
  Banner,
  BlockStack,
  Button,
  Card,
  FormLayout,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";
import { manualIssue, manualDebit } from "../models/manual.server";

const REASONS = [
  "goodwill",
  "support_resolution",
  "promo",
  "correction",
  "fraud_clawback",
  "other",
];

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const direction = String(form.get("direction"));
  const customerGid = String(form.get("customerGid") || "").trim();
  const amount = String(form.get("amount") || "").trim();
  const reason = String(form.get("reason") || "other");

  if (!customerGid || !amount) {
    return { ok: false, error: "Customer GID and amount are required." };
  }
  const normalizedGid = customerGid.startsWith("gid://")
    ? customerGid
    : `gid://shopify/Customer/${customerGid}`;

  const common = { customerGid: normalizedGid, amount, reason, actor: "merchant" };
  const result =
    direction === "debit"
      ? await manualDebit(admin, session.shop, common)
      : await manualIssue(admin, session.shop, common);

  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, direction, amount };
};

export default function Manual() {
  const actionData = useActionData<typeof action>();
  const nav = useNavigation();
  const busy = nav.state !== "idle";

  return (
    <Page backAction={{ content: "Grants", url: "/app/grants" }}>
      <TitleBar title="Manual issue / debit" />
      <BlockStack gap="400">
        {actionData?.ok ? (
          <Banner tone="success">
            {actionData.direction === "debit" ? "Debited" : "Issued"} ₹
            {actionData.amount} successfully.
          </Banner>
        ) : null}
        {actionData && !actionData.ok ? (
          <Banner tone="critical">{actionData.error}</Banner>
        ) : null}
        <Card>
          <BlockStack gap="300">
            <Text as="p" tone="subdued">
              Store-credit mutations run server-side. Every manual action is
              logged with a reason code for audit.
            </Text>
            <Form method="post">
              <FormLayout>
                <TextField
                  label="Customer (GID or numeric ID)"
                  name="customerGid"
                  autoComplete="off"
                  placeholder="gid://shopify/Customer/123 or 123"
                />
                <FormLayout.Group>
                  <TextField
                    label="Amount (INR)"
                    name="amount"
                    type="number"
                    autoComplete="off"
                  />
                  <Select
                    label="Direction"
                    name="direction"
                    options={[
                      { label: "Issue credit", value: "credit" },
                      { label: "Debit (claw back)", value: "debit" },
                    ]}
                  />
                  <Select
                    label="Reason"
                    name="reason"
                    options={REASONS.map((r) => ({ label: r, value: r }))}
                  />
                </FormLayout.Group>
                <Button submit variant="primary" loading={busy}>
                  Apply adjustment
                </Button>
              </FormLayout>
            </Form>
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
