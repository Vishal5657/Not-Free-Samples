#!/bin/sh
# Reminders cron entry for prod (Render cron job / any scheduler).
# Same Postgres switch as the web boot, then runs the reminder job once.
# Requires DATABASE_URL (Postgres) and REMINDER_WEBHOOK_URL (+ optional token).
set -e

sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma
npx prisma generate
exec npx tsx scripts/run-reminders.ts
