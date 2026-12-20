/** 阿里云云解析 DNS（Alidns 2015-01-09，RPC 风格 + HMAC-SHA1 签名） */
import crypto from 'node:crypto';
import { config } from '../config.js';
import {
  ApiError, sleep, createQueue, inScopeLabel, relativeName, recordValue, parseMx,
} from './common.js';

const queue = createQueue(200);
const MANAGED_TYPES = new Set(['A', 'AAAA', 'CNAME', 'TXT', 'MX']);
const MIN_TTL = 600; // 云解析免费版最低 600 秒

function creds() {
  return config.dns.credentials.aliyun || { key: '', secret: '' };
}

/* ---------- 签名 ---------- */
function pct(str) {
  return encodeURIComponent(String(str))
    .replace(/\+/g, '%20')
    .replace(/\*/g, '%2A')
    .replace(/%7E/g, '~');
}

function buildQuery(action, params) {
  const c = creds();
  const all = {
    Format: 'JSON',
    Version: '2015-01-09',
    AccessKeyId: c.key,
    SignatureMethod: 'HMAC-SHA1',
    SignatureVersion: '1.0',
    SignatureNonce: crypto.randomUUID(),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Action: action,
    ...params,
  };
  for (const k of Object.keys(all)) {
    if (all[k] === undefined || all[k] === null || all[k] === '') delete all[k];
  }
  const keys = Object.keys(all).sort();
  const canonical = keys.map((k) => `${pct(k)}=${pct(all[k])}`).join('&');
  const stringToSign = `GET&${pct('/')}&${pct(canonical)}`;
  const signature = crypto.createHmac('sha1', `${c.secret}&`).update(stringToSign).digest('base64');
  return `${canonical}&Signature=${pct(signature)}`;
}

async function rpc(action, params = {}, { retries = 2 } = {}) {
  const query = buildQuery(action, params);
  const ep = String(config.dns.aliyunEndpoint || 'https://alidns.aliyuncs.com').replace(/\/+$/, '');
  const url = `${ep}/?${query}`;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(config.dns.timeoutMs) });
    } catch (err) {
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      throw new ApiError(`无法连接阿里云 DNS 接口（${err.name === 'TimeoutError' ? '请求超时' : err.message}）`);
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (res.ok && data && !data.Code) return data;

    const code = String((data && data.Code) || '');
    const detail = (data && data.Message) || `阿里云 DNS 接口返回 ${res.status}`;
    if (/InvalidAccessKeyId|SignatureDoesNotMatch|IncompleteSignature/i.test(code)) {
      throw new ApiError('阿里云 AccessKey 无效：AccessKey ID 或 Secret 不匹配', 401, data);
    }
    if (res.status === 403 || /Forbidden/i.test(code)) {
      throw new ApiError(`阿里云凭证权限不足：${detail}（RAM 用户需授予 AliyunDNSFullAccess）`, 403, data);
    }
    if (res.status === 429 && attempt < retries) {
      await sleep(1200 * (attempt + 1));
      continue;
    }
    throw new ApiError(code ? `${code}: ${detail}` : String(detail).slice(0, 300), res.status, data);
  }
}

/* ---------- 形状转换 ---------- */
function fromAliyun(r) {
  const type = String(r.Type || '').toUpperCase();
  const name = r.RR === '@' || !r.RR ? '@' : String(r.RR).toLowerCase();
  const ttl = Number(r.TTL) > 0 ? Number(r.TTL) : MIN_TTL;
  const base = { id: r.RecordId, type, name, ttl, line: r.Line || 'default' };
  if (type === 'A' || type === 'AAAA') return { ...base, address: r.Value || '' };
  if (type === 'CNAME' || type === 'ALIAS') {
    const v = String(r.Value || '').replace(/\.$/, '');
    return { ...base, cname: v, [config.cnameField]: v };
  }
  if (type === 'MX') {
    const parsed = parseMx(r.Value, r.Priority ?? 10);
    return { ...base, preference: Number(r.Priority ?? parsed.preference) || 10, exchange: String(r.Value || '').replace(/\.$/, '') };
  }
  if (type === 'TXT') return { ...base, value: r.Value ?? '' };
  return { ...base, value: r.Value ?? '' };
}

function aliyunValue(rec) {
  const type = String(rec.type || '').toUpperCase();
  if (type === 'A' || type === 'AAAA') return rec.address || rec.value || '';
  if (type === 'CNAME' || type === 'ALIAS') return rec.cname || rec.value || '';
  if (type === 'MX') return rec.exchange || rec.value || '';
  return String(rec.value ?? rec.content ?? '');
}

function toAliyunParams(rec) {
  const type = String(rec.type || '').toUpperCase();
  const p = {
    RR: rec.name === '@' ? '@' : String(rec.name || '').toLowerCase(),
    Type: type === 'ALIAS' ? 'CNAME' : type,
    Value: aliyunValue(rec),
    TTL: Math.max(MIN_TTL, Math.min(86400, Math.round(Number(rec.ttl) || 3600))),
    Line: rec.line || 'default',
  };
  if (type === 'MX') p.Priority = Number(rec.preference ?? rec.priority ?? 10) || 10;
  return p;
}

/* ---------- 对外 ---------- */
export async function listDomains() {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const data = await rpc('DescribeDomains', { PageNumber: page, PageSize: 100 });
    const items = (data.Domains && data.Domains.Domain) || [];
    all.push(...items);
    if (items.length < 100) break;
  }
  return all.map((d) => ({
    name: String(d.DomainName || '').toLowerCase(),
    unicodeName: d.DomainName || '',
    lifecycleStatus: 'registered',
    expirationDate: '',
    nameservers: { provider: 'aliyun', hosts: [] },
  }));
}

export async function probe() {
  const data = await rpc('DescribeDomains', { PageNumber: 1, PageSize: 1 });
  return { total: data.TotalCount === undefined ? null : Number(data.TotalCount), warnings: [] };
}

export async function getRecords(zone) {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const data = await rpc('DescribeDomainRecords', { DomainName: zone, PageNumber: page, PageSize: 500 });
    const items = (data.DomainRecords && data.DomainRecords.Record) || [];
    all.push(...items);
    if (items.length < 500) break;
  }
  return all.map(fromAliyun);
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
      const params = toAliyunParams({ ...rec, name });
      if (same) {
        used.add(same.id);
        const changed =
          recordValue(same).toLowerCase() !== recordValue(rec).toLowerCase() ||
          Number(same.ttl) !== Number(params.TTL);
        if (changed) {
          await rpc('UpdateDomainRecord', { RecordId: same.id, ...params });
          await sleep(120);
        }
      } else {
        await rpc('AddDomainRecord', { DomainName: zone, ...params });
        await sleep(120);
      }
    }

    for (const old of mine) {
      if (used.has(old.id)) continue;
      await rpc('DeleteDomainRecord', { RecordId: old.id });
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
      await rpc('DeleteDomainRecord', { RecordId: rec.id });
      await sleep(120);
    }
    return null;
  });
}
