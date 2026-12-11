FROM node:25-bookworm-slim

ENV NODE_ENV=production
ENV NODE_OPTIONS="--dns-result-order=ipv4first"

# Cài chứng chỉ SSL + curl + công cụ biên dịch native (cho better-sqlite3 nếu cần) và tải sẵn cloudflared
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl python3 make g++ \
  && ARCH="$(dpkg --print-architecture)" \
  && CF_ARCH="$( [ "$ARCH" = "arm64" ] && echo "arm64" || echo "amd64" )" \
  && curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" -o /usr/local/bin/cloudflared \
  && chmod +x /usr/local/bin/cloudflared \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

EXPOSE 3000

STOPSIGNAL SIGTERM

HEALTHCHECK --interval=30s --timeout=10s --start-period=90s --retries=3 \
  CMD ["node", "scripts/healthcheck.js"]

CMD ["node", "src/index.js"]
