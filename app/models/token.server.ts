import crypto from "crypto";

/**
 * Signed random tokens for QR deep-links (M5) and grant identifiers.
 * Format: `<random>.<hmac>` so `/r/:token` can verify integrity before redirect.
 */

function secret(): string {
  // Falls back to the app secret injected by `shopify app dev`.
  return (
    process.env.QR_TOKEN_SECRET ||
    process.env.SHOPIFY_API_SECRET ||
    "dev-insecure-secret"
  );
}

/** Opaque random id (no signature) — used for CreditGrant.qrToken uniqueness. */
export function randomToken(bytes = 16): string {
  return crypto.randomBytes(bytes).toString("hex");
}

/** Create a signed token: `<payload>.<sig>`. */
export function signToken(payload: string): string {
  const sig = crypto
    .createHmac("sha256", secret())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  return `${payload}.${sig}`;
}

/** Verify a signed token; returns the payload or null if tampered. */
export function verifyToken(token: string): string | null {
  const idx = token.lastIndexOf(".");
  if (idx < 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac("sha256", secret())
    .update(payload)
    .digest("hex")
    .slice(0, 16);
  // Constant-time compare.
  if (
    sig.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  ) {
    return payload;
  }
  return null;
}
