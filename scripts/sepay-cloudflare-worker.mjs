/**
 * Cloudflare Worker: SePay -> Discord Webhook Relay (24/7 không phụ thuộc bot sống/chết).
 *
 * Cách dùng trên Cloudflare Dashboard (Worker `sepay-relay`):
 * 1. Dán toàn bộ file này vào code của Worker `sepay-relay` -> bấm Deploy.
 * 2. Vào Settings -> Variables and Secrets -> thêm các biến:
 *    - DISCORD_WEBHOOK_URL : Link Discord Webhook kênh nhận thông báo chuyển khoản (Bắt buộc)
 *    - SEPAY_API_KEY       : API Key đặt bên SePay (khớp với Authorization: Apikey <KEY>)
 *    - BOT_WEBHOOK_URL     : (Tuỳ chọn) https://gzw.hqmt.io.vn/api/sepay-webhook để đồng bộ đơn Store /receipt khi bot đang online
 */

function fmtVnd(amount) {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(Number(amount) || 0))}₫`;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'GET') {
      return new Response(JSON.stringify({ ok: true, service: 'sepay-discord-relay' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'method_not_allowed' }), { status: 405 });
    }

    // 1) Kiểm tra API Key từ SePay (nếu đã đặt SEPAY_API_KEY trên Worker)
    if (env.SEPAY_API_KEY) {
      const auth = String(request.headers.get('authorization') || '').trim();
      const match = auth.match(/^(?:Apikey|Bearer)\s+(.+)$/i);
      const token = match ? match[1].trim() : '';
      if (!token || token !== String(env.SEPAY_API_KEY).trim()) {
        return new Response(JSON.stringify({ success: false, error: 'unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ success: false, error: 'invalid_json' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const amount = Number(body.transferAmount || 0);
    const isIncoming = body.transferType !== 'out';
    const sign = isIncoming ? '+' : '-';
    const contentText = String(body.content || body.description || '').trim();
    const orderMatch = `${body.code || ''} ${contentText}`.match(/\b(NV-\d{8}-\d{4})\b/i);

    const fields = [
      { name: '🏦 Ngân hàng', value: String(body.gateway || 'Ngân hàng'), inline: true },
      { name: '💳 Số tài khoản', value: body.accountNumber ? `\`${body.accountNumber}\`` : '–', inline: true },
      { name: '💰 Số tiền', value: `**${sign}${fmtVnd(amount)}**`, inline: true },
      { name: '📝 Nội dung CK', value: contentText ? `\`${contentText.slice(0, 200)}\`` : '_Không có_', inline: false }
    ];
    if (body.referenceCode) fields.push({ name: '🔖 Mã tham chiếu', value: `\`${body.referenceCode}\``, inline: true });
    if (Number(body.accumulated) > 0) fields.push({ name: '📊 Số dư sau GD', value: fmtVnd(body.accumulated), inline: true });
    if (body.transactionDate) fields.push({ name: '🕒 Thời gian', value: String(body.transactionDate), inline: true });
    if (orderMatch) fields.push({ name: '🧾 Mã đơn phát hiện', value: `\`${orderMatch[1].toUpperCase()}\``, inline: false });

    const discordPayload = {
      username: 'SePay Ngân Hàng',
      embeds: [{
        color: isIncoming ? 0x22c55e : 0xef4444,
        title: isIncoming
          ? `💸 +${fmtVnd(amount)} • Tiền Vào Tài Khoản`
          : `📤 -${fmtVnd(amount)} • Tiền Ra Tài Khoản`,
        fields,
        footer: { text: `SePay • Giao dịch #${body.id ?? 'N/A'}` },
        timestamp: new Date().toISOString()
      }]
    };

    // 2) Gửi thẳng tới Discord Webhook (luôn sống 24/7 dù bot có sập)
    if (env.DISCORD_WEBHOOK_URL) {
      await fetch(env.DISCORD_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(discordPayload)
      }).catch(() => {});
    }

    // 3) Tuỳ chọn: chuyển tiếp chạy nền sang Bot để lưu DB & tự đánh dấu đơn /receipt PAID (nếu bot đang online)
    if (env.BOT_WEBHOOK_URL) {
      const headers = {
        'Content-Type': 'application/json',
        'X-Relay-Forwarded': '1'
      };
      if (env.SEPAY_API_KEY) headers.Authorization = `Apikey ${env.SEPAY_API_KEY}`;
      ctx.waitUntil(
        fetch(env.BOT_WEBHOOK_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify(body)
        }).catch(() => {})
      );
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
