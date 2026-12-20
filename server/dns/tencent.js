/** 腾讯云 DNSPod（API 3.0，TC3-HMAC-SHA256 签名，Version 2021-03-23） */
import crypto from 'node:crypto';
import { config } from '../config.js';
import {
  ApiError, sleep, createQueue, relativeName, inScopeLabel, recordValue, parseMx,
} from './common.js';

const queue = createQueue(200);
const HOST = 'dnspod.tencentcloudapi.com';
const VERSION = '2021-03-23';
const MANAGED_TYPES = new Set(['A', 'AAAA', 'CNAME', 'TXT', 'MX']);
const MIN_TTL = 600; // DNSPod 免费版最低 600 秒

function creds() {
  return config.dns.credentials.tencent || { key: '', secret: '' };
}

/* ---------- 签名（TC3-HMAC-SHA256） ---------- */
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();

function buildAuth(action, body, ts) {
  const c = creds();
  const date = new Date(ts * 1000).toISOString().slice(0, 10);
  const contentType = 'application/json; charset=utf-8';
  const canonicalHeaders = `content-type:${contentType}\nhost:${HOST}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256hex(body)].join('\n');
  const scope = `${date}/dnspod/tc3_request`;
  const stringToSign = ['TC3-HMAC-SHA256', String(ts), scope, sha256hex(canonicalRequest)].join('\n');
  const kDate = hmac(`TC3${c.secret}`, date);
  const kService = hmac(kDate, 'dnspod');
  const kSigning = hmac(kService, 'tc3_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return `TC3-HMAC-SHA256 Credential=${c.key}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

async function call(action, params = {}, { retries = 2 } = {}) {
  const body = JSON.stringify(params);
  for (let attempt = 0; ; attempt++) {
    const ts = Math.floor(Date.now() / 1000);
    let res;
    try {
      res = await fetch(config.dns.tencentEndpoint, {
        method: 'POST',
        headers: {
          Authorization: buildAuth(action, body, ts),
          'Content-Type': 'application/json; charset=utf-8',
          'X-TC-Action': action,
          'X-TC-Timestamp': String(ts),
          'X-TC-Version': VERSION,
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(config.dns.timeoutMs),
      });
    } catch (err) {
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw new ApiError(`无法连接腾讯云 DNSPod 接口（${err.name === 'TimeoutError' ? '请求超时' : err.message}）`);
    }

    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    const resp = data && data.Response;
    if (res.ok && resp && !resp.Error) return resp;

    const code = String((resp && resp.Error && resp.Error.Code) || '');
    const detail = (resp && resp.Error && resp.Error.Message) || `腾讯云 DNSPod 接口返回 ${res.status}`;

    if (/AuthFailure|Signature/i.test(code)) {
      throw new ApiError('腾讯云 SecretId / SecretKey 无效或签名校验失败', 401, data);
    }
    if (/UnauthorizedOperation|Forbidden/i.test(code) || res.status === 403) {
      throw new ApiError(`腾讯云凭证权限不足：${detail}（CAM 子账号需授予 QcloudDNSPodFullAccess）`, 403, data);
    }
    if (res.status === 429 && attempt < retries) {
      await sleep(1200 * (attempt + 1));
      continue;
    }
    throw new ApiError(detail.slice(0, 300), res.status || 400, data);
  }
}

/* ---------- 形状转换 ---------- */
function fromTencent(r) {
  const type = String(r.Type || '').toUpperCase();
  const name = r.Name === '@' || !r.Name ? '@' : String(r.Name).toLowerCase();
  const ttl = Number(r.TTL) > 0 ? Number(r.TTL) : MIN_TTL;
  const base = { id: r.RecordId, type, name, ttl, line: r.Line || '默认' };
  if (type === 'A' || type === 'AAAA') return { ...base, address: r.Value || '' };
  if (type === 'CNAME' || type === 'ALIAS') {
    const v = String(r.Value || '').replace(/\.$/, '');
    return { ...base, cname: v, [config.cnameField]: v };
  }
  if (type === 'MX') {
    const parsed = parseMx(r.Value, r.MX ?? 10);
    return { ...base, preference: parsed.preference || Number(r.MX) || 10, exchange: parsed.exchange || String(r.Value || '').replace(/\.$/, '') };
  }
  if (type === 'TXT') return { ...base, value: r.Value ?? '' };
  return { ...base, value: r.Value ?? '' };
}

function recordValueForApi(rec) {
  const type = String(rec.type || '').toUpperCase();
  if (type === 'A' || type === 'AAAA') return rec.address || rec.value || '';
  if (type === 'CNAME' || type === 'ALIAS') return rec.cname || rec.value || '';
  if (type === 'MX') return rec.exchange || rec.value || '';
  return String(rec.value ?? rec.content ?? '');
}

function toTencentParams(rec) {
  const type = String(rec.type || '').toUpperCase();
  const p = {
    SubDomain: rec.name === '@' ? '@' : String(rec.name || '').toLowerCase(),
    RecordType: type === 'ALIAS' ? 'CNAME' : type,
    RecordLine: rec.line || '默认',
    Value: recordValueForApi(rec),
    TTL: Math.max(MIN_TTL, Math.min(86400, Math.round(Number(rec.ttl) || 3600))),
  };
  if (type === 'MX') p.MX = Number(rec.preference ?? rec.priority ?? 10) || 10;
  return p;
}

/* ---------- 对外 ---------- */
export async function listDomains() {
  const all = [];
  for (let page = 0; page < 10; page++) {
    const resp = await call('DescribeDomainList', { Offset: page * 100, Limit: 100 });
    const items = resp.DomainList || [];
    all.push(...items);
    if (items.length < 100) break;
  }
  return all.map((d) => ({
    name: String(d.Domain || '').toLowerCase(),
    unicodeName: d.Domain || '',
    lifecycleStatus: String(d.DomainStatus || '') || 'registered',
    expirationDate: d.ExpirationDate || '',
    nameservers: { provider: 'tencent', hosts: [] },
  }));
}

export async function probe() {
  const resp = await call('DescribeDomainList', { Offset: 0, Limit: 1 });
  const info = resp.DomainCountInfo || {};
  const total = info.DomainTotal ?? info.AllTotal ?? (Array.isArray(resp.DomainList) ? resp.DomainList.length : null);
  return { total: total === undefined ? null : Number(total), warnings: [] };
}

export async function getRecords(zone) {
  const all = [];
  for (let offset = 0; offset < 30000; offset += 3000) {
    const resp = await call('DescribeRecordList', { Domain: zone, Offset: offset, Limit: 3000 });
    const items = resp.RecordList || [];
    all.push(...items);
    const total = resp.RecordCountInfo && resp.RecordCountInfo.TotalCount;
    if (items.length < 3000) break;
    if (total !== undefined && all.length >= Number(total)) break;
  }
  return all.map(fromTencent);
}

export function replaceSubdomainRecords(zone, label, desired) {
  return queue(async () => {
    const existing = await getRecords(zone);
    const mine = existing.filter((r) => inScopeLabel(label, r.name) && MANAGED_TYPES.has(r.type));
    const used = new Set();

    for (const rec of desired) {
      const name = relativeName(rec.name, zone);
      const type = String(rec.type || '').toUpperCase();
      const same = mine.find((x) => x.type === type && x.name === name && !used.has(x.id));
      const params = toTencentParams({ ...rec, name });
      if (same) {
        used.add(same.id);
        const changed =
          recordValue(same).toLowerCase() !== recordValue(rec).toLowerCase() ||
          Number(same.ttl) !== Number(params.TTL);
        if (changed) {
          await call('ModifyRecord', { Domain: zone, RecordId: same.id, ...params });
          await sleep(120);
        }
      } else {
        await call('CreateRecord', { Domain: zone, ...params });
        await sleep(120);
      }
    }

    for (const old of mine) {
      if (used.has(old.id)) continue;
      await call('DeleteRecord', { Domain: zone, RecordId: old.id });
      await sleep(120);
    }
    return null;
  });
}

export function deleteSubdomainRecords(zone, label) {
  return queue(async () => {
    const existing = await getRecords(zone);
    const mine = existing.filter((r) => inScopeLabel(label, r.name) && MANAGED_TYPES.has(r.type));
    for (const rec of mine) {
      await call('DeleteRecord', { Domain: zone, RecordId: rec.id });
      await sleep(120);
    }
    return null;
  });
}
