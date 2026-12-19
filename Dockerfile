# Storyloom always-on deployment image.
# The same image runs the web server (`npm run start`) and the background
# worker (`npm run worker`), so jobs keep running across web redeploys.

FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
# The full app is kept because the worker runs TypeScript sources through tsx.
COPY --from=builder /app ./
# Runtime data (SQLite) lives here; mount a volume so it survives restarts.
RUN mkdir -p /app/data
EXPOSE 3002
CMD ["npm", "run", "start"]
