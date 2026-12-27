import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { useState } from "react";
import {
  BlockStack,
  Banner,
  Button,
  Card,
  FormLayout,
  IndexTable,
  InlineStack,
  Page,
  Text,
  TextField,
} from "@shopify/polaris";
import { TitleBar, useAppBridge } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { formatMoney } from "../models/money.server";
import { markSampleVariant } from "../models/metafields.server";
import { resolveProductFraming } from "../models/products.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const rules = await prisma.sampleRule.findMany({
    where: { shop: session.shop },
    orderBy: { createdAt: "desc" },
  });
  return {
    rules: rules.map((r) => ({
      id: r.id,
      variants: (JSON.parse(r.sampleVariantIds) as string[]).join(", "),
      amount: formatMoney(r.creditAmount, r.currency),
      expiryDays: r.expiryDays,
      active: r.active,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "delete") {
    const id = String(form.get("id"));
    const rule = await prisma.sampleRule.findUnique({ where: { id } });
    await prisma.sampleRule.delete({ where: { id } });

    // Un-mark this rule's sample variants, unless another rule still uses them.
    if (rule) {
      const variantIds = JSON.parse(rule.sampleVariantIds) as string[];
      const others = await prisma.sampleRule.findMany({
        where: { shop: session.shop },
        select: { sampleVariantIds: true },
      });
      const stillUsed = new Set(
        others.flatMap((r) => JSON.parse(r.sampleVariantIds) as string[]),
      );
      for (const gid of variantIds) {
        if (!stillUsed.has(gid)) await markSampleVariant(admin, gid, false);
      }
    }
    return { ok: true };
  }

  // Create. Accept a comma-separated list of variant GIDs or numeric ids.
  const raw = String(form.get("variantIds") || "").trim();
  const amount = String(form.get("amount") || "").trim();
  const expiryDays = parseInt(String(form.get("expiryDays") || "90"), 10);
  const targets = String(form.get("targetProductIds") || "").trim();

  if (!raw || !amount) {
    return { ok: false, error: "Variant IDs and amount are required." };
  }

  const variantIds = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) =>
      s.startsWith("gid://") ? s : `gid://shopify/ProductVariant/${s}`,
    );
  const targetIds = targets
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) =>
      s.startsWith("gid://") ? s : `gid://shopify/Product/${s}`,
    );

  await prisma.sampleRule.create({
    data: {
      shop: session.shop,
      sampleVariantIds: JSON.stringify(variantIds),
      creditAmount: amount,
      currency: "INR",
      expiryDays: Number.isFinite(expiryDays) ? expiryDays : 90,
      targetProductIds: JSON.stringify(targetIds),
      targetFraming: JSON.stringify(await resolveProductFraming(admin, targetIds)),
    },
  });

  // M7: mark each sample variant so the anti-loop Function can detect it.
  for (const gid of variantIds) {
    await markSampleVariant(admin, gid, true);
  }
  return { ok: true };
};

export default function Rules() {
  const { rules } = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const [variantIds, setVariantIds] = useState("");
  const [amount, setAmount] = useState("");
  const [expiryDays, setExpiryDays] = useState("90");
  const [targetProductIds, setTargetProductIds] = useState("");

  async function submit(intent: string, extra: Record<string, string> = {}) {
    const body = new FormData();
    body.set("intent", intent);
    Object.entries(extra).forEach(([k, v]) => body.set(k, v));
    if (intent === "create") {
      body.set("variantIds", variantIds);
      body.set("amount", amount);
      body.set("expiryDays", expiryDays);
      body.set("targetProductIds", targetProductIds);
    }
    await fetch("/app/rules", { method: "POST", body });
    if (intent === "create") {
      setVariantIds("");
      setAmount("");
    }
    shopify.toast.show(intent === "delete" ? "Rule deleted" : "Rule saved");
    // Reload loader data.
    window.location.reload();
  }

  return (
    <Page>
      <TitleBar title="Sample rules" />
      <BlockStack gap="400">
        <Banner tone="info">
          A rule maps sample variant(s) → the store credit granted when bought.
          Target products are framing only (credit is store-wide). Full editor
          with product pickers lands in M8.
        </Banner>
        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              New rule
            </Text>
            <FormLayout>
              <TextField
                label="Sample variant IDs (comma-separated GIDs or numeric IDs)"
                value={variantIds}
                onChange={setVariantIds}
                autoComplete="off"
                placeholder="gid://shopify/ProductVariant/123, 456"
              />
              <FormLayout.Group>
                <TextField
                  label="Credit amount (INR)"
                  type="number"
                  value={amount}
                  onChange={setAmount}
                  autoComplete="off"
                  placeholder="349"
                />
                <TextField
                  label="Expiry (days)"
                  type="number"
                  value={expiryDays}
                  onChange={setExpiryDays}
                  autoComplete="off"
                />
              </FormLayout.Group>
              <TextField
                label="Target product IDs (framing only, optional)"
                value={targetProductIds}
                onChange={setTargetProductIds}
                autoComplete="off"
                placeholder="gid://shopify/Product/789"
              />
              <InlineStack>
                <Button variant="primary" onClick={() => submit("create")}>
                  Add rule
                </Button>
              </InlineStack>
            </FormLayout>
          </BlockStack>
        </Card>
        <Card padding="0">
          <IndexTable
            resourceName={{ singular: "rule", plural: "rules" }}
            itemCount={rules.length}
            selectable={false}
            headings={[
              { title: "Sample variants" },
              { title: "Credit" },
              { title: "Expiry (days)" },
              { title: "Active" },
              { title: "" },
            ]}
            emptyState={
              <Text as="p">No rules yet — add one above.</Text>
            }
          >
            {rules.map((r, index) => (
              <IndexTable.Row id={r.id} key={r.id} position={index}>
                <IndexTable.Cell>{r.variants}</IndexTable.Cell>
                <IndexTable.Cell>{r.amount}</IndexTable.Cell>
                <IndexTable.Cell>{r.expiryDays}</IndexTable.Cell>
                <IndexTable.Cell>{r.active ? "Yes" : "No"}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Button
                    tone="critical"
                    variant="plain"
                    onClick={() => submit("delete", { id: r.id })}
                  >
                    Delete
                  </Button>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        </Card>
      </BlockStack>
    </Page>
  );
}
