import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import prisma from "../db.server";
import { buildLoginRedirect, logScan } from "../models/accounts.server";

/**
 * M5 — QR deep-link. Public (unauthenticated) route hit by scanning a grant's
 * QR code. Looks up the grant by its token, logs the scan, and redirects the
 * customer through new customer-accounts sign-in to their Wallet.
 */
export const loader = async ({ params }: LoaderFunctionArgs) => {
  const token = params.token ?? "";

  const grant = await prisma.creditGrant.findUnique({
    where: { qrToken: token },
    select: { id: true, shop: true, qrFirstScanAt: true },
  });

  if (!grant) {
    // Unknown/expired token — send to a neutral page rather than leak detail.
    return redirect("/r/invalid");
  }

  await logScan(grant);
  const destination = await buildLoginRedirect(grant.shop);
  return redirect(destination, 302);
};

// A tiny self-contained page for invalid tokens (no admin/customer session).
export default function RedirectFallback() {
  return (
    <main style={{ fontFamily: "system-ui", padding: "2rem", maxWidth: 480 }}>
      <h1>Link not found</h1>
      <p>
        This credit link is invalid or has expired. If you have store credit,
        sign in to your account to view and use it.
      </p>
    </main>
  );
}
