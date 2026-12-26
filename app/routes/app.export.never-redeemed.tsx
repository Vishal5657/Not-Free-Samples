import type { LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

// M8 — "Never redeemed >21d" CSV export (the retargeting asset).
// Issued grants, never redeemed/clawed-back, older than 21 days.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cutoff = new Date(Date.now() - 21 * 24 * 60 * 60 * 1000);

  const grants = await prisma.creditGrant.findMany({
    where: { shop: session.shop, status: "issued", issuedAt: { lte: cutoff } },
    orderBy: { issuedAt: "asc" },
  });

  const header = [
    "grant_id",
    "customer_gid",
    "sample_sku",
    "amount",
    "currency",
    "issued_at",
    "expires_at",
    "scan_count",
    "qr_token",
  ];

  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const rows = grants.map((g) =>
    [
      g.id,
      g.shopifyCustomerId,
      g.sampleSku,
      g.amount.toString(),
      g.currency,
      g.issuedAt.toISOString(),
      g.expiresAt ? g.expiresAt.toISOString() : "",
      g.scanCount,
      g.qrToken,
    ]
      .map(esc)
      .join(","),
  );

  const csv = [header.join(","), ...rows].join("\n");
  const filename = `never-redeemed-${new Date().toISOString().slice(0, 10)}.csv`;

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
};
