import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import { BlockStack, Card, Page, Text } from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const rules = await prisma.sampleRule.findMany({
    where: { shop: session.shop },
    orderBy: { createdAt: "desc" },
  });
  return { count: rules.length };
};

export default function Rules() {
  const { count } = useLoaderData<typeof loader>();
  return (
    <Page>
      <TitleBar title="Sample rules" />
      <Card>
        <BlockStack gap="200">
          <Text as="h2" variant="headingMd">
            Sample rules ({count})
          </Text>
          <Text as="p" tone="subdued">
            The rules editor (map a sample variant → credit amount, expiry, and
            target product for framing) is built in M8. Underlying model is ready.
          </Text>
        </BlockStack>
      </Card>
    </Page>
  );
}
