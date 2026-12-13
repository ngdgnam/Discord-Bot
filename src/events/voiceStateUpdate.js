const { onVoiceStateUpdate } = require('../database/activity');
const { handleVoiceStateUpdate: handleMusicVoiceStateUpdate } = require('../services/music');
const { handleVoiceStateUpdate: handleTempVoiceStateUpdate } = require('../services/tempVoice');
const statbot = require('../services/statbot');

module.exports = {
  name: 'voiceStateUpdate',
  execute(oldState, newState) {
    onVoiceStateUpdate(oldState, newState);
    try { statbot.onVoiceUpdate(oldState, newState); } catch { /* bỏ qua */ }
    try { handleMusicVoiceStateUpdate(oldState, newState); } catch { /* bỏ qua */ }
    Promise.resolve(handleTempVoiceStateUpdate(oldState, newState)).catch((err) => {
      console.error('⚠️ [TempVoice] voiceStateUpdate error:', err?.message || err);
    });
  }
};