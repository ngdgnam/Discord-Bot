#!/bin/sh
# Khởi chạy bot GZW tối ưu cho VPS Linux (Node.js 25 + tự bật Cloudflare Tunnel nếu có CLOUDFLARE_TUNNEL_TOKEN trong .env)
set -e
cd "$(dirname "$0")" || exit 1

export NODE_ENV="${NODE_ENV:-production}"
export NODE_OPTIONS="${NODE_OPTIONS:---dns-result-order=ipv4first}"

echo "🚀 Đang khởi động GZW Discord Bot (Node $(node -v))..."
exec node src/index.js
