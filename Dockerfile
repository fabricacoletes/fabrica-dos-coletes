# Fábrica dos Coletes - inclui Chromium para whatsapp-web.js
FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV CHROME_PATH=/usr/bin/chromium
ENV WWEBJS_AUTH_PATH=/data/uploads/.wwebjs_auth

RUN apt-get update && apt-get install -y --no-install-recommends \
    git \
    chromium \
    ca-certificates \
    fonts-liberation \
    libnss3 \
    libatk-bridge2.0-0 \
    libgtk-3-0 \
    libgbm1 \
    libasound2 \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .
# Verificar componentes compartilhados exigidos pelo Next.js no build Railway.
COPY components/ ./components/
COPY lib/ ./lib/
RUN test -f components/ui/AppShell.tsx && test -f components/ui/ActionsMenu.tsx && test -f lib/phone.ts
RUN npm run build

EXPOSE 3000
CMD ["sh","-c","node scripts/storage-volume-probe.mjs; exec npm start"]
