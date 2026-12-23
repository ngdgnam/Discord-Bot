(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'dashboardToken';
  const SESSION_KEY = 'gzwPanelSession';
  const OWNER_KEY = 'gzwOwnerId';
  const REFRESH_MS = 5000;

  // Nhận link đăng nhập nhanh từ lệnh /dashboard (?session=...) rồi xoá tham số khỏi thanh địa chỉ
  try {
    const u = new URL(window.location.href);
    const qsSess = u.searchParams.get('session');
    if (qsSess && qsSess.startsWith('gzw_')) {
      sessionStorage.setItem(SESSION_KEY, qsSess);
      u.searchParams.delete('session');
      window.history.replaceState({}, document.title, u.pathname + (u.search || '') + (u.hash || '#manage'));
    }
  } catch { /* bỏ qua */ }

  const STATUS_TEXT = {
    online: 'Đang hoạt động bình thường',
    degraded: 'Hoạt động nhưng có cảnh báo',
    reconnecting: 'Mất kết nối, đang tự kết nối lại',
    rate_limited: 'Đang chờ giới hạn phiên Discord',
    offline: 'Mất kết nối, cần kiểm tra',
    starting: 'Đang khởi động hệ thống'
  };
  const CHIP_TEXT = {
    online: 'Trực tuyến',
    degraded: 'Cảnh báo',
    reconnecting: 'Kết nối lại',
    rate_limited: 'Chờ reset',
    offline: 'Ngoại tuyến',
    starting: 'Khởi động'
  };
  const LEVEL_TEXT = { error: 'Lỗi', warn: 'Cảnh báo', recovered: 'Đã khắc phục', info: 'Thông tin' };
  const REPORT_TEXT = { success: 'Không có lỗi', warn: 'Có cảnh báo', error: 'Có lỗi' };
  const GROUP_ICONS = {
    Minigame: '🎮',
    'Giải trí': '🎲',
    'Cộng đồng': '💘',
    'Cộng đồng (Quản trị)': '⚙️',
    'GZW CORE': '🪙',
    'GZW CORE (Quản trị)': '👑',
    'Tiện ích': '🛠️',
    'Quản trị': '🛡️'
  };

  let token = '';
  let ownerId = '';

  function getActiveAuthToken() {
    try {
      const s = sessionStorage.getItem(SESSION_KEY);
      if (s) return s;
    } catch { /* bỏ qua */ }
    try {
      const saved = localStorage.getItem(TOKEN_KEY);
      if (saved) return saved;
    } catch { /* bỏ qua */ }
    return token || '';
  }

  token = getActiveAuthToken();
  try { ownerId = localStorage.getItem(OWNER_KEY) || ''; } catch { /* bỏ qua */ }
  window.__GZW_AUTH = {
    getToken: getActiveAuthToken,
    getOwnerId: () => ownerId,
    setToken: (t, isSession = false, nextOwnerId = '') => {
      token = String(t || '').trim();
      ownerId = String(nextOwnerId || '').trim();
      try {
        if (isSession) sessionStorage.setItem(SESSION_KEY, token);
        else localStorage.setItem(TOKEN_KEY, token);
        if (ownerId) localStorage.setItem(OWNER_KEY, ownerId);
        else localStorage.removeItem(OWNER_KEY);
      } catch { /* bỏ qua */ }
      window.dispatchEvent(new CustomEvent('gzw:auth-changed'));
    },
    clear: () => {
      token = '';
      ownerId = '';
      try { sessionStorage.removeItem(SESSION_KEY); } catch { /* bỏ qua */ }
      try { localStorage.removeItem(TOKEN_KEY); } catch { /* bỏ qua */ }
      try { localStorage.removeItem(OWNER_KEY); } catch { /* bỏ qua */ }
      window.dispatchEvent(new CustomEvent('gzw:auth-changed'));
    },
    reloadStatus: () => load()
  };

  let clockBase = null;
  let allCommands = [];
  let activeGroup = 'ALL';
  let searchQuery = '';
  let viewMode = 'accordion'; // 'accordion' | 'grid'
  const openAccordions = new Set();
  let hasInitialAccordionOpen = false;

  const fmtNumber = (n) => new Intl.NumberFormat('vi-VN').format(Number(n || 0));
  const fmtTime = (ts) => new Date(ts).toLocaleString('vi-VN', { hour12: false });
  const fmtDate = (ts) => new Date(ts).toLocaleDateString('vi-VN');
  const setText = (id, value) => {
    const elNode = $(id);
    if (elNode) elNode.textContent = value;
  };
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'style') node.setAttribute('style', v);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    for (const child of children) {
      if (child == null) continue;
      node.append(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  // --- Preloader fadeout ---
  function hideLoader() {
    const loader = $('loader');
    if (!loader || loader.classList.contains('done')) return;
    loader.classList.add('done');
    setTimeout(() => { loader.remove(); }, 500);
  }
  window.addEventListener('DOMContentLoaded', () => { setTimeout(hideLoader, 450); });
  setTimeout(hideLoader, 1600);

  // --- Scroll animations, sticky nav & scroll-to-top ---
  function initUiInteractions() {
    const navbar = $('navbar');
    const scrollTopBtn = $('scrollTopBtn');
    const menuToggle = $('menuToggle');
    const mobileMenu = $('mobileMenu');
    const menuIconPath = $('menuIconPath');

    const onScroll = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      if (navbar) navbar.classList.toggle('scrolled', y > 24);
      if (scrollTopBtn) scrollTopBtn.classList.toggle('show', y > 420);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (scrollTopBtn) {
      scrollTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }

    if (menuToggle && mobileMenu) {
      const closeMobile = () => {
        mobileMenu.classList.remove('open');
        menuToggle.setAttribute('aria-expanded', 'false');
        if (menuIconPath) menuIconPath.setAttribute('d', 'M4 6h16M4 12h16M4 18h16');
      };
      menuToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = mobileMenu.classList.toggle('open');
        menuToggle.setAttribute('aria-expanded', String(isOpen));
        if (menuIconPath) {
          menuIconPath.setAttribute('d', isOpen ? 'M6 18L18 6M6 6l12 12' : 'M4 6h16M4 12h16M4 18h16');
        }
      });
      mobileMenu.querySelectorAll('a').forEach((a) => a.addEventListener('click', closeMobile));
      document.addEventListener('click', (e) => {
        if (mobileMenu.classList.contains('open') && !mobileMenu.contains(e.target) && !menuToggle.contains(e.target)) {
          closeMobile();
        }
      });
    }

    // Reveal on scroll
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            io.unobserve(entry.target);
          }
        }
      }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
      document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
    } else {
      document.querySelectorAll('.reveal').forEach((el) => el.classList.add('visible'));
    }

    // Command view switcher
    const accBtn = $('viewAccBtn');
    const gridBtn = $('viewGridBtn');
    if (accBtn && gridBtn) {
      const switchTo = (mode) => {
        viewMode = mode;
        accBtn.classList.toggle('active', mode === 'accordion');
        gridBtn.classList.toggle('active', mode === 'grid');
        renderCommands();
      };
      accBtn.addEventListener('click', () => switchTo('accordion'));
      gridBtn.addEventListener('click', () => switchTo('grid'));
    }

    // Logout button
    const logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        const cur = getActiveAuthToken();
        if (cur && cur.startsWith('gzw_')) {
          fetch('/api/manage/logout', { method: 'POST', headers: { Authorization: `Bearer ${cur}` } }).catch(() => {});
        }
        window.__GZW_AUTH.clear();
        logoutBtn.hidden = true;
        load();
      });
    }

    // Manual refresh button
    const refreshBtn = $('refreshNowBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        refreshBtn.textContent = 'Đang tải...';
        load().finally(() => { refreshBtn.textContent = 'Làm mới'; });
      });
    }
  }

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
    if (!el) return;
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
    if (!line || !area) return;
    const values = (history || []).map((p) => p.ping).filter((v) => typeof v === 'number' && v >= 0);
    if (values.length < 2) {
      line.setAttribute('d', '');
      area.setAttribute('d', '');
      setText('traceNote', 'Đang chờ số liệu ping (bot đo mỗi 10 giây).');
      return;
    }
    const top = Math.max(100, ...values);
    const step = 600 / (values.length - 1);
    const pts = values.map((v, i) => [i * step, 100 - (v / top) * 86]);
    const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    line.setAttribute('d', d);
    area.setAttribute('d', `${d}L600 110L0 110Z`);
    const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
    const min = Math.min(...values);
    const max = Math.max(...values);
    setText('traceNote', `${values.length} mẫu gần nhất • Trung bình ${avg}ms • Thấp nhất ${min}ms • Cao nhất ${max}ms`);
  }

  function showQuickToast(msg) {
    const toast = $('panelToast');
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(showQuickToast._t);
    showQuickToast._t = setTimeout(() => toast.classList.remove('show'), 2000);
  }

  function copyCmdText(text, btnEl) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    showQuickToast(`Đã sao chép: ${text}`);
    if (btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = '✓ Đã chép';
      btnEl.classList.add('copied');
      setTimeout(() => {
        btnEl.textContent = prev;
        btnEl.classList.remove('copied');
      }, 1400);
    }
  }

  function buildCommandCard(cmd) {
    const card = document.createElement('div');
    card.className = 'cmd-item';

    const main = document.createElement('div');
    main.className = 'cmd-main';

    const head = document.createElement('div');
    head.className = 'cmd-head';

    const nameEl = document.createElement('span');
    nameEl.className = 'cmd-name';
    nameEl.textContent = `/${cmd.name}`;

    const permEl = document.createElement('span');
    const isAdmin = cmd.permission === 'Quản trị';
    permEl.className = `perm-badge ${isAdmin ? 'admin' : ''}`.trim();
    permEl.textContent = cmd.permission || 'Mọi người';

    head.append(nameEl, permEl);

    const desc = document.createElement('p');
    desc.className = 'cmd-desc';
    desc.textContent = cmd.description || 'Lệnh tương tác trên GZW Bot.';
    main.append(head, desc);

    if (Array.isArray(cmd.subcommands) && cmd.subcommands.length) {
      const subsWrap = document.createElement('div');
      subsWrap.className = 'cmd-subs';
      for (const s of cmd.subcommands.slice(0, 10)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'sub-chip';
        chip.textContent = s;
        chip.title = `Bấm để sao chép /${cmd.name} ${s}`;
        chip.addEventListener('click', () => copyCmdText(`/${cmd.name} ${s}`));
        subsWrap.appendChild(chip);
      }
      if (cmd.subcommands.length > 10) {
        const more = document.createElement('span');
        more.className = 'sub-chip sub-chip-more';
        more.textContent = `+${cmd.subcommands.length - 10}`;
        subsWrap.appendChild(more);
      }
      main.appendChild(subsWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'cmd-actions';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'cmd-copy-btn';
    copyBtn.textContent = '📋 Sao chép';
    copyBtn.addEventListener('click', () => copyCmdText(`/${cmd.name}`, copyBtn));
    actions.appendChild(copyBtn);

    card.append(main, actions);
    return card;
  }

  function renderCommands() {
    const accEl = $('cmdAccordion');
    const gridEl = $('cmdGrid');
    const tabsEl = $('cmdTabs');
    if (!accEl || !gridEl || !tabsEl) return;

    const groups = ['ALL', ...new Set(allCommands.map((c) => c.group || 'Tiện ích'))];
    tabsEl.replaceChildren();
    for (const g of groups) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `tab-btn ${activeGroup === g ? 'active' : ''}`;
      btn.textContent = g === 'ALL' ? `Tất cả (${allCommands.length})` : `${GROUP_ICONS[g] || '📁'} ${g}`;
      btn.addEventListener('click', () => {
        activeGroup = g;
        if (g !== 'ALL') openAccordions.add(g);
        renderCommands();
      });
      tabsEl.appendChild(btn);
    }

    const q = searchQuery.trim().toLowerCase();
    const filtered = allCommands.filter((c) => {
      if (activeGroup !== 'ALL' && (c.group || 'Tiện ích') !== activeGroup) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q)
        || (c.description || '').toLowerCase().includes(q)
        || (c.group || '').toLowerCase().includes(q)
        || (c.subcommands || []).some((s) => s.toLowerCase().includes(q));
    });

    setText('cmdCountNote', `Hiển thị ${filtered.length} / ${allCommands.length} lệnh đang hoạt động trực tiếp trên bot`);

    const useGrid = viewMode === 'grid';
    accEl.hidden = useGrid;
    gridEl.hidden = !useGrid;

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'empty';
      empty.textContent = 'Không tìm thấy lệnh phù hợp với từ khoá này.';
      if (useGrid) { gridEl.replaceChildren(empty); }
      else { accEl.replaceChildren(empty); }
      return;
    }

    if (useGrid) {
      gridEl.replaceChildren();
      for (const cmd of filtered) gridEl.appendChild(buildCommandCard(cmd));
      return;
    }

    // Accordion mode (inspired by template)
    const grouped = new Map();
    for (const cmd of filtered) {
      const g = cmd.group || 'Tiện ích';
      if (!grouped.has(g)) grouped.set(g, []);
      grouped.get(g).push(cmd);
    }

    if (!hasInitialAccordionOpen && grouped.size) {
      const firstKey = grouped.keys().next().value;
      if (firstKey) openAccordions.add(firstKey);
      hasInitialAccordionOpen = true;
    }

    accEl.replaceChildren();
    for (const [groupName, list] of grouped.entries()) {
      const isOpen = Boolean(q) || activeGroup !== 'ALL' || openAccordions.has(groupName);
      const wrap = document.createElement('div');
      wrap.className = `acc-group ${isOpen ? 'open' : ''}`.trim();

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'acc-trigger';
      trigger.setAttribute('aria-expanded', String(isOpen));

      const left = document.createElement('div');
      left.className = 'acc-left';
      const ico = document.createElement('div');
      ico.className = 'acc-ico';
      ico.textContent = GROUP_ICONS[groupName] || '📁';
      const title = document.createElement('span');
      title.className = 'acc-title';
      title.textContent = groupName;
      const count = document.createElement('span');
      count.className = 'acc-count';
      count.textContent = `${list.length} lệnh`;
      left.append(ico, title, count);

      const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      arrow.setAttribute('class', 'acc-arrow');
      arrow.setAttribute('viewBox', '0 0 24 24');
      arrow.setAttribute('fill', 'none');
      arrow.setAttribute('stroke', 'currentColor');
      arrow.setAttribute('stroke-width', '2.2');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      path.setAttribute('d', 'M19 9l-7 7-7-7');
      arrow.appendChild(path);

      trigger.append(left, arrow);
      trigger.addEventListener('click', () => {
        const nowOpen = wrap.classList.toggle('open');
        trigger.setAttribute('aria-expanded', String(nowOpen));
        if (nowOpen) openAccordions.add(groupName);
        else openAccordions.delete(groupName);
      });

      const body = document.createElement('div');
      body.className = 'acc-body';
      for (const cmd of list) body.appendChild(buildCommandCard(cmd));

      wrap.append(trigger, body);
      accEl.appendChild(wrap);
    }
  }

  function openChangelogModal(rel, typeLabel) {
    const modal = $('changelogModal');
    if (!modal) return;
    const isMulti = Array.isArray(rel.updates) && rel.updates.length > 1;
    setText('relModalVer', rel.versionRange || rel.version || rel.id || 'Update');
    setText('relModalType', isMulti ? `${rel.updates.length} đợt cập nhật` : (typeLabel || 'Cập nhật'));
    setText('relModalDate', `${rel.author || 'HQMT • GZW Team'} • ${rel.date || ''}`);
    setText('relModalTitle', rel.title || 'Cập nhật hệ thống GZW');
    setText(
      'relModalSummary',
      isMulti
        ? `Tổng hợp ${rel.updates.length} đợt cập nhật trong ngày ${rel.date || ''}, được ghi nối tiếp vào cùng một thông báo:`
        : (rel.summary || '')
    );

    const content = $('relModalContent');
    if (content) {
      content.replaceChildren();
      const addBucket = (parent, heading, items) => {
        if (!Array.isArray(items) || !items.length) return;
        const box = document.createElement('div');
        box.className = 'rel-bucket';
        const h4 = document.createElement('h4');
        h4.textContent = heading;
        const ul = document.createElement('ul');
        for (const text of items) {
          const li = document.createElement('li');
          li.textContent = text;
          ul.appendChild(li);
        }
        box.append(h4, ul);
        parent.appendChild(box);
      };

      if (isMulti) {
        for (const sub of rel.updates) {
          const section = document.createElement('div');
          section.className = 'rel-sub-release';

          const head = document.createElement('div');
          head.className = 'rel-sub-head';
          const stepBadge = document.createElement('span');
          stepBadge.className = 'tag rel-count-tag';
          stepBadge.textContent = `Đợt ${sub.order || 1}`;
          const verBadge = document.createElement('span');
          verBadge.className = 'rel-ver';
          verBadge.textContent = sub.version || sub.id || 'Update';
          head.append(stepBadge, verBadge);
          section.appendChild(head);

          if (sub.title) {
            const subTitle = document.createElement('h4');
            subTitle.className = 'rel-sub-title';
            subTitle.textContent = sub.title;
            section.appendChild(subTitle);
          }

          if (sub.summary) {
            const subSum = document.createElement('p');
            subSum.className = 'rel-sub-summary';
            subSum.textContent = sub.summary;
            section.appendChild(subSum);
          }

          addBucket(section, '🆕 Có gì mới', sub.added);
          addBucket(section, '⚙️ Cải thiện & Tối ưu', sub.improved);
          addBucket(section, '🛠️ Đã sửa lỗi', sub.fixed);

          if (sub.note) {
            const subNote = document.createElement('div');
            subNote.className = 'rel-sub-note';
            subNote.textContent = `💡 ${sub.note}`;
            section.appendChild(subNote);
          }

          content.appendChild(section);
        }
      } else {
        addBucket(content, '🆕 Có gì mới', rel.added);
        addBucket(content, '⚙️ Cải thiện & Tối ưu', rel.improved);
        addBucket(content, '🛠️ Đã sửa lỗi', rel.fixed);
      }
    }

    const noteEl = $('relModalNote');
    if (noteEl) {
      if (!isMulti && rel.note) {
        noteEl.textContent = `💡 ${rel.note}`;
        noteEl.hidden = false;
      } else {
        noteEl.hidden = true;
      }
    }

    modal.hidden = false;
    if (!modal._bound) {
      modal._bound = true;
      const close = () => { modal.hidden = true; };
      $('relModalClose')?.addEventListener('click', close);
      modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) close(); });
    }
  }

  function renderChangelog(releases) {
    const container = $('changelogList');
    if (!container) return;
    container.replaceChildren();
    if (!Array.isArray(releases) || !releases.length) {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Chưa có nhật ký cập nhật nào.';
      container.appendChild(p);
      return;
    }

    const typeLabels = {
      major: 'Bản cập nhật lớn',
      feature: 'Tính năng mới',
      fix: 'Bản vá lỗi',
      maintenance: 'Tối ưu hệ thống'
    };

    for (const rel of releases) {
      const isMulti = Number(rel.updateCount || 0) > 1;
      const card = document.createElement('article');
      card.className = 'card spotlight-card rel-card rel-card-compact';
      card.dataset.type = rel.type || 'feature';

      const top = document.createElement('div');
      top.className = 'rel-top';
      const badges = document.createElement('div');
      badges.className = 'rel-badges';

      const ver = document.createElement('span');
      ver.className = 'rel-ver';
      ver.textContent = rel.versionRange || rel.version || rel.id || 'Update';

      const typeLabel = typeLabels[rel.type] || 'Cập nhật';
      const typeTag = document.createElement('span');
      typeTag.className = 'tag';
      typeTag.textContent = typeLabel;

      badges.append(ver, typeTag);
      if (isMulti) {
        const countTag = document.createElement('span');
        countTag.className = 'tag rel-count-tag';
        countTag.textContent = `${rel.updateCount} đợt`;
        badges.appendChild(countTag);
      }

      const dateEl = document.createElement('span');
      dateEl.className = 'rel-date';
      dateEl.textContent = rel.date || '';

      top.append(badges, dateEl);

      const h3 = document.createElement('h3');
      h3.className = 'rel-title';
      h3.textContent = rel.title || 'Cập nhật hệ thống GZW';

      card.append(top, h3);

      if (rel.summary) {
        const sum = document.createElement('p');
        sum.className = 'rel-summary';
        sum.textContent = rel.summary;
        card.appendChild(sum);
      }

      const foot = document.createElement('div');
      foot.className = 'rel-foot';

      const stats = document.createElement('div');
      stats.className = 'rel-mini-stats';
      const nAdd = Array.isArray(rel.added) ? rel.added.length : 0;
      const nImp = Array.isArray(rel.improved) ? rel.improved.length : 0;
      const nFix = Array.isArray(rel.fixed) ? rel.fixed.length : 0;
      const statParts = [];
      if (isMulti) statParts.push(`${rel.updateCount} đợt`);
      if (nAdd) statParts.push(`+${nAdd} mới`);
      if (nImp) statParts.push(`${nImp} tối ưu`);
      if (nFix) statParts.push(`${nFix} sửa lỗi`);
      stats.textContent = statParts.join(' · ') || (rel.author || 'HQMT • GZW Team');

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'rel-more-btn';
      moreBtn.textContent = 'Xem thêm ↗';
      moreBtn.addEventListener('click', () => openChangelogModal(rel, typeLabel));

      foot.append(stats, moreBtn);
      card.appendChild(foot);
      container.appendChild(card);
    }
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
    if ($('loginWrap')) $('loginWrap').hidden = true;
    if ($('content')) $('content').hidden = false;
    if ($('logoutBtn')) $('logoutBtn').hidden = !Boolean(getActiveAuthToken() && (data.tokenRequired || data.canManage));

    document.body.dataset.status = data.status;

    const botLabel = data.bot ? (data.bot.username || data.bot.tag || 'GZW Bot') : 'GZW Bot';
    setText('botName', botLabel);
    setText('heroBotTag', data.bot ? data.bot.tag : 'GZW Bot');
    setText('statusText', STATUS_TEXT[data.status] || data.status);
    setText('liveChipText', CHIP_TEXT[data.status] || data.status);
    setText('heroNodeMeta', `Node ${data.node || ''} • RAM ${data.memory?.rssMB ?? 0} MB`);
    if (data.version) {
      setText('versionBadge', data.version);
      setText('connectVersion', data.version);
    }

    // Avatar sync (tự đồng bộ logo bot cho sidebar, hero, navbar & footer khi bot đổi avatar)
    if (data.bot && data.bot.avatar) {
      const pairs = [
        ['botAvatar', 'botAvatarFallback'],
        ['heroAvatar', 'heroAvatarFallback'],
        ['navBotAvatar', 'navBotFallback'],
        ['footerBotAvatar', 'footerBotFallback']
      ];
      for (const [imgId, fbId] of pairs) {
        const av = $(imgId);
        const fb = $(fbId);
        if (av) { av.src = data.bot.avatar; av.hidden = false; }
        if (fb) fb.hidden = true;
      }
    }

    // Links
    if (data.bot && data.bot.inviteUrl) {
      if ($('heroInviteBtn')) $('heroInviteBtn').href = data.bot.inviteUrl;
      if ($('footerInviteLink')) $('footerInviteLink').href = data.bot.inviteUrl;
    }
    if (data.community && data.community.inviteUrl) {
      if ($('navInviteBtn')) $('navInviteBtn').href = data.community.inviteUrl;
      if ($('heroDiscordBtn')) $('heroDiscordBtn').href = data.community.inviteUrl;
      if ($('connectDiscordBtn')) $('connectDiscordBtn').href = data.community.inviteUrl;
    }

    // Commands
    if (Array.isArray(data.commandCatalog)) {
      const changed = data.commandCatalog.length !== allCommands.length;
      allCommands = data.commandCatalog;
      if (changed || !$('cmdTabs')?.childElementCount) renderCommands();
    }

    // Changelog
    if (Array.isArray(data.changelog) && !$('changelogList')?.childElementCount) {
      renderChangelog(data.changelog);
    }

    // Uptime & Clock
    const u = data.uptime || { processSec: 0, connectedSec: 0, totalOnlineSec: 0, firstOnlineAt: Date.now(), bootCount: 1 };
    clockBase = {
      totalSec: u.totalOnlineSec,
      fetchedAt: Date.now(),
      running: data.status === 'online' || data.status === 'degraded'
    };
    renderClock();
    setText('heroSub', `Phiên hiện tại ${duration(u.processSec)} • Khởi động lần #${fmtNumber(u.bootCount)} từ ${fmtDate(u.firstOnlineAt)}.`);

    drawTrace(data.pingHistory || []);

    const pingText = data.ping === null ? '–' : `${data.ping} ms`;
    setText('sPing', pingText);
    setText('heroPing', pingText);
    setText('sConnected', u.connectedSec ? duration(u.connectedSec) : '–');
    setText('sGuilds', fmtNumber(data.guilds));
    setText('heroGuilds', fmtNumber(data.guilds));
    setText('sMembers', fmtNumber(data.members));
    setText('heroMembers', fmtNumber(data.members));
    setText('connectMembers', fmtNumber(data.members));
    setText('connectChannels', `${fmtNumber(data.community?.channels || 0)} kênh`);
    setText('sCommands', fmtNumber(data.commands));
    setText('heroCommands', fmtNumber(data.commands));
    setText('sMem', `${data.memory?.rssMB ?? 0} MB`);
    setText('sRecoveries', fmtNumber(data.recovery?.recoveries || 0));
    const shardOk = (data.shards || []).filter((s) => s.status === 'Ready').length;
    const shardTotal = (data.shards || []).length || 1;
    setText('sShards', `${shardOk}/${shardTotal}`);
    setText('connectDbText', data.database?.ok ? 'SQLite ổn định' : 'Cảnh báo DB');

    // Live SQLite module pills
    const ls = data.liveStats || {};
    if (ls.werewolfGames > 0) setText('statWerewolf', `${fmtNumber(ls.werewolfGames)} ván đã chơi`);
    if (ls.tarotReadings > 0) setText('statTarot', `${fmtNumber(ls.tarotReadings)} lượt trải bài`);
    if (ls.petsAdopted > 0) setText('statPets', `${fmtNumber(ls.petsAdopted)} Pet đang nuôi`);
    if (ls.storeOrders > 0) setText('statOrders', `${fmtNumber(ls.storeOrders)} đơn hàng`);
    const socialTotal = (ls.confessions || 0) + (ls.tinderProfiles || 0);
    if (socialTotal > 0) setText('statSocial', `${fmtNumber(socialTotal)} hoạt động`);
    if (ls.membersTracked > 0) setText('statMembers', `${fmtNumber(ls.membersTracked)} hồ sơ`);

    // Infrastructure rows
    const system = $('system');
    if (system) {
      system.replaceChildren();
      const [dTxt, dTone] = netText(data.network && data.network.discord);
      const [iTxt, iTone] = netText(data.network && data.network.internet);
      row(system, 'Kết nối Discord API', dTxt, dTone);
      row(system, 'Kết nối Internet', iTxt, iTone);
      row(system, 'Cơ sở dữ liệu SQLite', data.database?.ok ? 'Hoạt động bình thường' : 'Cần kiểm tra', data.database?.ok ? 'ok' : 'bad');

      const b = data.backup || {};
      if (!b.enabled) row(system, 'Sao lưu tự động', 'Đang tắt', 'muted');
      else if (b.pendingRestore) row(system, 'Sao lưu tự động', 'Đang chờ khôi phục', 'warn');
      else if (b.lastBackupAt) row(system, 'Sao lưu tự động', `${fmtTime(b.lastBackupAt)} · ${b.sizeKB} KB`, b.failures && !b.count ? 'warn' : 'ok');
      else row(system, 'Sao lưu tự động', 'Chưa có bản sao lưu', 'warn');

      if (b.lastRestoreAt) row(system, 'Khôi phục gần nhất', fmtTime(b.lastRestoreAt), 'muted');
      row(system, 'Tự động phục hồi', data.recovery?.autoFix ? 'Đang bật' : 'Tắt', data.recovery?.autoFix ? 'ok' : 'muted');

      const w = data.alerts || {};
      if (!w.webhookConfigured) {
        row(system, 'Cảnh báo Webhook', 'Chưa cấu hình', 'warn');
      } else if (w.failing) {
        row(system, 'Cảnh báo Webhook', `Đang lỗi${w.queued ? ` · ${w.queued} chờ` : ''}${w.lastError ? ` · ${w.lastError}` : ''}`, 'bad');
      } else {
        row(system, 'Cảnh báo Webhook', `Hoạt động · ${w.sent} đã gửi`, 'ok');
      }
      row(system, 'Bộ nhớ Heap / RSS', `${data.memory?.heapUsedMB ?? 0} MB / ${data.memory?.rssMB ?? 0} MB`, 'muted');
      row(system, 'Môi trường Node.js', data.node || '—', 'muted');
    }

    // Periodic report
    const report = $('report');
    if (report) {
      if (data.lastReport) {
        const r = data.lastReport;
        report.hidden = false;
        if ($('reportEmpty')) $('reportEmpty').hidden = true;
        report.dataset.level = r.level;
        setText('reportTitle', `${REPORT_TEXT[r.level] || ''} trong ${r.windowMin} phút qua`);
        setText('reportWhen', `${fmtTime(r.at)} · ${r.errors} lỗi · ${r.warnings} cảnh báo · ${r.disconnects} lần ngắt kết nối`);
        setText('reportNet', [
          r.ping && r.ping.avg !== null ? `Ping trung bình ${r.ping.avg}ms (cao nhất ${r.ping.max}ms).` : '',
          r.lastDisconnectReason ? `Lý do ngắt kết nối: ${r.lastDisconnectReason}` : ''
        ].filter(Boolean).join(' '));
        const issues = $('reportIssues');
        if (issues) {
          issues.replaceChildren();
          for (const item of r.issues || []) {
            const li = document.createElement('li');
            li.dataset.level = item.level;
            const p = document.createElement('p');
            p.textContent = `${item.count > 1 ? `×${item.count} ` : ''}${item.message}`;
            li.append(p);
            issues.appendChild(li);
          }
        }
      } else {
        report.hidden = true;
        if ($('reportEmpty')) $('reportEmpty').hidden = false;
      }
    }

    // Recent incidents
    const incidents = $('incidents');
    if (incidents) {
      incidents.replaceChildren();
      if (!data.incidents || !data.incidents.length) {
        const li = document.createElement('li');
        li.className = 'empty';
        li.textContent = 'Hệ thống vận hành ổn định — chưa ghi nhận sự cố nào trong phiên này.';
        incidents.appendChild(li);
      } else {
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
      }
    }

    setText('updated', `Cập nhật lúc ${fmtTime(data.generatedAt)} • Tự làm mới mỗi ${REFRESH_MS / 1000}s`);
  }

  function showLogin(message) {
    if ($('content')) $('content').hidden = true;
    if ($('loginWrap')) $('loginWrap').hidden = false;
    document.body.dataset.status = 'starting';
    setText('statusText', 'Yêu cầu xác thực');
    setText('loginError', message || '');
    const inp = $('token');
    if (inp) inp.focus();
  }

  function authHeaders() {
    const authTok = getActiveAuthToken();
    const h = {};
    if (authTok) h.Authorization = `Bearer ${authTok}`;
    if (ownerId) h['X-Owner-Id'] = ownerId;
    return h;
  }

  async function loadMasterTokens() {
    try {
      const res = await fetch('/api/master/sessions', { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const list = $('masterTokensList');
      if (!list) return;
      list.innerHTML = '';
      if (data.hasEnvToken) {
        list.append(el('li', {}, el('span', {}, 'DASHBOARD_TOKEN (.env)'), el('span', { className: 'val' }, 'Đang hoạt động (mặc định)')));
      }
      for (const s of data.sessions || []) {
        const btn = el('button', { type: 'button', textContent: 'Thu hồi', className: 'btn', style: 'padding:4px 10px;background:#ef4444;color:#fff;border:0;border-radius:6px;cursor:pointer' });
        btn.onclick = async () => {
          await fetch('/api/master/sessions', {
            method: 'DELETE',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: s.token })
          });
          loadMasterTokens();
        };
        list.append(el('li', {}, el('span', {}, `${s.username} (${s.tokenPreview})`), btn));
      }
    } catch { /* bỏ qua */ }
  }

  if ($('createTokenBtn')) {
    $('createTokenBtn').addEventListener('click', async () => {
      const label = ($('newTokenLabel')?.value || '').trim() || 'Staff Access';
      const res = await fetch('/api/master/sessions', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ label })
      });
      if (res.ok) {
        const created = await res.json();
        setText('createdTokenOut', `Mã mới (${created.label}): ${created.token} — Hãy sao chép ngay!`);
        if ($('newTokenLabel')) $('newTokenLabel').value = '';
        loadMasterTokens();
      }
    });
  }

  async function load() {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch('/api/status', {
        headers: authHeaders(),
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      if (res.status === 401 || res.status === 403) {
        const errBody = await res.json().catch(() => ({}));
        window.__GZW_AUTH.clear();
        const wasHidden = $('loginWrap')?.hidden !== false;
        showLogin(errBody.message || (wasHidden ? '' : 'Mật khẩu chưa đúng, vui lòng thử lại.'));
        return;
      }
      if (res.status === 429) {
        if ($('loginWrap')?.hidden !== false && $('content')) $('content').hidden = false;
        if (!clockBase) setText('statusText', 'Đang chờ giới hạn tải lại...');
        setText('updated', 'Bạn gửi quá nhiều yêu cầu, trang sẽ tự thử lại sau giây lát.');
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      render(data);
      if (data?.adminUser?.isMaster && $('masterCard')) {
        $('masterCard').hidden = false;
        loadMasterTokens();
      } else if ($('masterCard')) {
        $('masterCard').hidden = true;
      }
    } catch {
      if ($('loginWrap')?.hidden !== false && $('content')) $('content').hidden = false;
      document.body.dataset.status = 'offline';
      setText('statusText', 'Không thể kết nối máy chủ trạng thái.');
      setText('liveChipText', 'Mất kết nối');
      if (clockBase) clockBase.running = false;
      renderClock();
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      hideLoader();
    }
  }

  const loginForm = $('login');
  if (loginForm) {
    loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const val = ($('token')?.value || '').trim();
      const oid = ($('ownerId')?.value || '').trim();
      if (!val) return;
      window.__GZW_AUTH.setToken(val, false, oid);
      load();
    });
  }

  const cmdSearch = $('cmdSearch');
  if (cmdSearch) {
    cmdSearch.addEventListener('input', (event) => {
      searchQuery = event.target.value || '';
      renderCommands();
    });
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

  initUiInteractions();
  setInterval(() => {
    if (!document.hidden && $('loginWrap')?.hidden !== false) load();
  }, REFRESH_MS);
  setInterval(() => { if (!document.hidden) renderClock(); }, 1000);
  load();
})();
