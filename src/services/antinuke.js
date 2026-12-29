'use strict';

const {
  AuditLogEvent,
  PermissionFlagsBits,
  SnowflakeUtil,
  EmbedBuilder
} = require('discord.js');
const db = require('../database/db');
const { isHomeGuild } = require('./publicGuild');

const ANTINUKE_OWNER_ID = '1015763488938938388';
const DEFAULT_ANTINUKE_LOG_CHANNEL_ID = '1562827078099796028';
const DEFAULT_ANTINUKE_EXTRA_LOG_CHANNELS = ['1578412172692693002', '1562827148149133313'];
const EXEMPT_ROLE_IDS = [
  '1539504215368663050',
  '1539504616184487976',
  '1539504835186004018',
  '1568627763064082514'
];
const EXEMPT_ROLE_SET = new Set(EXEMPT_ROLE_IDS);
const REASON = 'GZW Anti-Nuke Security (Newtype Engine)';
const REPEAT_SUPPRESS_MS = 60_000;
const MEMBER_TARGETS = new Set([AuditLogEvent.MemberRoleUpdate, AuditLogEvent.BotAdd]);

const DANGEROUS_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers
];

function isDangerous(permissions) {
  if (permissions === null || permissions === undefined) return false;
  const bits = BigInt(permissions);
  return DANGEROUS_PERMISSIONS.some((flag) => (bits & flag) === flag);
}

function getAntiNukeSettings(guildId) {
  const home = isHomeGuild(guildId);
  const row = db.prepare('SELECT * FROM antinuke_settings WHERE guildId = ?').get(guildId);
  if (row) {
    return {
      ...row,
      logChannelId: row.logChannelId || (home ? DEFAULT_ANTINUKE_LOG_CHANNEL_ID : null)
    };
  }
  return {
    guildId,
    enabled: home ? 1 : 0,
    mode: 'enforce',
    logChannelId: home ? DEFAULT_ANTINUKE_LOG_CHANNEL_ID : null,
    newAccountDays: 7,
    newMemberHours: 24,
    channelDeleteLimit: 5,
    channelCreateLimit: 5,
    roleDeleteLimit: 3,
    roleCreateLimit: 3,
    banLimit: 5,
    kickLimit: 5,
    webhookCreateLimit: 3,
    windowSeconds: 60,
    dmOwner: 1,
    updatedAt: 0
  };
}

function saveAntiNukeSettings(guildId, patch) {
  const cur = getAntiNukeSettings(guildId);
  const next = { ...cur, ...patch, guildId, updatedAt: Date.now() };
  db.prepare(`
    INSERT INTO antinuke_settings (
      guildId, enabled, mode, logChannelId, newAccountDays, newMemberHours,
      channelDeleteLimit, channelCreateLimit, roleDeleteLimit, roleCreateLimit,
      banLimit, kickLimit, webhookCreateLimit, windowSeconds, dmOwner, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET
      enabled = excluded.enabled,
      mode = excluded.mode,
      logChannelId = excluded.logChannelId,
      newAccountDays = excluded.newAccountDays,
      newMemberHours = excluded.newMemberHours,
      channelDeleteLimit = excluded.channelDeleteLimit,
      channelCreateLimit = excluded.channelCreateLimit,
      roleDeleteLimit = excluded.roleDeleteLimit,
      roleCreateLimit = excluded.roleCreateLimit,
      banLimit = excluded.banLimit,
      kickLimit = excluded.kickLimit,
      webhookCreateLimit = excluded.webhookCreateLimit,
      windowSeconds = excluded.windowSeconds,
      dmOwner = excluded.dmOwner,
      updatedAt = excluded.updatedAt
  `).run(
    next.guildId,
    next.enabled ? 1 : 0,
    next.mode === 'report' ? 'report' : 'enforce',
    next.logChannelId,
    next.newAccountDays,
    next.newMemberHours,
    next.channelDeleteLimit,
    next.channelCreateLimit,
    next.roleDeleteLimit,
    next.roleCreateLimit,
    next.banLimit,
    next.kickLimit,
    next.webhookCreateLimit,
    next.windowSeconds,
    next.dmOwner ? 1 : 0,
    next.updatedAt
  );
  engine.invalidateGuild(guildId);
  return next;
}

function getWhitelist(guildId) {
  return db.prepare('SELECT * FROM antinuke_whitelist WHERE guildId = ? ORDER BY createdAt DESC').all(guildId);
}

function addWhitelist(guildId, userId, addedBy, note = null) {
  db.prepare(`
    INSERT INTO antinuke_whitelist (guildId, userId, addedBy, note, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(guildId, userId) DO UPDATE SET note = excluded.note, addedBy = excluded.addedBy
  `).run(guildId, userId, addedBy, note, Date.now());
  engine.invalidateGuild(guildId);
}

function removeWhitelist(guildId, userId) {
  const changes = db.prepare('DELETE FROM antinuke_whitelist WHERE guildId = ? AND userId = ?').run(guildId, userId).changes;
  engine.invalidateGuild(guildId);
  return changes > 0;
}

function listAntiNukeLogs(guildId, limit = 10) {
  return db.prepare('SELECT * FROM antinuke_logs WHERE guildId = ? ORDER BY id DESC LIMIT ?').all(guildId, limit);
}

function buildRateLimitsFromSettings(settings) {
  const windowMs = Math.max(10, Number(settings.windowSeconds) || 60) * 1000;
  return {
    [AuditLogEvent.ChannelDelete]: { limit: settings.channelDeleteLimit ?? 5, windowMs, label: 'xoá kênh' },
    [AuditLogEvent.ChannelCreate]: { limit: settings.channelCreateLimit ?? 5, windowMs, label: 'tạo kênh' },
    [AuditLogEvent.RoleDelete]: { limit: settings.roleDeleteLimit ?? 3, windowMs, label: 'xoá role' },
    [AuditLogEvent.RoleCreate]: { limit: settings.roleCreateLimit ?? 3, windowMs, label: 'tạo role' },
    [AuditLogEvent.MemberBanAdd]: { limit: settings.banLimit ?? 5, windowMs, label: 'ban thành viên' },
    [AuditLogEvent.MemberKick]: { limit: settings.kickLimit ?? 5, windowMs, label: 'kick thành viên' },
    [AuditLogEvent.WebhookCreate]: { limit: settings.webhookCreateLimit ?? 3, windowMs, label: 'tạo webhook' },
    [AuditLogEvent.EmojiDelete]: { limit: 5, windowMs, label: 'xoá emoji' },
    [AuditLogEvent.StickerDelete]: { limit: 5, windowMs, label: 'xoá sticker' }
  };
}

class RateWindow {
  constructor(windowMs) {
    this.windowMs = windowMs;
    this.byUser = new Map();
  }

  push(userId, at) {
    const times = (this.byUser.get(userId) || []).filter((t) => at - t < this.windowMs);
    times.push(at);
    this.byUser.set(userId, times);
    return times.length;
  }
}

function addedRoles(entry) {
  return (entry.changes || [])
    .filter((c) => c.key === '$add' && Array.isArray(c.new))
    .flatMap((c) => c.new);
}

class AntiNukePolicy {
  constructor({
    selfId,
    serverName,
    newAccountDays = 7,
    newMemberHours = 24,
    rateLimits,
    whitelistedIds = []
  }) {
    this.selfId = selfId;
    this.serverName = serverName;
    this.newAccountMs = Math.max(1, Number(newAccountDays) || 7) * 86_400_000;
    this.newMemberMs = Math.max(1, Number(newMemberHours) || 24) * 3_600_000;
    this.newAccountDays = Math.max(1, Number(newAccountDays) || 7);
    this.newMemberHours = Math.max(1, Number(newMemberHours) || 24);
    this.rateLimits = rateLimits || buildRateLimitsFromSettings({});
    this.whitelistedIds = new Set(whitelistedIds);
    this.windows = new Map();
    for (const [action, cfg] of Object.entries(this.rateLimits)) {
      this.windows.set(Number(action), new RateWindow(cfg.windowMs));
    }
  }

  whyNew(userId, at, lookup) {
    try {
      const createdMs = SnowflakeUtil.timestampFrom(userId);
      if (at - createdMs < this.newAccountMs) {
        return `tài khoản Discord mới tạo dưới ${this.newAccountDays} ngày`;
      }
    } catch {
      /* ignore invalid snowflake */
    }
    const joinedAt = lookup.joinedAt(userId);
    if (joinedAt != null && at - joinedAt < this.newMemberMs) {
      return `tài khoản mới vào server dưới ${this.newMemberHours} giờ`;
    }
    return null;
  }

  evaluate(entry, lookup) {
    const findings = [];
    const { executorId, targetId, createdTimestamp: at } = entry;
    if (!executorId || executorId === this.selfId || this.whitelistedIds.has(executorId) || lookup.hasExemptRole?.(executorId)) {
      return findings;
    }

    // 1. Thành viên mới thêm Bot vào server -> Kick bot ngay lập tức
    const adderNew = entry.action === AuditLogEvent.BotAdd && targetId
      ? this.whyNew(executorId, at, lookup)
      : null;
    if (adderNew && targetId) {
      findings.push({
        rule: 'new-member-bot',
        summary: `<@${executorId}> đã thêm bot <@${targetId}> nhưng ${adderNew}.`,
        actions: [{ type: 'kickBot', userId: targetId }],
        notify: {
          userId: executorId,
          message: `🛡️ **[${this.serverName}] Bảo mật Anti-Nuke:** Bot <@${targetId}> bạn vừa thêm đã bị gỡ tự động vì ${adderNew}. Chỉ tài khoản đủ ${this.newAccountDays} ngày tuổi và ở server trên ${this.newMemberHours} giờ mới được phép thêm bot.`
        }
      });
    }

    // 2. Thành viên mới được cấp Role có quyền nguy hiểm -> Gỡ ngay các role đó (trừ role miễn trừ)
    const targetNew = entry.action === AuditLogEvent.MemberRoleUpdate && targetId && !this.whitelistedIds.has(targetId) && !lookup.hasExemptRole?.(targetId)
      ? this.whyNew(targetId, at, lookup)
      : null;
    if (targetNew && targetId) {
      const dangerous = addedRoles(entry).filter((r) => {
        if (EXEMPT_ROLE_SET.has(r.id)) return false;
        const perms = lookup.rolePermissions(r.id);
        return perms != null && isDangerous(perms);
      });
      if (dangerous.length) {
        const roleNames = dangerous.map((r) => r.name).join(', ');
        findings.push({
          rule: 'new-member-privileged-role',
          summary: `<@${targetId}> được <@${executorId}> cấp role quyền cao (**${roleNames}**) nhưng ${targetNew}.`,
          actions: [{ type: 'removeRoles', userId: targetId, roleIds: dangerous.map((r) => r.id) }],
          notify: {
            userId: targetId,
            message: `🛡️ **[${this.serverName}] Bảo mật Anti-Nuke:** Role **${roleNames}** của bạn đã bị gỡ tự động vì ${targetNew}. Role quyền cao chỉ được giữ khi tài khoản đủ ${this.newAccountDays} ngày tuổi và ở server trên ${this.newMemberHours} giờ.`
          }
        });
      }
    }

    // 2.5. Anti-Permission: Sửa role thường thành role có quyền nguy hiểm (Leo thang đặc quyền)
    if (entry.action === AuditLogEvent.RoleUpdate && targetId && !EXEMPT_ROLE_SET.has(targetId)) {
      const permChange = (entry.changes || []).find((c) => c.key === 'permissions');
      if (permChange && permChange.new != null) {
        const oldDanger = permChange.old != null ? isDangerous(permChange.old) : false;
        const newDanger = isDangerous(permChange.new);
        if (!oldDanger && newDanger) {
          const isBot = lookup.isBot(executorId);
          findings.push({
            rule: 'permission-escalation',
            summary: `<@${executorId}> đã nâng quyền role <@&${targetId}> lên quyền nguy hiểm (Admin/Manage)!`,
            actions: [isBot ? { type: 'banBot', userId: executorId } : { type: 'quarantine', userId: executorId }]
          });
        }
      }
    }

    // 2.6. Anti-Server-Config: Thay đổi cấu hình server trái phép (tên, vanity...)
    if (entry.action === AuditLogEvent.GuildUpdate) {
      const nameOrVanity = (entry.changes || []).some((c) => c.key === 'name' || c.key === 'vanity_url_code');
      if (nameOrVanity) {
        const isBot = lookup.isBot(executorId);
        if (isBot) {
          findings.push({
            rule: 'server-config-tamper',
            summary: `Bot <@${executorId}> đã tự ý thay đổi Tên hoặc Vanity URL của server!`,
            actions: [{ type: 'banBot', userId: executorId }]
          });
        }
      }
    }

    // 3. Hành động huỷ diệt hàng loạt vượt ngưỡng trong cửa sổ thời gian
    const rate = this.rateLimits[entry.action];
    const window = this.windows.get(entry.action);
    if (rate && window) {
      const count = window.push(executorId, at);
      if (count > rate.limit) {
        const isBot = lookup.isBot(executorId);
        const seconds = Math.round(rate.windowMs / 1000);
        findings.push({
          rule: 'mass-action',
          summary: `<@${executorId}> đã thực hiện **${count} lần ${rate.label}** trong ${seconds} giây (giới hạn: ${rate.limit}).`,
          actions: [isBot ? { type: 'banBot', userId: executorId } : { type: 'quarantine', userId: executorId }],
          notify: isBot
            ? undefined
            : {
                userId: executorId,
                message: `🚨 **[${this.serverName}] Bảo mật Anti-Nuke:** Toàn bộ role của bạn đã bị gỡ khẩn cấp do thực hiện **${count} lần ${rate.label}** trong ${seconds} giây (dấu hiệu Nuke/Raid). Liên hệ Chủ server để kiểm tra lại.`
              }
        });
      }
    }

    return findings;
  }
}

function describeAction(action) {
  switch (action.type) {
    case 'kickBot': return `Kick bot <@${action.userId}>`;
    case 'banBot': return `Ban bot <@${action.userId}>`;
    case 'quarantine': return `Cách ly (gỡ toàn bộ role) <@${action.userId}>`;
    case 'removeRoles': return `Gỡ role quyền cao khỏi <@${action.userId}>`;
    default: return action.type;
  }
}

class AntiNukeEngine {
  constructor() {
    this.policies = new Map();
    this.recent = new Map();
  }

  invalidateGuild(guildId) {
    this.policies.delete(guildId);
  }

  getPolicy(guild, settings) {
    let policy = this.policies.get(guild.id);
    if (!policy) {
      const whitelist = getWhitelist(guild.id).map((w) => w.userId);
      policy = new AntiNukePolicy({
        selfId: guild.client.user.id,
        serverName: guild.name,
        newAccountDays: settings.newAccountDays,
        newMemberHours: settings.newMemberHours,
        rateLimits: buildRateLimitsFromSettings(settings),
        whitelistedIds: whitelist
      });
      this.policies.set(guild.id, policy);
    }
    return policy;
  }

  async handleAuditEntry(entry, guild) {
    const settings = getAntiNukeSettings(guild.id);
    if (!settings.enabled) return;

    const ids = [entry.executorId, MEMBER_TARGETS.has(entry.action) ? entry.targetId : null];
    await Promise.all(
      ids.map((id) => (id ? guild.members.fetch(id).catch(() => guild.client.users.fetch(id).catch(() => null)) : null))
    );

    if (entry.action === AuditLogEvent.BotAdd) {
      await this.botAddedNotice(entry, guild, settings);
    }

    const lookup = {
      isBot: (id) => guild.client.users.cache.get(id)?.bot ?? false,
      rolePermissions: (id) => guild.roles.cache.get(id)?.permissions.bitfield ?? null,
      joinedAt: (id) => guild.members.cache.get(id)?.joinedTimestamp ?? null,
      hasExemptRole: (id) => guild.members.cache.get(id)?.roles?.cache?.some((r) => EXEMPT_ROLE_SET.has(r.id)) ?? false
    };

    const enforce = settings.mode !== 'report';
    const findings = this.getPolicy(guild, settings).evaluate(entry, lookup);

    for (const finding of findings) {
      const key = `${guild.id}:${finding.rule}:${finding.actions.map((a) => a.userId).join(',')}`;
      const last = this.recent.get(key);
      if (last !== undefined && entry.createdTimestamp - last < REPEAT_SUPPRESS_MS) {
        continue;
      }
      this.recent.set(key, entry.createdTimestamp);

      const outcomes = [];
      for (const action of finding.actions) {
        outcomes.push(enforce ? await this.apply(guild, action) : { ok: true, text: `[Report] Sẽ thực hiện: ${describeAction(action)}` });
      }
      const dmStatus = finding.notify ? await this.notifyMember(guild, finding.notify, outcomes, enforce) : null;
      const actionsText = outcomes.map((o) => o.text).join('; ');

      try {
        db.prepare(`
          INSERT INTO antinuke_logs (guildId, rule, executorId, targetId, mode, summary, actionsText, createdAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          guild.id,
          finding.rule,
          entry.executorId || null,
          entry.targetId || null,
          settings.mode,
          finding.summary,
          actionsText,
          Date.now()
        );
      } catch {
        /* ignore log db write error */
      }

      await this.sendAlert(guild, settings, finding, outcomes, dmStatus, enforce);
    }
  }

  async apply(guild, action) {
    try {
      if (action.type === 'banBot') {
        await guild.bans.create(action.userId, { reason: REASON });
        return { ok: true, text: `✅ Đã **Ban** bot <@${action.userId}>` };
      }

      const member = await guild.members.fetch(action.userId).catch(() => null);
      if (!member) {
        return { ok: false, text: `⚠️ <@${action.userId}> đã rời khỏi server` };
      }
      if (member.id === guild.ownerId || member.roles?.cache?.some((r) => EXEMPT_ROLE_SET.has(r.id))) {
        return { ok: false, text: `🛡️ <@${member.id}> nằm trong nhóm Role miễn trừ Anti-Nuke` };
      }

      if (action.type === 'kickBot') {
        if (!member.kickable) {
          return { ok: false, text: `❌ Không thể kick bot <@${member.id}>: Role của bot đó cao hơn GZW` };
        }
        await member.kick(REASON);
        return { ok: true, text: `✅ Đã **Kick** bot <@${member.id}>` };
      }

      if (action.type === 'quarantine' && member.user.bot) {
        if (!member.bannable) {
          return { ok: false, text: `❌ Không thể ban bot <@${member.id}>: Role cao hơn GZW` };
        }
        await guild.bans.create(member.id, { reason: REASON });
        return { ok: true, text: `✅ Đã **Ban** bot <@${member.id}>` };
      }

      const roleIds = action.type === 'removeRoles' ? action.roleIds : null;
      const candidates = roleIds
        ? member.roles.cache.filter((r) => roleIds.includes(r.id) && !EXEMPT_ROLE_SET.has(r.id))
        : member.roles.cache.filter((r) => r.id !== guild.id && !r.managed && !EXEMPT_ROLE_SET.has(r.id));
      const removable = candidates.filter((r) => r.editable);
      const stuck = candidates.filter((r) => !r.editable);

      if (removable.size) {
        await member.roles.remove([...removable.keys()], REASON);
      }

      const parts = [];
      if (removable.size) parts.push(`✅ Đã gỡ role **${removable.map((r) => r.name).join(', ')}** khỏi <@${member.id}>`);
      if (stuck.size) parts.push(`❌ Không thể gỡ **${stuck.map((r) => r.name).join(', ')}** (xếp trên GZW)`);
      return { ok: stuck.size === 0, text: parts.join('; ') || `<@${member.id}> không có role nào để gỡ` };
    } catch (err) {
      return { ok: false, text: `❌ Lỗi khi ${describeAction(action)}: ${err.message}` };
    }
  }

  async notifyMember(guild, { userId, message }, outcomes, enforce) {
    if (!enforce) return `Chế độ Report: Sẽ gửi DM cho <@${userId}>`;
    if (outcomes.some((o) => !o.ok)) return `Không gửi DM cho <@${userId}> (hành động xử lý chưa hoàn tất)`;
    try {
      const user = await guild.client.users.fetch(userId);
      await user.send(message);
      return `📩 Đã gửi DM giải thích tới <@${userId}>`;
    } catch (err) {
      return `⚠️ Không gửi được DM tới <@${userId}>: ${err.message}`;
    }
  }

  resolveLogChannels(guild, settings) {
    const fallbackRow = db.prepare('SELECT logChannelId FROM guild_settings WHERE guildId = ?').get(guild.id);
    const ids = new Set([
      settings.logChannelId || DEFAULT_ANTINUKE_LOG_CHANNEL_ID,
      ...DEFAULT_ANTINUKE_EXTRA_LOG_CHANNELS,
      fallbackRow?.logChannelId
    ].filter(Boolean));
    const channels = [];
    for (const id of ids) {
      const ch = guild.channels.cache.get(id);
      if (ch && ch.isTextBased()) channels.push(ch);
    }
    return channels;
  }

  async sendAlert(guild, settings, finding, outcomes, dmStatus, enforce) {
    const botAvatar = guild.client.user?.displayAvatarURL?.({ size: 256 }) || undefined;
    const ruleLabels = {
      'new-member-bot': 'Thành viên mới thêm Bot',
      'new-member-privileged-role': 'Cấp Role quyền cao cho thành viên mới',
      'permission-escalation': 'Leo thang đặc quyền Role (Anti-Permission)',
      'server-config-tamper': 'Thay đổi cấu hình Server trái phép',
      'anti-raid': 'Phát hiện Raid gia nhập hàng loạt',
      'mass-action': 'Hành động huỷ diệt hàng loạt (Mass-Action)'
    };

    const embed = new EmbedBuilder()
      .setColor(enforce ? 0xef4444 : 0xf59e0b)
      .setAuthor({ name: `GZW Anti-Nuke Security • ${guild.name}`, iconURL: botAvatar })
      .setTitle(enforce ? `🛡️ ĐÃ CHẶN: ${ruleLabels[finding.rule] || finding.rule}` : `🔶 CẢNH BÁO (Report): ${ruleLabels[finding.rule] || finding.rule}`)
      .setDescription(`> ${finding.summary}`)
      .addFields(
        { name: enforce ? '⚡ Hành động đã thực thi' : '🔎 Dự kiến xử lý', value: outcomes.map((o) => o.text).join('\n').slice(0, 1024) }
      )
      .setFooter({ text: `GZW Anti-Nuke • Chế độ: ${enforce ? 'ENFORCE (Tự động chặn)' : 'REPORT (Giám sát)'}`, iconURL: botAvatar })
      .setTimestamp();

    if (dmStatus) {
      embed.addFields({ name: '📬 Trạng thái thông báo', value: dmStatus.slice(0, 1024) });
    }

    for (const ch of this.resolveLogChannels(guild, settings)) {
      await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    }

    if (settings.dmOwner) {
      const owner = await guild.fetchOwner().catch(() => null);
      if (owner) {
        await owner.send({ embeds: [embed] }).catch(() => {});
      }
      if (!owner || owner.id !== ANTINUKE_OWNER_ID) {
        const controller = await guild.client.users.fetch(ANTINUKE_OWNER_ID).catch(() => null);
        await controller?.send({ embeds: [embed] }).catch(() => {});
      }
    }
  }

  async botAddedNotice(entry, guild, settings) {
    const channels = this.resolveLogChannels(guild, settings);
    if (!channels.length) return;
    const adderId = entry.executorId;
    const botId = entry.targetId;
    const botAvatar = guild.client.user?.displayAvatarURL?.({ size: 256 }) || undefined;
    const embed = new EmbedBuilder()
      .setColor(0x3b82f6)
      .setAuthor({ name: `GZW Anti-Nuke • Phát Hiện Thêm Bot`, iconURL: botAvatar })
      .setTitle('🤖 Có Bot Mới Được Thêm Vào Server')
      .setDescription(`> **Bot:** ${botId ? `<@${botId}> (\`${botId}\`)` : 'Không rõ'}\n> **Người thêm:** ${adderId ? `<@${adderId}> (\`${adderId}\`)` : 'Không rõ'}`)
      .setFooter({ text: 'GZW Anti-Nuke • Giám sát Audit Log thời gian thực', iconURL: botAvatar })
      .setTimestamp();
    for (const ch of channels) {
      await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    }
  }
}

function getExemptPrivilegedRoles(guild) {
  const me = guild.members.me;
  if (!me) return [];
  const myTop = me.roles.highest?.position ?? 0;
  return [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && r.position >= myTop && isDangerous(r.permissions.bitfield))
    .sort((a, b) => b.position - a.position);
}

function getServerBackup(guildId) {
  return db.prepare('SELECT * FROM antinuke_backups WHERE guildId = ?').get(guildId) || null;
}

function createServerBackup(guild, actorId = 'system') {
  if (!guild) return null;
  const roles = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => a.position - b.position)
    .map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions.bitfield.toString(),
      position: r.position
    }));

  const channels = [...guild.channels.cache.values()]
    .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
    .map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      parentId: c.parentId || null,
      parentName: c.parent?.name || null,
      topic: c.topic || null,
      nsfw: Boolean(c.nsfw),
      rateLimitPerUser: c.rateLimitPerUser || 0,
      position: c.rawPosition ?? 0
    }));

  const snapshot = {
    guildName: guild.name,
    roles,
    channels,
    capturedAt: Date.now()
  };

  db.prepare(`
    INSERT INTO antinuke_backups (guildId, snapshotJson, createdBy, createdAt)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(guildId) DO UPDATE SET snapshotJson = excluded.snapshotJson, createdBy = excluded.createdBy, createdAt = excluded.createdAt
  `).run(guild.id, JSON.stringify(snapshot), actorId, snapshot.capturedAt);

  return snapshot;
}

async function restoreMissingFromBackup(guild) {
  const row = getServerBackup(guild.id);
  if (!row) return { error: 'NO_BACKUP' };
  let snap;
  try {
    snap = JSON.parse(row.snapshotJson);
  } catch {
    return { error: 'INVALID_BACKUP' };
  }

  let rolesRestored = 0;
  let channelsRestored = 0;

  for (const r of snap.roles || []) {
    const exists = guild.roles.cache.get(r.id) || guild.roles.cache.find((x) => x.name === r.name);
    if (exists) continue;
    await guild.roles.create({
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: BigInt(r.permissions || '0'),
      reason: 'GZW Anti-Nuke Backup Restore'
    }).then(() => { rolesRestored++; }).catch(() => {});
  }

  const categoryMap = new Map();
  for (const c of (snap.channels || []).filter((x) => x.type === 4)) {
    const existingCat = guild.channels.cache.get(c.id) || guild.channels.cache.find((x) => x.type === 4 && x.name === c.name);
    if (existingCat) {
      categoryMap.set(c.id, existingCat.id);
      continue;
    }
    const created = await guild.channels.create({
      name: c.name,
      type: 4,
      reason: 'GZW Anti-Nuke Backup Restore'
    }).catch(() => null);
    if (created) {
      categoryMap.set(c.id, created.id);
      channelsRestored++;
    }
  }

  for (const c of (snap.channels || []).filter((x) => x.type !== 4)) {
    const exists = guild.channels.cache.get(c.id) || guild.channels.cache.find((x) => x.name === c.name && x.type === c.type);
    if (exists) continue;
    const parentId = c.parentId ? (categoryMap.get(c.parentId) || guild.channels.cache.get(c.parentId)?.id) : undefined;
    await guild.channels.create({
      name: c.name,
      type: c.type,
      parent: parentId || undefined,
      topic: c.topic || undefined,
      nsfw: c.nsfw,
      rateLimitPerUser: c.rateLimitPerUser,
      reason: 'GZW Anti-Nuke Backup Restore'
    }).then(() => { channelsRestored++; }).catch(() => {});
  }

  return { rolesRestored, channelsRestored, capturedAt: row.createdAt };
}

function snapshotAllGuilds(client) {
  for (const guild of client?.guilds?.cache?.values?.() || []) {
    try {
      const existing = getServerBackup(guild.id);
      if (!existing || Date.now() - existing.createdAt > 6 * 3_600_000) {
        createServerBackup(guild, 'auto-boot');
      }
    } catch { /* bỏ qua */ }
  }
}

function getLockdownState(guildId) {
  return db.prepare('SELECT * FROM antinuke_lockdowns WHERE guildId = ?').get(guildId) || { guildId, locked: 0 };
}

async function setEmergencyLockdown(guild, lock, actorId) {
  const everyone = guild.roles.everyone;
  const LOCK_BITS = [
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.SendMessagesInThreads,
    PermissionFlagsBits.CreatePublicThreads,
    PermissionFlagsBits.AddReactions,
    PermissionFlagsBits.Connect
  ];

  if (lock) {
    const curBits = everyone.permissions.bitfield;
    let nextBits = curBits;
    for (const bit of LOCK_BITS) nextBits &= ~bit;

    db.prepare(`
      INSERT INTO antinuke_lockdowns (guildId, locked, previousPerms, lockedBy, lockedAt)
      VALUES (?, 1, ?, ?, ?)
      ON CONFLICT(guildId) DO UPDATE SET locked = 1, previousPerms = excluded.previousPerms, lockedBy = excluded.lockedBy, lockedAt = excluded.lockedAt
    `).run(guild.id, curBits.toString(), actorId, Date.now());

    await everyone.setPermissions(nextBits, 'GZW Anti-Nuke Emergency Lockdown');
    return { locked: true };
  }

  const state = getLockdownState(guild.id);
  const restoreBits = state.previousPerms ? BigInt(state.previousPerms) : everyone.permissions.bitfield | PermissionFlagsBits.SendMessages | PermissionFlagsBits.Connect;
  await everyone.setPermissions(restoreBits, 'GZW Anti-Nuke Unlock');
  db.prepare('UPDATE antinuke_lockdowns SET locked = 0 WHERE guildId = ?').run(guild.id);
  return { locked: false };
}

const raidJoins = new Map();
const raidCooldown = new Map();

async function handleMemberJoin(member) {
  const guild = member.guild;
  const settings = getAntiNukeSettings(guild.id);
  if (!settings.enabled) return;

  const wl = new Set(getWhitelist(guild.id).map((w) => w.userId));
  if (wl.has(member.id)) return;

  const now = Date.now();
  const windowMs = 15_000;
  const limit = 8;
  const list = (raidJoins.get(guild.id) || []).filter((t) => now - t < windowMs);
  list.push(now);
  raidJoins.set(guild.id, list);

  if (list.length <= limit) return;

  const enforce = settings.mode !== 'report';
  let actionText = 'Cảnh báo Raid (Report)';
  if (enforce && member.kickable) {
    await member.kick('GZW Anti-Raid: Phát hiện gia nhập hàng loạt').catch(() => {});
    actionText = `✅ Đã Kick tài khoản raid <@${member.id}>`;
  }

  const lastAlert = raidCooldown.get(guild.id) || 0;
  if (now - lastAlert < 30_000) return;
  raidCooldown.set(guild.id, now);

  await engine.sendAlert(
    guild,
    settings,
    {
      rule: 'anti-raid',
      summary: `Phát hiện **${list.length} tài khoản** gia nhập liên tiếp trong 15 giây (ngưỡng: ${limit})!`
    },
    [{ ok: true, text: actionText }],
    null,
    enforce
  );
}

function ensureAntiNukeEnabledForAllGuilds(client) {
  const guilds = [...(client?.guilds?.cache?.values?.() || [])];
  const autoEnabledGuilds = [];
  let alreadyEnabledCount = 0;

  // Chỉ tự ép bật Anti-Nuke trên Home Guild; các server công khai bên ngoài tự quyết định qua /antinuke toggle
  for (const guild of guilds) {
    if (!isHomeGuild(guild.id)) continue;
    const s = getAntiNukeSettings(guild.id);
    if (!s.enabled || s.mode !== 'enforce') {
      saveAntiNukeSettings(guild.id, { enabled: 1, mode: 'enforce' });
      autoEnabledGuilds.push({ id: guild.id, name: guild.name });
    } else {
      alreadyEnabledCount += 1;
    }
  }

  return {
    totalGuilds: guilds.length,
    alreadyEnabledCount,
    autoEnabledGuilds
  };
}

const engine = new AntiNukeEngine();

module.exports = {
  ANTINUKE_OWNER_ID,
  DEFAULT_ANTINUKE_LOG_CHANNEL_ID,
  DEFAULT_ANTINUKE_EXTRA_LOG_CHANNELS,
  EXEMPT_ROLE_IDS,
  EXEMPT_ROLE_SET,
  DANGEROUS_PERMISSIONS,
  isDangerous,
  getAntiNukeSettings,
  saveAntiNukeSettings,
  ensureAntiNukeEnabledForAllGuilds,
  getWhitelist,
  addWhitelist,
  removeWhitelist,
  listAntiNukeLogs,
  buildRateLimitsFromSettings,
  getServerBackup,
  createServerBackup,
  restoreMissingFromBackup,
  snapshotAllGuilds,
  getLockdownState,
  setEmergencyLockdown,
  handleMemberJoin,
  AntiNukePolicy,
  AntiNukeEngine,
  engine,
  getExemptPrivilegedRoles
};
