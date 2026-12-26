import type { LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Badge,
  BlockStack,
  Card,
  InlineGrid,
  Layout,
  Link,
  List,
  Page,
  Text,
} from "@shopify/polaris";
import { TitleBar } from "@shopify/app-bridge-react";

import { authenticate } from "../../shopify.server";
import { getKpis } from "../../models/analytics.server";
import { getAccountsUrl, refreshAccountsUrl } from "../../models/accounts.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  // Cache the new customer-accounts root URL once (used for QR deep-links, M5).
  if (!(await getAccountsUrl(session.shop))) {
    await refreshAccountsUrl(admin, session.shop);
  }
  const kpis = await getKpis(session.shop);
  return { kpis };
};

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="span" variant="bodySm" tone="subdued">
          {label}
        </Text>
        <Text as="p" variant="headingLg">
          {value}
        </Text>
      </BlockStack>
    </Card>
  );
}

export default function Index() {
  const { kpis } = useLoaderData<typeof loader>();

  return (
    <Page>
      <TitleBar title="Sample-to-Credit" />
      <Layout>
        <Layout.Section>
          <InlineGrid columns={{ xs: 1, sm: 2, md: 3 }} gap="400">
            <Kpi label="Credit issued" value={kpis.issuedFormatted} />
            <Kpi label="Grants issued" value={String(kpis.issuedCount)} />
            <Kpi label="Credit redeemed" value={kpis.redeemedFormatted} />
            <Kpi label="Redemption rate" value={`${kpis.redemptionRate}%`} />
            <Kpi label="Avg days to redeem" value={kpis.avgDaysToRedeem} />
            <Kpi label="Expiring ≤30d" value={kpis.expiringFormatted} />
          </InlineGrid>
        </Layout.Section>
        <Layout.Section>
          <Card>
            <BlockStack gap="300">
              <Text as="h2" variant="headingMd">
                How it works <Badge tone="info">Store credit</Badge>
              </Text>
              <List>
                <List.Item>
                  A customer buys a <b>sample pack</b> → they receive native
                  Shopify <b>store credit</b> equal to the sample price.
                </List.Item>
                <List.Item>
                  Credit appears as a wallet balance; the customer taps{" "}
                  <b>Apply store credit</b> at checkout on a future order.
                </List.Item>
                <List.Item>
                  Configure which variants grant credit in{" "}
                  <Link url="/app/rules">Sample rules</Link>.
                </List.Item>
              </List>
            </BlockStack>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
