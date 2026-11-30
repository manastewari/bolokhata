FROM node:22-bookworm-slim AS web
WORKDIR /build/mobile
COPY mobile/package*.json ./
RUN npm ci --no-audit --no-fund
COPY mobile/ ./
ENV CI=1 EXPO_PUBLIC_API_URL=same-origin EXPO_PUBLIC_REVIEW_DEMO=1
RUN npx expo export --platform web --output-dir /web

FROM node:22-bookworm-slim AS server
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
COPY backend/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY backend/src ./src
COPY --from=web /web ./public
ENV NODE_ENV=production PORT=3000 WEB_ROOT=/app/public DB_PATH=/app/data/bolokhata.db
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "src/start-demo.js"]
