#!/usr/bin/env bash
# Script chuẩn bị VPS Linux (Ubuntu/Debian) cho GZW Discord Bot (Node 25 + Cloudflare Tunnel)
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

echo "=== [1/4] Kiểm tra Node.js ==="
if ! command -v node >/dev/null 2>&1; then
  echo "❌ Chưa cài Node.js. Hãy cài Node.js 25 rồi chạy lại script này."
  exit 1
fi
node -v

echo "=== [2/4] Cài đặt dependencies gọn cho Production ==="
npm install --omit=dev --no-audit --no-fund

echo "=== [3/4] Cài đặt cloudflared cho Cloudflare Tunnel ==="
ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) CF_ARCH="amd64" ;;
  aarch64|arm64) CF_ARCH="arm64" ;;
  *) echo "⚠️ Kiến trúc CPU $ARCH chưa được hỗ trợ tự động."; CF_ARCH="amd64" ;;
esac

if ! command -v cloudflared >/dev/null 2>&1; then
  if [ -f "./cloudflared-linux-${CF_ARCH}" ]; then
    chmod +x "./cloudflared-linux-${CF_ARCH}"
    sudo mv "./cloudflared-linux-${CF_ARCH}" /usr/local/bin/cloudflared 2>/dev/null || cp "./cloudflared-linux-${CF_ARCH}" ./data/cloudflared
  else
    TMP_CF="/tmp/cloudflared-linux-${CF_ARCH}"
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}" -o "$TMP_CF"
    chmod +x "$TMP_CF"
    sudo mv "$TMP_CF" /usr/local/bin/cloudflared 2>/dev/null || mv "$TMP_CF" ./data/cloudflared
  fi
fi
cloudflared --version || ./data/cloudflared --version || true

echo "=== [4/4] Hoàn tất! ==="
echo "👉 Bước tiếp theo:"
echo "   1. Đảm bảo file .env có DISCORD_TOKEN và CLOUDFLARE_TUNNEL_TOKEN (chỉ dán chuỗi eyJ...)"
echo "   2. Khởi chạy: npm start  (hoặc cài systemd từ deploy/discord-bot.service)"
