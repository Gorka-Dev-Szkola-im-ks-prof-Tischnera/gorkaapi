# syntax=docker/dockerfile:1

# ---- build ---------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

# argon2 ships prebuilds for musl, but keep the toolchain available so a
# fallback source build still succeeds.
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
RUN npm run build

# Drop dev dependencies from the tree we are about to copy.
RUN npm prune --omit=dev

# ---- runtime -------------------------------------------------------------
FROM node:20-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache tini

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/prisma ./prisma

# node:alpine already provides an unprivileged "node" user (uid 1000).
USER node

EXPOSE 3000

# Migrations run at start, not at build: the database is not reachable from
# the builder and every replica must converge on the same schema.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
