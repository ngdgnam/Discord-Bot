'use strict';

const { SlashCommandBuilder } = require('discord.js');
const db = require('../../database/db');
const uptime = require('../../monitor/uptime');
const { state } = require('../../monitor/healthState');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const stamp = (ms, style = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

function networkText() {
  try {
    const latest = require('../../monitor/metrics').snapshotLatest();
    const line = (p, label) => (!p ? null : p.ok ? `🟢 ${label}: ${p.ms}ms` : `🔴 ${label}: ${p.error || `HTTP ${p.status}`}`);
    return [line(latest.discord, 'Discord API'), line(latest.internet, 'Internet')].filter(Boolean).join('\n') || null;
  } catch {
    return null;
  }
}

module.exports = {
  cooldown: 2,
  group: 'Tiện ích',
  data: new SlashCommandBuilder()
    .setName('ping')
    .setDescription('Kiểm tra tốc độ phản hồi (Ping), Database & thời gian hoạt động (Uptime) của GZW Bot')
    .addBooleanOption((o) => o.setName('chi-tiet').setDescription('Hiển thị đầy đủ thống kê Uptime, số lần khởi động & trạng thái mạng?')),

  async execute(interaction, client) {
    const showUptime = interaction.options.getBoolean('chi-tiet') ?? false;
    const t0 = performance.now();
    let dbMs = 0;
    try {
      db.prepare('SELECT 1').get();
      dbMs = Math.max(0.1, performance.now() - t0);
    } catch {
      dbMs = -1;
    }

    const apiMs = Math.max(1, Date.now() - (interaction.createdTimestamp || Date.now()));
    const rawWs = Math.round(interaction.client.ws.ping);
    const wsText = rawWs >= 0 ? `\`${rawWs} ms\`` : '`Đang đồng bộ`';
    const isHealthy = apiMs < 400 && (rawWs < 0 || rawWs < 300);

    let u = null;
    try { u = uptime.info(client); } catch { /* bỏ qua */ }

    const fields = [
      { name: '⚡ Phản hồi lệnh', value: `\`${apiMs} ms\``, inline: true },
      { name: '🌐 Gateway Ping', value: wsText, inline: true },
      { name: '💾 Database', value: dbMs >= 0 ? `\`${dbMs.toFixed(1)} ms\`` : '`Lỗi`', inline: true }
    ];

    if (u) {
      fields.push({ name: '⏱️ Online tổng cộng', value: `\`${uptime.hours(u.totalOnlineMs)} giờ\` (${uptime.formatMs(u.totalOnlineMs)})`, inline: !showUptime });
      if (showUptime) {
        fields.push(
          { name: '🟢 Phiên hiện tại', value: uptime.formatMs(u.processMs, { seconds: true }), inline: true },
          { name: '🔗 Liên tục', value: u.connectedMs ? uptime.formatMs(u.connectedMs, { seconds: true }) : 'Đang kết nối lại', inline: true },
          { name: '🔁 Khởi động', value: `\`${u.bootCount}\` lần (${stamp(u.lastBootAt)})`, inline: true },
          { name: '🛡️ Tự khắc phục', value: `\`${u.recoveries}\` lần`, inline: true }
        );
        if (u.lastDisconnectAt) {
          fields.push({ name: '⚠️ Mất kết nối gần nhất', value: `${stamp(u.lastDisconnectAt)}${state.lastDisconnectReason ? ` — ${state.lastDisconnectReason.slice(0, 140)}` : ''}`, inline: false });
        }
      }
    }

    const net = showUptime ? networkText() : null;
    if (net) fields.push({ name: '📡 Trạng thái mạng', value: net, inline: false });

    const embed = gzwEmbed(interaction.client, {
      color: isHealthy ? GZW_COLORS.success : apiMs < 900 ? GZW_COLORS.warning : GZW_COLORS.danger,
      section: 'GZW System • Latency & Uptime',
      title: '🏓 Pong! Tốc Độ & Hoạt Động Hệ Thống',
      fields
    });

    return interaction.reply({ embeds: [embed] });
  }
};
