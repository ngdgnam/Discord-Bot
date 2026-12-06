(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'dashboardToken';
  const REFRESH_MS = 5000;

  const STATUS_TEXT = {
    online: 'Đang hoạt động bình thường',
    degraded: 'Đang hoạt động nhưng có cảnh báo',
    reconnecting: 'Mất kết nối, đang tự kết nối lại',
    offline: 'Mất kết nối, cần kiểm tra',
    starting: 'Đang khởi động'
  };
  const LEVEL_TEXT = { error: 'Lỗi', warn: 'Cảnh báo', recovered: 'Đã khắc phục', info: 'Thông tin' };
  const REPORT_TEXT = { success: 'Không có lỗi', warn: 'Có cảnh báo', error: 'Có lỗi' };

  let token = '';
  try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch { /* trình duyệt chặn storage */ }

  let timer = null;
  let clockBase = null;
  let allCommands = [];
  let activeGroup = 'ALL';
  let searchQuery = '';

  function renderCommands() {
    const grid = $('cmdGrid');
    const tabs = $('cmdTabs');
    if (!grid || !tabs) return;

    const groups = ['ALL', ...new Set(allCommands.map((c) => c.group || 'Tiện ích'))];
    tabs.replaceChildren();
    for (const g of groups) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tab-btn ${activeGroup === g ? 'active' : ''}`;
      btn.textContent = g === 'ALL' ? `Tất cả (${allCommands.length})` : g;
      btn.addEventListener('click', () => { activeGroup = g; renderCommands(); });
      tabs.appendChild(btn);
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = allCommands.filter((c) => {
      if (activeGroup !== 'ALL' && (c.group || 'Tiện ích') !== activeGroup) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q)
        || c.description.toLowerCase().includes(q)
        || (c.subcommands || []).some((s) => s.toLowerCase().includes(q));
    });

    setText('cmdCountNote', `Hiển thị ${filtered.length} / ${allCommands.length} lệnh đang hoạt động`);
    grid.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Không tìm thấy lệnh phù hợp với từ khoá này.';
      grid.appendChild(empty);
      return;
    }

    for (const cmd of filtered) {
      const card = document.createElement('div');
      card.className = 'cmd-item';
      const head = document.createElement('div');
      head.className = 'cmd-head';
      const nameEl = document.createElement('span');
      nameEl.className = 'cmd-name';
      nameEl.textContent = `/${cmd.name}`;
      const grpEl = document.createElement('span');
      grpEl.className = 'cmd-group';
      grpEl.textContent = cmd.group;
      head.append(nameEl, grpEl);

      const desc = document.createElement('p');
      desc.className = 'cmd-desc';
      desc.textContent = cmd.description;
      card.append(head, desc);

      if (cmd.subcommands && cmd.subcommands.length) {
        const subs = document.createElement('p');
        subs.className = 'cmd-subs';
        subs.textContent = `Sub: ${cmd.subcommands.join(' · ')}`;
        card.appendChild(subs);
      }
      grid.appendChild(card);
    }
  }

  const fmtNumber = (n) => new Intl.NumberFormat('vi-VN').format(n);
  const fmtTime = (ts) => new Date(ts).toLocaleString('vi-VN', { hour12: false });
  const fmtDate = (ts) => new Date(ts).toLocaleDateString('vi-VN');
  const setText = (id, value) => { $(id).textContent = value; };

  function parts(sec) {
    sec = Math.max(0, Math.floor(sec));
    return { h: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60), s: sec % 60 };
  }

  function duration(sec) {
    const { h, m } = parts(sec);
    const d = Math.floor(h / 24);
    if (d) return `${d} ngày ${h % 24} giờ`;
    if (h) return `${h} giờ ${m} phút`;
    if (m) return `${m} phút`;
    return `${Math.floor(sec)} giây`;
  }

  function renderClock() {
    if (!clockBase) return;
    const extra = clockBase.running ? (Date.now() - clockBase.fetchedAt) / 1000 : 0;
    const t = parts(clockBase.totalSec + extra);
    const el = $('clock');
    el.replaceChildren();
    const add = (value, unit) => {
      el.append(document.createTextNode(fmtNumber(value)));
      const small = document.createElement('small');
      small.textContent = unit;
      el.append(small);
    };
    add(t.h, 'giờ');
    add(t.m, 'phút');
    add(t.s, 'giây');
    el.setAttribute('aria-label', `${t.h} giờ ${t.m} phút`);
  }

  function drawTrace(history) {
    const line = $('tracePath');
    const area = $('traceArea');
    const values = history.map((p) => p.ping);
    if (values.length < 2) {
      line.setAttribute('d', '');
      area.setAttribute('d', '');
      setText('traceNote', 'Đang chờ số liệu ping (bot đo mỗi 10 giây).');
      return;
    }
    const top = Math.max(100, ...values);
    const step = 600 / (values.length - 1);
    const pts = values.map((v, i) => [i * step, 100 - (v / top) * 88]);
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    line.setAttribute('d', d);
    area.setAttribute('d', `${d}L600 110L0 110Z`);
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    setText('traceNote', `${values.length} lần đo gần đây: trung bình ${avg}ms, cao nhất ${Math.max(...values)}ms.`);
  }

  function row(parent, label, value, tone) {
    const li = document.createElement('li');
    const a = document.createElement('span');
    a.textContent = label;
    const b = document.createElement('span');
    b.className = `val ${tone || ''}`.trim();
    b.textContent = value;
    li.append(a, b);
    parent.appendChild(li);
  }

  function netText(n) {
    if (!n) return ['Chưa đo', 'muted'];
    if (n.ok) return [`Thông · ${n.ms}ms`, 'ok'];
    return [n.error || `Lỗi (HTTP ${n.status})`, 'bad'];
  }

  function render(data) {
    $('login').hidden = true;
    $('content').hidden = false;

    document.body.dataset.status = data.status;
    document.title = `${STATUS_TEXT[data.status] || 'Tình hình bot'} · ${data.bot ? data.bot.tag : 'GZW Bot'}`;
    setText('botName', data.bot ? data.bot.tag : 'GZW Bot System');
    setText('statusText', STATUS_TEXT[data.status] || data.status);
    const avt = $('botAvatar');
    if (avt && data.bot && data.bot.avatar) {
      avt.src = data.bot.avatar;
      avt.hidden = false;
    }
    if (Array.isArray(data.commandCatalog)) {
      allCommands = data.commandCatalog;
      renderCommands();
    }

    const u = data.uptime;
    clockBase = {
      totalSec: u.totalOnlineSec,
      fetchedAt: Date.now(),
      running: data.status === 'online' || data.status === 'degraded'
    };
    renderClock();
    setText('heroSub', `Phiên hiện tại ${duration(u.processSec)}. Khởi động lần thứ ${fmtNumber(u.bootCount)}, tính từ ${fmtDate(u.firstOnlineAt)}. Số giờ này được sao lưu nên không mất khi bot khởi động lại.`);

    drawTrace(data.pingHistory || []);

    setText('sPing', data.ping === null ? '–' : `${data.ping} ms`);
    setText('sConnected', u.connectedSec ? duration(u.connectedSec) : '–');
    setText('sGuilds', fmtNumber(data.guilds));
    setText('sMembers', fmtNumber(data.members));
    setText('sCommands', fmtNumber(data.commands));
    setText('sMem', `${data.memory.rssMB} MB`);
    setText('sRecoveries', fmtNumber(data.recovery.recoveries));

    const system = $('system');
    system.replaceChildren();
    const [dTxt, dTone] = netText(data.network && data.network.discord);
    const [iTxt, iTone] = netText(data.network && data.network.internet);
    row(system, 'Kết nối tới Discord API', dTxt, dTone);
    row(system, 'Internet', iTxt, iTone);
    row(system, 'Cơ sở dữ liệu', data.database.ok ? 'Bình thường' : 'Lỗi', data.database.ok ? 'ok' : 'bad');

    const b = data.backup;
    if (!b.enabled) row(system, 'Sao lưu dữ liệu', 'Đang tắt', 'muted');
    else if (b.pendingRestore) row(system, 'Sao lưu dữ liệu', 'Đang chờ khôi phục dữ liệu', 'warn');
    else if (b.lastBackupAt) row(system, 'Sao lưu dữ liệu', `${fmtTime(b.lastBackupAt)} · ${b.sizeKB} KB`, b.failures && !b.count ? 'warn' : 'ok');
    else row(system, 'Sao lưu dữ liệu', 'Chưa có bản nào', 'warn');
    if (b.lastRestoreAt) row(system, 'Lần khôi phục gần nhất', fmtTime(b.lastRestoreAt), 'muted');

    row(system, 'Tự sửa lỗi', data.recovery.autoFix ? 'Bật' : 'Tắt', 'muted');
    const w = data.alerts;
    if (!w.webhookConfigured) {
      row(system, 'Thông báo webhook', 'Chưa cấu hình (đặt ERROR_WEBHOOK_URL)', 'warn');
    } else if (w.failing) {
      row(system, 'Thông báo webhook', `Đang lỗi${w.queued ? ` · ${w.queued} tin chờ gửi` : ''}${w.lastError ? ` · ${w.lastError}` : ''}`, 'bad');
    } else {
      row(system, 'Thông báo webhook', `Bật · ${w.sent} đã gửi${w.lastSentAt ? ` · gần nhất ${fmtTime(w.lastSentAt)}` : ''}`, 'ok');
    }
    row(system, 'Node.js', data.node, 'muted');

    const report = $('report');
    if (data.lastReport) {
      const r = data.lastReport;
      report.hidden = false;
      $('reportEmpty').hidden = true;
      report.dataset.level = r.level;
      setText('reportTitle', `${REPORT_TEXT[r.level] || ''} trong ${r.windowMin} phút qua`);
      setText('reportWhen', `${fmtTime(r.at)} · ${r.errors} lỗi, ${r.warnings} cảnh báo, ${r.disconnects} lần mất kết nối`);
      setText('reportNet', [
        r.ping && r.ping.avg !== null ? `Ping trung bình ${r.ping.avg}ms, cao nhất ${r.ping.max}ms.` : '',
        r.lastDisconnectReason ? `Lý do mất kết nối: ${r.lastDisconnectReason}` : ''
      ].filter(Boolean).join(' '));
      const issues = $('reportIssues');
      issues.replaceChildren();
      for (const item of r.issues || []) {
        const li = document.createElement('li');
        li.dataset.level = item.level;
        const p = document.createElement('p');
        p.textContent = `${item.count > 1 ? `×${item.count} ` : ''}${item.message}`;
        li.append(p);
        issues.appendChild(li);
      }
    } else {
      report.hidden = true;
      $('reportEmpty').hidden = false;
    }

    const incidents = $('incidents');
    incidents.replaceChildren();
    if (!data.incidents.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Chưa có sự cố nào kể từ lần khởi động này.';
      incidents.appendChild(li);
    }
    for (const item of data.incidents) {
      const li = document.createElement('li');
      li.dataset.level = item.level;
      const time = document.createElement('time');
      time.dateTime = new Date(item.ts).toISOString();
      time.textContent = `${fmtTime(item.ts)} · ${LEVEL_TEXT[item.level] || item.level}`;
      const p = document.createElement('p');
      p.textContent = item.message;
      li.append(time, p);
      incidents.appendChild(li);
    }

    setText('updated', `Cập nhật lúc ${fmtTime(data.generatedAt)}. Tự làm mới mỗi ${REFRESH_MS / 1000} giây.`);
  }

  function showLogin(message) {
    $('content').hidden = true;
    $('login').hidden = false;
    document.body.dataset.status = 'starting';
    setText('statusText', 'Cần mật khẩu');
    setText('botName', 'Trang này được bảo vệ');
    setText('loginError', message || '');
    $('token').focus();
  }

  async function load() {
    try {
      const res = await fetch('/api/status', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store'
      });
      if (res.status === 401) {
        token = '';
        try { localStorage.removeItem(TOKEN_KEY); } catch { /* bỏ qua */ }
        showLogin($('login').hidden ? '' : 'Mật khẩu chưa đúng, thử lại.');
        return;
      }
      if (res.status === 429) { setText('updated', 'Bạn gửi quá nhiều yêu cầu, trang sẽ thử lại sau ít phút.'); return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      render(await res.json());
    } catch {
      document.body.dataset.status = 'offline';
      setText('statusText', 'Không tải được trạng thái. Bot hoặc máy chủ có thể đang tắt.');
      if (clockBase) clockBase.running = false; // bot không phản hồi: dừng đồng hồ
      renderClock();
    }
  }

  $('login').addEventListener('submit', (event) => {
    event.preventDefault();
    token = $('token').value.trim();
    if (!token) return;
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* bỏ qua */ }
    load();
  });

  if ($('cmdSearch')) {
    $('cmdSearch').addEventListener('input', (event) => {
      searchQuery = event.target.value || '';
      renderCommands();
    });
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

  timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  setInterval(() => { if (!document.hidden) renderClock(); }, 1000);
  load();
})();