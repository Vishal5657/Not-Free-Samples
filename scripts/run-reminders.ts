/**
 * Dev entrypoint for the reminders job (M9).
 * Run with: npm run reminders
 * In prod, schedule this (cron/worker) and set REMINDER_CHANNEL appropriately.
 */
import { runReminders } from "../app/models/reminders.server";

runReminders()
  .then((r) => {
    console.log(`Reminders dispatched: ${r.sent}`);
    process.exit(0);
  })
  .catch((err) => {
    console.error("Reminder job failed:", err);
    process.exit(1);
  });
