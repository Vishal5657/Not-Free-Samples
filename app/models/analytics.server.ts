import { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { formatMoney, sumDecimals } from "./money.server";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface Kpis {
  issued: number;
  issuedFormatted: string;
  issuedCount: number;
  redeemed: number;
  redeemedFormatted: string;
  redeemedCount: number;
  redemptionRate: number;
  avgDaysToRedeem: string;
  expiring: number;
  expiringFormatted: string;
  neverRedeemedCount: number;
}

/**
 * Compute merchant KPIs from local CreditGrant attribution.
 * Shopify is source of truth for balances; these are our issuance/redemption view.
 */
export async function getKpis(shop: string): Promise<Kpis> {
  const grants = await prisma.creditGrant.findMany({ where: { shop } });

  const issuedAmounts = grants.map((g) => g.amount);
  const issued = sumDecimals(issuedAmounts).toNumber();

  const redeemedGrants = grants.filter((g) => g.status === "redeemed");
  const redeemed = sumDecimals(redeemedGrants.map((g) => g.amount)).toNumber();

  const redemptionRate =
    grants.length > 0
      ? Math.round((redeemedGrants.length / grants.length) * 100)
      : 0;

  // Average days from issue → redeem, over grants with a redemption timestamp.
  const withRedeem = redeemedGrants.filter((g) => g.redeemedAt !== null);
  let avgDaysToRedeem = "—";
  if (withRedeem.length > 0) {
    const totalDays = withRedeem.reduce(
      (sum, g) =>
        sum + (g.redeemedAt!.getTime() - g.issuedAt.getTime()) / DAY_MS,
      0,
    );
    avgDaysToRedeem = (totalDays / withRedeem.length).toFixed(1);
  }

  const now = Date.now();
  const in30d = new Date(now + 30 * DAY_MS);
  const expiringGrants = grants.filter(
    (g) =>
      g.status === "issued" &&
      g.expiresAt !== null &&
      g.expiresAt <= in30d &&
      g.expiresAt.getTime() > now,
  );
  const expiring = sumDecimals(
    expiringGrants.map((g) => g.amount),
  ).toNumber();

  const day21 = new Date(now - 21 * DAY_MS);
  const neverRedeemed = grants.filter(
    (g) => g.status === "issued" && g.issuedAt <= day21,
  );

  return {
    issued,
    issuedFormatted: formatMoney(new Prisma.Decimal(issued)),
    issuedCount: grants.length,
    redeemed,
    redeemedFormatted: formatMoney(new Prisma.Decimal(redeemed)),
    redeemedCount: redeemedGrants.length,
    redemptionRate,
    avgDaysToRedeem,
    expiring,
    expiringFormatted: formatMoney(new Prisma.Decimal(expiring)),
    neverRedeemedCount: neverRedeemed.length,
  };
}
