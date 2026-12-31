# The portal with WhatsApp for a server that is always on (Railway). Settings are in railway.json.
FROM node:22-slim
# Prisma needs it to update the tables.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
ENV NODE_ENV=production
USER node
CMD ["node", "dist-server/main.js"]
