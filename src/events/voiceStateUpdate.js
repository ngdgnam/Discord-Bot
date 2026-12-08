const { onVoiceStateUpdate } = require('../database/activity');
const { handleVoiceStateUpdate } = require('../services/music');

module.exports = {
  name: 'voiceStateUpdate',
  execute(oldState, newState) {
    onVoiceStateUpdate(oldState, newState);
    try { handleVoiceStateUpdate(oldState, newState); } catch { /* bỏ qua */ }
  }
};