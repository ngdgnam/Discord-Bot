'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadChangelog, groupReleasesByDate } = require('../src/services/updateAnnouncer');

test('groupReleasesByDate: gộp nhiều bản cập nhật cùng ngày thành 1 thông báo nối tiếp theo thứ tự thời gian', () => {
  const sample = [
    {
      id: 'v2.32.0',
      version: 'v2.32.0',
      type: 'major',
      date: '22/12/2026',
      title: 'Đợt 3',
      summary: 'Tóm tắt 3',
      added: ['Tính năng C'],
      improved: ['Tối ưu C'],
      fixed: [],
      note: 'Note 3',
      author: 'HQMT • GZW Team'
    },
    {
      id: 'v2.31.0',
      version: 'v2.31.0',
      type: 'feature',
      date: '22/12/2026',
      title: 'Đợt 2',
      summary: 'Tóm tắt 2',
      added: ['Tính năng B'],
      improved: [],
      fixed: ['Fix B'],
      note: 'Note 2',
      author: 'HQMT • GZW Team'
    },
    {
      id: 'v2.30.0',
      version: 'v2.30.0',
      type: 'fix',
      date: '22/12/2026',
      title: 'Đợt 1',
      summary: 'Tóm tắt 1',
      added: ['Tính năng A'],
      improved: [],
      fixed: [],
      note: 'Note 1',
      author: 'HQMT • GZW Team'
    },
    {
      id: 'v2.29.0',
      version: 'v2.29.0',
      type: 'major',
      date: '20/12/2026',
      title: 'Ngày riêng lẻ',
      summary: 'Tóm tắt riêng',
      added: ['Tính năng X'],
      improved: [],
      fixed: [],
      note: 'Note X',
      author: 'HQMT • GZW Team'
    }
  ];

  const grouped = groupReleasesByDate(sample);
  assert.equal(grouped.length, 2);

  // Ngày 22/12/2026 gộp 3 đợt thành 1 mục duy nhất
  const day1 = grouped[0];
  assert.equal(day1.date, '22/12/2026');
  assert.equal(day1.version, 'v2.32.0');
  assert.equal(day1.versionRange, 'v2.30.0 → v2.32.0');
  assert.equal(day1.updateCount, 3);
  assert.equal(day1.type, 'major');
  assert.equal(day1.updates.length, 3);
  assert.deepEqual(day1.updates.map((u) => u.version), ['v2.30.0', 'v2.31.0', 'v2.32.0']);
  assert.deepEqual(day1.updates.map((u) => u.order), [1, 2, 3]);
  assert.equal(day1.added.length, 3);
  assert.equal(day1.improved.length, 1);
  assert.equal(day1.fixed.length, 1);

  // Ngày 20/12/2026 giữ nguyên 1 mục
  const day2 = grouped[1];
  assert.equal(day2.date, '20/12/2026');
  assert.equal(day2.version, 'v2.29.0');
  assert.equal(day2.updateCount, 1);
  assert.equal(day2.title, 'Ngày riêng lẻ');
});

test('groupReleasesByDate: không trùng lặp ngày trên changelog.json thực tế', () => {
  const raw = loadChangelog();
  assert.ok(raw.length > 0, 'changelog.json phải có dữ liệu');

  const grouped = groupReleasesByDate(raw);
  const dates = grouped.map((r) => r.date);
  const uniqueDates = new Set(dates);
  assert.equal(dates.length, uniqueDates.size, 'Mỗi ngày chỉ được xuất hiện đúng 1 lần');

  const dec22 = grouped.find((r) => r.date === '22/12/2026');
  assert.ok(dec22, 'Phải có mục gộp cho ngày 22/12/2026');
  assert.equal(dec22.updateCount, 3);
  assert.equal(dec22.versionRange, 'v2.30.0 → v2.32.0');
});
