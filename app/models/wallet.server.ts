import prisma from "../db.server";
import type { Framing } from "./products.server";

/**
 * M6.1 — Wallet framing. Turns a customer's live grants into per-grant progress
 * cards ("₹349 of ₹800 toward A2 Ghee"). Pure + DB-driven (framing snapshot is
 * stored on the grant at issuance), so it's testable and needs no per-view
 * Admin call.
 */

export interface WalletCard {
  grantId: string;
  sku: string;
  amount: number;
  currency: string;
  expiresAt: string | null;
  target: Framing | null;
  coveredPct: number | null; // amount / target.price, capped at 100
  goal: number | null;
}

interface GrantLike {
  id: string;
  sampleSku: string;
  amount: { toString(): string };
  currency: string;
  expiresAt: Date | null;
  targetFraming: string;
}

/** Compute Wallet cards from grants (pure — unit tested). */
export function computeWalletCards(grants: GrantLike[]): WalletCard[] {
  return grants.map((g) => {
    const amount = Number(g.amount.toString());
    let target: Framing | null = null;
    try {
      const arr = JSON.parse(g.targetFraming) as Framing[];
      if (Array.isArray(arr) && arr.length > 0) target = arr[0];
    } catch {
      target = null;
    }
    const goal = target && target.price > 0 ? target.price : null;
    const coveredPct =
      goal != null ? Math.min(100, Math.round((amount / goal) * 100)) : null;
    return {
      grantId: g.id,
      sku: g.sampleSku,
      amount,
      currency: g.currency,
      expiresAt: g.expiresAt ? g.expiresAt.toISOString() : null,
      target,
      coveredPct,
      goal,
    };
  });
}

/** Load a customer's live (issued) grants and build Wallet cards. */
export async function getWalletCards(
  shop: string,
  customerGid: string,
): Promise<WalletCard[]> {
  const grants = await prisma.creditGrant.findMany({
    where: { shop, shopifyCustomerId: customerGid, status: "issued" },
    orderBy: [{ expiresAt: "asc" }, { issuedAt: "asc" }],
  });
  return computeWalletCards(grants);
}
