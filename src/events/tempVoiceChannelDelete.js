'use strict';

const tempVoice = require('../services/tempVoice');

module.exports = {
  name: 'channelDelete',
  async execute(channel) {
    if (!channel || !channel.id) return;
    try {
      const hub = tempVoice.getHub(channel.id);
      if (hub) {
        tempVoice.deleteHub(channel.id);
        return;
      }
      const temp = tempVoice.getTempChannel(channel.id);
      if (temp) {
        tempVoice.deleteTempChannelRecord(channel.id);
        if (temp.textChannelId && channel.guild) {
          const tc = channel.guild.channels.cache.get(temp.textChannelId)
            || await channel.guild.channels.fetch(temp.textChannelId).catch(() => null);
          if (tc) await tc.delete('GZW TempVoice: phòng voice bị xoá thủ công').catch(() => {});
        }
      }
    } catch { /* bỏ qua */ }
  }
};
