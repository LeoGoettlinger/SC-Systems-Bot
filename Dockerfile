FROM node:20-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:20-alpine AS runtime

WORKDIR /app

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/config ./config
COPY --from=builder /app/modules ./modules
COPY --from=builder /app/locales ./locales
COPY --from=builder /app/src/dashboard/views ./src/dashboard/views
COPY --from=builder /app/src/dashboard/public ./src/dashboard/public

RUN mkdir -p /app/data /app/logs /app/servers && \
    chown -R nodejs:nodejs /app

USER nodejs

EXPOSE 3921

ENV NODE_ENV=production
ENV DASHBOARD_TRUST_PROXY=true
ENV DASHBOARD_SECURE_COOKIE=true

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD node -e "require('./dist/health')" || exit 1

CMD ["node", "dist/index.js"]