import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { BlockStack, Card, Page, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const flagged = await prisma.customerIndex.count({
    where: { shop: session.shop, manualReview: true },
  });
  return { flagged };
};

export default function Review() {
  const { flagged } = useLoaderData<typeof loader>();
  return (
    <Page>
      <TitleBar title="Manual review" />
      <Card>
        <BlockStack gap="200">
          <Text as="h2" variant="headingMd">
            Manual review queue ({flagged})
          </Text>
          <Text as="p" tone="subdued">
            Refunds after a grant was spent, and fraud flags, land here. The queue
            UI and actions are built in M4/M8.
          </Text>
        </BlockStack>
      </Card>
    </Page>
  );
}
