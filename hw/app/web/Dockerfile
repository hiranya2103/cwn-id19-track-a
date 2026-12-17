# CoolerCheck web · Next.js standalone (multi-stage) · migration + seed ตอนเริ่ม
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

# deps ของ db/migrate.mjs (ไม่พึ่ง trace ของ standalone)
FROM node:22-bookworm-slim AS migrate-deps
WORKDIR /m
RUN npm init -y >/dev/null && npm install --no-audit --no-fund --omit=dev pg@^8.16.0 bcryptjs@^3.0.3

FROM node:22-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN mkdir -p public && npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ARG GIT_COMMIT=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    GIT_COMMIT=${GIT_COMMIT}
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/db ./db
COPY --from=migrate-deps --chown=node:node /m/node_modules ./db/node_modules
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh
RUN sed -i 's/\r$//' ./docker-entrypoint.sh && chmod +x ./docker-entrypoint.sh
USER node
EXPOSE 3000
CMD ["./docker-entrypoint.sh"]
