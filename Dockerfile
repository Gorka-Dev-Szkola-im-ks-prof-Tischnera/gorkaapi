# syntax=docker/dockerfile:1

# ---- build ---------------------------------------------------------------
FROM node:20-alpine AS build
WORKDIR /app

# argon2 ships musl prebuilds, but keep the toolchain around so a fallback
# source build still succeeds instead of failing the image.
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts

RUN npx prisma generate
RUN npm run build

# Drop the dev dependencies, then regenerate: pruning can take the generated
# client in node_modules/.prisma with it. The prisma CLI itself is a runtime
# dependency because the container runs `prisma migrate deploy` on start.
RUN npm prune --omit=dev && npx prisma generate

# ---- runtime -------------------------------------------------------------
FROM node:20-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production
# npx and the prisma CLI want somewhere writable, and /app is owned by root.
ENV HOME=/home/node
ENV NPM_CONFIG_CACHE=/tmp/.npm

RUN apk add --no-cache tini

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/prisma ./prisma

# node:alpine already provides an unprivileged "node" user (uid 1000, gid 1000).
USER node

EXPOSE 3000

# Migrations run at start, not at build: the database is not reachable from the
# builder, and every replica has to converge on the same schema.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
