FROM node:22-alpine

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json* ./

# Install all deps (incl. dev) to build, then prune to production.
RUN npm ci && npm cache clean --force

COPY . .

# Generate the Prisma client (SQLite provider at build time; start-prod.sh
# regenerates for Postgres at boot) so the server build can resolve it.
RUN npx prisma generate

RUN npm run build

# Drop dev dependencies for a smaller runtime image (tsx + prisma stay — they're
# runtime deps used by start-prod.sh and the reminders cron).
RUN npm prune --omit=dev

# `npm run docker-start` runs `prisma generate && prisma migrate deploy` then
# starts the Remix server (see package.json).
CMD ["npm", "run", "docker-start"]
