'use strict';

const { Events } = require('discord.js');
const { handleMemberJoin } = require('../services/antinuke');

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member) {
    try {
      if (!member?.guild) return;
      await handleMemberJoin(member);
    } catch (err) {
      console.error('⚠️ [antinuke-raid]', err.message);
    }
  }
};
