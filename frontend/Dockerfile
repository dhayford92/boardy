# Boardy web (Next.js standalone). API_URL is read at runtime by server code only, so the
# same image works against any backend (compose: http://backend:8000).
FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM base AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S boardy && adduser -S boardy -G boardy
COPY --from=build --chown=boardy:boardy /app/.next/standalone ./
COPY --from=build --chown=boardy:boardy /app/.next/static ./.next/static
COPY --from=build --chown=boardy:boardy /app/public ./public
USER boardy
EXPOSE 3000
CMD ["node", "server.js"]
