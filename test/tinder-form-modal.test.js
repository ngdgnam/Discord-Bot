'use strict';

const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.GZW_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gzw-tinder-modal-')), 'bot.sqlite');
process.env.ERROR_WEBHOOK_URL = '';
process.env.BACKUP_WEBHOOK_URL = '';

const social = require('../src/services/social');

test('Tinder Hồ sơ Hẹn Duyên modal builds 5 Label components including 3 FileUpload photo slots', () => {
  const modal = social.buildDatingFormModal('dating:profilemodal', null);
  const json = modal.toJSON();
  assert.equal(json.title, 'Hồ sơ Hẹn Duyên');
  assert.equal(json.components.length, 5);
  // 2 TextInput (type 4) + 3 FileUpload (type 19) wrapped in Label (type 18)
  assert.equal(json.components[0].type, 18);
  assert.equal(json.components[0].component.type, 4);
  assert.equal(json.components[1].type, 18);
  assert.equal(json.components[1].component.type, 4);
  for (const idx of [2, 3, 4]) {
    assert.equal(json.components[idx].type, 18);
    assert.equal(json.components[idx].component.type, 19);
    assert.equal(json.components[idx].component.max_values, 1);
  }
});

test('parseDatingInfoBlock parses Mục đích, Sở thích, Giới thiệu, Câu mở đầu & Ảnh: bo', () => {
  const parsed = social.parseDatingInfoBlock([
    'Mục đích: Hẹn hò',
    'Sở thích: TFT, Cà phê, Nghe nhạc',
    'Giới thiệu: Thích nói chuyện đêm khuya và đi dạo',
    'Câu mở đầu: Bạn thích uống trà sữa vị gì?',
    'Ảnh: bo'
  ].join('\n'));

  assert.equal(parsed.lookingFor, 'dating');
  assert.equal(parsed.interests, 'TFT, Cà phê, Nghe nhạc');
  assert.ok(parsed.bio.includes('Thích nói chuyện đêm khuya'));
  assert.ok(parsed.bio.includes('Câu mở đầu:'));
  assert.equal(parsed.clearPhotos, true);
});
