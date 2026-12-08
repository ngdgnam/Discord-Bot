/**
 * Hiệu ứng "Sóng nổi bật" (Highlight Wave) cho tiêu đề trang web.
 * Tệp JS này có thể được tái sử dụng trên mọi trang HTML.
 * Nó sẽ tự động lấy tiêu đề từ thẻ <title> của trang.
 */

document.addEventListener('DOMContentLoaded', () => {
    // --- Cấu hình cho hiệu ứng ---
    const originalTitle = document.title;
    const placeholderChar = '•';          // Ký tự dùng để làm mờ
    const waveSpeed = 100;                // Tốc độ của sóng (ms)
    const pauseDuration = 3000;           // Dừng 3 giây sau mỗi chu kỳ
    const repeatCount = -1;               // Số lần lặp lại (-1 là lặp vô hạn, 0 là không chạy, 1 là chạy 1 lần)

    let waveIndex = 0;
    let isHiding = true; // Bắt đầu bằng việc làm mờ tiêu đề
    let currentRepeat = 0;

    /**
     * Hàm chính điều khiển vòng lặp hiệu ứng.
     */
    function effectLoop() {
        // Kiểm tra điều kiện lặp lại
        if (repeatCount !== -1 && currentRepeat >= repeatCount) {
            document.title = originalTitle; // Khôi phục tiêu đề gốc và dừng lại
            return;
        }

        if (isHiding) {
            // --- Giai đoạn ẨN (Sóng làm mờ từ trái sang phải) ---
            if (waveIndex < originalTitle.length) {
                const hiddenPart = placeholderChar.repeat(waveIndex + 1);
                const visiblePart = originalTitle.substring(waveIndex + 1);
                document.title = hiddenPart + visiblePart;
                waveIndex++;
                setTimeout(effectLoop, waveSpeed);
            } else {
                // Đã ẩn xong, chuyển sang chế độ hiển thị
                isHiding = false;
                waveIndex = 0; // Đặt lại chỉ số
                setTimeout(effectLoop, 500); // Dừng ngắn
            }
        } else {
            // --- Giai đoạn HIỂN THỊ (Sóng làm rõ từ trái sang phải) ---
            if (waveIndex < originalTitle.length) {
                const revealedPart = originalTitle.substring(0, waveIndex + 1);
                const hiddenPart = placeholderChar.repeat(originalTitle.length - (waveIndex + 1));
                document.title = revealedPart + hiddenPart;
                waveIndex++;
                setTimeout(effectLoop, waveSpeed);
            } else {
                // Đã hiển thị xong, chuyển lại chế độ ẩn sau khi dừng
                isHiding = true;
                waveIndex = 0; // Đặt lại chỉ số
                currentRepeat++; // Hoàn thành một chu kỳ
                setTimeout(effectLoop, pauseDuration);
            }
        }
    }

    // Bắt đầu hiệu ứng sau một khoảng dừng ban đầu
    if (repeatCount !== 0) {
        document.title = originalTitle; // Đảm bảo tiêu đề hiển thị đúng lúc đầu
        setTimeout(effectLoop, 1500);
    }
});

/* ==========================================================
   HỆ THỐNG BẢO VỆ MÃ NGUỒN & PHÁT HIỆN CONSOLE / DEVTOOLS
========================================================== */

(function () {
  // 1. Tự động chèn CSS giao diện kính mờ cao cấp (Glassmorphism UI)
  const style = document.createElement('style');
  style.innerHTML = `
    /* Toast thông báo nhảy bảo vệ */
    .hqmt-protect-overlay {
      position: fixed;
      top: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(-50px) scale(0.92);
      background: rgba(13, 17, 28, 0.88);
      backdrop-filter: blur(20px) saturate(180%);
      -webkit-backdrop-filter: blur(20px) saturate(180%);
      border: 1px solid rgba(244, 63, 94, 0.38);
      border-radius: 18px;
      padding: 14px 22px 16px 18px;
      display: flex;
      align-items: center;
      gap: 15px;
      box-shadow: 0 20px 45px -10px rgba(0, 0, 0, 0.75), 
                  0 0 25px rgba(244, 63, 94, 0.25),
                  inset 0 1px 0 rgba(255, 255, 255, 0.12);
      z-index: 99999999;
      opacity: 0;
      pointer-events: none;
      transition: all 0.42s cubic-bezier(0.34, 1.56, 0.64, 1);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 92vw;
      width: max-content;
      overflow: hidden;
    }
    .hqmt-protect-overlay.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0) scale(1);
      pointer-events: auto;
    }

    /* Icon bảo vệ dạng khiên phát sáng */
    .hqmt-protect-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(239, 68, 68, 0.22), rgba(185, 28, 28, 0.12));
      border: 1px solid rgba(239, 68, 68, 0.45);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #f87171;
      flex-shrink: 0;
      box-shadow: 0 0 15px rgba(239, 68, 68, 0.35);
      animation: hqmtGlow 1.8s ease-in-out infinite alternate;
    }

    /* Nội dung thông báo */
    .hqmt-protect-content {
      display: flex;
      flex-direction: column;
      text-align: left;
    }
    .hqmt-protect-header {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 3px;
    }
    .hqmt-protect-title {
      font-size: 14.5px;
      font-weight: 800;
      color: #ffffff;
      margin: 0;
      letter-spacing: 0.2px;
    }
    .hqmt-protect-badge {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.8px;
      color: #fca5a5;
      background: rgba(239, 68, 68, 0.2);
      border: 1px solid rgba(239, 68, 68, 0.4);
      padding: 1px 7px;
      border-radius: 6px;
      text-transform: uppercase;
    }
    .hqmt-protect-desc {
      font-size: 12.5px;
      color: #cbd5e1;
      margin: 0;
      line-height: 1.4;
      font-weight: 400;
    }

    /* Thanh Progress Bar tự thu ngắn theo thời gian */
    .hqmt-toast-progress {
      position: absolute;
      bottom: 0;
      left: 12px;
      right: 12px;
      height: 2px;
      background: linear-gradient(90deg, #ef4444, #f43f5e, #fb7185);
      border-radius: 2px;
      transform-origin: left;
      transform: scaleX(0);
    }
    .hqmt-protect-overlay.show .hqmt-toast-progress {
      animation: hqmtCountdown 2.5s linear forwards;
    }

    /* Màn hình cảnh báo khi phát hiện Console mở */
    .hqmt-console-blocker {
      position: fixed;
      inset: 0;
      background: rgba(8, 12, 22, 0.96);
      backdrop-filter: blur(24px);
      -webkit-backdrop-filter: blur(24px);
      z-index: 999999999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .hqmt-console-box {
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(244, 63, 94, 0.45);
      border-radius: 24px;
      padding: 40px 32px;
      text-align: center;
      max-width: 450px;
      box-shadow: 0 25px 60px rgba(0, 0, 0, 0.85), 0 0 35px rgba(239, 68, 68, 0.25);
    }
    .hqmt-console-icon {
      width: 68px;
      height: 68px;
      margin: 0 auto 20px auto;
      border-radius: 18px;
      background: rgba(239, 68, 68, 0.15);
      border: 1px solid rgba(239, 68, 68, 0.35);
      display: flex;
      align-items: center;
      justify-content: center;
      color: #ef4444;
      animation: hqmtGlow 1.6s infinite alternate;
    }
    .hqmt-console-title {
      font-size: 21px;
      font-weight: 800;
      color: #ffffff;
      margin: 0 0 12px 0;
      letter-spacing: 0.4px;
    }
    .hqmt-console-desc {
      font-size: 14.5px;
      color: #cbd5e1;
      margin: 0 0 18px 0;
      line-height: 1.6;
    }
    .hqmt-console-status {
      display: inline-block;
      font-size: 12.5px;
      color: #94a3b8;
      background: rgba(255, 255, 255, 0.05);
      padding: 7px 16px;
      border-radius: 20px;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }

    @keyframes hqmtCountdown {
      0% { transform: scaleX(1); }
      100% { transform: scaleX(0); }
    }
    @keyframes hqmtGlow {
      0% { transform: scale(1); box-shadow: 0 0 10px rgba(239, 68, 68, 0.2); }
      100% { transform: scale(1.06); box-shadow: 0 0 22px rgba(239, 68, 68, 0.45); }
    }
  `;
  document.head.appendChild(style);

  // 2. Tạo phần tử Toast thông báo
  const toast = document.createElement('div');
  toast.className = 'hqmt-protect-overlay';
  toast.innerHTML = `
    <div class="hqmt-protect-icon">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
    </div>
    <div class="hqmt-protect-content">
      <div class="hqmt-protect-header">
        <span class="hqmt-protect-title" id="hqmt-toast-title">Cảnh Báo Bản Quyền</span>
        <span class="hqmt-protect-badge">BLOCKED</span>
      </div>
      <p class="hqmt-protect-desc" id="hqmt-toast-desc">Hành động sao chép mã nguồn đã bị hạn chế!</p>
    </div>
    <div class="hqmt-toast-progress"></div>
  `;

  if (document.body) {
    document.body.appendChild(toast);
  } else {
    window.addEventListener('DOMContentLoaded', () => document.body.appendChild(toast), { once: true });
  }

  let hideTimer = null;
  function triggerNotice(customDesc = 'Hành động sao chép mã nguồn đã bị hạn chế!') {
    const descEl = document.getElementById('hqmt-toast-desc');
    if (descEl) descEl.textContent = customDesc;

    // Reset lại animation progress bar
    toast.classList.remove('show');
    void toast.offsetWidth; // Force reflow
    toast.classList.add('show');

    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 2500); // Biến mất sau 2.5 giây
  }

  // 3. Chặn chuột phải (Context menu)
  document.addEventListener('contextmenu', function (e) {
    e.preventDefault();
    triggerNotice('Nhấp chuột phải đã bị vô hiệu hóa!');
  });

  // 4. Chặn sự kiện Copy trực tiếp trên trình duyệt
  let internalCopy = false; // Cờ cho phép copy nội bộ (dùng để xóa clipboard)
  document.addEventListener('copy', function (e) {
    if (internalCopy) return;
    e.preventDefault();
    triggerNotice('Sao chép nội dung & mã nguồn đã bị hạn chế!');
  });

  // 5. Chặn kéo thả hình ảnh/văn bản
  document.addEventListener('dragstart', function (e) {
    e.preventDefault();
  });

  // 6. Chặn các tổ hợp phím (Ctrl+C, Ctrl+X, F12, Ctrl+U, Ctrl+S, DevTools...)
  document.addEventListener('keydown', function (e) {
    const isCtrlOrCmd = e.ctrlKey || e.metaKey;
    const isShift = e.shiftKey;
    const key = e.key ? e.key.toUpperCase() : '';

    // Chặn F12
    if (e.keyCode === 123 || key === 'F12') {
      e.preventDefault();
      triggerNotice('Truy cập Developer Tools đã bị chặn!');
      return false;
    }

    // Chặn phím tắt mở DevTools (Ctrl+Shift+I / J / C / K)
    if (isCtrlOrCmd && isShift && (key === 'I' || key === 'J' || key === 'C' || key === 'K')) {
      e.preventDefault();
      triggerNotice('Truy cập mã nguồn đã bị chặn!');
      return false;
    }

    // Chặn xem nguồn trang (Ctrl + U)
    if (isCtrlOrCmd && key === 'U') {
      e.preventDefault();
      triggerNotice('Xem mã nguồn trang web đã bị chặn!');
      return false;
    }

    // Chặn lưu trang (Ctrl + S)
    if (isCtrlOrCmd && key === 'S') {
      e.preventDefault();
      triggerNotice('Tải xuống trang web đã bị hạn chế!');
      return false;
    }

    // Chặn phím tắt Sao chép & Cắt (Ctrl + C, Ctrl + X)
    if (isCtrlOrCmd && (key === 'C' || key === 'X')) {
      e.preventDefault();
      triggerNotice('Phím tắt sao chép mã nguồn đã bị chặn!');
      return false;
    }
  });

  // ------------------------------------------------------------------------
  // 7. CƠ CHẾ PHÁT HIỆN VÀ CHẶN TRUY CẬP KHI CONSOLE MỞ TRƯỚC HOẶC TRONG LÚC VÀO WEB
  // ------------------------------------------------------------------------
  let blockerOverlay = null;

  function showConsoleBlocker() {
    if (document.getElementById('hqmt-console-blocker')) return;

    blockerOverlay = document.createElement('div');
    blockerOverlay.id = 'hqmt-console-blocker';
    blockerOverlay.className = 'hqmt-console-blocker';
    blockerOverlay.innerHTML = `
      <div class="hqmt-console-box">
        <div class="hqmt-console-icon">
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path>
            <line x1="12" y1="9" x2="12" y2="13"></line>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
          </svg>
        </div>
        <div class="hqmt-console-title">CẢNH BÁO TRUY CẬP</div>
        <div class="hqmt-console-desc">
          Phát hiện <b>Developer Tools / Console</b> đang mở.<br/>
          Vui lòng tắt Console để tiếp tục truy cập website.
        </div>
        <div class="hqmt-console-status">Hệ thống sẽ tự động mở lại ngay khi bạn đóng Console</div>
      </div>
    `;

    if (document.body) {
      document.body.appendChild(blockerOverlay);
      document.body.style.overflow = 'hidden';
    } else {
      window.addEventListener('DOMContentLoaded', () => {
        document.body.appendChild(blockerOverlay);
        document.body.style.overflow = 'hidden';
      }, { once: true });
    }
  }

  function hideConsoleBlocker() {
    const el = document.getElementById('hqmt-console-blocker');
    if (el) {
      el.remove();
      blockerOverlay = null;
      if (document.body) {
        document.body.style.overflow = '';
      }
    }
  }

  // Hàm kiểm tra trạng thái DevTools
  function detectDevTools() {
    const threshold = 160;
    // Kiểm tra chênh lệch kích thước cửa sổ (khi DevTools ghim cạnh hoặc đáy)
    const isDocked = (window.outerWidth - window.innerWidth > threshold) ||
                     (window.outerHeight - window.innerHeight > threshold);

    let isConsoleOpen = isDocked;

    // Kiểm tra bổ sung bằng debugger (khi DevTools mở dạng cửa sổ tách rời)
    if (!isConsoleOpen) {
      const start = performance.now();
      debugger;
      if (performance.now() - start > 100) {
        isConsoleOpen = true;
      }
    }

    if (isConsoleOpen) {
      showConsoleBlocker();
    } else {
      hideConsoleBlocker();
    }
  }

  // Chạy ngay khi tải file (bắt trường hợp mở console trước khi load web)
  detectDevTools();

  // Định kỳ quét và theo dõi sự kiện resize
  setInterval(detectDevTools, 350);
  window.addEventListener('resize', detectDevTools);
  window.addEventListener('DOMContentLoaded', detectDevTools);

  // ------------------------------------------------------------------------
  // 8. CHỐNG CHỤP / QUAY MÀN HÌNH (áp dụng mọi thiết bị: PC, laptop, điện thoại,
  //    tablet, TV...). Lưu ý: trình duyệt KHÔNG có API chặn tuyệt đối việc chụp
  //    màn hình, nên đây là cơ chế "giảm thiểu" nhiều lớp (best-effort).
  // ------------------------------------------------------------------------
  const SHOT_CFG = {
    enabled: true,          // Bật / tắt toàn bộ tính năng
    hideOnBlur: true,       // Che nội dung khi cửa sổ mất focus (chặn Snipping Tool, Win+Shift+S, app switcher...)
    flashMs: 3000,          // Thời gian che màn hình khi phát hiện phím chụp (ms)
    blockPrint: true,       // Chặn in trang / lưu PDF (Ctrl+P)
    watermark: false,       // Bật watermark mờ phủ toàn trang để răn đe khi bị chụp
    watermarkText: ''       // Nội dung watermark (để trống = tên miền + ngày)
  };

  if (SHOT_CFG.enabled) {
    // 8.1 CSS: tấm chắn đen, chặn in, chặn chọn / giữ-lưu ảnh trên mobile
    const shotStyle = document.createElement('style');
    shotStyle.innerHTML = `
      /* ===== Tấm chắn chống chụp màn hình (nền đặc, không lộ nội dung phía sau) ===== */
      .hqmt-shot-shield {
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        display: none;
        align-items: center;
        justify-content: center;
        padding: 24px;
        overflow: hidden;
        background:
          radial-gradient(1200px 700px at 50% -10%, #1b1030 0%, rgba(27, 16, 48, 0) 60%),
          radial-gradient(900px 600px at 50% 120%, #2a0f1c 0%, rgba(42, 15, 28, 0) 60%),
          #05070d;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .hqmt-shot-shield.on {
        display: flex;
        animation: hqmtShieldIn 0.22s ease-out both;
      }

      /* Lưới chấm mờ + quầng sáng chuyển động ở nền */
      .hqmt-shot-grid {
        position: absolute;
        inset: 0;
        background-image: radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px);
        background-size: 26px 26px;
        -webkit-mask-image: radial-gradient(circle at center, #000 0%, transparent 72%);
        mask-image: radial-gradient(circle at center, #000 0%, transparent 72%);
        pointer-events: none;
      }
      .hqmt-shot-orb {
        position: absolute;
        border-radius: 50%;
        filter: blur(90px);
        opacity: 0.55;
        pointer-events: none;
        animation: hqmtOrbFloat 9s ease-in-out infinite alternate;
      }
      .hqmt-shot-orb.o1 { width: 420px; height: 420px; background: #f43f5e; top: -140px; left: -120px; }
      .hqmt-shot-orb.o2 { width: 460px; height: 460px; background: #6366f1; bottom: -180px; right: -140px; animation-delay: -4s; }

      /* Thẻ kính mờ ở giữa */
      .hqmt-shot-card {
        position: relative;
        width: 100%;
        max-width: 440px;
        padding: 44px 34px 30px;
        text-align: center;
        border-radius: 28px;
        background: linear-gradient(160deg, rgba(30, 41, 70, 0.72), rgba(15, 23, 42, 0.86));
        border: 1px solid rgba(255, 255, 255, 0.09);
        box-shadow:
          0 30px 70px -15px rgba(0, 0, 0, 0.85),
          0 0 60px rgba(244, 63, 94, 0.14),
          inset 0 1px 0 rgba(255, 255, 255, 0.14);
        -webkit-backdrop-filter: blur(18px) saturate(160%);
        backdrop-filter: blur(18px) saturate(160%);
        animation: hqmtCardPop 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both;
      }
      .hqmt-shot-card::before {
        content: "";
        position: absolute;
        top: 0;
        left: 18%;
        right: 18%;
        height: 2px;
        border-radius: 2px;
        background: linear-gradient(90deg, transparent, #fb7185, #f43f5e, transparent);
      }

      /* Icon khiên + vòng sóng lan tỏa */
      .hqmt-shot-icon {
        position: relative;
        width: 84px;
        height: 84px;
        margin: 0 auto 24px;
        border-radius: 26px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #fb7185;
        background: linear-gradient(135deg, rgba(244, 63, 94, 0.28), rgba(190, 18, 60, 0.12));
        border: 1px solid rgba(251, 113, 133, 0.5);
        box-shadow: 0 0 30px rgba(244, 63, 94, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.18);
      }
      .hqmt-shot-icon::before,
      .hqmt-shot-icon::after {
        content: "";
        position: absolute;
        inset: 0;
        border-radius: 26px;
        border: 1.5px solid rgba(244, 63, 94, 0.55);
        animation: hqmtRing 2.4s ease-out infinite;
      }
      .hqmt-shot-icon::after { animation-delay: 1.2s; }

      .hqmt-shot-badge {
        display: inline-block;
        margin-bottom: 14px;
        padding: 3px 11px;
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 1.4px;
        text-transform: uppercase;
        color: #fda4af;
        background: rgba(244, 63, 94, 0.14);
        border: 1px solid rgba(244, 63, 94, 0.38);
        border-radius: 999px;
      }
      .hqmt-shot-title {
        margin: 0 0 10px;
        font-size: 23px;
        font-weight: 800;
        letter-spacing: 0.2px;
        color: #fff;
      }
      .hqmt-shot-desc {
        margin: 0 auto 24px;
        max-width: 340px;
        font-size: 14.5px;
        line-height: 1.65;
        color: #b6c2d6;
      }
      .hqmt-shot-status {
        display: inline-flex;
        align-items: center;
        gap: 9px;
        padding: 8px 16px;
        font-size: 12.5px;
        color: #94a3b8;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 999px;
      }
      .hqmt-shot-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #f43f5e;
        box-shadow: 0 0 10px #f43f5e;
        animation: hqmtDot 1.3s ease-in-out infinite;
      }
      .hqmt-shot-foot {
        margin-top: 22px;
        padding-top: 16px;
        font-size: 11.5px;
        letter-spacing: 0.4px;
        color: #64748b;
        border-top: 1px solid rgba(255, 255, 255, 0.06);
      }

      @keyframes hqmtShieldIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes hqmtCardPop {
        from { opacity: 0; transform: translateY(14px) scale(0.94); }
        to   { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes hqmtRing {
        0%   { transform: scale(1);   opacity: 0.75; }
        100% { transform: scale(1.7); opacity: 0; }
      }
      @keyframes hqmtDot {
        0%, 100% { opacity: 1;   transform: scale(1); }
        50%      { opacity: 0.4; transform: scale(0.75); }
      }
      @keyframes hqmtOrbFloat {
        from { transform: translate(0, 0) scale(1); }
        to   { transform: translate(40px, 30px) scale(1.12); }
      }

      @media (max-width: 480px) {
        .hqmt-shot-card { padding: 36px 22px 24px; border-radius: 24px; }
        .hqmt-shot-icon { width: 72px; height: 72px; border-radius: 22px; margin-bottom: 20px; }
        .hqmt-shot-title { font-size: 20px; }
        .hqmt-shot-desc { font-size: 13.5px; }
      }
      @media (prefers-reduced-motion: reduce) {
        .hqmt-shot-shield *, .hqmt-shot-shield *::before, .hqmt-shot-shield *::after { animation: none !important; }
      }

      .hqmt-watermark {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483000;
        opacity: 0.09;
      }

      body {
        -webkit-user-select: none;
        user-select: none;
        -webkit-touch-callout: none;
        -webkit-tap-highlight-color: transparent;
      }
      input, textarea, [contenteditable="true"] {
        -webkit-user-select: text;
        user-select: text;
      }
      img, video, canvas, svg {
        -webkit-user-drag: none;
        -webkit-touch-callout: none;
      }

      @media print {
        html, body { display: none !important; visibility: hidden !important; }
      }
    `;
    document.head.appendChild(shotStyle);

    // 8.2 Tấm chắn che toàn bộ màn hình (quản lý theo nhiều "lý do" độc lập)
    let shield = null;
    const shieldReasons = new Set();
    let flashTimer = null;

    // Nội dung hiển thị theo từng lý do (ưu tiên từ trên xuống dưới)
    const SHIELD_TEXT = {
      flash: {
        badge: 'Đã chặn',
        title: 'Phát hiện chụp màn hình',
        desc: 'Hành động chụp hoặc quay màn hình bị hạn chế để bảo vệ nội dung bản quyền của website.',
        status: 'Nội dung sẽ tự hiển thị lại sau giây lát'
      },
      print: {
        badge: 'Đã chặn',
        title: 'Không hỗ trợ in trang',
        desc: 'Nội dung trang này không cho phép in hoặc xuất ra PDF.',
        status: 'Đóng hộp thoại in để tiếp tục'
      },
      hidden: {
        badge: 'Bảo vệ',
        title: 'Nội dung đã được ẩn',
        desc: 'Trang đang chạy nền. Nội dung được che lại để tránh bị ghi hình ngoài ý muốn.',
        status: 'Quay lại trang để tiếp tục xem'
      },
      blur: {
        badge: 'Bảo vệ',
        title: 'Nội dung được bảo vệ',
        desc: 'Chụp hoặc quay màn hình bị hạn chế trên website này. Nhấp vào cửa sổ trình duyệt để tiếp tục xem.',
        status: 'Tự động mở lại khi bạn quay về trang'
      }
    };
    const SHIELD_PRIORITY = ['flash', 'print', 'hidden', 'blur'];

    function ensureShield() {
      if (shield && shield.isConnected) return shield;
      shield = document.createElement('div');
      shield.className = 'hqmt-shot-shield';
      shield.setAttribute('aria-hidden', 'true');
      shield.innerHTML = `
        <div class="hqmt-shot-grid"></div>
        <div class="hqmt-shot-orb o1"></div>
        <div class="hqmt-shot-orb o2"></div>
        <div class="hqmt-shot-card">
          <div class="hqmt-shot-icon">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
              <rect x="9" y="10.5" width="6" height="5" rx="1.2"></rect>
              <path d="M10.5 10.5V9a1.5 1.5 0 0 1 3 0v1.5"></path>
            </svg>
          </div>
          <div class="hqmt-shot-badge" id="hqmt-shot-badge"></div>
          <h2 class="hqmt-shot-title" id="hqmt-shot-title"></h2>
          <p class="hqmt-shot-desc" id="hqmt-shot-desc"></p>
          <div class="hqmt-shot-status"><span class="hqmt-shot-dot"></span><span id="hqmt-shot-status"></span></div>
          <div class="hqmt-shot-foot">Protected Content • ${location.hostname}</div>
        </div>
      `;
      (document.body || document.documentElement).appendChild(shield);
      return shield;
    }

    function renderShield() {
      if (!document.body) {
        window.addEventListener('DOMContentLoaded', renderShield, { once: true });
        return;
      }
      const el = ensureShield();
      const active = SHIELD_PRIORITY.find(r => shieldReasons.has(r));
      if (active) {
        const t = SHIELD_TEXT[active];
        el.querySelector('#hqmt-shot-badge').textContent = t.badge;
        el.querySelector('#hqmt-shot-title').textContent = t.title;
        el.querySelector('#hqmt-shot-desc').textContent = t.desc;
        el.querySelector('#hqmt-shot-status').textContent = t.status;
      }
      el.classList.toggle('on', !!active);
    }

    function setShield(reason, on) {
      if (on) shieldReasons.add(reason); else shieldReasons.delete(reason);
      renderShield();
    }

    function flashShield(ms) {
      setShield('flash', true);
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setShield('flash', false), ms || SHOT_CFG.flashMs);
    }

    // 8.3 Ghi đè clipboard để xóa ảnh chụp (PrintScreen trên Windows lưu ảnh vào clipboard)
    function wipeClipboard() {
      const fallback = () => {
        internalCopy = true;
        try {
          const ta = document.createElement('textarea');
          ta.value = ' ';
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none;';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        } catch (_) { /* bỏ qua */ }
        internalCopy = false;
      };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(' ').catch(fallback);
        } else {
          fallback();
        }
      } catch (_) {
        fallback();
      }
    }

    function onCaptureAttempt(msg) {
      flashShield();
      wipeClipboard();
      triggerNotice(msg || 'Chụp màn hình đã bị hạn chế!');
    }

    // 8.4 Phát hiện phím chụp màn hình (Windows / macOS / Linux)
    function handleShotKeys(e) {
      const key = (e.key || '').toLowerCase();
      const code = e.code || '';
      const isPrintScreen = key === 'printscreen' || code === 'PrintScreen' || e.keyCode === 44;

      // PrintScreen, Alt+PrintScreen, Ctrl+PrintScreen
      if (isPrintScreen) {
        e.preventDefault();
        onCaptureAttempt('Phím chụp màn hình đã bị chặn!');
        return;
      }

      // Windows: Win + Shift + S (Snipping Tool)
      if (e.metaKey && e.shiftKey && key === 's') {
        e.preventDefault();
        onCaptureAttempt('Công cụ chụp màn hình đã bị chặn!');
        return;
      }

      // macOS: Cmd + Shift + 3 / 4 / 5 / 6
      if (e.metaKey && e.shiftKey && (code === 'Digit3' || code === 'Digit4' || code === 'Digit5' || code === 'Digit6')) {
        e.preventDefault();
        onCaptureAttempt('Chụp màn hình đã bị hạn chế!');
        return;
      }

      // Chặn in trang / lưu PDF (Ctrl+P / Cmd+P)
      if (SHOT_CFG.blockPrint && (e.ctrlKey || e.metaKey) && key === 'p') {
        e.preventDefault();
        triggerNotice('In trang đã bị chặn!');
      }
    }
    window.addEventListener('keydown', handleShotKeys, true);
    window.addEventListener('keyup', handleShotKeys, true);

    // 8.5 Che nội dung khi mất focus / chuyển tab / vào app switcher (mobile, tablet, TV)
    let armed = false;
    const arm = () => { armed = true; syncFocus(); };
    ['pointerdown', 'touchstart', 'keydown', 'focus'].forEach(evt =>
      window.addEventListener(evt, arm, { once: true, passive: true, capture: true })
    );

    function syncFocus() {
      if (!SHOT_CFG.hideOnBlur || !armed) return;
      setShield('blur', !document.hasFocus());
    }
    window.addEventListener('blur', () => setTimeout(syncFocus, 0));
    window.addEventListener('focus', syncFocus);
    setInterval(syncFocus, 400);

    document.addEventListener('visibilitychange', () => {
      setShield('hidden', document.visibilityState === 'hidden');
    });
    window.addEventListener('pagehide', () => setShield('hidden', true));
    window.addEventListener('pageshow', () => setShield('hidden', document.visibilityState === 'hidden'));

    // 8.6 Chặn in qua menu trình duyệt
    if (SHOT_CFG.blockPrint) {
      window.addEventListener('beforeprint', () => setShield('print', true));
      window.addEventListener('afterprint', () => setShield('print', false));
      if (window.matchMedia) {
        const mq = window.matchMedia('print');
        const onPrintChange = (ev) => setShield('print', ev.matches);
        if (mq.addEventListener) mq.addEventListener('change', onPrintChange);
        else if (mq.addListener) mq.addListener(onPrintChange);
      }
    }

    // 8.7 Watermark mờ (tùy chọn)
    if (SHOT_CFG.watermark) {
      const buildWatermark = () => {
        const text = (SHOT_CFG.watermarkText || (location.hostname + ' • ' + new Date().toLocaleDateString('vi-VN')))
          .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const svg =
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">' +
          '<text x="50%" y="50%" text-anchor="middle" fill="#888" font-size="18" font-family="Arial,sans-serif" ' +
          'transform="rotate(-25 160 100)">' + text + '</text></svg>';
        const wm = document.createElement('div');
        wm.className = 'hqmt-watermark';
        wm.style.backgroundImage = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")';
        document.body.appendChild(wm);
      };
      if (document.body) buildWatermark();
      else window.addEventListener('DOMContentLoaded', buildWatermark, { once: true });
    }
  }
})();
