require('./monitor/safeStdio').installSafeStdio();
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
  const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
  const loadCommands = require('./handlers/loadCommands');
  const loadEvents = require('./handlers/loadEvents');

  if (!env.DISCORD_TOKEN) {
    console.error('❌ Thiếu biến môi trường DISCORD_TOKEN. Đặt token trong Secrets/Variables của hosting, Docker hoặc file .env khi chạy local.');
    process.exitCode = 78;
    return;
  }

  // Đảm bảo chỉ có 1 tiến trình bot hoạt động trên cùng thư mục dữ liệu (tránh bản cũ chạy song song trên Plesk).
  try { await require('./monitor/instanceLock').acquireInstanceLock(); } catch { /* bỏ qua */ }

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
    rest: { timeout: 15_000, retries: 3 }
  });

  // Bot tách nhiều module listener trên cùng event (đặc biệt interactionCreate) => nâng giới hạn để tránh MaxListenersExceededWarning.
  client.setMaxListeners(50);

  client.commands = new Collection();
  client.cooldowns = new Collection();

  // Báo "còn sống" cho supervisor ngay từ đầu (kể cả lúc đang nạp lệnh / khôi phục backup).
  try { require('./monitor/heartbeat').start(client); } catch (err) { console.error('⚠️ Không bật được heartbeat:', err.message); }

  loadCommands(client);
  loadEvents(client);

  process.on('unhandledRejection', err => {
    console.error('⚠️  Unhandled promise rejection:', err);
  });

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