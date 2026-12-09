# syntax=docker/dockerfile:1

FROM oven/bun:1.4 AS base
WORKDIR /app

FROM base AS deps
COPY package.json bun.lock ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN bun install --frozen-lockfile

FROM deps AS build
COPY . .
ENV NODE_ENV=production
RUN bun run --filter client build
RUN bun run --filter server db:generate

FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY --from=deps /app/client/node_modules ./client/node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/client/package.json ./client/package.json
COPY --from=build /app/server/src ./server/src
COPY --from=build /app/server/prisma ./server/prisma
COPY --from=build /app/server/prisma.config.ts ./server/prisma.config.ts
COPY --from=build /app/server/src/generated ./server/src/generated
COPY --from=build /app/server/scripts ./server/scripts
COPY --from=build /app/client/dist ./client/dist

RUN useradd --create-home --shell /bin/bash resolvehq \
  && chown -R resolvehq:resolvehq /app
USER resolvehq

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bun --eval "const r = await fetch('http://127.0.0.1:' + (process.env.PORT ?? '3000') + '/api/health'); process.exit(r.ok ? 0 : 1)"

CMD ["bun", "run", "server/src/index.ts"]
