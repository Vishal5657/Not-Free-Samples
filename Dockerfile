FROM node:22-alpine

EXPOSE 3000

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json* ./

# Install all deps (incl. dev) to build, then prune to production.
RUN npm ci && npm cache clean --force

COPY . .

RUN npm run build

# Drop dev dependencies for a smaller runtime image.
RUN npm prune --omit=dev

# `npm run docker-start` runs `prisma generate && prisma migrate deploy` then
# starts the Remix server (see package.json).
CMD ["npm", "run", "docker-start"]
