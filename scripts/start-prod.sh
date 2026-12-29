#!/bin/sh
# Production container boot (Render / any Docker host).
# The committed prisma/schema.prisma uses SQLite for local dev; its migrations are
# SQLite-flavored and won't apply to Postgres. For prod the Dockerfile
# flips the datasource to postgresql and generates the client at build time; here
# we only run `prisma db push`,
# which creates the schema directly from the model — no dialect-specific migration
# SQL. DATABASE_URL must point to your Postgres instance.
set -e

echo "[start-prod] pushing schema"
./node_modules/.bin/prisma db push --skip-generate

echo "[start-prod] starting server"
exec ./node_modules/.bin/remix-serve ./build/server/index.js
