#!/bin/sh
# Production container boot (Render / any Docker host).
# The committed prisma/schema.prisma uses SQLite for local dev; its migrations are
# SQLite-flavored and won't apply to Postgres. For prod we flip the datasource to
# postgresql on the (ephemeral) container filesystem and use `prisma db push`,
# which creates the schema directly from the model — no dialect-specific migration
# SQL. DATABASE_URL must point to your Postgres instance.
set -e

echo "[start-prod] switching Prisma datasource to postgresql"
sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma

echo "[start-prod] generating client + pushing schema"
npx prisma generate
npx prisma db push --skip-generate

echo "[start-prod] starting server"
exec npx remix-serve ./build/server/index.js
