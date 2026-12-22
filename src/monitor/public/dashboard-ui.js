(() => {
  'use strict';

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ==================== 1. Cinematic Splash Intro ====================
  function initSplash() {
    const splash = document.getElementById('gzwSplash');
    const skipBtn = document.getElementById('splashSkipBtn');
    if (!splash) return;

    const dismiss = () => {
      splash.classList.add('done');
      try { sessionStorage.setItem('gzw_splash_seen', '1'); } catch { /* ignore */ }
    };

    try {
      if (sessionStorage.getItem('gzw_splash_seen') === '1' || prefersReduced) {
        splash.classList.add('done');
        return;
      }
    } catch { /* ignore */ }

    skipBtn?.addEventListener('click', dismiss);
    splash.addEventListener('click', (e) => { if (e.target === splash) dismiss(); });
    setTimeout(dismiss, 1350);
  }

  // ==================== 2. GZW Kosmos Magnetic Halo + Stardust Sparkles ====================
  function initCursorTrail() {
    if (prefersReduced) return;
    const canvas = document.getElementById('cursorTrailCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = window.innerWidth;
    let h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const COLORS = ['#a5b4fc', '#38bdf8', '#34d399', '#e0e7ff'];
    const particles = [];
    const ripples = [];
    const pointer = { x: -200, y: -200, active: false, hovering: false };
    const halo = { x: -200, y: -200, r: 16 };
    let lastSpawnX = -200;
    let lastSpawnY = -200;

    function spawnParticle(x, y, burst = false) {
      const angle = Math.random() * Math.PI * 2;
      const speed = burst ? (1.2 + Math.random() * 2.6) : (0.25 + Math.random() * 0.9);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (burst ? 0 : 0.25),
        size: burst ? (2.2 + Math.random() * 2.6) : (1.6 + Math.random() * 2.2),
        life: 1,
        decay: burst ? (0.028 + Math.random() * 0.02) : (0.024 + Math.random() * 0.022),
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        star: Math.random() < 0.45,
        rot: Math.random() * Math.PI
      });
      if (particles.length > 75) particles.shift();
    }

    function drawFourPointStar(x, y, r, rot, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      const inner = r * 0.34;
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? r : inner;
        const a = (i * Math.PI) / 4;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    window.addEventListener('mousemove', (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      if (!pointer.active) {
        halo.x = e.clientX;
        halo.y = e.clientY;
        pointer.active = true;
      }
      pointer.hovering = Boolean(e.target?.closest?.('a, button, .spotlight-card, input, .gzw-mascot'));

      const dist = Math.hypot(e.clientX - lastSpawnX, e.clientY - lastSpawnY);
      if (dist >= 14) {
        spawnParticle(e.clientX + (Math.random() - 0.5) * 6, e.clientY + (Math.random() - 0.5) * 6, false);
        lastSpawnX = e.clientX;
        lastSpawnY = e.clientY;
      }
    }, { passive: true });

    window.addEventListener('mouseleave', () => { pointer.active = false; });

    window.addEventListener('mousedown', (e) => {
      ripples.push({ x: e.clientX, y: e.clientY, r: 6, maxR: 46, life: 1 });
      for (let i = 0; i < 7; i++) spawnParticle(e.clientX, e.clientY, true);
    }, { passive: true });

    function draw() {
      ctx.clearRect(0, 0, w, h);

      // 1. Soft Ambient Magnetic Halo Ring (spring follow)
      if (pointer.active) {
        halo.x += (pointer.x - halo.x) * 0.16;
        halo.y += (pointer.y - halo.y) * 0.16;
        const targetR = pointer.hovering ? 24 : 15;
        halo.r += (targetR - halo.r) * 0.18;

        const glow = ctx.createRadialGradient(halo.x, halo.y, 0, halo.x, halo.y, halo.r * 2.2);
        glow.addColorStop(0, pointer.hovering ? 'rgba(52, 211, 153, 0.14)' : 'rgba(129, 140, 248, 0.12)');
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(halo.x, halo.y, halo.r * 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.arc(halo.x, halo.y, halo.r, 0, Math.PI * 2);
        ctx.strokeStyle = pointer.hovering ? 'rgba(52, 211, 153, 0.65)' : 'rgba(165, 180, 252, 0.45)';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Click Shockwave Ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += (rp.maxR - rp.r) * 0.14;
        rp.life -= 0.045;
        if (rp.life <= 0) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(rp.life * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }

      // 3. Drifting Cosmic Stardust & 4-Point Sparkles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.97;
        p.vy *= 0.97;
        p.rot += 0.04;
        p.life -= p.decay;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        if (p.star) {
          drawFourPointStar(p.x, p.y, p.size * 2.1, p.rot, p.color, p.life * 0.9);
        } else {
          ctx.save();
          ctx.globalAlpha = p.life * 0.85;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  // ==================== 3. Ambient Floating Monochrome Bokeh ====================
  function initAmbientBokeh() {
    if (prefersReduced) return;
    const canvas = document.getElementById('ambientBokehCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = window.innerWidth;
    let h = window.innerHeight;
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w;
      canvas.height = h;
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const orbs = Array.from({ length: 28 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 18 + Math.random() * 54,
      vx: (Math.random() - 0.5) * 0.24,
      vy: (Math.random() - 0.5) * 0.24,
      a: 0.018 + Math.random() * 0.045
    }));

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const o of orbs) {
        o.x += o.vx;
        o.y += o.vy;
        if (o.x < -o.r) o.x = w + o.r;
        if (o.x > w + o.r) o.x = -o.r;
        if (o.y < -o.r) o.y = h + o.r;
        if (o.y > h + o.r) o.y = -o.r;

        const g = ctx.createRadialGradient(o.x, o.y, 0, o.x, o.y, o.r);
        g.addColorStop(0, `rgba(255,255,255,${o.a.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // ==================== 4. Card Mouse-Spotlight & Hero 3D Tilt ====================
  function initSpotlightAndTilt() {
    if (prefersReduced) return;

    document.addEventListener('mousemove', (e) => {
      const target = e.target?.closest?.('.spotlight-card');
      if (target) {
        const rect = target.getBoundingClientRect();
        target.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        target.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }
    }, { passive: true });

    const tiltCards = document.querySelectorAll('[data-tilt]');
    tiltCards.forEach((card) => {
      card.addEventListener('mousemove', (e) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.transform = `rotateX(${(-py * 7).toFixed(2)}deg) rotateY(${(px * 7).toFixed(2)}deg) translateY(-2px)`;
      });
      card.addEventListener('mouseleave', () => {
        card.style.transform = '';
      });
    });
  }

  // ==================== 5. Interactive Floating GZW Mascot ====================
  function initMascot() {
    const mascot = document.getElementById('gzwMascot');
    const eyes = document.getElementById('mascotEyes');
    const bubble = document.getElementById('mascotBubble');
    if (!mascot) return;

    if (!prefersReduced && eyes) {
      window.addEventListener('mousemove', (e) => {
        const rect = mascot.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / 260));
        const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / 260));
        eyes.setAttribute('transform', `translate(${(dx * 4.5).toFixed(1)}, ${(dy * 3.2).toFixed(1)})`);
      }, { passive: true });
    }

    const QUOTES = [
      'GZW Bot trực tuyến 24/7! ⚡',
      'Thử /explore farm để trồng cây Zeus nhé 🌾',
      'Gửi link TikTok là bot tự xuất video ngay 🎬',
      'Bấm Ctrl+K để tìm nhanh 99+ lệnh 🔎',
      'Powered By HQMT - GZW Team ✨'
    ];
    let qIdx = 0;
    let hideTimer = null;

    mascot.addEventListener('click', () => {
      if (!bubble) return;
      bubble.textContent = QUOTES[qIdx % QUOTES.length];
      qIdx += 1;
      bubble.hidden = false;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { bubble.hidden = true; }, 3200);
    });
  }

  // ==================== 6. Quick Copy Command Pill ====================
  function initQuickCopy() {
    const btn = document.getElementById('copyQuickCmdBtn');
    const toast = document.getElementById('panelToast');
    if (!btn) return;
    btn.addEventListener('click', () => {
      const txt = btn.getAttribute('data-copy') || '/help';
      navigator.clipboard?.writeText?.(txt).catch(() => {});
      if (toast) {
        toast.textContent = `Đã sao chép lệnh ${txt}`;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2200);
      }
    });
  }

  // ==================== 7. Sidebar Mobile Drawer & Pill Nav Active Spy ====================
  function initNavigation() {
    const sidebar = document.getElementById('appSidebar');
    const backdrop = document.getElementById('sidebarBackdrop');
    const openBtn = document.getElementById('sidebarToggleBtn');
    const closeBtn = document.getElementById('sidebarCloseBtn');
    const sideLinks = [...document.querySelectorAll('.side-link[href^="#"]')];
    const pillLinks = [...document.querySelectorAll('.pill-link[href^="#"]')];
    const allLinks = [...sideLinks, ...pillLinks];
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

    const setActiveHref = (href) => {
      allLinks.forEach((l) => l.classList.toggle('active', l.getAttribute('href') === href));
      const matched = sideLinks.find((l) => l.getAttribute('href') === href);
      if (crumbEl && matched) crumbEl.textContent = matched.getAttribute('data-title') || matched.textContent.trim();
    };

    allLinks.forEach((link) => {
      link.addEventListener('click', () => {
        closeDrawer();
        setActiveHref(link.getAttribute('href'));
      });
    });

    const sectionIds = [...new Set(allLinks.map((l) => l.getAttribute('href')))];
    const sections = sectionIds.map((id) => document.querySelector(id)).filter(Boolean);

    if ('IntersectionObserver' in window && sections.length) {
      const obs = new IntersectionObserver((entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (!visible.length) return;
        setActiveHref(`#${visible[0].target.id}`);
      }, { rootMargin: '-22% 0px -58% 0px', threshold: [0.1, 0.35] });
      sections.forEach((sec) => obs.observe(sec));
    }

    // Reveal animation on scroll
    const reveals = document.querySelectorAll('.reveal');
    if ('IntersectionObserver' in window && reveals.length) {
      const rObs = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('in-view');
            rObs.unobserve(e.target);
          }
        }
      }, { threshold: 0.08 });
      reveals.forEach((el) => rObs.observe(el));
    } else {
      reveals.forEach((el) => el.classList.add('in-view'));
    }

    // Scroll to top button
    const scrollBtn = document.getElementById('scrollTopBtn');
    if (scrollBtn) {
      window.addEventListener('scroll', () => {
        scrollBtn.classList.toggle('show', window.scrollY > 360);
      }, { passive: true });
      scrollBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }
  }

  // ==================== 8. Ctrl+K Command Palette ====================
  function initCommandPalette() {
    const modal = document.getElementById('cmdkModal');
    const input = document.getElementById('cmdkInput');
    const results = document.getElementById('cmdkResults');
    const trigger = document.getElementById('cmdkTrigger');
    const closeBtn = document.getElementById('cmdkClose');
    if (!modal || !input || !results) return;

    const QUICK_LINKS = [
      { icon: '⚡', title: 'Tổng quan & Telemetry', desc: 'Số liệu trực tiếp, Ping Gateway & Uptime', href: '#hero' },
      { icon: '🛡️', title: 'Kiến Trúc & Cơ Chế Phản Ứng', desc: 'Anti-Nuke, Audit Log Backfill, Auto Video Export', href: '#architecture' },
      { icon: '🎵', title: 'Trình Phát Nhạc Live', desc: 'Theo dõi nhạc đang phát DAVE E2EE & Hàng chờ', href: '#musicLive' },
      { icon: '🧩', title: 'Hệ Sinh Thái Modules', desc: 'Nông Trại, Fortune Cookie, Nối Từ 60k+, Ma Sói 2.0', href: '#features' },
      { icon: '📚', title: 'Tài Liệu Hệ Thống Lệnh', desc: 'Tra cứu toàn bộ 99+ Slash Commands của GZW Bot', href: '#commands' },
      { icon: '🚀', title: 'Nhật Ký Cập Nhật', desc: 'Lịch sử phiên bản & tính năng mới nhất', href: '#updates' },
      { icon: '📡', title: 'Giám Sát Hạ Tầng 24/7', desc: 'Sức khoẻ DB, Cloud Backup & sự kiện hệ thống', href: '#systemSec' },
      { icon: '🌐', title: 'Cộng Đồng & System API', desc: 'Liên kết Discord, /health, /api/status, /api/music', href: '#connect' },
      { icon: '🔒', title: 'Chính Sách Bảo Mật & Điều Khoản', desc: 'Minh bạch dữ liệu lưu trữ & quy chuẩn sử dụng GZW Bot', href: '#legal' }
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
        empty.textContent = `Không thấy mục "${q}" — bấm Enter để tìm trong Tài liệu lệnh!`;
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

  // ==================== 9. Live Music Studio Widget (/api/music) ====================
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
        badge.classList.toggle('ok', Boolean(data.engine.davey));
      }

      if (!data.sessions || !data.sessions.length) {
        host.innerHTML = `
          <div class="music-empty">
            <div style="font-size:28px;margin-bottom:8px">🎵</div>
            <strong style="color:#fff;display:block;margin-bottom:6px">Trình Phát Nhạc GZW Sẵn Sàng 24/7</strong>
            <p style="margin:0 0 14px">Vào kênh thoại Discord và dùng <code>/music play</code> để phát nhạc chuẩn <strong>DAVE E2EE</strong>.</p>
            <div class="feat-tags" style="justify-content:center">
              <span class="tag">/music play</span>
              <span class="tag">/music playskip</span>
              <span class="tag">/music filter</span>
              <span class="tag">/music voteskip</span>
              <span class="tag">/music doctor</span>
            </div>
          </div>`;
        return;
      }

      host.innerHTML = data.sessions.map((s) => {
        const pct = s.current.durationSec > 0 ? Math.min(100, Math.round((s.positionSec / s.current.durationSec) * 100)) : 100;
        const upNextHtml = s.upNext?.length
          ? `<div class="feat-tags"><span class="tag">Tiếp theo (${s.queueCount}):</span>${s.upNext.slice(0, 3).map((t) => `<span class="tag">${esc(t.title).slice(0, 36)}</span>`).join('')}</div>`
          : '';
        return `
          <div class="music-live-card spotlight-card">
            <div class="music-live-head">
              ${s.current.thumbnail ? `<img class="music-thumb" src="${esc(s.current.thumbnail)}" alt="Cover">` : '<div class="music-thumb" style="display:flex;align-items:center;justify-content:center;font-size:24px">🎶</div>'}
              <div style="min-width:0;flex:1">
                <div class="music-meta">🎙️ ${esc(s.voiceChannelName)} · 👥 ${s.listeners} · 🎛️ ${esc(s.filterLabel)} · 🔊 ${s.volume}%</div>
                <a class="music-title" href="${esc(s.current.url)}" target="_blank" rel="noopener noreferrer">${esc(s.current.title)}</a>
                <div class="music-meta">🎤 ${esc(s.current.author)} · Yêu cầu bởi ${esc(s.current.requesterTag)}</div>
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:10px;font-family:var(--font-mono);font-size:11.5px;color:var(--muted)">
              <span class="num">${esc(s.positionText)}</span>
              <div class="music-bar" style="flex:1"><div class="music-bar-fill" style="width:${pct}%"></div></div>
              <span class="num">${esc(s.current.durationText)}</span>
            </div>
            ${upNextHtml}
          </div>`;
      }).join('');
    } catch { /* bỏ qua lỗi mạng tạm thời */ }
  }

  // ==================== 10. Legal & Trust Center Tabs ====================
  function initLegalTabs() {
    const tabBtns = document.querySelectorAll('[data-legal-tab]');
    const privacyPanel = document.getElementById('legalPanelPrivacy');
    const termsPanel = document.getElementById('legalPanelTerms');
    if (!tabBtns.length || !privacyPanel || !termsPanel) return;

    function activateLegalTab(target) {
      const mode = target === 'terms' ? 'terms' : 'privacy';
      tabBtns.forEach((btn) => {
        const isActive = btn.dataset.legalTab === mode;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
      privacyPanel.hidden = mode !== 'privacy';
      termsPanel.hidden = mode !== 'terms';
      const activePanel = mode === 'privacy' ? privacyPanel : termsPanel;
      activePanel.classList.add('in-view');
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => activateLegalTab(btn.dataset.legalTab));
    });

    document.querySelectorAll('[data-open-legal]').forEach((link) => {
      link.addEventListener('click', () => {
        activateLegalTab(link.dataset.openLegal);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initSplash();
    initCursorTrail();
    initAmbientBokeh();
    initSpotlightAndTilt();
    initMascot();
    initQuickCopy();
    initNavigation();
    initCommandPalette();
    initLegalTabs();
    refreshMusicWidget();
    setInterval(refreshMusicWidget, 5000);
  });
})();
