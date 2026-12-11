#!/bin/sh
# Script cập nhật code 1 chạm cho VPS: kéo code mới từ GitHub, tự cài lại npm nếu package.json đổi,
# giữ nguyên file .env + data/ (kèm cloudflared) và tự khởi động lại bot (systemd hoặc pm2).
set -e

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP_DIR"

OLD_PKG_HASH=""
[ -f package.json ] && OLD_PKG_HASH="$(sha256sum package.json 2>/dev/null | awk '{print $1}')"

echo "📥 Đang kéo bản cập nhật mới nhất từ GitHub..."
git pull --ff-only

NEW_PKG_HASH=""
[ -f package.json ] && NEW_PKG_HASH="$(sha256sum package.json 2>/dev/null | awk '{print $1}')"

if [ "$OLD_PKG_HASH" != "$NEW_PKG_HASH" ] || [ ! -d node_modules ]; then
  echo "📦 package.json thay đổi — đang cài đặt lại dependencies..."
  npm install --omit=dev --no-audit --no-fund
fi

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files 2>/dev/null | grep -q '^discord-bot\.service'; then
  echo "🔄 Đang khởi động lại systemd service discord-bot..."
  sudo systemctl restart discord-bot || systemctl restart discord-bot
  echo "✅ Đã cập nhật và khởi động lại discord-bot (Cloudflare Tunnel sẽ tự chạy cùng bot)!"
elif command -v pm2 >/dev/null 2>&1 && pm2 describe discord-bot >/dev/null 2>&1; then
  echo "🔄 Đang khởi động lại pm2 app discord-bot..."
  pm2 restart discord-bot --update-env
  echo "✅ Đã cập nhật và khởi động lại qua PM2!"
else
  echo "✅ Đã cập nhật code xong! Chạy ./start.sh hoặc 'npm start' để khởi động bot."
fi
