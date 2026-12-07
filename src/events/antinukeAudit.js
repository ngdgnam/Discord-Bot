'use strict';

const { Events } = require('discord.js');
const { engine } = require('../services/antinuke');

module.exports = {
  name: Events.GuildAuditLogEntryCreate,
  async execute(auditLogEntry, guild) {
    try {
      if (!guild || !auditLogEntry) return;
      await engine.handleAuditEntry(auditLogEntry, guild);
    } catch (err) {
      console.error('⚠️ [antinuke-audit]', err.message);
    }
  }
};
