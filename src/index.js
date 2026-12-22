require('./monitor/safeStdio').installSafeStdio();
// Ưu tiên IPv4 trên VPS Linux (Node 25) để tránh treo kết nối Discord/GitHub/Cloudflare khi VPS lỗi định tuyến IPv6.
try { require('dns').setDefaultResultOrder('ipv4first'); } catch { /* bỏ qua */ }
const env = require('./config/env');

/**
 * Chạy dưới supervisor theo mặc định: nếu tiến trình bot sập (lỗi nghiêm trọng, hết RAM, bị kill...),
 * supervisor tự bật lại và báo lên webhook. Tắt bằng AUTO_SUPERVISE=false (khi đã có Docker restart / PM2).
 * Khi chạy trong Phusion Passenger (Plesk), Passenger tự quản lý tiến trình và socket HTTP nên không fork thêm supervisor.
 * Supervisor sẽ chạy lại chính file này với biến SUPERVISOR_RESTARTS, lúc đó mới vào phần bot thật.
 * Bỏ qua khi dùng `node --watch` (npm run dev) hoặc khi file này được require từ nơi khác.
 */
const supervised = process.env.SUPERVISOR_RESTARTS !== undefined;
const watching = process.execArgv.some((arg) => arg.startsWith('--watch'));
const inPassenger = Boolean(
  process.env.IN_PASSENGER
  || process.env.LSNODE_SOCKET
  || typeof global.PhusionPassenger !== 'undefined'
  || Object.keys(process.env).some((k) => k.startsWith('PASSENGER_'))
);

if (require.main === module && env.AUTO_SUPERVISE && !supervised && !watching && !inPassenger) {
  require('./supervisor');
} else {
  main().catch((err) => {
    if (err && err.code === 'MODULE_NOT_FOUND') {
      console.error(`❌ Thiếu hoặc hỏng thư viện trong node_modules (${err.message}). Hãy chạy "npm install --omit=dev" rồi khởi động lại bot.`);
    } else {
      console.error('❌ Lỗi nghiêm trọng khi khởi động bot:', err);
    }
    process.exitCode = 1;
  });
}

async function main() {
  const { Client, GatewayIntentBits, Partials, Collection, Options } = require('discord.js');
  const loadCommands = require('./handlers/loadCommands');
  const loadEvents = require('./handlers/loadEvents');

  if (!env.DISCORD_TOKEN) {
    console.error('❌ Thiếu biến môi trường DISCORD_TOKEN. Đặt token trong Secrets/Variables của hosting, Docker hoặc file .env khi chạy local.');
    process.exitCode = 78;
    return;
  }

  // Đảm bảo chỉ có 1 tiến trình chính kết nối Discord (trên Passenger, worker phụ chỉ phục vụ Web Dashboard ở chế độ Standby để không giết Leader và không đốt hạn mức 1.000 phiên/ngày).
  const instanceLock = require('./monitor/instanceLock');
  let lock = { isLeader: true, role: 'leader', leaderPid: process.pid };
  try {
    lock = await instanceLock.acquireInstanceLock(undefined, { standbyIfSameCode: inPassenger });
  } catch { /* bỏ qua */ }

  if (typeof process.setMaxListeners === 'function') {
    const curProcessMax = typeof process.getMaxListeners === 'function' ? process.getMaxListeners() : 10;
    if (curProcessMax !== 0 && curProcessMax < 30) process.setMaxListeners(30);
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.GuildVoiceStates
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.GuildMember],
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 50,
      ReactionManager: 25,
      GuildEmojiManager: 50,
      PresenceManager: 0,
      GuildBanManager: 0,
      GuildStickerManager: 0,
      StageInstanceManager: 0,
      GuildScheduledEventManager: 0,
      AutoModerationRuleManager: 0
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: { interval: 300, lifetime: 900 },
      threads: { interval: 1800, lifetime: 3600 }
    },
    rest: { timeout: 15_000, retries: 3 }
  });

  // Bot tách nhiều module listener trên cùng event (đặc biệt interactionCreate) => nâng giới hạn để tránh MaxListenersExceededWarning.
  client.setMaxListeners(50);

  client.commands = new Collection();
  client.cooldowns = new Collection();

  loadCommands(client);

  // Nếu Passenger mở thêm worker phụ trong khi Leader cùng bản code vẫn đang sống -> chỉ chạy HTTP Standby, KHÔNG gọi client.login()!
  if (!lock.isLeader) {
    console.log(`ℹ️ [instanceLock] Tiến trình chính (PID ${lock.leaderPid}) đang chạy cùng phiên bản — worker phụ (PID ${process.pid}) chạy Standby phục vụ Web Dashboard, không đăng nhập trùng Discord.`);
    const statusServer = require('./monitor/statusServer');
    statusServer.start(client, { standby: true, leaderPid: lock.leaderPid });

    let promoting = false;
    const watchTimer = setInterval(() => {
      if (promoting || instanceLock.isPidAlive(lock.leaderPid)) return;
      const promo = instanceLock.tryPromoteToLeader();
      if (!promo.promoted) {
        lock.leaderPid = promo.leaderPid;
        return;
      }
      promoting = true;
      clearInterval(watchTimer);
      console.log(`🔄 [instanceLock] Tiến trình chính cũ đã tắt — worker PID ${process.pid} thăng cấp làm Leader và kết nối Discord.`);
      statusServer.setMode({ standby: false, leaderPid: process.pid });
      try { require('./monitor/heartbeat').start(client); } catch { /* bỏ qua */ }
      loadEvents(client);
      require('./monitor').start(client, env.DISCORD_TOKEN).catch((err) => {
        console.error('❌ Lỗi khi thăng cấp Leader:', err);
      });
    }, 12_000);
    watchTimer.unref();
    return;
  }

  // Báo "còn sống" cho supervisor ngay từ đầu (kể cả lúc đang nạp lệnh / khôi phục backup).
  try { require('./monitor/heartbeat').start(client); } catch (err) { console.error('⚠️ Không bật được heartbeat:', err.message); }

  loadEvents(client);

  process.on('unhandledRejection', err => {
    console.error('⚠️  Unhandled promise rejection:', err);
  });

  if (process.stdin && typeof process.stdin.on === 'function') {
    process.stdin.setEncoding('utf8');
    let stdinBuf = '';
    process.stdin.on('data', (chunk) => {
      stdinBuf += chunk;
      const lines = stdinBuf.split(/\r?\n/);
      stdinBuf = lines.pop() || '';
      for (const raw of lines) {
        const cmd = raw.trim().toLowerCase();
        if (cmd === 'music-check' || cmd === 'music doctor') {
          require('./services/music').runMusicSelfCheck()
            .then((report) => console.log(report))
            .catch((e) => console.error('❌ [music-check]', e?.message || e));
        }
      }
    });
    if (typeof process.stdin.unref === 'function') process.stdin.unref();
  }

  try {
    await require('./monitor').start(client, env.DISCORD_TOKEN);
  } catch (err) {
    console.error('⚠️ Không bật được phần giám sát, bot tiếp tục ở chế độ thường:', err);
    if (!client.isReady() && !client.ws.shards.size) {
      try {
        await client.login(env.DISCORD_TOKEN);
      } catch (loginError) {
        console.error('❌ Không đăng nhập được Discord:', loginError);
        process.exitCode = 78;
      }
    }
  }
}