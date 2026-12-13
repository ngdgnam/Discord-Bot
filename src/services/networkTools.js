'use strict';

const dns = require('node:dns').promises;
const net = require('node:net');

function sanitizeHost(raw) {
  let host = String(raw || '').trim();
  host = host.replace(/^https?:\/\//i, '').split('/')[0].split('?')[0].trim();
  // Tách port nếu có dạng host:port (không áp dụng cho IPv6 thuần)
  if (host.includes(':') && !host.startsWith('[') && host.indexOf(':') === host.lastIndexOf(':')) {
    host = host.split(':')[0];
  }
  if (!host || host.length > 253 || /[^a-zA-Z0-9.\-:]/.test(host)) return null;
  return host;
}

function isPrivateOrLocalIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return false;
  if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
  if (parts[0] === 169 && parts[1] === 254) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

async function lookupAddress(rawHost) {
  const host = sanitizeHost(rawHost);
  if (!host) return { ok: false, error: 'Tên miền hoặc địa chỉ IP không hợp lệ.' };

  const isIp = net.isIP(host) !== 0;
  let ipv4 = isIp && net.isIPv4(host) ? [host] : [];
  let ipv6 = isIp && net.isIPv6(host) ? [host] : [];
  let mx = [];
  let ns = [];

  if (!isIp) {
    const [aRes, aaaaRes, mxRes, nsRes] = await Promise.allSettled([
      dns.resolve4(host),
      dns.resolve6(host),
      dns.resolveMx(host),
      dns.resolveNs(host)
    ]);
    if (aRes.status === 'fulfilled') ipv4 = aRes.value.slice(0, 6);
    if (aaaaRes.status === 'fulfilled') ipv6 = aaaaRes.value.slice(0, 4);
    if (mxRes.status === 'fulfilled') mx = mxRes.value.slice(0, 4).map((m) => `${m.exchange} (prio ${m.priority})`);
    if (nsRes.status === 'fulfilled') ns = nsRes.value.slice(0, 4);
  }

  const primaryIp = ipv4[0] || ipv6[0] || null;
  let geo = null;
  if (primaryIp && !isPrivateOrLocalIp(primaryIp)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(primaryIp)}?fields=status,country,regionName,city,isp,org,as,query`, {
        signal: controller.signal
      });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (data?.status === 'success') geo = data;
      }
    } catch { /* bỏ qua nếu API geo chậm */ }
  }

  return { ok: true, host, primaryIp, ipv4, ipv6, mx, ns, geo };
}

function tcpProbeOnce(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const socket = new net.Socket();
    let settled = false;
    const finish = (ok, err = null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, ms: Math.round((performance.now() - t0) * 10) / 10, error: err });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false, 'Timeout'));
    socket.once('error', (err) => finish(false, err.code || err.message));
    socket.connect(port, host);
  });
}

async function paping(rawHost, port = 443, count = 4) {
  const host = sanitizeHost(rawHost);
  if (!host) return { ok: false, error: 'Tên miền hoặc IP không hợp lệ.' };
  const safePort = Math.max(1, Math.min(65535, Math.floor(Number(port) || 443)));

  // Chặn probe vào IP nội bộ (SSRF protection)
  let resolvedIp = host;
  if (net.isIP(host) === 0) {
    try {
      const r = await dns.lookup(host);
      resolvedIp = r.address;
    } catch {
      return { ok: false, error: `Không phân giải được tên miền \`${host}\`.` };
    }
  }
  if (isPrivateOrLocalIp(resolvedIp)) {
    return { ok: false, error: 'Không được phép quét địa chỉ mạng nội bộ / localhost.' };
  }

  const probes = [];
  for (let i = 0; i < count; i++) {
    probes.push(await tcpProbeOnce(resolvedIp, safePort, 2500));
  }
  const okProbes = probes.filter((p) => p.ok);
  const times = okProbes.map((p) => p.ms);
  return {
    ok: true,
    host,
    ip: resolvedIp,
    port: safePort,
    probes,
    sent: count,
    received: okProbes.length,
    lossPct: Math.round(((count - okProbes.length) / count) * 100),
    minMs: times.length ? Math.min(...times) : null,
    maxMs: times.length ? Math.max(...times) : null,
    avgMs: times.length ? Math.round((times.reduce((a, b) => a + b, 0) / times.length) * 10) / 10 : null
  };
}

async function checkHost(rawHost) {
  const host = sanitizeHost(rawHost);
  if (!host) return { ok: false, error: 'Tên miền hoặc IP không hợp lệ.' };

  let resolvedIp = host;
  if (net.isIP(host) === 0) {
    try {
      const r = await dns.lookup(host);
      resolvedIp = r.address;
    } catch {
      return { ok: false, error: `Không phân giải được DNS cho \`${host}\`.` };
    }
  }
  if (isPrivateOrLocalIp(resolvedIp)) {
    return { ok: false, error: 'Không được phép kiểm tra địa chỉ mạng nội bộ / localhost.' };
  }

  let httpStatus = null;
  let httpMs = null;
  let protocol = 'https';
  for (const proto of ['https', 'http']) {
    try {
      const t0 = performance.now();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${proto}://${host}`, { method: 'HEAD', redirect: 'follow', signal: controller.signal });
      clearTimeout(timer);
      httpStatus = res.status;
      httpMs = Math.round(performance.now() - t0);
      protocol = proto;
      break;
    } catch { /* thử giao thức tiếp theo */ }
  }

  const [tcp80, tcp443] = await Promise.all([
    tcpProbeOnce(resolvedIp, 80, 2500),
    tcpProbeOnce(resolvedIp, 443, 2500)
  ]);

  return {
    ok: true,
    host,
    ip: resolvedIp,
    alive: Boolean(httpStatus || tcp80.ok || tcp443.ok),
    protocol,
    httpStatus,
    httpMs,
    tcp80,
    tcp443
  };
}

module.exports = {
  sanitizeHost,
  isPrivateOrLocalIp,
  lookupAddress,
  paping,
  checkHost
};
