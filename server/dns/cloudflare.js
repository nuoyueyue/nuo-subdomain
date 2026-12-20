/** Cloudflare DNS 服务商（API Token，需要 Zone:Read + DNS:Edit） */
import { config } from '../config.js';
import {
  ApiError, sleep, createQueue, inScopeLabel, relativeName, fqdnOf, recordValue,
} from './common.js';

const queue = createQueue(140);
const MANAGED_TYPES = new Set(['A', 'AAAA', 'CNAME', 'TXT', 'MX']);

function creds() {
  return config.dns.credentials.cloudflare || { key: '' };
}

/* ---------- 请求 ---------- */
async function cf(method, path, body, { retries = 2 } = {}) {
  const url = `${config.dns.cloudflareBase}${path}`;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${creds().key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(config.dns.timeoutMs),
      });
    } catch (err) {
      if (attempt < retries) {
        await sleep(600 * (attempt + 1));
        continue;
      }
      throw new ApiError(`无法连接 Cloudflare 接口（${err.name === 'TimeoutError' ? '请求超时' : err.message}）`);
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }

    const firstErr = data && Array.isArray(data.errors) && data.errors[0];
    if (res.ok && data && data.success !== false) return data;

    if (res.status === 429 && attempt < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 10) * 1000 : 1500);
      continue;
    }
    if (res.status === 401) throw new ApiError('Cloudflare API Token 无效或已过期', 401, data);
    if (res.status === 403) {
      throw new ApiError('Cloudflare API Token 权限不足（需要 Zone → Zone → Read 与 Zone → DNS → Edit）', 403, data);
    }
    const msg =
      (firstErr && (firstErr.message || firstErr.code)) ||
      (data && data.message) ||
      `Cloudflare 接口返回 ${res.status}`;
    throw new ApiError(String(msg).slice(0, 300), res.status, data);
  }
}

/* ---------- 区域缓存 ---------- */
const zoneCache = new Map(); // domain -> { id, t }
const ZONE_TTL = 10 * 60_000;

export function resetCache() {
  zoneCache.clear();
}

async function zoneId(domain) {
  const key = String(domain || '').toLowerCase();
  const hit = zoneCache.get(key);
  if (hit && Date.now() - hit.t < ZONE_TTL) return hit.id;
  const data = await cf('GET', `/zones?name=${encodeURIComponent(key)}&per_page=1`);
  const z = data.result && data.result[0];
  if (!z) {
    throw new ApiError(`Cloudflare 账号下没有找到域名 ${key}，请确认该域名已托管在 Cloudflare`, 404);
  }
  zoneCache.set(key, { id: z.id, t: Date.now() });
  return z.id;
}

/* ---------- 形状转换 ---------- */
function stripQuotes(v) {
  let s = String(v ?? '');
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).replace(/\\"/g, '"');
  return s;
}

function fromCf(r, zone) {
  const type = String(r.type || '').toUpperCase();
  const base = { id: r.id, type, name: relativeName(r.name, zone), ttl: Number(r.ttl) > 0 ? Number(r.ttl) : 300, proxied: Boolean(r.proxied) };
  if (type === 'A' || type === 'AAAA') return { ...base, address: r.content || '' };
  if (type === 'CNAME' || type === 'ALIAS') {
    const v = r.content || '';
    return { ...base, cname: v, [config.cnameField]: v };
  }
  if (type === 'MX') return { ...base, preference: r.priority ?? 10, exchange: r.content || '' };
  if (type === 'TXT') return { ...base, value: stripQuotes(r.content) };
  return { ...base, value: r.content || '' };
}

function toCfPayload(zone, rec) {
  const type = String(rec.type || '').toUpperCase();
  const payload = {
    type,
    name: fqdnOf(zone, rec.name),
    content: '',
    ttl: Math.max(60, Math.min(86400, Math.round(Number(rec.ttl) || 300))),
    proxied: false,
  };
  if (type === 'A' || type === 'AAAA') payload.content = rec.address || rec.value || '';
  else if (type === 'CNAME' || type === 'ALIAS') {
    payload.type = 'CNAME';
    payload.content = rec.cname || rec.value || '';
  } else if (type === 'MX') {
    payload.content = rec.exchange || rec.value || '';
    payload.priority = Number(rec.preference ?? rec.priority ?? 10) || 10;
  } else if (type === 'TXT') {
    payload.content = String(rec.value ?? rec.content ?? '');
  } else {
    payload.content = String(rec.value ?? '');
  }
  return payload;
}

/* ---------- 对外 ---------- */
export async function listDomains() {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const data = await cf('GET', `/zones?per_page=50&page=${page}`);
    const items = (data && data.result) || [];
    all.push(...items);
    if (items.length < 50) break;
  }
  return all.map((z) => ({
    name: String(z.name || '').toLowerCase(),
    unicodeName: z.name || '',
    lifecycleStatus: z.status || '',
    expirationDate: '',
    nameservers: {
      provider: (z.plan && z.plan.name) || '',
      hosts: Array.isArray(z.name_servers) ? z.name_servers : [],
    },
  }));
}

export async function probe() {
  const data = await cf('GET', '/zones?per_page=1');
  const total = data && data.result_info && data.result_info.total_count;
  return { total: total === undefined ? null : total, warnings: [] };
}

export async function getRecords(zone) {
  const zid = await zoneId(zone);
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const data = await cf('GET', `/zones/${zid}/dns_records?per_page=100&page=${page}`);
    const items = (data && data.result) || [];
    all.push(...items);
    if (items.length < 100) break;
  }
  return all.map((r) => fromCf(r, zone));
}

export function replaceSubdomainRecords(zone, label, desired) {
  return queue(async () => {
    const zid = await zoneId(zone);
    const existing = await getRecords(zone);
    const mine = existing.filter((r) => inScopeLabel(label, r.name) && MANAGED_TYPES.has(r.type));
    const used = new Set();

    for (const rec of desired) {
      const same = mine.find((x) => x.type === rec.type && x.name === relativeName(rec.name, zone) && !used.has(x.id));
      const payload = toCfPayload(zone, rec);
      if (same) {
        used.add(same.id);
        // 保留原有的代理开关（橙云/灰云），避免改记录时意外关掉代理
        payload.proxied = Boolean(same.proxied);
        const valueChanged = recordValue(same).toLowerCase() !== recordValue(rec).toLowerCase();
        const ttlAuto = Number(same.ttl) === 1; // Cloudflare 的 1 表示 Auto
        const ttlChanged = !ttlAuto && Number(same.ttl) !== Number(payload.ttl);
        if (valueChanged || ttlChanged) {
          await cf('PUT', `/zones/${zid}/dns_records/${same.id}`, payload);
          await sleep(90);
        }
      } else {
        await cf('POST', `/zones/${zid}/dns_records`, payload);
        await sleep(90);
      }
    }

    for (const old of mine) {
      if (used.has(old.id)) continue;
      await cf('DELETE', `/zones/${zid}/dns_records/${old.id}`);
      await sleep(90);
    }
    return null;
  });
}

export function deleteSubdomainRecords(zone, label) {
  return queue(async () => {
    const zid = await zoneId(zone);
    const existing = await getRecords(zone);
    const mine = existing.filter((r) => inScopeLabel(label, r.name) && MANAGED_TYPES.has(r.type));
    for (const rec of mine) {
      await cf('DELETE', `/zones/${zid}/dns_records/${rec.id}`);
      await sleep(90);
    }
    return null;
  });
}
