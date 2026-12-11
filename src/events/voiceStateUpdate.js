const { onVoiceStateUpdate } = require('../database/activity');
const { handleVoiceStateUpdate: handleMusicVoiceStateUpdate } = require('../services/music');
const { handleVoiceStateUpdate: handleTempVoiceStateUpdate } = require('../services/tempVoice');

module.exports = {
  name: 'voiceStateUpdate',
  execute(oldState, newState) {
    onVoiceStateUpdate(oldState, newState);
    try { handleMusicVoiceStateUpdate(oldState, newState); } catch { /* bỏ qua */ }
    Promise.resolve(handleTempVoiceStateUpdate(oldState, newState)).catch((err) => {
      console.error('⚠️ [TempVoice] voiceStateUpdate error:', err?.message || err);
    });
  }
};