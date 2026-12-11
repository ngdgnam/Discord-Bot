'use strict';

/**
 * Chống lỗi "The application did not respond" (Discord chỉ chờ 3 giây cho lần trả lời đầu tiên).
 *
 * Nếu lệnh chưa reply/defer sau ~2 giây (DB chậm, gọi API lâu, vòng lặp sự kiện bị nghẽn trên hosting yếu...),
 * bot tự gọi deferReply() để giữ interaction. Sau đó các lệnh vẫn gọi interaction.reply()/deferReply() như cũ:
 *  - reply() được chuyển thành editReply() (nếu reply ẩn danh/ephemeral thì xoá tin "đang suy nghĩ" và gửi followUp ẩn).
 *  - deferReply() thành no-op vì đã defer.
 * Lệnh có thể tắt bằng `autoDefer: false` trong module (ví dụ lệnh cần showModal).
 */

const { MessageFlags } = require('discord.js');

const DEADLINE_MS = 1400;   // defer sớm trước mốc 3s của Discord, chừa ~1.6s cho mạng/DB khi mới restart
const MIN_DELAY_MS = 100;

const EPHEMERAL = MessageFlags.Ephemeral;
const COMPONENTS_V2 = MessageFlags.IsComponentsV2 || 32768;

function hasComponentsV2(options) {
  if (!options || typeof options !== 'object') return false;
  const flags = options.flags;
  if (typeof flags === 'number' || typeof flags === 'bigint') return (BigInt(flags) & BigInt(COMPONENTS_V2)) !== 0n;
  if (Array.isArray(flags)) return flags.includes(COMPONENTS_V2) || flags.includes('IsComponentsV2');
  return false;
}

function isEphemeral(options) {
  if (!options || typeof options !== 'object') return false;
  if (options.ephemeral) return true;
  const flags = options.flags;
  if (typeof flags === 'number' || typeof flags === 'bigint') return (BigInt(flags) & BigInt(EPHEMERAL)) !== 0n;
  if (Array.isArray(flags)) return flags.includes(EPHEMERAL) || flags.includes('Ephemeral');
  return false;
}

/** Bỏ các tuỳ chọn chỉ hợp lệ cho reply() để dùng với editReply()/followUp(). */
function stripReplyOnly(options) {
  if (!options || typeof options !== 'object') return options;
  const { ephemeral, fetchReply, withResponse, flags, ...rest } = options;
  if (hasComponentsV2(options)) return { ...rest, flags: COMPONENTS_V2 };
  return rest;
}

/** Tính thời gian còn lại trước khi phải defer, dựa vào thời điểm Discord tạo interaction (nếu đồng hồ máy hợp lý). */
function delayFor(interaction, now = Date.now()) {
  const age = now - (interaction.createdTimestamp || now);
  if (age < 0 || age > 2800) return DEADLINE_MS; // lệch đồng hồ hoặc đã quá hạn: dùng mốc mặc định
  return Math.max(MIN_DELAY_MS, DEADLINE_MS - age);
}

/**
 * Gắn cơ chế tự defer vào interaction. Trả về hàm `disarm()` để huỷ hẹn giờ khi lệnh chạy xong.
 */
function armAutoDefer(interaction, { log = () => {} } = {}) {
  if (!interaction || typeof interaction.deferReply !== 'function' || interaction.__autoDeferArmed) return () => {};
  interaction.__autoDeferArmed = true;

  const origReply = interaction.reply.bind(interaction);
  const origDefer = interaction.deferReply.bind(interaction);
  let autoDeferred = false;
  let pending = null; // promise của lần defer tự động đang chạy
  let timer = null;

  const fire = () => {
    timer = null;
    if (interaction.replied || interaction.deferred) return;
    pending = origDefer()
      .then(() => { autoDeferred = true; log(`Tự defer /${interaction.commandName} (trả lời chậm hơn 1.4 giây).`); })
      .catch(() => { /* interaction đã hết hạn hoặc đã được trả lời */ })
      .finally(() => { pending = null; });
  };

  timer = setTimeout(fire, delayFor(interaction));
  if (timer.unref) timer.unref();

  interaction.reply = async (options) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (pending) await pending;
    try {
      if (!autoDeferred) return await origReply(options);

      const opts = typeof options === 'string' ? { content: options } : options;
      if (isEphemeral(opts)) {
        // Tin "đang suy nghĩ" là công khai: xoá nó rồi gửi nội dung dạng ẩn để không lộ thông tin riêng.
        await interaction.deleteReply().catch(() => {});
        const clean = stripReplyOnly(opts);
        const nextFlags = hasComponentsV2(opts) ? (EPHEMERAL | COMPONENTS_V2) : EPHEMERAL;
        return await interaction.followUp({ ...clean, flags: nextFlags });
      }
      return await interaction.editReply(stripReplyOnly(opts));
    } catch (err) {
      const code = Number(err?.code ?? err?.rawError?.code);
      if (code === 10062 || code === 40060) return undefined;
      throw err;
    }
  };

  interaction.deferReply = async (options) => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (pending) await pending;
    if (autoDeferred || interaction.deferred || interaction.replied) return undefined;
    try {
      return await origDefer(options);
    } catch (err) {
      const code = Number(err?.code ?? err?.rawError?.code);
      if (code === 10062 || code === 40060) return undefined;
      throw err;
    }
  };

  return () => { if (timer) { clearTimeout(timer); timer = null; } };
}

/**
 * Gọi interaction.deferUpdate() an toàn cho button/select menu; trả về true nếu đã defer thành công,
 * trả về false nếu interaction đã hết hạn (10062) hoặc đã được xác nhận trước đó (40060).
 */
async function safeDeferUpdate(interaction) {
  if (!interaction || typeof interaction.deferUpdate !== 'function') return false;
  if (interaction.deferred || interaction.replied) return true;
  try {
    await interaction.deferUpdate();
    return true;
  } catch {
    return false;
  }
}

async function safeDeferReply(interaction, options = undefined) {
  if (!interaction || typeof interaction.deferReply !== 'function') return false;
  if (interaction.deferred || interaction.replied) return true;
  try {
    await interaction.deferReply(options);
    return true;
  } catch {
    return false;
  }
}

module.exports = { armAutoDefer, safeDeferUpdate, safeDeferReply, isEphemeral, delayFor, DEADLINE_MS };
