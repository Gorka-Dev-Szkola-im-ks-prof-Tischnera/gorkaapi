# Progress

One line per completed stage, with what its gate actually proved.

- **Stage 1 - scaffolding, Prisma schema, env handling, healthz.** Migrations
  applied cleanly to a real PostgreSQL 18 database and `curl localhost:3000/healthz`
  returned `200 {"status":"ok","database":"up","databaseLatencyMs":25}`, so the
  zod env loader, the Prisma client and the express assembly all work end to end.
  `npm run typecheck`, `npm run lint`, `npx vitest run` and `npx prisma validate`
  all passed. Docker is not installed on the development machine, so the
  `docker compose up` half of the gate was proved against a local Postgres on
  port 5433 instead; the Dockerfile and docker-compose.yml are committed and are
  exercised for real in stage 6.
