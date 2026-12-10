'use strict';

const {
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags
} = require('discord.js');
const veil = require('../../services/veil');
const data = require('../../config/veilData');
const core = require('../../config/core');

function buildProfilePayload(guildId, userId, discordUser) {
  const char = veil.getCharacter(guildId, userId);
  if (!char) return null;
  const origin = data.getOrigin(char.originId);
  const path = data.getPath(char.pathId);
  const realm = data.getRealm(char.realm);
  const nextRealm = char.realm < 10 ? data.getRealm(char.realm + 1) : null;
  const region = data.getRegion(char.currentRegion);
  const faction = char.factionId ? data.getFaction(char.factionId) : null;
  const eff = veil.getEffectiveStats(guildId, userId, char);

  const embed = new EmbedBuilder()
    .setColor(char.cor >= 60 ? 0x991b1b : char.san <= 35 ? 0x7c3aed : 0x0f172a)
    .setAuthor({ name: `THE VEIL · KỶ NGUYÊN QUỶ DỊ`, iconURL: discordUser?.displayAvatarURL?.() })
    .setTitle(`${path.emoji} ${char.name} — ${realm.name} (Bậc ${char.realm})`)
    .setDescription([
      `${origin.emoji} **Xuất thân:** ${origin.name} · **Con đường:** ${path.name} (${path.role})`,
      `${faction ? `${faction.emoji} **Phe phái:** ${faction.name} (Danh vọng ${char.factionRep})` : '🏴 **Phe phái:** Chưa gia nhập'}`,
      `${region.emoji} **Vị trí:** ${region.name} · ⚡ **Thể lực:** ${char.stamina}/100`
    ].join('\n'))
    .addFields(
      {
        name: '🩸 Trạng thái sinh tồn',
        value: [
          `HP: **${char.hp}/${char.maxHp}** · SP: **${char.sp}/${char.maxSp}**`,
          `SAN (Tinh thần): **${char.san}/100**`,
          `COR (Ô nhiễm): **${char.cor}/100**`
        ].join('\n'),
        inline: true
      },
      {
        name: '⚔️ Chỉ số chiến đấu & nhận thức',
        value: [
          `ATK **${eff.atk}** · DEF **${eff.def}** · SPD **${eff.spd}**`,
          `INT **${char.intel}** · WIL **${char.wil}** · INS **${eff.ins}** · LUK **${char.luk}**`
        ].join('\n'),
        inline: true
      },
      {
        name: '🔮 Tu vi & Tài nguyên',
        value: [
          `Tu vi: **${char.realmXp}${nextRealm ? `/${nextRealm.xpNeed}` : ' (Đỉnh)'}**`,
          `Linh Thạch: **${char.spiritStones}** · Phong Ấn: **${char.ancientSeals}**`,
          `Quỷ Khí đang đeo: **${eff.equipped.length}**`
        ].join('\n'),
        inline: false
      }
    )
    .setFooter({ text: `Kỹ năng: ${path.skill.name} (${path.skill.cost} SP) — ${path.skill.desc}` });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`veil:act:investigate:${userId}`).setLabel('Điều tra').setEmoji('🔍').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`veil:act:train:${userId}`).setLabel('Tu luyện').setEmoji('🧘').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`veil:act:battle:${userId}`).setLabel('Chiến đấu').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`veil:act:stabilize:${userId}`).setLabel('Thanh tẩy (60 Coin)').setEmoji('🕯️').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

function buildBattlePayload(battleId, anomaly, state, userId) {
  const hpBar = (cur, max) => {
    const filled = Math.round((Math.max(0, cur) / Math.max(1, max)) * 10);
    return `${'🟥'.repeat(filled)}${'⬛'.repeat(10 - filled)}`;
  };
  const embed = new EmbedBuilder()
    .setColor(0xdc2626)
    .setTitle(`⚔️ Giao Tranh: ${anomaly.id} · ${anomaly.name} (${anomaly.grade})`)
    .setDescription(state.logs.join('\n'))
    .addFields(
      { name: '🧑 Bạn', value: `HP: **${state.playerHp}/${state.playerMaxHp}**\nSP: **${state.playerSp}/${state.playerMaxSp}**${state.playerShield ? ` · 🛡️ ${state.playerShield}` : ''}`, inline: true },
      { name: `👁️ ${anomaly.name}`, value: `${hpBar(state.enemyHp, state.enemyMaxHp)}\nHP: **${state.enemyHp}/${state.enemyMaxHp}**`, inline: true }
    )
    .setFooter({ text: `Lượt ${state.turn} · Dùng "Quan sát" để tìm điểm yếu trước khi "Phong ấn"!` });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`veil:bat:attack:${battleId}:${userId}`).setLabel('Tấn công').setEmoji('⚔️').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`veil:bat:skill:${battleId}:${userId}`).setLabel('Kỹ năng').setEmoji('✨').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`veil:bat:defend:${battleId}:${userId}`).setLabel('Phòng thủ').setEmoji('🛡️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`veil:bat:observe:${battleId}:${userId}`).setLabel('Quan sát').setEmoji('👁️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`veil:bat:seal:${battleId}:${userId}`).setLabel('Phong ấn').setEmoji('🧿').setStyle(ButtonStyle.Success)
  );
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`veil:bat:retreat:${battleId}:${userId}`).setLabel('Rút lui').setEmoji('🏃').setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row1, row2] };
}

module.exports = {
  group: 'THE VEIL RPG',
  cooldown: 3,
  buildProfilePayload,
  buildBattlePayload,
  data: new SlashCommandBuilder()
    .setName('veil')
    .setDescription('THE VEIL: Kỷ Nguyên Quỷ Dị — MMORPG kinh dị huyền bí, tu luyện, điều tra & phong ấn')
    .setDMPermission(false)
    .addSubcommand((sub) => sub
      .setName('start')
      .setDescription('Khởi tạo nhân vật sau Đêm Không Sao')
      .addStringOption((o) => o.setName('ten').setDescription('Tên nhân vật của bạn').setRequired(true).setMinLength(2).setMaxLength(30))
      .addStringOption((o) => o.setName('xuat-than').setDescription('Chọn xuất thân').setRequired(true).addChoices(...data.ORIGINS.map((x) => ({ name: `${x.emoji} ${x.name}`, value: x.id }))))
      .addStringOption((o) => o.setName('con-duong').setDescription('Chọn con đường siêu phàm').setRequired(true).addChoices(...data.PATHS.map((p) => ({ name: `${p.emoji} ${p.name} (${p.role})`, value: p.id }))))
      .addStringOption((o) => o.setName('gioi-tinh').setDescription('Giới tính').addChoices(
        { name: 'Nam', value: 'male' },
        { name: 'Nữ', value: 'female' },
        { name: 'Không xác định', value: 'unknown' }
      )))
    .addSubcommand((sub) => sub
      .setName('profile')
      .setDescription('Xem hồ sơ nhân vật THE VEIL (SAN, COR, Cảnh giới, Chỉ số)')
      .addUserOption((o) => o.setName('nguoi').setDescription('Xem hồ sơ người chơi khác (tuỳ chọn)')))
    .addSubcommand((sub) => sub.setName('train').setDescription('Tu luyện hấp thụ linh khí để tăng Tu Vi & Linh Thạch'))
    .addSubcommand((sub) => sub.setName('breakthrough').setDescription('Đột phá lên Cảnh Giới tiếp theo'))
    .addSubcommand((sub) => sub
      .setName('map')
      .setDescription('Xem 8 Đại Khu Vực hoặc di chuyển sang khu vực khác')
      .addStringOption((o) => o.setName('khu-vuc').setDescription('Chọn khu vực muốn đến').addChoices(...data.REGIONS.map((r) => ({ name: `${r.emoji} ${r.name} (Cảnh giới ${r.minRealm}+)`, value: r.id })))))
    .addSubcommand((sub) => sub.setName('investigate').setDescription('Điều tra dị thường tại khu vực hiện tại (manh mối, Quỷ Khí, Ký Ức)'))
    .addSubcommand((sub) => sub
      .setName('anomaly')
      .setDescription('Xem Hồ Sơ Quỷ Dị & giải đố Quy Luật Dị Thường')
      .addStringOption((o) => o.setName('ma-so').setDescription('Chọn mã Quỷ Dị để xem chi tiết / giải đố').addChoices(...data.ANOMALIES.map((a) => ({ name: `${a.id} · ${a.name} (${a.grade})`, value: a.id })))))
    .addSubcommand((sub) => sub
      .setName('battle')
      .setDescription('Chiến đấu theo lượt chiến thuật với Quỷ Dị trong khu vực'))
    .addSubcommand((sub) => sub.setName('stabilize').setDescription('Thanh tẩy tinh thần (hồi SAN, giảm COR & hồi đầy HP/SP — 60 Coin)'))
    .addSubcommand((sub) => sub
      .setName('faction')
      .setDescription('Xem 6 Phe Phái hoặc gia nhập một phe phái')
      .addStringOption((o) => o.setName('gia-nhap').setDescription('Chọn phe phái để gia nhập').addChoices(...data.FACTIONS.map((f) => ({ name: `${f.emoji} ${f.name}`, value: f.id })))))
    .addSubcommand((sub) => sub
      .setName('artifacts')
      .setDescription('Xem kho Quỷ Khí & trang bị/tháo Quỷ Khí')
      .addIntegerOption((o) => o.setName('trang-bi-id').setDescription('Nhập ID Quỷ Khí để trang bị/tháo')))
    .addSubcommand((sub) => sub.setName('knowledge').setDescription('Xem 5 nhóm Tri Thức & Ký Ức Phân Mảnh đã mở khóa'))
    .addSubcommand((sub) => sub.setName('quest').setDescription('Nhiệm vụ Chính Tuyến Chương 1: Tiếng Chuông Lúc 3 Giờ'))
    .addSubcommand((sub) => sub.setName('top').setDescription('Bảng xếp hạng Cảnh Giới & Phong Ấn THE VEIL')),

  async execute(interaction) {
    const guildId = interaction.guildId;
    const userId = interaction.user.id;
    const sub = interaction.options.getSubcommand();

    if (sub === 'start') {
      const name = interaction.options.getString('ten', true);
      const originId = interaction.options.getString('xuat-than', true);
      const pathId = interaction.options.getString('con-duong', true);
      const gender = interaction.options.getString('gioi-tinh') || 'unknown';
      const res = veil.createCharacter(guildId, userId, { name, originId, pathId, gender });
      if (res.error === 'ALREADY_EXISTS') {
        return interaction.reply({ content: '🕯️ Bạn đã có nhân vật trong THE VEIL! Dùng `/veil profile` để xem hồ sơ.', flags: MessageFlags.Ephemeral });
      }
      const payload = buildProfilePayload(guildId, userId, interaction.user);
      return interaction.reply({
        content: `🌑 *"Cánh màn đã được vén lên."* Chào mừng **${res.character.name}** bước vào **Kỷ Nguyên Quỷ Dị**!`,
        ...payload
      });
    }

    if (sub === 'profile') {
      const target = interaction.options.getUser('nguoi') || interaction.user;
      const payload = buildProfilePayload(guildId, target.id, target);
      if (!payload) {
        return interaction.reply({
          content: target.id === userId ? '🕯️ Bạn chưa khởi tạo nhân vật. Dùng `/veil start` để bắt đầu!' : `❌ ${target.username} chưa tham gia THE VEIL.`,
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.reply(payload);
    }

    if (sub === 'top') {
      const rows = veil.getVeilLeaderboard(guildId, 10);
      const embed = new EmbedBuilder()
        .setColor(0x6366f1)
        .setTitle('🏆 Bảng Xếp Hạng THE VEIL — Cảnh Giới & Phong Ấn')
        .setDescription(
          rows.length
            ? rows.map((r, i) => `**#${i + 1}** <@${r.userId}> — **${r.name}** (${data.getRealm(r.realm).name} · ${data.getPath(r.pathId).name}) · 🧿 ${r.ancientSeals} Phong ấn`).join('\n')
            : '_Chưa có người chơi nào bước qua Tấm Màn._'
        );
      return interaction.reply({ embeds: [embed] });
    }

    const char = veil.getCharacter(guildId, userId);
    if (!char) {
      return interaction.reply({ content: '🕯️ Bạn chưa có nhân vật THE VEIL. Dùng `/veil start` để tạo nhân vật ngay!', flags: MessageFlags.Ephemeral });
    }

    if (sub === 'train') {
      const res = veil.trainCultivation(guildId, userId);
      if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Cần nghỉ **${res.waitSec}s** trước khi tiếp tục tu luyện.`, flags: MessageFlags.Ephemeral });
      if (res.error === 'LOW_STAMINA') return interaction.reply({ content: `⚡ Thể lực không đủ (${res.stamina}/12). Chờ hồi phục tự động!`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: `🧘 **Tu luyện hoàn tất!** +**${res.xpGain} Tu Vi**${res.stoneGain ? ` · +**${res.stoneGain} Linh Thạch**` : ''} · Hồi phục một phần HP/SP.`
      });
    }

    if (sub === 'breakthrough') {
      const res = veil.breakthroughRealm(guildId, userId);
      if (res.error === 'MAX_REALM') return interaction.reply({ content: '👑 Bạn đã đạt cảnh giới tối cao **Đạo Chủ (Bậc 10)**!', flags: MessageFlags.Ephemeral });
      if (res.error === 'NEED_XP') return interaction.reply({ content: `⏳ Chưa đủ Tu Vi để đột phá **${res.nextRealm.name}**: **${res.currentXp}/${res.needXp}** XP.`, flags: MessageFlags.Ephemeral });
      if (res.error === 'NEED_STONES') return interaction.reply({ content: `💎 Cần **${res.needStones} Linh Thạch** để đột phá **${res.nextRealm.name}** (hiện có ${res.currentStones}).`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: `⚡ **ĐỘT PHÁ THÀNH CÔNG!** Bạn đã bước vào cảnh giới **${res.nextRealm.name} (Bậc ${res.nextRealm.level})**! (+${res.nextRealm.hpBonus} HP, +${res.nextRealm.atkBonus} ATK, +${res.nextRealm.defBonus} DEF)`
      });
    }

    if (sub === 'map') {
      const targetRegion = interaction.options.getString('khu-vuc');
      if (targetRegion) {
        const res = veil.travelRegion(guildId, userId, targetRegion);
        if (res.error === 'LOW_REALM') {
          return interaction.reply({ content: `🔒 Cần đạt cảnh giới **${res.needRealm.name} (Bậc ${res.needRealm.level})** để tiến vào ${res.region.emoji} **${res.region.name}**!`, flags: MessageFlags.Ephemeral });
        }
        return interaction.reply({ content: `🗺️ Bạn đã di chuyển tới ${res.region.emoji} **${res.region.name}** — _${res.region.theme}_` });
      }
      const embed = new EmbedBuilder()
        .setColor(0x0f172a)
        .setTitle('🗺️ Bản Đồ Thế Giới THE VEIL (8 Đại Khu Vực)')
        .setDescription(
          data.REGIONS.map((r) => {
            const here = r.id === char.currentRegion ? ' 👈 *(Đang ở đây)*' : '';
            const locked = char.realm < r.minRealm ? ` 🔒 *(Cần Bậc ${r.minRealm})*` : '';
            return `${r.emoji} **${r.name}** (Nguy hiểm: ${'⚠️'.repeat(Math.min(5, r.danger))})${here}${locked}\n└ _${r.theme}_`;
          }).join('\n')
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'investigate') {
      const res = veil.investigateRegion(guildId, userId);
      if (res.error === 'COOLDOWN') return interaction.reply({ content: `⏳ Chờ **${res.waitSec}s** nữa trước lần điều tra tiếp theo.`, flags: MessageFlags.Ephemeral });
      if (res.error === 'LOW_STAMINA') return interaction.reply({ content: `⚡ Thể lực không đủ (${res.stamina}/15).`, flags: MessageFlags.Ephemeral });

      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle(`🔍 Điều Tra Tại ${res.region.emoji} ${res.region.name}`)
        .setDescription([
          `Bạn phát hiện dấu vết của **${res.anomaly.id} · ${res.anomaly.name}** (${res.anomaly.type} · ${res.anomaly.grade})!`,
          `> _"${res.anomaly.sign}"_`,
          '',
          `📂 **Hồ sơ giải mã:** **${res.clueRes.discoveryPct}%** (${res.clueRes.cluesFound} manh mối)`,
          `🪙 **+${res.coinsGain}** ${core.currency.emoji} · **+18 Tu Vi**${res.stoneGain ? ' · 💎 **+1 Linh Thạch**' : ''}`,
          `🧠 SAN: **-${res.sanLoss}** (${res.character.san}/100) · 🩸 COR: **+${res.corGain}** (${res.character.cor}/100)`,
          res.foundArtifact ? `\n🏺 **NHẶT ĐƯỢC QUỶ KHÍ:** ${res.foundArtifact.emoji} **${res.foundArtifact.name}** (${res.foundArtifact.tierName})!` : '',
          res.foundMemory ? `\n🧩 **MỞ KHÓA KÝ ỨC:** **${res.foundMemory.title}** — _${res.foundMemory.desc}_` : '',
          res.hallucination ? `\n${res.hallucination}` : ''
        ].filter(Boolean).join('\n'));
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'anomaly') {
      const code = interaction.options.getString('ma-so');
      const records = veil.getAnomalyRecords(guildId, userId);
      if (!code) {
        const embed = new EmbedBuilder()
          .setColor(0x1e293b)
          .setTitle('📁 Hồ Sơ Bí Mật Quỷ Dị (15 Thực Thể)')
          .setDescription(
            records.map((a) => {
              const knownName = a.discoveryPct > 0 ? `**${a.name}** (${a.grade})` : '_Chưa xác định_';
              return `\`${a.id}\` ${knownName} — Hiểu biết: **${a.discoveryPct}%** · Phong ấn: **${a.sealedCount}**`;
            }).join('\n')
          )
          .setFooter({ text: 'Dùng /veil anomaly ma-so:<ID> để xem chi tiết & giải đố Quy Luật Dị Thường!' });
        return interaction.reply({ embeds: [embed] });
      }
      const rec = records.find((a) => a.id === code) || records[0];
      const embed = new EmbedBuilder()
        .setColor(0x991b1b)
        .setTitle(`📁 Hồ Sơ ${rec.id} — ${rec.discoveryPct > 0 ? rec.name : 'Chưa Xác Định'}`)
        .setDescription([
          `**Loại:** ${rec.type} · **Cấp nguy hiểm:** ${rec.grade}`,
          `**Mức độ hiểu biết:** ${rec.discoveryPct}% (${rec.cluesFound} manh mối)`,
          `**Dấu hiệu:** ${rec.sign}`,
          `**Điểm yếu:** ${rec.discoveryPct >= 40 ? rec.weakness : '_[Cần ≥ 40% hiểu biết để giải mã]_'}`,
          `**Lore:** ${rec.discoveryPct >= 70 ? rec.lore : '_[Trang giấy bị xóa trắng — cần ≥ 70% hiểu biết]_'}`,
          '',
          `🧩 **THỬ THÁCH QUY LUẬT DỊ THƯỜNG:**`,
          rec.rulePuzzle.prompt
        ].join('\n'));

      const row = new ActionRowBuilder().addComponents(
        ...rec.rulePuzzle.options.map((opt, idx) =>
          new ButtonBuilder()
            .setCustomId(`veil:rule:${rec.id}:${opt.id}:${userId}`)
            .setLabel(`Quy tắc ${idx + 1}`)
            .setStyle(ButtonStyle.Secondary)
        )
      );
      embed.addFields(
        rec.rulePuzzle.options.map((opt, idx) => ({
          name: `Lựa chọn ${idx + 1}`,
          value: opt.text,
          inline: false
        }))
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    }

    if (sub === 'battle') {
      const res = veil.startBattle(guildId, userId);
      if (res.error === 'LOW_HP') return interaction.reply({ content: '❤️ HP quá thấp! Dùng `/veil stabilize` để hồi phục trước khi chiến đấu.', flags: MessageFlags.Ephemeral });
      return interaction.reply(buildBattlePayload(res.battleId, res.anomaly, res.state, userId));
    }

    if (sub === 'stabilize') {
      const res = veil.stabilizeCharacter(guildId, userId);
      if (res.error === 'NOT_ENOUGH_COINS') return interaction.reply({ content: `❌ Cần **${res.cost}** ${core.currency.emoji} để thanh tẩy (hiện có ${res.bal}).`, flags: MessageFlags.Ephemeral });
      return interaction.reply({
        content: `🕯️ **Thanh tẩy hoàn tất!** (-${res.cost} Coin) — SAN: **${res.character.san}/100**, COR: **${res.character.cor}/100**, HP & SP đã hồi đầy!`
      });
    }

    if (sub === 'faction') {
      const joinId = interaction.options.getString('gia-nhap');
      if (joinId) {
        const res = veil.joinFaction(guildId, userId, joinId);
        return interaction.reply({ content: `${res.faction.emoji} Bạn đã gia nhập **${res.faction.name}**! Đặc quyền: _${res.faction.perk}_` });
      }
      const embed = new EmbedBuilder()
        .setColor(0x0f172a)
        .setTitle('🏛️ Lục Đại Phe Phái — THE VEIL')
        .setDescription(
          data.FACTIONS.map((f) => `${f.emoji} **${f.name}**${char.factionId === f.id ? ' ✅ *(Phe của bạn)*' : ''}\n└ _${f.motto}_ · **Đặc quyền:** ${f.perk}`).join('\n\n')
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'artifacts') {
      const equipId = interaction.options.getInteger('trang-bi-id');
      if (equipId) {
        const res = veil.equipArtifact(guildId, userId, equipId);
        if (res.error === 'NOT_FOUND') return interaction.reply({ content: '❌ Không tìm thấy Quỷ Khí có ID này.', flags: MessageFlags.Ephemeral });
        return interaction.reply({ content: `${res.artifact.emoji} Đã ${res.equipped ? '**trang bị**' : '**tháo**'} Quỷ Khí **${res.artifact.name}**!` });
      }
      const list = veil.getArtifacts(guildId, userId);
      const embed = new EmbedBuilder()
        .setColor(0x7c3aed)
        .setTitle('🏺 Kho Quỷ Khí')
        .setDescription(
          list.length
            ? list.map((r) => {
                const a = data.getArtifact(r.artifactId);
                return `\`ID:${r.id}\` ${a.emoji} **${a.name}** (${a.tierName})${r.equipped ? ' ✅ **[Đang đeo]**' : ''}\n└ ${a.effect} · _Tác dụng phụ: ${a.sideEffect}_`;
              }).join('\n')
            : '_Bạn chưa sở hữu Quỷ Khí nào. Hãy dùng `/veil investigate` để tìm kiếm!_'
        )
        .setFooter({ text: 'Dùng /veil artifacts trang-bi-id:<ID> để trang bị hoặc tháo Quỷ Khí.' });
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'knowledge') {
      const kn = veil.getKnowledgeSummary(guildId, userId);
      const mems = veil.getMemories(guildId, userId);
      const embed = new EmbedBuilder()
        .setColor(0x3b82f6)
        .setTitle('📚 Tri Thức & Ký Ức Phân Mảnh')
        .addFields(
          {
            name: '🧠 5 Nhóm Tri Thức',
            value: kn.map((k) => `${k.emoji} **${k.name}:** ${k.points} điểm — _${k.desc}_`).join('\n'),
            inline: false
          },
          {
            name: '🧩 Ký Ức Phân Mảnh',
            value: mems.map((m) => m.unlocked ? `✅ **${m.title}:** _${m.desc}_` : `🔒 **???** _(Chưa mở khóa)_`).join('\n'),
            inline: false
          }
        );
      return interaction.reply({ embeds: [embed] });
    }

    if (sub === 'quest') {
      const q = data.MAIN_QUEST_CH1;
      const embed = new EmbedBuilder()
        .setColor(0xf59e0b)
        .setTitle(`📜 ${q.title}`)
        .setDescription([
          `**Địa điểm:** ${q.location}`,
          'Trong nhiều ngày, cư dân Phàm Thành liên tục nghe thấy tiếng chuông vang lên lúc 3 giờ sáng dù thành phố không có nhà thờ nào.',
          '',
          q.steps.join('\n'),
          '',
          '**Chọn hướng kết thúc của bạn (Nhân Quả):**'
        ].join('\n'));
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`veil:q1:A:${userId}`).setLabel('A: Niêm phong').setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`veil:q1:B:${userId}`).setLabel('B: Giao phe phái').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`veil:q1:C:${userId}`).setLabel('C: Tự nghiên cứu').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`veil:q1:D:${userId}`).setLabel('D: Tìm sự thật Đêm Không Sao').setStyle(ButtonStyle.Danger)
      );
      return interaction.reply({ embeds: [embed], components: [row] });
    }
  }
};
