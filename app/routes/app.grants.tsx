import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Badge,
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
  const grants = await prisma.creditGrant.findMany({
    where: { shop: session.shop },
    orderBy: { issuedAt: "desc" },
    take: 100,
  });
  return {
    grants: grants.map((g) => ({
      id: g.id,
      customer: g.shopifyCustomerId,
      sku: g.sampleSku,
      amount: formatMoney(g.amount, g.currency),
      status: g.status,
      issuedAt: g.issuedAt.toISOString().slice(0, 10),
    })),
  };
};

export default function Grants() {
  const { grants } = useLoaderData<typeof loader>();

  return (
    <Page>
      <TitleBar title="Credit grants" />
      <Card padding="0">
        {grants.length === 0 ? (
          <EmptyState
            heading="No grants yet"
            image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
          >
            <p>Grants appear here once customers buy sample packs (M2).</p>
          </EmptyState>
        ) : (
          <IndexTable
            resourceName={{ singular: "grant", plural: "grants" }}
            itemCount={grants.length}
            selectable={false}
            headings={[
              { title: "Customer" },
              { title: "Sample SKU" },
              { title: "Amount" },
              { title: "Status" },
              { title: "Issued" },
            ]}
          >
            {grants.map((g, index) => (
              <IndexTable.Row id={g.id} key={g.id} position={index}>
                <IndexTable.Cell>
                  <Text as="span" variant="bodySm">
                    {g.customer}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>{g.sku}</IndexTable.Cell>
                <IndexTable.Cell>{g.amount}</IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge>{g.status}</Badge>
                </IndexTable.Cell>
                <IndexTable.Cell>{g.issuedAt}</IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        )}
      </Card>
    </Page>
  );
}
