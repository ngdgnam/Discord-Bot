(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let activeGuildId = null;
  let currentOverview = null;
  let selectedMember = null;
  let toastTimer = null;

  const fmtNum = (n) => new Intl.NumberFormat('vi-VN').format(Number(n || 0));
  const fmtTime = (ts) => (ts ? new Date(ts).toLocaleString('vi-VN', { hour12: false }) : '—');

  function showToast(message, tone = 'ok') {
    const el = $('panelToast');
    if (!el) return;
    el.textContent = message;
    el.className = `panel-toast show ${tone}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); }, 3600);
  }

  function getAuthToken() {
    return window.__GZW_AUTH ? window.__GZW_AUTH.getToken() : '';
  }

  async function api(path, { method = 'GET', body = null } = {}) {
    const tok = getAuthToken();
    const headers = {};
    if (tok) headers.Authorization = `Bearer ${tok}`;
    if (body !== null) headers['Content-Type'] = 'application/json';

    const res = await fetch(path, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }));
    if (res.status === 401) {
      throw Object.assign(new Error(data.message || 'Phiên quản trị đã hết hạn hoặc không hợp lệ.'), { status: 401 });
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || `Thao tác thất bại (HTTP ${res.status}).`);
    }
    return data;
  }

  function fillSelect(el, items, selectedValue, emptyLabel = '— Chưa chọn —') {
    if (!el) return;
    el.replaceChildren();
    if (emptyLabel !== null) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = emptyLabel;
      el.appendChild(none);
    }
    for (const item of items || []) {
      const opt = document.createElement('option');
      opt.value = item.value;
      opt.textContent = item.label;
      if (selectedValue && String(selectedValue) === String(item.value)) opt.selected = true;
      el.appendChild(opt);
    }
  }

  function showGate(msg = '') {
    if ($('panelGate')) $('panelGate').hidden = false;
    if ($('panelWorkspace')) $('panelWorkspace').hidden = true;
    if ($('panelGateMsg')) $('panelGateMsg').textContent = msg;
  }

  function showWorkspace() {
    if ($('panelGate')) $('panelGate').hidden = true;
    if ($('panelWorkspace')) $('panelWorkspace').hidden = false;
  }

  async function bootPanel() {
    const tok = getAuthToken();
    if (!tok) {
      showGate('');
      return;
    }

    try {
      const me = await api('/api/manage/me');
      showWorkspace();

      const admin = me.admin || {};
      if ($('panelAdminName')) $('panelAdminName').textContent = admin.username || 'Quản trị viên';
      if ($('panelAdminRole')) {
        const exp = admin.expiresAt ? ` • hết hạn ${fmtTime(admin.expiresAt)}` : '';
        $('panelAdminRole').textContent = `${admin.isSuperAdmin ? 'Toàn quyền hệ thống' : 'Quản trị máy chủ'}${exp}`;
      }
      if (admin.avatar && $('panelAdminAvatar')) {
        $('panelAdminAvatar').src = admin.avatar;
        $('panelAdminAvatar').hidden = false;
        if ($('panelAdminFallback')) $('panelAdminFallback').hidden = true;
      }

      if (me.botPresence) {
        if ($('botStatusSel')) $('botStatusSel').value = me.botPresence.status || 'dnd';
        if ($('botActTypeSel')) $('botActTypeSel').value = me.botPresence.activityType || 'watching';
        if ($('botActText')) $('botActText').value = me.botPresence.activityText || '';
      }

      const guilds = me.guilds || [];
      const sel = $('guildSelect');
      if (sel) {
        const opts = guilds.map((g) => ({ value: g.id, label: `${g.name} (${fmtNum(g.memberCount)} tv)` }));
        if (!activeGuildId || !guilds.some((g) => g.id === activeGuildId)) {
          activeGuildId = guilds[0]?.id || null;
        }
        fillSelect(sel, opts, activeGuildId, guilds.length ? null : 'Không có máy chủ nào');
      }

      if (activeGuildId) {
        await loadGuildOverview(activeGuildId);
      }
    } catch (err) {
      if (err.status === 401) {
        if (window.__GZW_AUTH) window.__GZW_AUTH.clear();
        showGate('');
      } else {
        showGate(err.message);
      }
    }
  }

  async function loadGuildOverview(guildId) {
    if (!guildId) return;
    try {
      const data = await api(`/api/manage/guild/${guildId}/overview`);
      currentOverview = data;

      const textChannels = (data.channels || [])
        .filter((c) => c.isText)
        .map((c) => ({ value: c.id, label: `#${c.name}` }));
      const roles = (data.roles || [])
        .filter((r) => !r.managed)
        .map((r) => ({ value: r.id, label: `@${r.name}` }));

      const gs = data.settings?.guild || {};
      const ss = data.settings?.social || {};
      const updCh = data.settings?.updateChannelId || '';

      fillSelect($('setWelcomeCh'), textChannels, gs.welcomeChannelId);
      fillSelect($('setAutoRole'), roles, gs.autoRoleId);
      fillSelect($('setLogCh'), textChannels, gs.logChannelId);
      fillSelect($('setConfCh'), textChannels, ss.confessionChannelId);
      fillSelect($('setConfRevCh'), textChannels, ss.confessionReviewChannelId);
      fillSelect($('setTinderCh'), textChannels, ss.tinderChannelId);
      fillSelect($('setUpdateCh'), textChannels, updCh);
      fillSelect($('bcChannel'), textChannels, textChannels[0]?.value || '', null);
      fillSelect($('modRoleSel'), roles, roles[0]?.value || '', null);

      // Module switches
      renderModules(data.modules || []);

      // Anti-Nuke
      const an = data.antinuke?.settings || {};
      fillSelect($('anLogCh'), textChannels, an.logChannelId);
      if ($('anEnabled')) $('anEnabled').value = an.enabled ? '1' : '0';
      if ($('anMode')) $('anMode').value = an.mode === 'report' ? 'report' : 'enforce';
      if ($('anChDel')) $('anChDel').value = an.channelDeleteLimit ?? 5;
      if ($('anRoleDel')) $('anRoleDel').value = an.roleDeleteLimit ?? 3;
      if ($('anBanLim')) $('anBanLim').value = an.banLimit ?? 5;
      if ($('anKickLim')) $('anKickLim').value = an.kickLimit ?? 5;
      if ($('anWindow')) $('anWindow').value = an.windowSeconds ?? 60;
      if ($('anDmOwner')) $('anDmOwner').value = an.dmOwner ? '1' : '0';
      if ($('anHoneypotBadge')) $('anHoneypotBadge').textContent = `Honeypot: ${fmtNum(data.antinuke?.honeypotBanned || 0)} ban`;

      renderIncidentList($('anLogList'), (data.antinuke?.logs || []).map((l) => ({
        level: 'warn',
        time: fmtTime(l.createdAt),
        text: `[${l.action || 'antinuke'}] Actor: ${l.executorId || '—'} • ${l.detail || l.outcome || ''}`
      })), 'Chưa có cảnh báo Anti-Nuke nào.');

      renderIncidentList($('panelAuditList'), (data.recentAudits || []).map((a) => ({
        level: 'info',
        time: fmtTime(a.createdAt),
        text: `[${a.action}] bởi ${a.actorId}${a.targetId ? ` → ${a.targetId}` : ''}${a.detail ? ` • ${a.detail}` : ''}`
      })), 'Chưa có nhật ký kiểm toán.');

      renderIncidentList($('panelCasesList'), (data.recentCases || []).map((c) => ({
        level: c.type === 'ban' || c.type === 'kick' ? 'error' : 'warn',
        time: `${fmtTime(c.createdAt)} • Case #${c.id}`,
        text: `[${String(c.type || '').toUpperCase()}] User ${c.userId} — ${c.reason || 'Không có lý do'}${c.revoked ? ' (Đã gỡ)' : ''}`
      })), 'Chưa có hồ sơ kiểm duyệt nào.');

      // Preload first members list silently
      await searchMembers('');
    } catch (err) {
      showToast(err.message, 'bad');
    }
  }

  function renderIncidentList(ul, rows, emptyText) {
    if (!ul) return;
    ul.replaceChildren();
    if (!rows.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = emptyText;
      ul.appendChild(li);
      return;
    }
    for (const r of rows) {
      const li = document.createElement('li');
      li.dataset.level = r.level || 'info';
      const t = document.createElement('time');
      t.textContent = r.time;
      const p = document.createElement('p');
      p.textContent = r.text;
      li.append(t, p);
      ul.appendChild(li);
    }
  }

  function renderModules(modules) {
    const grid = $('moduleToggleGrid');
    if (!grid) return;
    grid.replaceChildren();
    for (const m of modules) {
      const tile = document.createElement('div');
      tile.className = `module-tile ${m.paused ? 'paused' : ''}`.trim();

      const info = document.createElement('div');
      info.className = 'module-info';
      info.textContent = `${m.icon} ${m.label}`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'switch-btn';
      btn.textContent = m.paused ? 'Đang tắt' : 'Đang bật';
      btn.addEventListener('click', async () => {
        if (!activeGuildId) return;
        btn.disabled = true;
        try {
          const res = await api(`/api/manage/guild/${activeGuildId}/modules`, {
            method: 'POST',
            body: { module: m.id, paused: !m.paused }
          });
          showToast(res.message, 'ok');
          await loadGuildOverview(activeGuildId);
        } catch (err) {
          showToast(err.message, 'bad');
          btn.disabled = false;
        }
      });

      tile.append(info, btn);
      grid.appendChild(tile);
    }
  }

  async function searchMembers(query) {
    if (!activeGuildId) return;
    try {
      const res = await api(`/api/manage/guild/${activeGuildId}/members?q=${encodeURIComponent(query || '')}`);
      renderMemberList(res.members || []);
    } catch (err) {
      showToast(err.message, 'bad');
    }
  }

  function renderMemberList(members) {
    const list = $('memberList');
    if (!list) return;
    list.replaceChildren();
    if (!members.length) {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'Không tìm thấy thành viên phù hợp.';
      list.appendChild(p);
      return;
    }

    for (const m of members) {
      const row = document.createElement('div');
      row.className = `member-row ${selectedMember && selectedMember.id === m.id ? 'selected' : ''}`.trim();

      const left = document.createElement('div');
      left.className = 'member-left';
      const av = document.createElement('img');
      av.className = 'member-av';
      av.src = m.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png';
      av.alt = '';
      const meta = document.createElement('div');
      meta.className = 'member-meta';
      const strong = document.createElement('strong');
      strong.textContent = `${m.displayName}${m.bot ? ' [BOT]' : ''}`;
      const sub = document.createElement('span');
      sub.textContent = `@${m.username} • ${m.id}`;
      meta.append(strong, sub);
      left.append(av, meta);

      const stats = document.createElement('div');
      stats.className = 'member-stats';
      const p1 = document.createElement('span');
      p1.className = 'mini-pill';
      p1.textContent = `🪙 ${fmtNum(m.coins)}`;
      const p2 = document.createElement('span');
      p2.className = 'mini-pill ok';
      p2.textContent = `${fmtNum(m.vnd)}đ`;
      stats.append(p1, p2);
      if (m.warnings > 0) {
        const pw = document.createElement('span');
        pw.className = 'mini-pill warn';
        pw.textContent = `⚠️ ${m.warnings}`;
        stats.appendChild(pw);
      }
      if (m.timedOutUntil) {
        const pt = document.createElement('span');
        pt.className = 'mini-pill bad';
        pt.textContent = '⏳ Timeout';
        stats.appendChild(pt);
      }

      row.append(left, stats);
      row.addEventListener('click', () => {
        selectedMember = m;
        renderSelectedMember(m);
        list.querySelectorAll('.member-row').forEach((el) => el.classList.remove('selected'));
        row.classList.add('selected');
      });
      list.appendChild(row);
    }
  }

  function renderSelectedMember(m) {
    if ($('selectedMemberHint')) $('selectedMemberHint').hidden = true;
    if ($('selectedMemberPanel')) $('selectedMemberPanel').hidden = false;
    if ($('selMemAv')) $('selMemAv').src = m.avatar || 'https://cdn.discordapp.com/embed/avatars/0.png';
    if ($('selMemName')) $('selMemName').textContent = `${m.displayName} (@${m.username})`;
    if ($('selMemId')) $('selMemId').textContent = `ID: ${m.id} • Hạng: ${m.tier}`;

    const badges = $('selMemBadges');
    if (badges) {
      badges.replaceChildren();
      const add = (text, cls = '') => {
        const s = document.createElement('span');
        s.className = `mini-pill ${cls}`.trim();
        s.textContent = text;
        badges.appendChild(s);
      };
      add(`🪙 ${fmtNum(m.coins)} Coin`);
      add(`💎 ${fmtNum(m.vnd)} vnđ`, 'ok');
      add(`⚠️ ${m.warnings} cảnh cáo`, m.warnings ? 'warn' : '');
      for (const r of (m.roles || []).slice(0, 5)) add(`@${r.name}`);
    }
  }

  function syncEmbedPreview() {
    const useEmbed = $('bcUseEmbed')?.checked !== false;
    if ($('bcEmbedFields')) $('bcEmbedFields').hidden = !useEmbed;
    if ($('prevEmbed')) $('prevEmbed').hidden = !useEmbed;

    const ping = $('bcPing')?.value || '';
    const content = ($('bcContent')?.value || '').trim();
    const fullText = [ping, content].filter(Boolean).join('\n');
    const prevContent = $('prevContent');
    if (prevContent) {
      prevContent.textContent = fullText;
      prevContent.hidden = !fullText;
    }

    const title = ($('bcTitle')?.value || '').trim() || '📢 Thông báo từ GZW Community';
    const desc = ($('bcDesc')?.value || '').trim() || 'Nội dung Embed của bạn sẽ hiển thị trực tiếp tại đây...';
    const footer = ($('bcFooter')?.value || '').trim() || 'GZW Community';
    const color = ($('bcColor')?.value || '#a855f7').trim();
    const img = ($('bcImage')?.value || '').trim();

    if ($('prevTitle')) $('prevTitle').textContent = title;
    if ($('prevDesc')) $('prevDesc').textContent = desc;
    if ($('prevFooter')) $('prevFooter').textContent = footer;
    if ($('prevEmbed') && /^#[0-9a-f]{6}$/i.test(color)) {
      $('prevEmbed').style.borderLeftColor = color;
    }
    const prevImg = $('prevImg');
    if (prevImg) {
      if (/^https?:\/\/\S+$/i.test(img)) {
        prevImg.src = img;
        prevImg.hidden = false;
      } else {
        prevImg.hidden = true;
      }
    }
  }

  function bindEvents() {
    // Panel unlock form
    $('panelUnlockForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = ($('panelTokenInput')?.value || '').trim();
      if (!val) return;
      if (window.__GZW_AUTH) window.__GZW_AUTH.setToken(val, false);
      if ($('panelTokenInput')) $('panelTokenInput').value = '';
      await bootPanel();
      if ($('panelWorkspace')?.hidden) {
        showGate('Mã quản trị không đúng hoặc đã hết hạn.');
      } else {
        showToast('Đã mở khoá Trung Tâm Quản Lý GZW!', 'ok');
        if (window.__GZW_AUTH) window.__GZW_AUTH.reloadStatus();
      }
    });

    // Lock session
    $('panelLockBtn')?.addEventListener('click', async () => {
      const tok = getAuthToken();
      if (tok && tok.startsWith('gzw_')) {
        await api('/api/manage/logout', { method: 'POST' }).catch(() => {});
      }
      if (window.__GZW_AUTH) window.__GZW_AUTH.clear();
      showGate('');
      showToast('Đã khoá phiên quản trị.', 'ok');
    });

    // Guild switch & reload
    $('guildSelect')?.addEventListener('change', (e) => {
      activeGuildId = e.target.value;
      selectedMember = null;
      if ($('selectedMemberHint')) $('selectedMemberHint').hidden = false;
      if ($('selectedMemberPanel')) $('selectedMemberPanel').hidden = true;
      loadGuildOverview(activeGuildId);
    });
    $('panelRefreshGuildBtn')?.addEventListener('click', () => {
      if (activeGuildId) loadGuildOverview(activeGuildId).then(() => showToast('Đã tải lại dữ liệu máy chủ!', 'ok'));
    });

    // Sub-tabs
    document.querySelectorAll('.panel-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.ptab;
        document.querySelectorAll('.panel-tab').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.panel-pane').forEach((pane) => {
          pane.hidden = pane.id !== `pane-${target}`;
        });
      });
    });

    // Quick Bot Controls
    $('btnSyncCommands')?.addEventListener('click', async () => {
      try {
        showToast('Đang đồng bộ Slash Commands lên Discord...', 'ok');
        const res = await api('/api/manage/bot/sync-commands', { method: 'POST' });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });
    $('btnReloadCommands')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/manage/bot/reload-commands', { method: 'POST' });
        showToast(res.message, 'ok');
        if (window.__GZW_AUTH) window.__GZW_AUTH.reloadStatus();
      } catch (err) { showToast(err.message, 'bad'); }
    });
    $('btnBackupNow')?.addEventListener('click', async () => {
      try {
        showToast('Đang tạo bản sao lưu SQLite...', 'ok');
        const res = await api('/api/manage/bot/backup-now', { method: 'POST' });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Presence form
    $('presenceForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/manage/bot/presence', {
          method: 'POST',
          body: {
            status: $('botStatusSel')?.value,
            activityType: $('botActTypeSel')?.value,
            activityText: $('botActText')?.value
          }
        });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });
    $('btnResetPresence')?.addEventListener('click', async () => {
      try {
        const res = await api('/api/manage/bot/presence', { method: 'POST', body: { resetAuto: true } });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Announce Update form
    $('announceUpdateForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/manage/bot/announce-update', {
          method: 'POST',
          body: {
            version: $('updVersion')?.value,
            type: $('updType')?.value,
            title: $('updTitle')?.value,
            summary: $('updSummary')?.value,
            added: $('updAdded')?.value,
            improved: $('updImproved')?.value,
            fixed: $('updFixed')?.value
          }
        });
        showToast(res.message, 'ok');
        e.target.reset();
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Server Settings form
    $('guildSettingsForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeGuildId) return;
      try {
        const res = await api(`/api/manage/guild/${activeGuildId}/settings`, {
          method: 'POST',
          body: {
            welcomeChannelId: $('setWelcomeCh')?.value || null,
            autoRoleId: $('setAutoRole')?.value || null,
            logChannelId: $('setLogCh')?.value || null,
            updateChannelId: $('setUpdateCh')?.value || null,
            social: {
              confessionChannelId: $('setConfCh')?.value || null,
              confessionReviewChannelId: $('setConfRevCh')?.value || null,
              tinderChannelId: $('setTinderCh')?.value || null
            }
          }
        });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Anti-Nuke form
    $('antinukeForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeGuildId) return;
      try {
        const res = await api(`/api/manage/guild/${activeGuildId}/antinuke`, {
          method: 'POST',
          body: {
            enabled: $('anEnabled')?.value === '1',
            mode: $('anMode')?.value,
            logChannelId: $('anLogCh')?.value || null,
            channelDeleteLimit: Number($('anChDel')?.value),
            roleDeleteLimit: Number($('anRoleDel')?.value),
            banLimit: Number($('anBanLim')?.value),
            kickLimit: Number($('anKickLim')?.value),
            windowSeconds: Number($('anWindow')?.value),
            dmOwner: $('anDmOwner')?.value === '1'
          }
        });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Embed Builder live preview & submit
    ['bcPing', 'bcContent', 'bcUseEmbed', 'bcTitle', 'bcDesc', 'bcColor', 'bcFooter', 'bcImage'].forEach((id) => {
      $(id)?.addEventListener('input', syncEmbedPreview);
      $(id)?.addEventListener('change', syncEmbedPreview);
    });
    document.querySelectorAll('#bcSwatches .swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('#bcSwatches .swatch').forEach((x) => x.classList.remove('active'));
        sw.classList.add('active');
        if ($('bcColor')) $('bcColor').value = sw.dataset.color;
        syncEmbedPreview();
      });
    });
    syncEmbedPreview();

    $('broadcastForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!activeGuildId) return;
      try {
        const res = await api(`/api/manage/guild/${activeGuildId}/send`, {
          method: 'POST',
          body: {
            channelId: $('bcChannel')?.value,
            ping: $('bcPing')?.value,
            content: $('bcContent')?.value,
            useEmbed: $('bcUseEmbed')?.checked,
            embedTitle: $('bcTitle')?.value,
            embedDescription: $('bcDesc')?.value,
            embedColor: $('bcColor')?.value,
            embedFooter: $('bcFooter')?.value,
            embedImage: $('bcImage')?.value
          }
        });
        showToast(res.message, 'ok');
      } catch (err) { showToast(err.message, 'bad'); }
    });

    // Member search & moderation
    $('memberSearchBtn')?.addEventListener('click', () => searchMembers($('memberSearchInput')?.value || ''));
    $('memberSearchInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        searchMembers($('memberSearchInput')?.value || '');
      }
    });

    document.querySelectorAll('.mod-op').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!activeGuildId || !selectedMember) {
          showToast('Hãy chọn một thành viên trước.', 'bad');
          return;
        }
        const op = btn.dataset.op;
        if ((op === 'kick' || op === 'ban') && !window.confirm(`Xác nhận ${op.toUpperCase()} thành viên ${selectedMember.displayName} (${selectedMember.id})?`)) {
          return;
        }
        const payload = {
          userId: selectedMember.id,
          action: op,
          reason: $('modReason')?.value || '',
          minutes: Number($('modTimeoutMin')?.value || 10),
          roleId: $('modRoleSel')?.value || null,
          amount: op === 'adjust_vnd' ? Number($('modVndAmt')?.value || 0) : Number($('modCoinAmt')?.value || 0)
        };
        try {
          const res = await api(`/api/manage/guild/${activeGuildId}/moderate`, { method: 'POST', body: payload });
          showToast(res.message, 'ok');
          await searchMembers($('memberSearchInput')?.value || '');
        } catch (err) {
          showToast(err.message, 'bad');
        }
      });
    });

    window.addEventListener('gzw:auth-changed', () => { bootPanel(); });
  }

  bindEvents();
  bootPanel();
})();
