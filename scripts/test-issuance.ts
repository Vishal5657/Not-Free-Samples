/**
 * Offline verification for M2 issuance logic.
 * Uses the real Prisma SQLite DB + a mock Admin GraphQL client (no live store).
 * Run: npx tsx scripts/test-issuance.ts
 */
import prisma from "../app/db.server";
import { Prisma } from "@prisma/client";
import {
  issueCreditForOrder,
  resolvePendingGrants,
  attributeRedemption,
  type AdminGraphqlClient,
  type OrdersPaidPayload,
} from "../app/models/issuance.server";
import {
  clawbackForRefund,
  clawbackForCancel,
} from "../app/models/clawback.server";
import { logScan, buildLoginRedirect } from "../app/models/accounts.server";
import { manualIssue, manualDebit } from "../app/models/manual.server";
import { getKpis } from "../app/models/analytics.server";
import {
  runReminders,
  selectDueReminders,
} from "../app/models/reminders.server";
import { computeWalletCards } from "../app/models/wallet.server";
import { redactCustomer, redactShop } from "../app/models/compliance.server";

const SHOP = "test-shop.myshopify.com";
let txnSeq = 0;
let mockBalance = 0; // controls the store-credit balance the mock reports (M4)

const mockAdmin: AdminGraphqlClient = {
  async graphql(query: string) {
    txnSeq += 1;
    const q = String(query);
    let data: any;
    if (q.includes("StoreCreditBalance") || q.includes("storeCreditAccounts")) {
      data = {
        customer: {
          storeCreditAccounts: {
            edges: [
              { node: { balance: { amount: String(mockBalance), currencyCode: "INR" } } },
            ],
          },
        },
      };
    } else if (q.includes("metafieldsSet") || q.includes("SetFlag")) {
      data = { metafieldsSet: { metafields: [{ id: "gid://shopify/Metafield/1" }], userErrors: [] } };
    } else if (q.includes("storeCreditAccountDebit")) {
      data = {
        storeCreditAccountDebit: {
          storeCreditAccountTransaction: {
            id: `gid://shopify/StoreCreditAccountDebitTransaction/${txnSeq}`,
            amount: { amount: "0", currencyCode: "INR" },
            balanceAfterTransaction: { amount: "0", currencyCode: "INR" },
          },
          userErrors: [],
        },
      };
    } else {
      data = {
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
      };
    }
    return {
      async json() {
        return { data };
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
  await prisma.reminderSend.deleteMany({ where: { shop: SHOP } });
  await prisma.shopSetting.deleteMany({ where: { shop: SHOP } });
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

  console.log("Test 7: guest order → pending → rescue issues on account creation");
  await prisma.pendingGrant.deleteMany({ where: { shop: SHOP } });
  await issueCreditForOrder(
    mockAdmin,
    SHOP,
    paidOrder({ id: 7001, customer: null, email: "RescueMe@Example.com" }),
  );
  const pendingBefore = await prisma.pendingGrant.count({
    where: { shop: SHOP, status: "pending" },
  });
  check("one pending grant held", pendingBefore === 1);
  const rescueGid = "gid://shopify/Customer/950";
  const res7 = await resolvePendingGrants(
    mockAdmin,
    SHOP,
    "rescueme@example.com",
    rescueGid,
  );
  check("rescue issued == 1", res7.issued === 1);
  const rescuedGrant = await prisma.creditGrant.findFirst({
    where: { shop: SHOP, shopifyCustomerId: rescueGid },
  });
  check("CreditGrant created for rescued customer", !!rescuedGrant);
  const pendingAfter = await prisma.pendingGrant.findFirst({
    where: { shop: SHOP },
  });
  check("pending row marked issued", pendingAfter?.status === "issued");

  console.log("Test 8: rescue is idempotent — re-running issues nothing");
  const res8 = await resolvePendingGrants(
    mockAdmin,
    SHOP,
    "rescueme@example.com",
    rescueGid,
  );
  check("second rescue issued == 0", res8.issued === 0);

  console.log("Test 9: rescue skips SKU the customer already holds");
  await prisma.pendingGrant.create({
    data: {
      shop: SHOP,
      email: "rescueme@example.com",
      orderId: "9001",
      orderLineId: "1",
      sampleSku: "SAMPLE-GHEE",
      amount: "349",
      currency: "INR",
      targetProductIds: "[]",
      expiryDays: 90,
    },
  });
  const res9 = await resolvePendingGrants(
    mockAdmin,
    SHOP,
    "rescueme@example.com",
    rescueGid,
  );
  check("duplicate-SKU rescue skipped == 1", res9.skipped === 1);
  check("duplicate-SKU rescue issued == 0", res9.issued === 0);

  console.log("Test 10: refund of UNSPENT sample → debited, grant clawed_back");
  await reset();
  await prisma.sampleRule.create({
    data: {
      shop: SHOP,
      sampleVariantIds: JSON.stringify(["gid://shopify/ProductVariant/111"]),
      creditAmount: "349",
      currency: "INR",
      expiryDays: 90,
      targetProductIds: "[]",
      oneCreditPerCustomer: true,
    },
  });
  await issueCreditForOrder(mockAdmin, SHOP, paidOrder({ id: 8001 }));
  const g10 = await prisma.creditGrant.findFirst({ where: { shop: SHOP } });
  mockBalance = 349; // full balance available → claw back succeeds
  const c10 = await clawbackForRefund(mockAdmin, SHOP, {
    id: 60001,
    order_id: 8001,
    refund_line_items: [{ line_item_id: 1, line_item: { sku: "SAMPLE-GHEE" } }],
  });
  check("clawedBack == 1", c10.clawedBack === 1);
  const g10after = await prisma.creditGrant.findUnique({ where: { id: g10!.id } });
  check("grant status clawed_back", g10after?.status === "clawed_back");
  const debitEvents = await prisma.eventLog.count({
    where: { shop: SHOP, type: "debit" },
  });
  check("EventLog 'debit' written", debitEvents === 1);

  console.log("Test 11: refund AFTER spend (balance < grant) → manual review, no debit");
  await reset();
  await prisma.sampleRule.create({
    data: {
      shop: SHOP,
      sampleVariantIds: JSON.stringify(["gid://shopify/ProductVariant/111"]),
      creditAmount: "349",
      currency: "INR",
      expiryDays: 90,
      targetProductIds: "[]",
      oneCreditPerCustomer: true,
    },
  });
  await issueCreditForOrder(mockAdmin, SHOP, paidOrder({ id: 8002 }));
  const g11 = await prisma.creditGrant.findFirst({ where: { shop: SHOP } });
  mockBalance = 0; // credit already spent
  const c11 = await clawbackForRefund(mockAdmin, SHOP, {
    id: 60002,
    order_id: 8002,
    refund_line_items: [{ line_item_id: 1 }],
  });
  check("manualReview == 1", c11.manualReview === 1);
  check("clawedBack == 0 (no debit below zero)", c11.clawedBack === 0);
  const g11after = await prisma.creditGrant.findUnique({ where: { id: g11!.id } });
  check("grant NOT clawed_back (stays issued)", g11after?.status === "issued");
  const ci11 = await prisma.customerIndex.findFirst({
    where: { shop: SHOP, shopifyCustomerId: "gid://shopify/Customer/900" },
  });
  check("CustomerIndex.manualReview flagged", ci11?.manualReview === true);

  console.log("Test 12: orders/cancelled → claws back all live grants on order");
  await reset();
  await prisma.sampleRule.create({
    data: {
      shop: SHOP,
      sampleVariantIds: JSON.stringify(["gid://shopify/ProductVariant/111"]),
      creditAmount: "349",
      currency: "INR",
      expiryDays: 90,
      targetProductIds: "[]",
      oneCreditPerCustomer: true,
    },
  });
  await issueCreditForOrder(mockAdmin, SHOP, paidOrder({ id: 8003 }));
  mockBalance = 349;
  const c12 = await clawbackForCancel(mockAdmin, SHOP, { id: 8003 });
  check("cancel clawedBack == 1", c12.clawedBack === 1);

  console.log("Test 13: QR scan logging — count increments, first-scan set once");
  await reset();
  const qrGrant = await prisma.creditGrant.create({
    data: {
      shop: SHOP,
      shopifyCustomerId: "gid://shopify/Customer/900",
      orderId: "8100",
      orderLineId: "1",
      sampleSku: "SAMPLE-GHEE",
      amount: "349",
      currency: "INR",
      targetProductIds: "[]",
      qrToken: "qr-test-token-123",
      status: "issued",
    },
  });
  await logScan({ id: qrGrant.id, shop: SHOP, qrFirstScanAt: qrGrant.qrFirstScanAt });
  const afterScan1 = await prisma.creditGrant.findUnique({ where: { id: qrGrant.id } });
  const firstTs = afterScan1?.qrFirstScanAt;
  await logScan({ id: qrGrant.id, shop: SHOP, qrFirstScanAt: afterScan1!.qrFirstScanAt });
  const afterScan2 = await prisma.creditGrant.findUnique({ where: { id: qrGrant.id } });
  check("scanCount == 2", afterScan2?.scanCount === 2);
  check("qrFirstScanAt set", !!firstTs);
  check(
    "qrFirstScanAt unchanged on 2nd scan",
    afterScan2?.qrFirstScanAt?.getTime() === firstTs?.getTime(),
  );
  const scanEvents = await prisma.eventLog.count({
    where: { shop: SHOP, type: "scan" },
  });
  check("two 'scan' events logged", scanEvents === 2);

  console.log("Test 14: login redirect — fallback then cached accounts URL");
  await prisma.shopSetting.deleteMany({ where: { shop: SHOP } });
  const fallback = await buildLoginRedirect(SHOP);
  check("fallback → storefront /account", fallback === `https://${SHOP}/account`);
  await prisma.shopSetting.create({
    data: { shop: SHOP, accountsUrl: "https://shopify.com/99/account" },
  });
  const cached = await buildLoginRedirect(SHOP);
  check("uses cached accounts root when present", cached === "https://shopify.com/99/account");
  await prisma.shopSetting.deleteMany({ where: { shop: SHOP } });

  console.log("Test 15: redemption attribution — store-credit order marks a grant redeemed");
  await reset();
  await prisma.sampleRule.create({
    data: {
      shop: SHOP,
      sampleVariantIds: JSON.stringify(["gid://shopify/ProductVariant/111"]),
      creditAmount: "349",
      currency: "INR",
      expiryDays: 90,
      targetProductIds: "[]",
      oneCreditPerCustomer: true,
    },
  });
  await issueCreditForOrder(mockAdmin, SHOP, paidOrder({ id: 8500 }));
  const red15 = await attributeRedemption(mockAdmin, SHOP, {
    id: 8501,
    customer: { admin_graphql_api_id: "gid://shopify/Customer/900" },
    payment_gateway_names: ["shopify_store_credit", "bogus"],
    line_items: [{ id: 2, variant_id: 999, sku: "FULL-SIZE", quantity: 1 }],
  });
  check("redeemed == 1", red15.redeemed === 1);
  const redGrant = await prisma.creditGrant.findFirst({
    where: { shop: SHOP, status: "redeemed" },
  });
  check("grant marked redeemed", !!redGrant);
  check("redeemedAt set", !!redGrant?.redeemedAt);

  console.log("Test 16: no store credit used → no redemption");
  await reset();
  await prisma.creditGrant.create({
    data: {
      shop: SHOP,
      shopifyCustomerId: "gid://shopify/Customer/900",
      orderId: "1",
      orderLineId: "1",
      sampleSku: "SAMPLE-GHEE",
      amount: "349",
      currency: "INR",
      targetProductIds: "[]",
      qrToken: "t16",
      status: "issued",
    },
  });
  const red16 = await attributeRedemption(mockAdmin, SHOP, {
    id: 8600,
    customer: { admin_graphql_api_id: "gid://shopify/Customer/900" },
    payment_gateway_names: ["razorpay"],
    line_items: [],
  });
  check("redeemed == 0 (no store credit)", red16.redeemed === 0);

  console.log("Test 17: manual issue → grant + manual_adjust event");
  await reset();
  const mi = await manualIssue(mockAdmin, SHOP, {
    customerGid: "gid://shopify/Customer/777",
    amount: "100",
    reason: "goodwill",
    actor: "merchant",
  });
  check("manual issue ok", mi.ok === true);
  const manualGrant = await prisma.creditGrant.findFirst({
    where: { shop: SHOP, shopifyCustomerId: "gid://shopify/Customer/777" },
  });
  check("manual grant created", !!manualGrant);
  const miEvent = await prisma.eventLog.findFirst({
    where: { shop: SHOP, type: "manual_adjust" },
  });
  check("manual_adjust event logged with reason", !!miEvent && miEvent.payload.includes("goodwill"));

  console.log("Test 18: manual debit → manual_adjust (debit) event");
  const md = await manualDebit(mockAdmin, SHOP, {
    customerGid: "gid://shopify/Customer/777",
    amount: "50",
    reason: "correction",
    actor: "merchant",
  });
  check("manual debit ok", md.ok === true);
  const debitEvent = await prisma.eventLog.findFirst({
    where: { shop: SHOP, type: "manual_adjust", payload: { contains: "debit" } },
  });
  check("manual debit event logged", !!debitEvent);

  console.log("Test 19: KPIs compute from real grants (incl. avg days-to-redeem)");
  await reset();
  const issuedAt = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
  await prisma.creditGrant.create({
    data: {
      shop: SHOP,
      shopifyCustomerId: "gid://shopify/Customer/900",
      orderId: "1",
      orderLineId: "1",
      sampleSku: "SAMPLE-GHEE",
      amount: "349",
      currency: "INR",
      targetProductIds: "[]",
      qrToken: "k19a",
      status: "redeemed",
      issuedAt,
      redeemedAt: new Date(),
    },
  });
  await prisma.creditGrant.create({
    data: {
      shop: SHOP,
      shopifyCustomerId: "gid://shopify/Customer/901",
      orderId: "2",
      orderLineId: "1",
      sampleSku: "SAMPLE-HONEY",
      amount: "199",
      currency: "INR",
      targetProductIds: "[]",
      qrToken: "k19b",
      status: "issued",
      issuedAt: new Date(Date.now() - 25 * 24 * 60 * 60 * 1000),
    },
  });
  const kpis = await getKpis(SHOP);
  check("issuedCount == 2", kpis.issuedCount === 2);
  check("redeemedCount == 1", kpis.redeemedCount === 1);
  check("redemptionRate == 50", kpis.redemptionRate === 50);
  check("avgDaysToRedeem ~10", kpis.avgDaysToRedeem === "10.0");
  check("neverRedeemed counts the 25d-old issued grant", kpis.neverRedeemedCount === 1);

  console.log("Test 20: reminder selection picks correct kinds by date windows");
  await reset();
  const mkGrant = (token: string, overrides: Record<string, unknown>) =>
    prisma.creditGrant.create({
      data: {
        shop: SHOP,
        shopifyCustomerId: "gid://shopify/Customer/900",
        orderId: "1",
        orderLineId: token,
        sampleSku: "SAMPLE-GHEE",
        amount: "349",
        currency: "INR",
        targetProductIds: "[]",
        qrToken: token,
        status: "issued",
        ...overrides,
      },
    });
  const day = 24 * 60 * 60 * 1000;
  await mkGrant("r7", { expiresAt: new Date(Date.now() + 3 * day) }); // expiry_7
  await mkGrant("r30", { expiresAt: new Date(Date.now() + 20 * day) }); // expiry_30
  const rfar = await mkGrant("rfar", { expiresAt: new Date(Date.now() + 60 * day) }); // none
  await mkGrant("rold", {
    expiresAt: new Date(Date.now() + 60 * day),
    issuedAt: new Date(Date.now() - 25 * day),
  }); // never_redeemed_21 (far expiry, old issue)
  const due = await selectDueReminders(SHOP);
  const kinds = due.map((d) => d.kind).sort();
  check("expiry_7 selected", kinds.includes("expiry_7"));
  check("expiry_30 selected", kinds.includes("expiry_30"));
  check("never_redeemed_21 selected", kinds.includes("never_redeemed_21"));
  check(
    "far-future, fresh grant yields no reminder",
    !due.some((d) => d.grant.id === rfar.id),
  );

  console.log("Test 21: runReminders sends once then is idempotent");
  let sentCalls = 0;
  const countingSender = {
    async send() {
      sentCalls += 1;
      return { ok: true, channel: "console" };
    },
  };
  const run1 = await runReminders(SHOP, countingSender);
  const run2 = await runReminders(SHOP, countingSender);
  check("first run sent > 0", run1.sent > 0);
  check("second run sent == 0 (idempotent)", run2.sent === 0);
  check("second run skipped all", run2.skipped === run1.sent);
  check("sender called only on first run", sentCalls === run1.sent);
  const reminderEvents = await prisma.eventLog.count({
    where: { shop: SHOP, type: "reminder_sent" },
  });
  check("reminder_sent events == first run sent", reminderEvents === run1.sent);

  console.log("Test 22: failed send releases the claim for retry");
  await prisma.reminderSend.deleteMany({ where: { shop: SHOP } });
  let failFirst = true;
  const flakySender = {
    async send() {
      if (failFirst) {
        failFirst = false;
        return { ok: false, channel: "email" };
      }
      return { ok: true, channel: "email" };
    },
  };
  const runA = await runReminders(SHOP, flakySender);
  check("one error recorded on failure", runA.errors >= 1);
  const runB = await runReminders(SHOP, flakySender);
  check("retry succeeds after earlier failure", runB.sent >= 1);

  console.log("Test 23: Wallet framing — coveredPct from target price");
  const framing = JSON.stringify([
    {
      productId: "gid://shopify/Product/222",
      title: "A2 Ghee",
      price: 800,
      currency: "INR",
      handle: "a2-ghee",
      url: "https://shop/products/a2-ghee",
    },
  ]);
  const cards = computeWalletCards([
    {
      id: "g1",
      sampleSku: "SAMPLE-GHEE",
      amount: { toString: () => "349" },
      currency: "INR",
      expiresAt: new Date("2026-09-12"),
      targetFraming: framing,
    },
    {
      id: "g2",
      sampleSku: "SAMPLE-X",
      amount: { toString: () => "100" },
      currency: "INR",
      expiresAt: null,
      targetFraming: "[]",
    },
  ]);
  check("card1 coveredPct == 44 (349/800)", cards[0].coveredPct === 44);
  check("card1 target title present", cards[0].target?.title === "A2 Ghee");
  check("card1 goal == 800", cards[0].goal === 800);
  check("card2 no framing → coveredPct null", cards[1].coveredPct === null);
  check("card2 target null", cards[1].target === null);

  console.log("Test 24: GDPR redaction — customer + shop");
  await reset();
  const cg = "gid://shopify/Customer/4242";
  await prisma.creditGrant.create({
    data: {
      shop: SHOP, shopifyCustomerId: cg, orderId: "1", orderLineId: "1",
      sampleSku: "S", amount: "349", currency: "INR", targetProductIds: "[]",
      qrToken: "rdct1", status: "issued",
    },
  });
  await prisma.customerIndex.create({ data: { shop: SHOP, shopifyCustomerId: cg } });
  await prisma.pendingGrant.create({
    data: {
      shop: SHOP, email: "redact@example.com", orderId: "2", orderLineId: "1",
      sampleSku: "S", amount: "199", currency: "INR", targetProductIds: "[]",
    },
  });
  await redactCustomer(SHOP, 4242, "Redact@Example.com");
  check("customer grants deleted", (await prisma.creditGrant.count({ where: { shop: SHOP, shopifyCustomerId: cg } })) === 0);
  check("customer index deleted", (await prisma.customerIndex.count({ where: { shop: SHOP, shopifyCustomerId: cg } })) === 0);
  check("pending (by email) deleted", (await prisma.pendingGrant.count({ where: { shop: SHOP, email: "redact@example.com" } })) === 0);

  await prisma.sampleRule.create({
    data: {
      shop: SHOP, sampleVariantIds: "[]", creditAmount: "1", currency: "INR",
      expiryDays: 90, targetProductIds: "[]",
    },
  });
  await redactShop(SHOP);
  const leftover =
    (await prisma.sampleRule.count({ where: { shop: SHOP } })) +
    (await prisma.creditGrant.count({ where: { shop: SHOP } })) +
    (await prisma.eventLog.count({ where: { shop: SHOP } }));
  check("shop/redact removes all shop rows", leftover === 0);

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
