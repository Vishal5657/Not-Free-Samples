import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData, useSubmit } from "@remix-run/react";
import {
  BlockStack,
  Button,
  Card,
  EmptyState,
  IndexTable,
  Page,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { formatMoney } from "../models/money.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const flagged = await prisma.customerIndex.findMany({
    where: { shop, manualReview: true },
  });

  // Attach each flagged customer's live grants for context.
  const rows = await Promise.all(
    flagged.map(async (c) => {
      const grants = await prisma.creditGrant.findMany({
        where: { shop, shopifyCustomerId: c.shopifyCustomerId },
        orderBy: { issuedAt: "desc" },
        take: 10,
      });
      return {
        customer: c.shopifyCustomerId,
        totalGranted: formatMoney(c.totalGranted),
        grants: grants.map((g) => ({
          sku: g.sampleSku,
          amount: formatMoney(g.amount, g.currency),
          status: g.status,
        })),
      };
    }),
  );

  return { rows };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const customer = String(form.get("customer"));
  if (form.get("intent") === "resolve") {
    await prisma.customerIndex.updateMany({
      where: { shop: session.shop, shopifyCustomerId: customer },
      data: { manualReview: false },
    });
    await prisma.eventLog.create({
      data: {
        shop: session.shop,
        type: "manual_adjust",
        actor: "merchant",
        payload: JSON.stringify({ action: "resolve_review", customer }),
      },
    });
  }
  return { ok: true };
};

export default function Review() {
  const { rows } = useLoaderData<typeof loader>();
  const submit = useSubmit();

  const resolve = (customer: string) => {
    const body = new FormData();
    body.set("intent", "resolve");
    body.set("customer", customer);
    submit(body, { method: "post" });
  };

  return (
    <Page>
      <TitleBar title="Manual review" />
      <BlockStack gap="400">
        <Card>
          <Text as="p" tone="subdued">
            Customers here were flagged by a refund after their credit was spent,
            or by a fraud check. Review in Shopify admin, then resolve.
          </Text>
        </Card>
        <Card padding="0">
          {rows.length === 0 ? (
            <EmptyState
              heading="Queue is empty"
              image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
            >
              <p>Flagged customers will appear here.</p>
            </EmptyState>
          ) : (
            <IndexTable
              resourceName={{ singular: "customer", plural: "customers" }}
              itemCount={rows.length}
              selectable={false}
              headings={[
                { title: "Customer" },
                { title: "Total granted" },
                { title: "Grants" },
                { title: "" },
              ]}
            >
              {rows.map((r, index) => (
                <IndexTable.Row id={r.customer} key={r.customer} position={index}>
                  <IndexTable.Cell>
                    <Text as="span" variant="bodySm">{r.customer}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{r.totalGranted}</IndexTable.Cell>
                  <IndexTable.Cell>
                    {r.grants
                      .map((g) => `${g.sku} ${g.amount} (${g.status})`)
                      .join("; ")}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Button variant="plain" onClick={() => resolve(r.customer)}>
                      Resolve
                    </Button>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
      </BlockStack>
    </Page>
  );
}
