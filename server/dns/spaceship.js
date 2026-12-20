/** Spaceship DNS 服务商 */
import { config } from '../config.js';
import { ApiError, sleep, createQueue, inScopeLabel, relativeName, recordValue } from './common.js';

const queue = createQueue(260);

function creds() {
  return config.dns.credentials.spaceship || { key: '', secret: '' };
}

/* ---------- 请求 ---------- */
async function api(method, path, body, { retries = 2 } = {}) {
  const url = `${config.dns.spaceshipBase}${path}`;
  const c = creds();
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          'X-Api-Key': c.key,
          'X-Api-Secret': c.secret,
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
      throw new ApiError(`无法连接 Spaceship 接口（${err.name === 'TimeoutError' ? '请求超时' : err.message}）`);
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }

    if (res.ok) return data;

    if (res.status === 429 && attempt < retries) {
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 15) * 1000 : 2000);
      continue;
    }

    if (res.status === 401) {
      throw new ApiError('Spaceship 凭证无效：API Key 与 Secret 不匹配或已吊销', 401, data);
    }
    if (res.status === 403) {
      const msg = (data && (data.message || data.detail)) || 'Spaceship 凭证缺少所需权限';
      throw new ApiError(String(msg).slice(0, 300), 403, data);
    }
    const msg =
      (data && (data.message || data.detail || data.error)) ||
      (typeof data === 'string' && data) ||
      `Spaceship 接口返回 ${res.status}`;
    throw new ApiError(String(msg).slice(0, 300), res.status, data);
  }
}

/* ---------- 形状转换 ---------- */
function toCanonical(rec, zone) {
  const type = String(rec.type || '').toUpperCase();
  const name = relativeName(rec.name, zone);
  const ttl = Number(rec.ttl) > 0 ? Number(rec.ttl) : 3600;
  if (type === 'A' || type === 'AAAA') return { ...rec, type, name, ttl, address: rec.address || rec.value || '' };
  if (type === 'CNAME' || type === 'ALIAS') {
    return { ...rec, type, name, ttl, [config.cnameField]: rec.cname || rec.target || rec.value || '', cname: rec.cname || rec.target || rec.value || '' };
  }
  if (type === 'MX') {
    return { ...rec, type, name, ttl, preference: rec.preference ?? rec.priority ?? 10, exchange: rec.exchange || '' };
  }
  if (type === 'TXT') return { ...rec, type, name, ttl, value: rec.value ?? rec.content ?? '' };
  return { ...rec, type, name, ttl };
}

/** 转成 Spaceship PUT /dns/records 需要的干净结构（去掉 id 等只读字段） */
function toPutShape(rec) {
  const type = String(rec.type || '').toUpperCase();
  const base = { type, name: rec.name, ttl: rec.ttl || 3600 };
  if (type === 'A' || type === 'AAAA') {
    const v = rec.address || rec.value || '';
    return v ? { ...base, address: v } : null;
  }
  if (type === 'CNAME' || type === 'ALIAS') {
    const v = rec.cname || rec.target || rec.value || '';
    return v ? { ...base, [config.cnameField]: v } : null;
  }
  if (type === 'TXT') return { ...base, value: rec.value ?? rec.content ?? '' };
  if (type === 'MX') {
    return { ...base, preference: rec.preference ?? rec.priority ?? 10, exchange: rec.exchange || '' };
  }
  if (type === 'NS' || type === 'SOA') return null; // 由服务商托管，不参与回写
  const v = rec.value || '';
  return v ? { ...base, value: v } : null;
}

/* ---------- 对外 ---------- */
export async function listDomains() {
  const all = [];
  let skip = 0;
  for (let i = 0; i < 20; i++) {
    const data = await api('GET', `/domains?take=100&skip=${skip}`);
    const items = (data && data.items) || [];
    all.push(...items);
    if (items.length < 100) break;
    skip += 100;
  }
  return all.map((d) => ({
    name: String(d.name || '').toLowerCase(),
    unicodeName: d.unicodeName || d.name || '',
    lifecycleStatus: d.lifecycleStatus || '',
    expirationDate: d.expirationDate || '',
    nameservers: d.nameservers || { provider: '', hosts: [] },
  }));
}

export async function probe() {
  try {
    const data = await api('GET', '/domains?take=1&skip=0');
    return { total: data && data.total !== undefined ? data.total : null, warnings: [] };
  } catch (err) {
    if (err.status === 403) {
      return { total: null, warnings: ['Spaceship 凭证缺少 domains:read 权限，无法自动拉取域名列表；可在下方手动填写根域名'] };
    }
    throw err;
  }
}

export async function getRecords(zone) {
  const all = [];
  let skip = 0;
  for (let i = 0; i < 10; i++) {
    const data = await api('GET', `/dns/records/${encodeURIComponent(zone)}?take=500&skip=${skip}`);
    const items = (data && data.items) || [];
    all.push(...items);
    if (items.length < 500) break;
    skip += 500;
  }
  return all.map((r) => toCanonical(r, zone));
}

/** Spaceship 的 PUT 是「整区替换」：读出其余记录，连同目标子域的新记录一起写回 */
export function replaceSubdomainRecords(zone, label, desired) {
  return queue(async () => {
    const existing = await getRecords(zone);
    const others = existing
      .filter((r) => !inScopeLabel(label, r.name))
      .map(toPutShape)
      .filter(Boolean);
    const mine = desired.map((r) => toPutShape({ ...r, name: relativeName(r.name, zone) })).filter(Boolean);
    return api('PUT', `/dns/records/${encodeURIComponent(zone)}`, { force: true, items: [...others, ...mine] });
  });
}

export function deleteSubdomainRecords(zone, label) {
  return queue(async () => {
    const existing = await getRecords(zone);
    const mine = existing.filter((r) => inScopeLabel(label, r.name)).map(toPutShape).filter(Boolean);
    if (!mine.length) return null;
    try {
      return await api('DELETE', `/dns/records/${encodeURIComponent(zone)}`, mine);
    } catch (err) {
      if (err.status === 400 || err.status === 422) {
        return api('DELETE', `/dns/records/${encodeURIComponent(zone)}`, { items: mine });
      }
      throw err;
    }
  });
}

export { recordValue };
