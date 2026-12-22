FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
# npm іноді завершується з кодом 0, не встановивши пакети («Exit handler never called») — перевіряємо.
RUN npm ci --omit=dev \
 && node -e "require.resolve('express'); require.resolve('mongoose')" \
 && npm cache clean --force

COPY src ./src
COPY public ./public
COPY library ./library

USER node
# 3000 — для учнів (через nginx сайту), 3001 — внутрішній API лише для бекенда сайту.
EXPOSE 3000 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "src/server.js"]
