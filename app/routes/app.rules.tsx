import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { useFetcher, useLoaderData } from "@remix-run/react";
import { useEffect, useState } from "react";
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
    const rule = await prisma.sampleRule.findFirst({
      where: { id, shop: session.shop },
    });
    await prisma.sampleRule.deleteMany({ where: { id, shop: session.shop } });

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
    return { ok: true, intent: "delete" as const };
  }

  // Create. Accept a comma-separated list of variant GIDs or numeric ids.
  const raw = String(form.get("variantIds") || "").trim();
  const amount = String(form.get("amount") || "").trim();
  const expiryDays = parseInt(String(form.get("expiryDays") || "90"), 10);
  const targets = String(form.get("targetProductIds") || "").trim();

  if (!raw || !amount) {
    return { ok: false, error: "Variant IDs and amount are required." };
  }
  if (!(Number(amount) > 0)) {
    return { ok: false, error: "Credit amount must be more than 0." };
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
  const markErrors: string[] = [];
  for (const gid of variantIds) {
    const marked = await markSampleVariant(admin, gid, true);
    if (!marked.ok) markErrors.push(`${gid}: ${marked.error}`);
  }
  return {
    ok: true,
    intent: "create" as const,
    // The rule still issues credit; only the repeat-sample block is affected.
    warning: markErrors.length
      ? `Rule saved, but the repeat-sample block could not be set up. ${markErrors.join("; ")}`
      : undefined,
  };
};

export default function Rules() {
  const { rules } = useLoaderData<typeof loader>();
  const shopify = useAppBridge();
  const [variantIds, setVariantIds] = useState("");
  const [amount, setAmount] = useState("");
  const [expiryDays, setExpiryDays] = useState("90");
  const [targetProductIds, setTargetProductIds] = useState("");

  // useFetcher keeps the embedded session and re-runs the loader; a full
  // window reload would drop the shop/host params and land on the login page.
  const fetcher = useFetcher<typeof action>();
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;

  useEffect(() => {
    if (!result?.ok) return;
    if ("intent" in result && result.intent === "create") {
      setVariantIds("");
      setAmount("");
      shopify.toast.show("Rule saved");
    } else {
      shopify.toast.show("Rule deleted");
    }
  }, [result, shopify]);

  function submit(intent: "create" | "delete", id = "") {
    fetcher.submit(
      intent === "create"
        ? { intent, variantIds, amount, expiryDays, targetProductIds }
        : { intent, id },
      { method: "post" },
    );
  }

  return (
    <Page>
      <TitleBar title="Sample rules" />
      <BlockStack gap="400">
        <Banner tone="info">
          A rule maps sample variant(s) → the store credit granted when bought.
          Target products are framing only (credit is store-wide).
        </Banner>
        {result && "error" in result && result.error ? (
          <Banner tone="critical">{result.error}</Banner>
        ) : null}
        {result && "warning" in result && result.warning ? (
          <Banner tone="warning">{result.warning}</Banner>
        ) : null}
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
                <Button
                  variant="primary"
                  loading={busy}
                  onClick={() => submit("create")}
                >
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
                    onClick={() => submit("delete", r.id)}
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
