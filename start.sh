#!/bin/sh
# Chạy bot. Supervisor trong src/index.js tự bật lại bot khi sập hoặc bị treo.
cd "$(dirname "$0")" || exit 1
echo "Starting discord bot..."
exec node src/index.js
