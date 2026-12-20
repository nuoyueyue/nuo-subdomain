import tls from 'node:tls';
import dns from 'node:dns/promises';
import { dns as dnsApi } from './dns/facade.js';
import { createTtlCache } from './limits.js';
import { isPublicIp } from './net-guard.js';

/* ==========================================================================
   域名体检：SSL 证书、解析结果、根域名到期时间
   全部带缓存，详情页刷新不会每次都去打握手
   ========================================================================== */

const sslCache = createTtlCache({ ttlMs: 10 * 60_000, maxKeys: 5000 });
const lookupCache = createTtlCache({ ttlMs: 60_000, maxKeys: 5000 });

function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((r) => setTimeout(() => r(fallback), ms)),
  ]);
}

/**
 * 对已校验过的公网 IP 做 TLS 握手；用 IP 建连 + SNI=host，避免二次解析造成 DNS rebinding。
 */
function certOf(host, ip, timeout = 5000) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(v);
    };
    let socket;
    try {
      socket = tls.connect({
        host: ip,
        port: 443,
        servername: host,
        rejectUnauthorized: false,
        ALPNProtocols: ['http/1.1'],
      });
    } catch (err) {
      resolve({ ok: false, error: err.message });
      return;
    }
    socket.setTimeout(timeout);
    socket.once('timeout', () => done({ ok: false, error: 'TLS 握手超时' }));
    socket.once('error', (err) => done({ ok: false, error: err.code || err.message }));
    socket.once('secureConnect', () => {
      const cert = socket.getPeerCertificate(false);
      if (!cert || !cert.valid_to) {
        done({ ok: false, error: '对方未提供证书' });
        return;
      }
      const mismatch = tls.checkServerIdentity(host, cert);
      done({
        ok: true,
        issuer: (cert.issuer && (cert.issuer.O || cert.issuer.CN)) || '未知签发机构',
        subject: cert.subject?.CN || host,
        validFrom: cert.valid_from ? new Date(cert.valid_from).toISOString() : null,
        validTo: new Date(cert.valid_to).toISOString(),
        match: !mismatch,
        mismatch: mismatch ? mismatch.message : '',
      });
    });
  });
}

/** 读取证书信息，失败也返回结构化结果，前端据此显示「未检测到证书」；force=true 时绕过缓存 */
export async function sslInfo(host, { force = false } = {}) {
  const now = Date.now();
  if (dnsApi.mock) {
    return { status: 'mock', ok: false, message: '模拟模式不检测真实证书', daysLeft: null, mock: true };
  }
  if (!force) {
    const hit = sslCache.get(host, now);
    if (hit) return hit;
  }

  // 先解析目标地址并过滤内网 / 回环 / 链路本地，避免被当成内网扫描器
  const resolved = await withTimeout(dns.lookup(host, { all: true, verbatim: true }), 3000, null);
  const publicIps = Array.isArray(resolved) ? resolved.map((x) => x.address).filter(isPublicIp) : [];
  let value;
  if (!Array.isArray(resolved) || !resolved.length) {
    value = { status: 'none', ok: false, message: resolved ? '域名尚未解析到公网地址' : '解析超时', daysLeft: null };
  } else if (!publicIps.length) {
    value = { status: 'blocked', ok: false, message: '记录指向内网或保留地址，不提供检测', daysLeft: null };
  } else {
    const raw = await certOf(host, publicIps[0]);
  if (!raw.ok) {
    value = { status: 'none', ok: false, message: raw.error || '未检测到证书', daysLeft: null };
  } else {
    const daysLeft = Math.floor((new Date(raw.validTo).getTime() - now) / 864e5);
    if (!raw.match) {
      value = {
        status: 'mismatch', ok: false, message: '证书与域名不匹配', daysLeft,
        issuer: raw.issuer, validTo: raw.validTo, detail: raw.mismatch,
      };
    } else if (daysLeft < 0) {
      value = { status: 'expired', ok: false, message: '证书已过期', daysLeft, issuer: raw.issuer, validTo: raw.validTo };
    } else {
      value = {
        status: daysLeft <= 15 ? 'expiring' : 'valid',
        ok: true, message: '', daysLeft, issuer: raw.issuer,
        validFrom: raw.validFrom, validTo: raw.validTo,
      };
    }
  }
  }
  sslCache.set(host, value, now);
  return value;
}

/** 域名当前解析结果（60 秒缓存），用来判断「解析是否已生效」；force=true 时绕过缓存 */
export async function dnsLookup(fqdn, { force = false } = {}) {
  const now = Date.now();
  if (dnsApi.mock) {
    return { a: [], aaaa: [], cname: [], resolved: false, mock: true };
  }
  if (!force) {
    const hit = lookupCache.get(fqdn, now);
    if (hit) return hit;
  }
  const rs = await Promise.all([
    withTimeout(dns.resolve4(fqdn), 3000, []),
    withTimeout(dns.resolve6(fqdn), 3000, []),
    withTimeout(dns.resolveCname(fqdn), 3000, []),
  ]);
  const out = { a: rs[0] || [], aaaa: rs[1] || [], cname: rs[2] || [] };
  out.resolved = Boolean(out.a.length || out.aaaa.length || out.cname.length);
  lookupCache.set(fqdn, out, now);
  return out;
}

/* 根域名到期：Spaceship 域名列表缓存 30 分钟 */
let zoneCache = { t: 0, map: new Map() };
const ZONE_TTL = 30 * 60_000;

export async function zoneMeta(domain) {
  const now = Date.now();
  if (now - zoneCache.t > ZONE_TTL) {
    try {
      const list = await dnsApi.listDomains();
      const map = new Map();
      for (const d of list) {
        const name = String(d.name || '').toLowerCase();
        map.set(name, {
          expiresAt: d.expirationDate || null,
          status: d.lifecycleStatus || '',
          nameservers: (d.nameservers && d.nameservers.hosts) || [],
        });
      }
      zoneCache = { t: now, map };
    } catch {
      zoneCache = { t: now, map: zoneCache.map };
    }
  }
  const hit = zoneCache.map.get(String(domain).toLowerCase());
  const base = hit || { expiresAt: null, status: '', nameservers: [] };
  const expiresAt = base.expiresAt || null;
  return {
    domain,
    expiresAt,
    daysLeft: expiresAt ? Math.floor((new Date(expiresAt).getTime() - now) / 864e5) : null,
    status: base.status,
    nameservers: base.nameservers,
    mode: dnsApi.mock ? 'mock' : 'live',
    sample: Boolean(dnsApi.mock),
    provider: dnsApi.name,
  };
}
