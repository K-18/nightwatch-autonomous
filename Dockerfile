FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev --ignore-scripts

COPY src ./src
COPY docs ./docs
COPY scripts ./scripts
COPY runs ./runs

RUN mkdir -p /app/.nightwatch-state && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PORT=3333
ENV NIGHTWATCH_MAX_USD=5.00

EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3333) + '/api/ui/deep-state').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/dashboard.js"]