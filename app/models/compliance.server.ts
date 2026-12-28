import prisma from "../db.server";

/**
 * GDPR redaction helpers (shared by the compliance webhook). Server-side only.
 */

/** Delete all data we hold linking to one customer (by GID and/or email). */
export async function redactCustomer(
  shop: string,
  customerId: number | string | null,
  email: string | null,
): Promise<void> {
  const gid = customerId ? `gid://shopify/Customer/${customerId}` : null;
  const normalizedEmail = email ? email.toLowerCase() : null;
  if (gid) {
    await prisma.creditGrant.deleteMany({ where: { shop, shopifyCustomerId: gid } });
    await prisma.customerIndex.deleteMany({ where: { shop, shopifyCustomerId: gid } });
  }
  if (normalizedEmail) {
    await prisma.pendingGrant.deleteMany({ where: { shop, email: normalizedEmail } });
  }
  await prisma.eventLog.create({
    data: {
      shop,
      type: "gdpr_redact_customer",
      actor: "shopify",
      payload: JSON.stringify({ customer: gid, email: normalizedEmail }),
    },
  });
}

/** Delete every record we hold for a shop (shop/redact, 48h after uninstall). */
export async function redactShop(shop: string): Promise<void> {
  await prisma.$transaction([
    prisma.creditGrant.deleteMany({ where: { shop } }),
    prisma.pendingGrant.deleteMany({ where: { shop } }),
    prisma.customerIndex.deleteMany({ where: { shop } }),
    prisma.sampleRule.deleteMany({ where: { shop } }),
    prisma.reminderSend.deleteMany({ where: { shop } }),
    prisma.shopSetting.deleteMany({ where: { shop } }),
    prisma.eventLog.deleteMany({ where: { shop } }),
  ]);
}
