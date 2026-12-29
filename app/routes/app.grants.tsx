import type { LoaderFunctionArgs } from "@remix-run/node";
import { Form, useLoaderData, useSearchParams, Link as RemixLink } from "@remix-run/react";
import { useState } from "react";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  ChoiceList,
  EmptyState,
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

const STATUSES = ["issued", "redeemed", "clawed_back", "expired"];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const status = url.searchParams.get("status") || "";
  const sku = url.searchParams.get("sku") || "";

  const grants = await prisma.creditGrant.findMany({
    where: {
      shop: session.shop,
      ...(status ? { status } : {}),
      ...(sku ? { sampleSku: { contains: sku } } : {}),
    },
    orderBy: { issuedAt: "desc" },
    take: 200,
  });

  return {
    status,
    sku,
    grants: grants.map((g) => ({
      id: g.id,
      customer: g.shopifyCustomerId,
      sku: g.sampleSku,
      amount: formatMoney(g.amount, g.currency),
      status: g.status,
      issuedAt: g.issuedAt.toISOString().slice(0, 10),
      redeemedAt: g.redeemedAt ? g.redeemedAt.toISOString().slice(0, 10) : "—",
      scanCount: g.scanCount,
    })),
  };
};

function statusTone(status: string): "success" | "critical" | "warning" | undefined {
  if (status === "redeemed") return "success";
  if (status === "clawed_back") return "critical";
  if (status === "expired") return "warning";
  return undefined;
}

export default function Grants() {
  const { grants, status, sku } = useLoaderData<typeof loader>();
  const [params, setParams] = useSearchParams();
  const [skuInput, setSkuInput] = useState(sku ?? "");
  const [exporting, setExporting] = useState(false);
  const shopify = useAppBridge();

  // Fetch (App Bridge adds the session token) instead of a plain link, which
  // would reach the server unauthenticated from inside the admin iframe.
  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetch("/app/export/never-redeemed");
      if (!res.ok || !res.headers.get("Content-Type")?.includes("text/csv")) {
        throw new Error(`Export failed (${res.status})`);
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `never-redeemed-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      shopify.toast.show("Export failed. Please try again.", { isError: true });
    } finally {
      setExporting(false);
    }
  };

  const setStatus = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("status", value);
    else next.delete("status");
    setParams(next);
  };

  return (
    <Page>
      <TitleBar title="Credit grants" />
      <BlockStack gap="400">
        <Card>
          <BlockStack gap="300">
            <InlineStack gap="400" align="space-between" blockAlign="end">
              <div style={{ minWidth: 220 }}>
                <ChoiceList
                  title="Status"
                  titleHidden
                  allowMultiple={false}
                  choices={[
                    { label: "All", value: "" },
                    ...STATUSES.map((s) => ({ label: s, value: s })),
                  ]}
                  selected={[status]}
                  onChange={(v) => setStatus(v[0] ?? "")}
                />
              </div>
              <Form
                method="get"
                style={{ display: "flex", gap: 8, alignItems: "end" }}
              >
                {status ? <input type="hidden" name="status" value={status} /> : null}
                <TextField
                  label="Filter by SKU"
                  name="sku"
                  value={skuInput}
                  onChange={setSkuInput}
                  autoComplete="off"
                />
                <Button submit>Search</Button>
              </Form>
              <Button variant="primary" onClick={exportCsv} loading={exporting}>
                Export never-redeemed CSV
              </Button>
            </InlineStack>
          </BlockStack>
        </Card>

        <Card padding="0">
          {grants.length === 0 ? (
            <EmptyState
              heading="No grants match"
              image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
            >
              <p>Grants appear here once customers buy sample packs.</p>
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
                { title: "Redeemed" },
                { title: "Scans" },
              ]}
            >
              {grants.map((g, index) => (
                <IndexTable.Row id={g.id} key={g.id} position={index}>
                  <IndexTable.Cell>
                    <Text as="span" variant="bodySm">{g.customer}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{g.sku}</IndexTable.Cell>
                  <IndexTable.Cell>{g.amount}</IndexTable.Cell>
                  <IndexTable.Cell>
                    <Badge tone={statusTone(g.status)}>{g.status}</Badge>
                  </IndexTable.Cell>
                  <IndexTable.Cell>{g.issuedAt}</IndexTable.Cell>
                  <IndexTable.Cell>{g.redeemedAt}</IndexTable.Cell>
                  <IndexTable.Cell>{g.scanCount}</IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          )}
        </Card>
        <RemixLink to="/app/manual">Manual issue / debit →</RemixLink>
      </BlockStack>
    </Page>
  );
}
