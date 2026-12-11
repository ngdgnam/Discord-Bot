'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const tunnel = require('../src/monitor/cloudflareTunnel');

test('cloudflareTunnel.sanitizeToken extracts raw token from full cloudflared install command', () => {
  const sample = 'eyJhIjoiMTIzNDU2Nzg5MCIsInQiOiJhYmNkZWYtMTIzNCIsInMiOiJzZWNyZXR2YWx1ZTEyMzQ1Njc4OTAifQ';
  assert.equal(tunnel.sanitizeToken(`cloudflared.exe service install ${sample}`), sample);
  assert.equal(tunnel.sanitizeToken(`cloudflared tunnel run --token "${sample}"`), sample);
  assert.equal(tunnel.sanitizeToken(`  "${sample}"  `), sample);
  assert.equal(tunnel.sanitizeToken(''), '');
});

test('cloudflareTunnel exports expected lifecycle methods and status', () => {
  assert.equal(typeof tunnel.start, 'function');
  assert.equal(typeof tunnel.stop, 'function');
  assert.equal(typeof tunnel.resolveBinary, 'function');
  assert.equal(typeof tunnel.getStatus, 'function');
  const st = tunnel.getStatus();
  assert.equal(typeof st.state, 'string');
  assert.equal(typeof st.running, 'boolean');
});
