'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags
} = require('discord.js');
const eco = require('../../database/economy');
const gzw = require('../../config/core');
const { GZW_COLORS, gzwEmbed } = require('../../services/theme');

const NAME = { rock: '✊ Búa', paper: '✋ Bao', scissors: '✌️ Kéo' };
const BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const KEYS = Object.keys(NAME);

function makeRpsButtons(prefix, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${prefix}:rock`).setLabel('Búa').setEmoji('✊').setStyle(ButtonStyle.Primary).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`${prefix}:scissors`).setLabel('Kéo').setEmoji('✌️').setStyle(ButtonStyle.Danger).setDisabled(disabled),
    new ButtonBuilder().setCustomId(`${prefix}:paper`).setLabel('Bao').setEmoji('✋').setStyle(ButtonStyle.Success).setDisabled(disabled)
  );
}

module.exports = {
  group: 'Giải trí',
  cooldown: 3,
  data: new SlashCommandBuilder()
    .setName('rps')
    .setDescription('Oẳn Tù Tì / Xù Xì (Kéo Búa Bao) bằng nút bấm — Đấu với Bot hoặc Thách đấu cược Coin!')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('chon').setDescription('Ra chiêu nhanh với Bot (bỏ trống để mở bàn bấm nút tương tác)')
      .addChoices({ name: '✊ Búa', value: 'rock' }, { name: '✋ Bao', value: 'paper' }, { name: '✌️ Kéo', value: 'scissors' }))
    .addUserOption((o) => o.setName('doi-thu').setDescription('Thách đấu Xù Xì 1v1 với thành viên khác (bỏ trống = đấu Bot)'))
    .addIntegerOption((o) => o.setName('cuoc').setDescription('Số GZW Coin muốn cược (0 = chơi vui miễn phí, tối đa 1.000.000.000)').setMinValue(0).setMaxValue(1000000000)),

  async execute(interaction, client) {
    const gid = interaction.guildId;
    const uid = interaction.user.id;
    const quickPick = interaction.options?.getString?.('chon') || null;
    const opponent = interaction.options?.getUser?.('doi-thu') || null;
    const bet = interaction.options?.getInteger?.('cuoc') || 0;

    if (opponent) {
      if (opponent.bot || opponent.id === uid) {
        return interaction.reply({ content: '❌ Hãy chọn một thành viên thật khác để thách đấu Xù Xì!', flags: MessageFlags.Ephemeral });
      }
      if (bet > 0) {
        const w1 = eco.getWallet(gid, uid);
        const w2 = eco.getWallet(gid, opponent.id);
        if (w1.balance < bet) return interaction.reply({ content: `❌ Bạn không đủ **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} để đặt cược!`, flags: MessageFlags.Ephemeral });
        if (w2.balance < bet) return interaction.reply({ content: `❌ <@${opponent.id}> không đủ **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} để nhận kèo!`, flags: MessageFlags.Ephemeral });
      }

      const picks = new Map();
      const embed = gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'Đấu Trường Xù Xì • Oẳn Tù Tì 1v1',
        title: '✊ ✌️ ✋ Thách Đấu Oẳn Tù Tì!',
        description: [
          `⚔️ <@${uid}> thách đấu <@${opponent.id}>!`,
          `💰 **Mức cược:** ${bet > 0 ? `**${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : '`Chơi vui giải trí`'}`,
          '',
          '👉 **Cả hai người hãy bấm nút bên dưới để ra chiêu bí mật!** *(Thời gian: 45 giây)*'
        ].join('\n')
      });

      const msg = await interaction.reply({
        content: `<@${opponent.id}>`,
        embeds: [embed],
        components: [makeRpsButtons('rps_pvp', false)],
        allowedMentions: { users: [opponent.id] },
        fetchReply: true
      });

      const collector = msg.createMessageComponentCollector({ componentType: ComponentType.Button, time: 45_000 });
      collector.on('collect', async (btn) => {
        if (btn.user.id !== uid && btn.user.id !== opponent.id) {
          return btn.reply({ content: '👀 Bạn là khán giả của ván đấu này!', flags: MessageFlags.Ephemeral });
        }
        if (picks.has(btn.user.id)) {
          return btn.reply({ content: '✅ Bạn đã ra chiêu bí mật rồi, đang chờ đối thủ!', flags: MessageFlags.Ephemeral });
        }
        const move = btn.customId.split(':')[1];
        picks.set(btn.user.id, move);

        if (picks.size < 2) {
          return btn.reply({ content: `🤫 Bạn đã chọn **${NAME[move]}**! Đang chờ đối thủ ra chiêu...`, flags: MessageFlags.Ephemeral });
        }

        collector.stop('done');
        const m1 = picks.get(uid);
        const m2 = picks.get(opponent.id);
        let winnerId = null;
        if (m1 !== m2) winnerId = BEATS[m1] === m2 ? uid : opponent.id;

        let betNote = '';
        if (winnerId && bet > 0) {
          const loserId = winnerId === uid ? opponent.id : uid;
          if (eco.getWallet(gid, loserId).balance >= bet) {
            const ref = `rps_pvp:${Date.now()}`;
            eco.spendCoins(gid, loserId, bet, 'rps_pvp', `Thua Xù Xì trước ${winnerId}`, `${ref}:loss`);
            eco.addCoins(gid, winnerId, bet, 'rps_pvp', `Thắng Xù Xì trước ${loserId}`, `${ref}:win`);
            betNote = `\n💰 <@${winnerId}> ẵm trọn **+${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}!`;
          }
        }

        return btn.update({
          embeds: [gzwEmbed(client, {
            color: winnerId ? GZW_COLORS.success : GZW_COLORS.gold,
            section: 'Đấu Trường Xù Xì • Kết Quả 1v1',
            title: winnerId ? '🏆 Đã Phân Thắng Bại!' : '🤝 Bất Phân Thắng Bại (Hoà)!',
            description: [
              `• <@${uid}> ra: **${NAME[m1]}**`,
              `• <@${opponent.id}> ra: **${NAME[m2]}**`,
              '',
              winnerId ? `🎉 **Người chiến thắng:** <@${winnerId}>!${betNote}` : '⚖️ Hai bên ra trùng chiêu — không ai mất Coin!'
            ].join('\n')
          })],
          components: [makeRpsButtons('rps_pvp', true)]
        });
      });

      collector.on('end', (_c, reason) => {
        if (reason !== 'done') {
          msg.edit({ components: [makeRpsButtons('rps_pvp', true)] }).catch(() => {});
        }
      });
      return;
    }

    // Chế độ đấu với Bot (hỗ trợ cả chọn nhanh lẫn bấm nút!)
    const resolveVsBot = (me) => {
      const bot = KEYS[Math.floor(Math.random() * 3)];
      const outcome = me === bot ? 'draw' : (BEATS[me] === bot ? 'win' : 'lose');
      let coinLine = '';
      if (bet > 0 && gid) {
        const ref = `rps_bot:${Date.now()}:${uid}`;
        if (outcome === 'win') {
          eco.addCoins(gid, uid, bet, 'rps', 'Thắng Xù Xì với Bot', `${ref}:w`);
          coinLine = `\n💰 Thưởng cược: **+${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;
        } else if (outcome === 'lose') {
          eco.spendCoins(gid, uid, bet, 'rps', 'Thua Xù Xì với Bot', `${ref}:l`);
          coinLine = `\n💸 Mất cược: **-${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}`;
        } else {
          coinLine = '\n⚖️ Hoà — giữ nguyên tiền cược!';
        }
      }
      const label = outcome === 'draw' ? '🤝 Hoà nhau rồi!' : outcome === 'win' ? '🎉 Bạn thắng! Quá đỉnh!' : '🐺 Bot thắng ván này nha!';
      return { bot, outcome, label, coinLine };
    };

    if (bet > 0 && gid && eco.getWallet(gid, uid).balance < bet) {
      return interaction.reply({ content: `❌ Bạn không đủ **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji} trong ví để cược!`, flags: MessageFlags.Ephemeral });
    }

    if (quickPick) {
      const r = resolveVsBot(quickPick);
      return interaction.reply({
        embeds: [gzwEmbed(client, {
          color: r.outcome === 'win' ? GZW_COLORS.success : r.outcome === 'draw' ? GZW_COLORS.gold : GZW_COLORS.danger,
          section: 'Oẳn Tù Tì • Xù Xì Cùng GZW',
          title: r.label,
          description: `Bạn ra: **${NAME[quickPick]}**  ⚡  Bot ra: **${NAME[r.bot]}**${r.coinLine}`
        })]
      });
    }

    const msg = await interaction.reply({
      embeds: [gzwEmbed(client, {
        color: GZW_COLORS.primary,
        section: 'Oẳn Tù Tì • Xù Xì Bằng Nút Bấm',
        title: '✊ ✌️ ✋ Ra Chiêu Nào Bạn Ơi!',
        description: `Bấm một trong 3 nút bên dưới để so tài cùng GZW Bot!${bet > 0 ? `\n💰 **Cược ván này:** **${bet.toLocaleString('vi-VN')}** ${gzw.currency.emoji}` : ''}`
      })],
      components: [makeRpsButtons('rps_bot', false)],
      fetchReply: true
    });

    const collector = msg.createMessageComponentCollector({
      componentType: ComponentType.Button,
      filter: (i) => i.user.id === uid,
      time: 30_000,
      max: 1
    });

    collector.on('collect', async (btn) => {
      if (bet > 0 && gid && eco.getWallet(gid, uid).balance < bet) {
        return btn.update({ content: '❌ Số dư không còn đủ để hoàn tất ván cược.', embeds: [], components: [] });
      }
      const me = btn.customId.split(':')[1];
      const r = resolveVsBot(me);
      return btn.update({
        embeds: [gzwEmbed(client, {
          color: r.outcome === 'win' ? GZW_COLORS.success : r.outcome === 'draw' ? GZW_COLORS.gold : GZW_COLORS.danger,
          section: 'Oẳn Tù Tì • Kết Quả',
          title: r.label,
          description: `Bạn ra: **${NAME[me]}**  ⚡  Bot ra: **${NAME[r.bot]}**${r.coinLine}`
        })],
        components: [makeRpsButtons('rps_bot', true)]
      });
    });

    collector.on('end', (c) => {
      if (c.size === 0) msg.edit({ components: [makeRpsButtons('rps_bot', true)] }).catch(() => {});
    });
  }
};
