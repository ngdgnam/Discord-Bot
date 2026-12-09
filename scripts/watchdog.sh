#!/bin/sh
# ---------------------------------------------------------------------------
# Watchdog cho hosting Plesk (Phusion Passenger). Chạy bằng Scheduled Tasks mỗi 5 phút:
#   /bin/sh /đường/dẫn/tới/bot/scripts/watchdog.sh
#
# Mỗi lần chạy:
#   1) TỰ DEPLOY : nếu thư mục bot là bản clone git và GitHub có commit mới -> kéo code về,
#                  cài lại thư viện nếu package.json đổi, khởi động lại app.
#                  Deploy xong mà /health lỗi -> tự QUAY LẠI bản cũ.
#   2) TỰ KIỂM TRA: gọi HEALTH_URL (/health). Gọi URL này cũng là việc bật app lên nếu hosting đã tắt tiến trình.
#   3) TỰ BẬT LẠI : /health lỗi (503, hết giờ, không phản hồi) -> khởi động lại app và kiểm tra lại.
#   4) BÁO WEBHOOK khi đổi trạng thái (sập / đã bật lại / deploy / quay lại bản cũ), không báo lặp.
#
# Cấu hình (tuỳ chọn) trong scripts/watchdog.conf, xem scripts/watchdog.conf.example.
# ---------------------------------------------------------------------------

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CONF="$APP_DIR/scripts/watchdog.conf"
[ -f "$CONF" ] && . "$CONF"

: "${AUTO_DEPLOY:=1}"          # 1 = tự kéo code mới từ git
: "${BRANCH:=}"                # để trống = nhánh hiện tại của bản clone
: "${HEALTH_URL:=}"            # để trống = lấy KEEPALIVE_URL trong .env + /health
: "${ALERT_WEBHOOK:=}"         # để trống = lấy ERROR_WEBHOOK_URL trong .env
: "${WAIT_AFTER_RESTART:=20}"  # giây chờ sau khi khởi động lại app
: "${RETRY_SLEEP:=10}"         # giây giữa các lần thử /health
: "${HEALTH_TRIES:=2}"         # số lần thử trước khi coi là sập
: "${RECOVER_TRIES:=6}"        # số lần thử sau khi khởi động lại
: "${LOG_FILE:=$APP_DIR/watchdog.log}"
STATE_FILE="$APP_DIR/.watchdog.state"
LOCK_DIR="$APP_DIR/.watchdog.lock"
BAD_FILE="$APP_DIR/.watchdog.badcommit"

log() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*" >> "$LOG_FILE"
  if [ -f "$LOG_FILE" ] && [ "$(wc -l < "$LOG_FILE")" -gt 1000 ]; then
    tail -n 500 "$LOG_FILE" > "$LOG_FILE.tmp" && mv "$LOG_FILE.tmp" "$LOG_FILE"
  fi
}

# Chống chạy chồng nhau (stale sau 15 phút thì bỏ khoá).
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  if [ -n "$(find "$LOCK_DIR" -maxdepth 0 -mmin +15 2>/dev/null)" ]; then
    rmdir "$LOCK_DIR" 2>/dev/null; mkdir "$LOCK_DIR" 2>/dev/null || exit 0
  else
    exit 0
  fi
fi
trap 'rmdir "$LOCK_DIR" 2>/dev/null' EXIT INT TERM

# Cron thường không có node/npm trong PATH: thêm bản Node mới nhất của Plesk.
PLESK_NODE="$(ls -d /opt/plesk/node/*/bin 2>/dev/null | sort -V | tail -n 1)"
[ -n "$PLESK_NODE" ] && PATH="$PLESK_NODE:$PATH"
export PATH

env_value() { # đọc 1 biến từ file .env của bot
  [ -f "$APP_DIR/.env" ] || return 0
  grep -E "^$1=" "$APP_DIR/.env" | tail -n 1 | cut -d= -f2- | tr -d '"'"'"'\r '
}

# Giá trị chưa điền (còn là chữ mẫu như "dán_URL_...", không phải URL) thì coi như trống để tự lấy từ .env.
# Trước đây chữ mẫu trong watchdog.conf được dùng làm URL webhook thật nên watchdog KHÔNG BAO GIỜ gửi được cảnh báo.
case "$ALERT_WEBHOOK" in https://*) ;; *) ALERT_WEBHOOK="" ;; esac
case "$HEALTH_URL" in http://*|https://*) ;; *) HEALTH_URL="" ;; esac

[ -z "$HEALTH_URL" ] && { u="$(env_value KEEPALIVE_URL)"; [ -n "$u" ] && HEALTH_URL="${u%/}/health"; }
[ -z "$ALERT_WEBHOOK" ] && ALERT_WEBHOOK="$(env_value ERROR_WEBHOOK_URL)"

if [ -z "$HEALTH_URL" ]; then
  log "THIẾU HEALTH_URL: đặt trong scripts/watchdog.conf (vd HEALTH_URL=https://gzw.hqmt.io.vn/health) hoặc KEEPALIVE_URL trong .env"
  exit 1
fi

http_code() {
  if command -v curl >/dev/null 2>&1; then
    curl -s -o /dev/null -m 25 -w '%{http_code}' -A 'gzw-watchdog' "$HEALTH_URL" 2>/dev/null
  elif command -v node >/dev/null 2>&1; then
    node -e "fetch(process.argv[1],{signal:AbortSignal.timeout(25000)}).then(r=>process.stdout.write(String(r.status))).catch(()=>process.stdout.write('000'))" "$HEALTH_URL"
  else
    wget -q -O /dev/null -T 25 --user-agent=gzw-watchdog "$HEALTH_URL" 2>/dev/null && echo 200 || echo 000
  fi
}

healthy() { [ "$(http_code)" = "200" ]; }

wait_healthy() { # $1 = số lần thử
  n=0
  while [ "$n" -lt "$1" ]; do
    healthy && return 0
    n=$((n + 1))
    [ "$n" -lt "$1" ] && sleep "$RETRY_SLEEP"
  done
  return 1
}

restart_app() {
  mkdir -p "$APP_DIR/tmp"
  touch "$APP_DIR/tmp/restart.txt"   # Passenger: chạm file này = khởi động lại app ở request kế tiếp
  log "Đã yêu cầu khởi động lại app (tmp/restart.txt)"
  http_code >/dev/null 2>&1 || true  # đánh thức Passenger ngay lập tức để app bắt đầu khởi động trong lúc chờ
  sleep "$WAIT_AFTER_RESTART"
}

alert() { # $1 = tiêu đề, $2 = nội dung, $3 = màu (số)
  [ -n "$ALERT_WEBHOOK" ] || return 0
  command -v curl >/dev/null 2>&1 || return 0
  body="{\"username\":\"Watchdog\",\"embeds\":[{\"title\":\"$1\",\"description\":\"$2\",\"color\":${3:-15548997},\"footer\":{\"text\":\"watchdog.sh · $(date '+%H:%M:%S %d/%m/%Y')\"}}]}"
  curl -s -o /dev/null -m 15 -H 'Content-Type: application/json' -d "$body" "$ALERT_WEBHOOK" 2>/dev/null
}

set_state() { # chỉ báo khi đổi trạng thái
  old="$(cat "$STATE_FILE" 2>/dev/null)"
  printf '%s' "$1" > "$STATE_FILE"
  [ "$old" = "$1" ] && return 1
  return 0
}

npm_install() {
  ( cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund >> "$LOG_FILE" 2>&1 && npm prune --omit=dev >> "$LOG_FILE" 2>&1 )
}

deps_broken() {
  [ ! -d "$APP_DIR/node_modules" ] && return 0
  [ ! -f "$APP_DIR/node_modules/discord.js/src/structures/TextChannel.js" ] && return 0
  if command -v node >/dev/null 2>&1; then
    ( cd "$APP_DIR" && node -e "require('discord.js'); require('better-sqlite3');" >/dev/null 2>&1 ) || return 0
  fi
  return 1
}

repair_deps_if_needed() {
  deps_broken || return 0
  log "Phát hiện node_modules bị thiếu/hỏng (ví dụ thiếu file trong discord.js): đang cài lại sạch..."
  rm -rf "$APP_DIR/node_modules/discord.js" 2>/dev/null || true
  if npm_install && ! deps_broken; then
    log "Đã sửa node_modules thành công"
    return 0
  fi
  log "npm install lần 1 chưa sửa được node_modules: thử cài lại toàn bộ"
  rm -rf "$APP_DIR/node_modules" 2>/dev/null || true
  npm_install
}

# ---------------------------------------------------------------------------
# 1) Tự deploy
# ---------------------------------------------------------------------------
deploy() {
  [ "$AUTO_DEPLOY" = "1" ] || return 0
  command -v git >/dev/null 2>&1 || return 0
  [ -d "$APP_DIR/.git" ] || return 0
  cd "$APP_DIR" || return 0

  br="${BRANCH:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null)}"
  [ -n "$br" ] && [ "$br" != "HEAD" ] || return 0
  git fetch --quiet origin "$br" 2>>"$LOG_FILE" || { log "git fetch lỗi (mạng hoặc quyền), bỏ qua deploy"; return 0; }

  old="$(git rev-parse HEAD)"
  new="$(git rev-parse "origin/$br" 2>/dev/null)"
  [ -n "$new" ] && [ "$old" != "$new" ] || return 0
  # Commit này từng làm app lỗi và đã bị quay lại: không thử lại cho tới khi GitHub có commit khác.
  [ "$new" = "$(cat "$BAD_FILE" 2>/dev/null)" ] && return 0

  was_ok=0
  healthy && was_ok=1   # app đang khoẻ trước khi deploy? (quyết định có được quay lại bản cũ hay không)

  log "Có code mới trên $br: $(echo "$old" | cut -c1-7) -> $(echo "$new" | cut -c1-7)"
  pkg_changed=0
  git diff --name-only "$old" "$new" 2>/dev/null | grep -Eq '^package(-lock)?\.json$' && pkg_changed=1

  git reset --hard "origin/$br" >> "$LOG_FILE" 2>&1 || { log "git reset lỗi"; return 0; }

  if [ "$pkg_changed" = "1" ] || deps_broken; then
    log "package.json đổi hoặc node_modules thiếu/hỏng: cài thư viện"
    if ! repair_deps_if_needed; then
      log "npm install LỖI: quay lại bản cũ"
      git reset --hard "$old" >> "$LOG_FILE" 2>&1
      printf '%s' "$new" > "$BAD_FILE"
      alert "⚠️ Deploy thất bại (npm install lỗi)" "Đã giữ nguyên bản cũ $(echo "$old" | cut -c1-7). Xem watchdog.log trên hosting." 16705372
      return 0
    fi
  fi

  restart_app
  if wait_healthy "$RECOVER_TRIES"; then
    log "Deploy xong, app khoẻ"
    alert "🚀 Đã tự deploy" "Cập nhật $(echo "$old" | cut -c1-7) → $(echo "$new" | cut -c1-7) trên nhánh $br." 5763719
    return 0
  fi

  if [ "$was_ok" != "1" ]; then
    # App đã lỗi từ trước khi deploy nên không thể đổ lỗi cho bản mới: giữ bản mới (có thể chính nó là bản sửa).
    log "Deploy xong nhưng /health vẫn lỗi (app đã lỗi từ trước), giữ bản mới"
    alert "🚀 Đã tự deploy (app vẫn đang lỗi)" "Cập nhật $(echo "$old" | cut -c1-7) → $(echo "$new" | cut -c1-7). App đã lỗi từ trước nên không quay lại bản cũ; watchdog tiếp tục thử bật lại." 16705372
    return 0
  fi
  log "Sau deploy /health LỖI: quay lại bản $(echo "$old" | cut -c1-7)"
  git reset --hard "$old" >> "$LOG_FILE" 2>&1
  printf '%s' "$new" > "$BAD_FILE"
  [ "$pkg_changed" = "1" ] && npm_install
  restart_app
  if wait_healthy "$RECOVER_TRIES"; then
    alert "↩️ Deploy lỗi, đã quay lại bản cũ" "Bản mới $(echo "$new" | cut -c1-7) làm /health lỗi nên đã quay về $(echo "$old" | cut -c1-7). Sửa code rồi push lại." 16705372
  fi
}

deploy

if deps_broken; then
  log "node_modules đang hỏng ngoài lượt deploy: tự sửa và khởi động lại app"
  if repair_deps_if_needed; then
    restart_app
  fi
fi

# ---------------------------------------------------------------------------
# 2) + 3) Kiểm tra sức khoẻ và tự bật lại
# ---------------------------------------------------------------------------
if wait_healthy "$HEALTH_TRIES"; then
  if set_state up; then
    log "Bot đã online"
    [ -n "$(cat "$STATE_FILE.prev" 2>/dev/null)" ] && alert "✅ Bot đã online trở lại" "Watchdog kiểm tra /health thành công." 5763719
  fi
  rm -f "$STATE_FILE.prev"
  exit 0
fi

log "/health LỖI (mã $(http_code)): khởi động lại app"
restart_app
if wait_healthy "$RECOVER_TRIES"; then
  log "Đã bật lại thành công"
  set_state up >/dev/null
  alert "🔧 Bot đã được tự bật lại" "/health từng lỗi, watchdog đã khởi động lại app và nó đã khoẻ." 16705372
  exit 0
fi

log "Khởi động lại nhưng /health VẪN lỗi"
if set_state down; then
  printf 'down' > "$STATE_FILE.prev"
  alert "🛑 Bot vẫn sập sau khi tự khởi động lại" "Watchdog sẽ thử lại sau 5 phút. Kiểm tra Logs của app trên Plesk và các biến Environment." 15548997
fi
exit 1