FROM node:20-bookworm-slim

ENV NODE_ENV=production
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV CHROME_PATH=/usr/bin/chromium
ENV WHATSAPP_WEB_PROFILE_PATH=/data/profile

RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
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
COPY package.json ./
RUN npm install --omit=dev
COPY server.js recover-message.cjs delete-chat.cjs ./

EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","server.js"]

