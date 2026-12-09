FROM node:25-bookworm

ENV NODE_ENV=production

WORKDIR /usr/src/app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

# Web trạng thái / health check (đổi bằng biến PORT).
EXPOSE 3000

STOPSIGNAL SIGTERM

# Báo trạng thái cho Docker/orchestrator: 503 khi bot mất kết nối Discord quá RECOVERY_GRACE_SECONDS.
HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 \
  CMD ["node", "scripts/healthcheck.js"]

# Chạy node trực tiếp (không qua `npm start`) để SIGTERM từ `docker stop` tới thẳng supervisor,
# bot kịp backup lần cuối và đóng database gọn. Supervisor trong src/index.js tự bật lại bot khi sập hoặc treo.
CMD ["node", "src/index.js"]
