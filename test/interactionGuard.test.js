'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { MessageFlags } = require('discord.js');
const { armAutoDefer, isEphemeral, delayFor } = require('../src/services/interactionGuard');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakeInteraction({ age = 0 } = {}) {
  const calls = [];
  const it = {
    commandName: 'test',
    createdTimestamp: Date.now() - age,
    replied: false,
    deferred: false,
    calls,
    async reply(o) { calls.push(['reply', o]); this.replied = true; },
    async deferReply(o) { calls.push(['deferReply', o]); this.deferred = true; },
    async editReply(o) { calls.push(['editReply', o]); this.replied = true; },
    async deleteReply() { calls.push(['deleteReply']); },
    async followUp(o) { calls.push(['followUp', o]); }
  };
  return it;
}

test('isEphemeral nhận cả flags số và ephemeral:true', () => {
  assert.equal(isEphemeral({ flags: MessageFlags.Ephemeral }), true);
  assert.equal(isEphemeral({ ephemeral: true }), true);
  assert.equal(isEphemeral({ content: 'x' }), false);
});

test('delayFor trừ đi tuổi của interaction, bỏ qua đồng hồ lệch', () => {
  const now = Date.now();
  assert.equal(delayFor({ createdTimestamp: now - 1000 }, now), 1200);
  assert.equal(delayFor({ createdTimestamp: now + 5000 }, now), 2200);
  assert.equal(delayFor({ createdTimestamp: now - 2150 }, now), 150);
});

test('lệnh trả lời nhanh: không tự defer', async () => {
  const it = fakeInteraction();
  const disarm = armAutoDefer(it);
  await it.reply({ content: 'hi' });
  disarm();
  assert.deepEqual(it.calls.map((c) => c[0]), ['reply']);
});

test('lệnh chậm: tự defer rồi reply thành editReply', async () => {
  const it = fakeInteraction({ age: 2100 }); // còn ~150ms
  armAutoDefer(it);
  await sleep(300);
  await it.reply({ content: 'chậm', fetchReply: true });
  assert.deepEqual(it.calls.map((c) => c[0]), ['deferReply', 'editReply']);
  assert.deepEqual(it.calls[1][1], { content: 'chậm' });
});

test('lệnh chậm trả lời ẩn: xoá tin công khai, gửi followUp ẩn', async () => {
  const it = fakeInteraction({ age: 2100 });
  armAutoDefer(it);
  await sleep(300);
  await it.reply({ content: 'bí mật', flags: MessageFlags.Ephemeral });
  assert.deepEqual(it.calls.map((c) => c[0]), ['deferReply', 'deleteReply', 'followUp']);
  assert.equal(it.calls[2][1].flags, MessageFlags.Ephemeral);
});

test('lệnh tự deferReply sau khi đã bị tự defer: không gọi lại', async () => {
  const it = fakeInteraction({ age: 2100 });
  armAutoDefer(it);
  await sleep(300);
  await it.deferReply();
  await it.editReply({ content: 'ok' });
  assert.deepEqual(it.calls.map((c) => c[0]), ['deferReply', 'editReply']);
});

test('keepAlive: rút origin công khai từ header, bỏ qua địa chỉ nội bộ', () => {
  const { originFromRequest } = require('../src/services/keepAlive');
  const req = (headers) => ({ headers, socket: {} });
  assert.equal(originFromRequest(req({ host: 'gzw.example.com', 'x-forwarded-proto': 'https' })), 'https://gzw.example.com');
  assert.equal(originFromRequest(req({ host: 'localhost:3000' })), null);
  assert.equal(originFromRequest(req({ host: '127.0.0.1' })), null);
  assert.equal(originFromRequest(req({ host: 'evil.com/path' })), null);
});
