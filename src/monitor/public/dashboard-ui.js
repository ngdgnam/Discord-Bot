(() => {
  'use strict';

  const ACCENTS = ['violet', 'cyan', 'emerald', 'rose'];
  const savedAccent = localStorage.getItem('gzw_dash_accent') || 'violet';
  if (ACCENTS.includes(savedAccent)) {
    document.documentElement.setAttribute('data-accent', savedAccent);
  }

  // ==================== Theme Accent Switcher ====================
  function initAccentSwitcher() {
    const btns = document.querySelectorAll('[data-set-accent]');
    const updateActive = (val) => {
      btns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-set-accent') === val));
    };
    updateActive(document.documentElement.getAttribute('data-accent') || 'violet');
    btns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-set-accent');
        if (!ACCENTS.includes(val)) return;
        document.documentElement.setAttribute('data-accent', val);
        localStorage.setItem('gzw_dash_accent', val);
        updateActive(val);
      });
    });
  }

  // ==================== Sidebar Mobile Drawer & Active Spy ====================
  function initSidebar() {
    const sidebar = document.getElementById('appSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const openBtn = document.getElementById('sidebarToggleBtn');
    const closeBtn = document.getElementById('sidebarCloseBtn');
    const navLinks = [...document.querySelectorAll('.side-link[href^="#"]')];
    const crumbEl = document.getElementById('topbarCrumb');

    const closeDrawer = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('open');
    };
    const openDrawer = () => {
      sidebar?.classList.add('open');
      backdrop?.classList.add('open');
    };

    openBtn?.addEventListener('click', openDrawer);
    closeBtn?.addEventListener('click', closeDrawer);
    backdrop?.addEventListener('click', closeDrawer);

    navLinks.forEach((link) => {
      link.addEventListener('click', () => {
        closeDrawer();
        navLinks.forEach((l) => l.classList.remove('active'));
        link.classList.add('active');
        if (crumbEl) crumbEl.textContent = link.getAttribute('data-title') || link.textContent.trim();
      });
    });

    const sections = navLinks
      .map((l) => document.querySelector(l.getAttribute('href')))
      .filter(Boolean);

    if ('IntersectionObserver' in window && sections.length) {
      const obs = new IntersectionObserver((entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (!visible.length) return;
        const id = `#${visible[0].target.id}`;
        const activeLink = navLinks.find((l) => l.getAttribute('href') === id);
        if (!activeLink) return;
        navLinks.forEach((l) => l.classList.toggle('active', l === activeLink));
        if (crumbEl) crumbEl.textContent = activeLink.getAttribute('data-title') || activeLink.textContent.trim();
      }, { rootMargin: '-20% 0px -60% 0px', threshold: [0.1, 0.4] });
      sections.forEach((sec) => obs.observe(sec));
    }
  }

  // ==================== Ctrl+K Command Palette ====================
  function initCommandPalette() {
    const modal = document.getElementById('cmdkModal');
    const input = document.getElementById('cmdkInput');
    const results = document.getElementById('cmdkResults');
    const trigger = document.getElementById('cmdkTrigger');
    const closeBtn = document.getElementById('cmdkClose');
    if (!modal || !input || !results) return;

    const QUICK_LINKS = [
      { icon: '⚡', title: 'Tổng quan & Telemetry', desc: 'Số liệu trực tiếp, Ping Gateway & Uptime', href: '#hero' },
      { icon: '🎵', title: 'Trình Phát Nhạc Live', desc: 'Theo dõi nhạc đang phát, Filter & Hàng chờ', href: '#musicLive' },
      { icon: '🧩', title: 'Hệ Sinh Thái Modules', desc: 'Music v2, Nối Từ 60k+, Autoresponder, Custom Role, Donation', href: '#features' },
      { icon: '📚', title: 'Thư Viện Slash Commands', desc: 'Tra cứu toàn bộ lệnh bot GZW', href: '#commands' },
      { icon: '🚀', title: 'Nhật Ký Cập Nhật', desc: 'Lịch sử phiên bản & tính năng mới nhất', href: '#updates' },
      { icon: '🛡️', title: 'Giám Sát Hạ Tầng 24/7', desc: 'Sức khoẻ DB, Cloud Backup & sự kiện hệ thống', href: '#systemSec' },
      { icon: '🌐', title: 'Cộng Đồng & System API', desc: 'Liên kết Discord, /health, /api/status, /api/music', href: '#connect' }
    ];

    function renderItems(q) {
      const needle = String(q || '').trim().toLowerCase();
      const items = QUICK_LINKS.filter((item) =>
        !needle || item.title.toLowerCase().includes(needle) || item.desc.toLowerCase().includes(needle)
      );
      results.innerHTML = '';
      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'cmdk-empty';
        empty.textContent = `Không thấy mục "${q}" — bấm Enter để tìm trong Thư viện lệnh!`;
        results.appendChild(empty);
        return;
      }
      for (const item of items) {
        const a = document.createElement('a');
        a.className = 'cmdk-item';
        a.href = item.href;
        a.innerHTML = `<span class="cmdk-ico">${item.icon}</span><div><strong>${item.title}</strong><span>${item.desc}</span></div><kbd>↵</kbd>`;
        a.addEventListener('click', () => closeModal());
        results.appendChild(a);
      }
    }

    function openModal() {
      modal.hidden = false;
      input.value = '';
      renderItems('');
      setTimeout(() => input.focus(), 30);
    }

    function closeModal() {
      modal.hidden = true;
    }

    trigger?.addEventListener('click', openModal);
    closeBtn?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

    input.addEventListener('input', () => renderItems(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
      if (e.key === 'Enter') {
        const first = results.querySelector('.cmdk-item');
        if (first) {
          first.click();
        } else {
          const cmdSearch = document.getElementById('cmdSearch');
          if (cmdSearch) {
            cmdSearch.value = input.value;
            cmdSearch.dispatchEvent(new Event('input', { bubbles: true }));
          }
          closeModal();
          document.getElementById('commands')?.scrollIntoView({ behavior: 'smooth' });
        }
      }
    });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (modal.hidden) openModal();
        else closeModal();
      } else if (e.key === 'Escape' && !modal.hidden) {
        closeModal();
      }
    });
  }

  // ==================== Live Music Studio Widget (/api/music) ====================
  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  async function refreshMusicWidget() {
    const host = document.getElementById('musicLiveBody');
    const badge = document.getElementById('musicEngineBadge');
    if (!host) return;

    try {
      const res = await fetch('/api/music', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      if (badge && data.engine) {
        const daveOk = data.engine.davey ? 'DAVE E2EE ✅' : 'DAVE ⚠️';
        badge.textContent = `${daveOk} · ${data.activeCount || 0} phòng đang phát`;
      }

      if (!data.sessions || !data.sessions.length) {
        host.innerHTML = `
          <div class="music-idle-card">
            <div class="music-idle-left">
              <div class="music-disc">🎵</div>
              <div>
                <h3>Trình Phát Nhạc GZW Sẵn Sàng 24/7</h3>
                <p>Vào một kênh thoại trên Discord và dùng <code>/music play</code> để phát nhạc chất lượng cao chuẩn <strong>DAVE E2EE</strong>. Hỗ trợ <code>/music playskip</code>, <code>/music playtop</code>, <code>/music filter</code>, <code>/music voteskip</code> &amp; <code>/music like</code>.</p>
              </div>
            </div>
            <div class="music-quick-pills">
              <span class="tag">/music play</span>
              <span class="tag">/music playskip</span>
              <span class="tag">/music playtop</span>
              <span class="tag">/music filter</span>
              <span class="tag">/music voteskip</span>
              <span class="tag">/music like</span>
              <span class="tag">/music doctor</span>
            </div>
          </div>`;
        return;
      }

      host.innerHTML = data.sessions.map((s) => {
        const pct = s.current.durationSec > 0 ? Math.min(100, Math.round((s.positionSec / s.current.durationSec) * 100)) : 100;
        const eqClass = s.paused ? 'eq-bars paused' : 'eq-bars';
        const upNextHtml = s.upNext?.length
          ? `<div class="music-upnext"><span class="upnext-lbl">Tiếp theo (${s.queueCount}):</span> ${s.upNext.slice(0, 3).map((t) => `<span class="tag">${esc(t.title).slice(0, 36)}</span>`).join('')}</div>`
          : '';
        return `
          <div class="music-live-card">
            <div class="music-cover-wrap">
              ${s.current.thumbnail ? `<img class="music-cover" src="${esc(s.current.thumbnail)}" alt="Cover">` : '<div class="music-cover music-cover-fb">🎶</div>'}
              <div class="${eqClass}" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
            </div>
            <div class="music-meta">
              <div class="music-top-row">
                <span class="music-vc-pill">🎙️ ${esc(s.voiceChannelName)} · 👥 ${s.listeners}</span>
                <span class="music-filter-pill">🎛️ ${esc(s.filterLabel)} · 🔊 ${s.volume}%</span>
              </div>
              <a class="music-title" href="${esc(s.current.url)}" target="_blank" rel="noopener noreferrer">${esc(s.current.title)}</a>
              <div class="music-author">🎤 ${esc(s.current.author)} · Yêu cầu bởi ${esc(s.current.requesterTag)}</div>
              <div class="music-progress-row">
                <span class="num">${esc(s.positionText)}</span>
                <div class="music-bar"><div class="music-bar-fill" style="width:${pct}%"></div></div>
                <span class="num">${esc(s.current.durationText)}</span>
              </div>
              ${upNextHtml}
            </div>
          </div>`;
      }).join('');
    } catch { /* bỏ qua lỗi mạng tạm thời */ }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initAccentSwitcher();
    initSidebar();
    initCommandPalette();
    refreshMusicWidget();
    setInterval(refreshMusicWidget, 5000);
  });
})();
