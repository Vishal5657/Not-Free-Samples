/**
 * M9 — Reminder job runner (dev cron/worker entry point).
 * Runs expiry + never-redeemed reminders for every installed shop using the
 * console sender. In prod, schedule this (cron) and swap in a real sender via
 * createTransportSender(firebaseWhatsAppTransport).
 *
 * Run: npx tsx scripts/run-reminders.ts
 */
import prisma from "../app/db.server";
import { runReminders, defaultSender } from "../app/models/reminders.server";

async function main() {
  const sessions = await prisma.session.findMany({ select: { shop: true } });
  const shops = [...new Set(sessions.map((s) => s.shop))];
  if (shops.length === 0) {
    console.log("No installed shops found.");
    return;
  }
  const sender = defaultSender();
  for (const shop of shops) {
    const r = await runReminders(shop, sender);
    console.log(
      `reminders ${shop}: sent=${r.sent} skipped=${r.skipped} errors=${r.errors} ` +
        `(30d=${r.byKind.expiry_30} 7d=${r.byKind.expiry_7} nr21=${r.byKind.never_redeemed_21})`,
    );
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
