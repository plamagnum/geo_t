FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
# Карти вікторини «Вгадай на карті» (GeoJSON).
COPY data ./data
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
ENV PORT=3000 UPLOAD_DIR=/data/uploads
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "src/index.js"]
