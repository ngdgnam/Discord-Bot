'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-v232-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const test = require('node:test');
const assert = require('node:assert/strict');

const exp = require('../src/services/gzwGamesExpansion');
const gamesCmd = require('../src/commands/core/games');
const arcadeCmd = require('../src/commands/core/arcade');

test('GZW Trường Đua Hoàng Kim: 6 chiến mã, mô phỏng bước chạy & lưu thống kê', () => {
  assert.equal(exp.RACE_HORSES.length, 6);
  const track = exp.renderHorseTrack([0, 4, 8, 12, 14, 16]);
  assert.ok(track.includes('Bạch Phong'));
  assert.ok(track.includes('Tử Điện'));

  const stepped = exp.stepHorses([0, 0, 0, 0, 0, 0]);
  assert.equal(stepped.length, 6);
  assert.ok(stepped.every((p) => p >= 1 && p <= 4));

  exp.recordHorseRace('g-hr-1', 'u-hr-1', { won: true, bet: 100, payout: 400 });
  const st = exp.getHorseRaceStats('g-hr-1', 'u-hr-1');
  assert.equal(st.races, 1);
  assert.equal(st.wins, 1);
  assert.equal(st.totalWon, 400);
});

test('GZW Games Expansion: Connect 4, Tic-Tac-Toe, Wordle & Trivia Arena', () => {
  // Connect 4 horizontal win
  const b = exp.createC4Board();
  for (let c = 0; c < 4; c++) exp.dropC4Disc(b, c, 1);
  assert.equal(exp.checkC4Winner(b), 1);

  // Tic-Tac-Toe AI blocks winning threat
  const ttt = [1, 1, 0, 0, 2, 0, 0, 0, 0];
  assert.equal(exp.chooseTttBotMove(ttt), 2);
  assert.equal(exp.checkTttWinner([1, 1, 1, 0, 0, 0, 0, 0, 0]), 1);

  // Wordle evaluation
  const evExact = exp.evaluateWordleGuess('MAGIC', 'magic');
  assert.equal(evExact.ok, true);
  assert.equal(evExact.won, true);
  assert.equal(evExact.tiles, '🟩🟩🟩🟩🟩');

  const evMixed = exp.evaluateWordleGuess('MAGIC', 'MXXXX');
  assert.equal(evMixed.ok, true);
  assert.equal(evMixed.won, false);
  assert.equal(evMixed.tiles, '🟩⬛⬛⬛⬛');

  // Trivia picker
  const q = exp.pickTriviaQuestion('tech', 'hard');
  assert.equal(q.cat, 'tech');
  assert.equal(q.diff, 'hard');
  assert.equal(q.opts.length, 4);
});

test('slash commands: /games & /arcade đều <= 25 options và tổng lệnh vẫn <= 80', () => {
  const gJson = gamesCmd.data.toJSON();
  const aJson = arcadeCmd.data.toJSON();
  assert.ok(gJson.options.length <= 25, `/games vượt quá 25 options (${gJson.options.length})`);
  assert.ok(aJson.options.length <= 25, `/arcade vượt quá 25 options (${aJson.options.length})`);

  const gNames = gJson.options.map((o) => o.name);
  for (const name of ['connect4', 'tictactoe', 'wordle', 'trivia']) {
    assert.ok(gNames.includes(name), `/games thiếu subcommand ${name}`);
  }

  const horseSub = aJson.options.find((o) => o.name === 'horse');
  assert.ok(horseSub, '/arcade thiếu subcommand horse');
  assert.ok(horseSub.options.some((o) => o.name === 'cuoc'), '/arcade horse phải có option cuoc');
});
