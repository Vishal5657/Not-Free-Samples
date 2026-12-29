FROM node:22-alpine

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json* ./

# Install all deps (incl. dev) to build, then prune to production.
RUN npm ci && npm cache clean --force

COPY . .

# The committed schema uses SQLite for local dev; the image always runs Postgres.
# Generating here (not at boot) keeps cold starts on the free plan shorter.
RUN sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma
RUN npx prisma generate

RUN npm run build

# Drop dev dependencies for a smaller runtime image (tsx + prisma stay — they're
# runtime deps used by start-prod.sh and the reminders cron).
RUN npm prune --omit=dev && npx prisma generate

# `npm run docker-start` syncs the Postgres schema, then starts the Remix server
# (see scripts/start-prod.sh).
CMD ["npm", "run", "docker-start"]
