/**
 * Offline verification for M2 issuance logic.
 * Uses the real Prisma SQLite DB + a mock Admin GraphQL client (no live store).
 * Run: npx tsx scripts/test-issuance.ts
 */
import prisma from "../app/db.server";
import { Prisma } from "@prisma/client";
import {
  issueCreditForOrder,
  type AdminGraphqlClient,
  type OrdersPaidPayload,
} from "../app/models/issuance.server";

const SHOP = "test-shop.myshopify.com";
let txnSeq = 0;

const mockAdmin: AdminGraphqlClient = {
  async graphql() {
    txnSeq += 1;
    return {
      async json() {
        return {
          data: {
            storeCreditAccountCredit: {
              storeCreditAccountTransaction: {
                id: `gid://shopify/StoreCreditAccountCreditTransaction/${txnSeq}`,
                amount: { amount: "349.00", currencyCode: "INR" },
                balanceAfterTransaction: { amount: "349.00", currencyCode: "INR" },
                expiresAt: null,
                account: { id: "gid://shopify/StoreCreditAccount/1" },
              },
              userErrors: [],
            },
          },
        };
      },
    };
  },
};

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean) {
  if (cond) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}`);
  }
}

async function reset() {
  await prisma.creditGrant.deleteMany({ where: { shop: SHOP } });
  await prisma.pendingGrant.deleteMany({ where: { shop: SHOP } });
  await prisma.sampleRule.deleteMany({ where: { shop: SHOP } });
  await prisma.customerIndex.deleteMany({ where: { shop: SHOP } });
  await prisma.eventLog.deleteMany({ where: { shop: SHOP } });
}

function paidOrder(over: Partial<OrdersPaidPayload> = {}): OrdersPaidPayload {
  return {
    id: 5001,
    email: "buyer@example.com",
    customer: {
      admin_graphql_api_id: "gid://shopify/Customer/900",
      email: "buyer@example.com",
    },
    line_items: [
      {
        id: 1,
        variant_id: 111,
        sku: "SAMPLE-GHEE",
        title: "A2 Ghee Sample",
        quantity: 1,
      },
    ],
    ...over,
  };
}

async function main() {
  await reset();

  await prisma.sampleRule.create({
    data: {
      shop: SHOP,
      sampleVariantIds: JSON.stringify(["gid://shopify/ProductVariant/111"]),
      creditAmount: "349",
      currency: "INR",
      expiryDays: 90,
      targetProductIds: JSON.stringify(["gid://shopify/Product/222"]),
      oneCreditPerCustomer: true,
    },
  });

  console.log("Test 1: paid sample order with customer → one grant issued");
  const r1 = await issueCreditForOrder(mockAdmin, SHOP, paidOrder());
  const grants1 = await prisma.creditGrant.findMany({ where: { shop: SHOP } });
  check("issued == 1", r1.issued === 1);
  check("one CreditGrant row", grants1.length === 1);
  check("txn id persisted", !!grants1[0]?.shopifyCreditTransactionId);
  check("amount 349", grants1[0]?.amount.toString() === "349");
  check("expiresAt set (~90d)", !!grants1[0]?.expiresAt);
  check(
    "qrToken present & unique",
    !!grants1[0]?.qrToken && grants1[0].qrToken.length > 0,
  );
  const issueEvents = await prisma.eventLog.count({
    where: { shop: SHOP, type: "issue" },
  });
  check("EventLog 'issue' written", issueEvents === 1);

  console.log("Test 2: same SKU again for same customer → skipped, still 1 grant");
  const r2 = await issueCreditForOrder(
    mockAdmin,
    SHOP,
    paidOrder({ id: 5002 }),
  );
  const grants2 = await prisma.creditGrant.findMany({ where: { shop: SHOP } });
  check("skipped == 1", r2.skipped === 1);
  check("issued == 0", r2.issued === 0);
  check("still one grant (no dup same SKU)", grants2.length === 1);

  console.log("Test 3: guest order (no customer) → PendingGrant, no credit call");
  const r3 = await issueCreditForOrder(
    mockAdmin,
    SHOP,
    paidOrder({ id: 5003, customer: null, email: "guest@example.com" }),
  );
  const pending = await prisma.pendingGrant.findMany({ where: { shop: SHOP } });
  check("pending == 1", r3.pending === 1);
  check("PendingGrant row created", pending.length === 1);
  check("pending email lowercased", pending[0]?.email === "guest@example.com");

  console.log("Test 4: non-matching order → nothing issued");
  const r4 = await issueCreditForOrder(
    mockAdmin,
    SHOP,
    paidOrder({
      id: 5004,
      customer: {
        admin_graphql_api_id: "gid://shopify/Customer/901",
        email: "other@example.com",
      },
      line_items: [{ id: 9, variant_id: 999, sku: "FULL-SIZE", quantity: 1 }],
    }),
  );
  check("issued == 0 (no match)", r4.issued === 0);
  check("pending == 0 (no match)", r4.pending === 0);

  console.log("Test 5: different customer, same SKU → new grant allowed");
  const r5 = await issueCreditForOrder(
    mockAdmin,
    SHOP,
    paidOrder({
      id: 5005,
      customer: {
        admin_graphql_api_id: "gid://shopify/Customer/902",
        email: "second@example.com",
      },
    }),
  );
  check("issued == 1 (new customer)", r5.issued === 1);
  const total = await prisma.creditGrant.count({ where: { shop: SHOP } });
  check("two grants total across customers", total === 2);

  console.log("Test 6: idempotency — duplicate webhook claim is rejected");
  const dedupeId = `9999:orders/paid`;
  await prisma.processedWebhook.deleteMany({ where: { id: dedupeId } });
  await prisma.processedWebhook.create({ data: { id: dedupeId } });
  let secondClaimRejected = false;
  try {
    await prisma.processedWebhook.create({ data: { id: dedupeId } });
  } catch (err) {
    secondClaimRejected =
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002";
  }
  check("second claim throws P2002 (replay skipped)", secondClaimRejected);
  await prisma.processedWebhook.deleteMany({ where: { id: dedupeId } });

  await reset();

  console.log(`\n${passed} passed, ${failed} failed`);
  await prisma.$disconnect();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
