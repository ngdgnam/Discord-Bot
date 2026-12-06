/**
 * Cloudflare Worker độc lập: Nhận Webhook trực tiếp từ SePay -> Gửi Embed thông báo về Discord Webhook.
 * Chạy 24/7 trên Cloudflare Edge, KHÔNG phụ thuộc vào bot Discord trên Plesk.
 *
 * Biến môi trường (Cloudflare Worker -> Settings -> Variables and Secrets):
 *  - DISCORD_WEBHOOK_URL (bắt buộc): Link Discord Webhook nhận thông báo chuyển khoản
 *  - SEPAY_API_KEY       (khuyên dùng): API Key cấu hình ở SePay (kiểu chứng thực: API Key)
 *  - TRANSFER_FILTER     (tuỳ chọn): "in" (chỉ nhận tiền vào - mặc định) hoặc "all" (cả vào & ra)
 *  - MENTION_ROLE_ID     (tuỳ chọn): ID Role cần ping khi có tiền vào
 *  - MENTION_USER_ID     (tuỳ chọn): ID User cần ping khi có tiền vào
 */

function fmtVnd(amount) {
  const n = Number(amount) || 0;
  return `${new Intl.NumberFormat('vi-VN').format(n)}₫`;
}

function maskAccount(acc) {
  const s = String(acc || '').trim();
  if (!s) return '–';
  return s.length > 6 ? `${s.slice(0, 2)}***${s.slice(-4)}` : s;
}

function constantTimeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' || request.method === 'HEAD') {
      return jsonResponse({
        ok: true,
        service: 'gzw-banking-gateway',
        configured: Boolean(env.DISCORD_WEBHOOK_URL),
        authEnabled: Boolean(env.SEPAY_API_KEY),
        filter: (env.TRANSFER_FILTER || 'in').toLowerCase()
      });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method Not Allowed' }, 405);
    }

    // 1. Xác thực API Key từ SePay (Header: Authorization: Apikey <KEY>)
    if (env.SEPAY_API_KEY) {
      const authHeader = (request.headers.get('Authorization') || '').trim();
      const expected = `Apikey ${String(env.SEPAY_API_KEY).trim()}`;
      if (!constantTimeEqual(authHeader, expected)) {
        return jsonResponse({ success: false, message: 'Unauthorized' }, 401);
      }
    }

    if (!env.DISCORD_WEBHOOK_URL) {
      return jsonResponse({ success: false, message: 'Missing DISCORD_WEBHOOK_URL' }, 500);
    }

    // 2. Đọc payload JSON từ SePay
    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ success: false, message: 'Invalid JSON' }, 400);
    }

    const transferType = String(payload.transferType || 'in').toLowerCase();
    const filterMode = String(env.TRANSFER_FILTER || 'in').toLowerCase();
    if (filterMode === 'in' && transferType !== 'in') {
      return jsonResponse({ success: true, skipped: 'outgoing_ignored' }, 200);
    }

    const isIncoming = transferType === 'in';
    const amountText = `${isIncoming ? '+' : '-'}${fmtVnd(payload.transferAmount)}`;
    const bankName = payload.gateway || 'Ngân hàng';
    const contentText = String(payload.content || payload.description || 'Không có nội dung').trim().slice(0, 1000);
    const accText = payload.subAccount
      ? `${maskAccount(payload.accountNumber)} (VA: \`${payload.subAccount}\`)`
      : `\`${maskAccount(payload.accountNumber)}\``;

    const fields = [
      { name: '🏦 Ngân hàng', value: `\`${bankName}\``, inline: true },
      { name: '💳 Tài khoản', value: accText, inline: true },
      { name: '🧾 Mã tham chiếu', value: `\`${payload.referenceCode || payload.id || '–'}\``, inline: true },
      { name: '📝 Nội dung chuyển khoản', value: `> ${contentText.replace(/\n+/g, '\n> ')}`, inline: false }
    ];

    if (payload.code) {
      fields.push({ name: '🏷️ Mã thanh toán', value: `\`${payload.code}\``, inline: true });
    }
    if (payload.accumulated !== undefined && payload.accumulated !== null) {
      fields.push({ name: '💰 Số dư sau GD', value: `\`${fmtVnd(payload.accumulated)}\``, inline: true });
    }
    if (payload.transactionDate) {
      fields.push({ name: '🕒 Thời gian GD', value: `\`${payload.transactionDate}\``, inline: true });
    }

    const embed = {
      color: isIncoming ? 0x10b981 : 0xf59e0b,
      author: { name: `GZW Auto Banking • ${bankName}` },
      title: isIncoming
        ? `💚 ${amountText} • Nhận Chuyển Khoản Thành Công`
        : `💸 ${amountText} • Biến Động Số Dư`,
      fields,
      footer: { text: `GZW Payment Gateway • Mã GD #${payload.id ?? '–'}` },
      timestamp: new Date().toISOString()
    };

    const mentions = [];
    const allowedUsers = [];
    const allowedRoles = [];
    if (isIncoming && env.MENTION_ROLE_ID && /^\d{17,20}$/.test(env.MENTION_ROLE_ID.trim())) {
      const rid = env.MENTION_ROLE_ID.trim();
      mentions.push(`<@&${rid}>`);
      allowedRoles.push(rid);
    }
    if (isIncoming && env.MENTION_USER_ID && /^\d{17,20}$/.test(env.MENTION_USER_ID.trim())) {
      const uid = env.MENTION_USER_ID.trim();
      mentions.push(`<@${uid}>`);
      allowedUsers.push(uid);
    }

    const discordBody = {
      username: 'GZW Banking',
      content: mentions.length ? `${mentions.join(' ')} 💳 Giao dịch mới **${amountText}** đã được ghi nhận!` : undefined,
      embeds: [embed],
      allowed_mentions: { parse: [], users: allowedUsers, roles: allowedRoles }
    };

    const res = await fetch(String(env.DISCORD_WEBHOOK_URL).trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(discordBody)
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return jsonResponse({ success: false, discordStatus: res.status, detail: errText.slice(0, 200) }, 502);
    }

    return jsonResponse({ success: true }, 200);
  }
};
