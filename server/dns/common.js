/** DNS 服务商层公共工具 */

export class ApiError extends Error {
  constructor(message, status = 0, body = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 写操作串行队列（服务商普遍有速率限制） */
export function createQueue(gap = 220) {
  let chain = Promise.resolve();
  return (task) => {
    const run = chain.then(async () => {
      const out = await task();
      await sleep(gap);
      return out;
    });
    chain = run.catch(() => {});
    return run;
  };
}

/** 记录值提取（统一内部形状：A/AAAA=address，CNAME=cname，TXT=value，MX=preference+exchange） */
export function recordValue(rec) {
  if (!rec) return '';
  switch (String(rec.type || '').toUpperCase()) {
    case 'A':
    case 'AAAA':
      return rec.address || rec.value || '';
    case 'CNAME':
    case 'ALIAS':
      return rec.cname || rec.target || rec.value || '';
    case 'TXT':
      return rec.value ?? rec.content ?? '';
    case 'MX': {
      const pref = rec.preference ?? rec.priority ?? 10;
      const ex = rec.exchange || rec.value || rec.content || '';
      return `${pref} ${ex}`.trim();
    }
    case 'NS':
      return rec.nameserver || rec.value || '';
    default:
      return rec.value || rec.address || rec.cname || rec.content || '';
  }
}

export function identityOf(rec) {
  return `${String(rec.type || '').toUpperCase()}|${String(rec.name || '').toLowerCase()}|${recordValue(rec).toLowerCase()}`;
}

/** 把完整域名 / 相对名统一成相对于 zone 的主机名（apex 用 @） */
export function relativeName(name, zone) {
  let n = String(name ?? '').trim().toLowerCase().replace(/\.$/, '');
  const z = String(zone || '').trim().toLowerCase().replace(/\.$/, '');
  if (!n || n === '@' || n === z) return '@';
  if (z && n.endsWith(`.${z}`)) n = n.slice(0, -(z.length + 1));
  return n;
}

export function fqdnOf(zone, name) {
  const z = String(zone || '').trim().toLowerCase().replace(/\.$/, '');
  const n = String(name ?? '@').trim().toLowerCase();
  return !n || n === '@' ? z : `${n}.${z}`;
}

/** 记录是否属于某个子域（name 为 label 或以 .label 结尾） */
export function inScopeLabel(label, name) {
  const l = String(label || '').toLowerCase();
  const n = String(name || '').toLowerCase().replace(/\.$/, '');
  if (!n || n === '@') return false;
  return n === l || n.endsWith(`.${l}`);
}

/** 解析 "10 mail.example.com" 这类 MX 值 */
export function parseMx(value, fallbackPriority = 10) {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { preference: Number(fallbackPriority) || 10, exchange: '' };
  if (parts.length > 1 && /^\d+$/.test(parts[0])) {
    return { preference: Number(parts[0]), exchange: parts.slice(1).join('') };
  }
  return { preference: Number(fallbackPriority) || 10, exchange: parts[0].replace(/\.$/, '') };
}

/** 统一的、可写回的记录对象（去掉只读字段，补齐 name/ttl） */
export function canonicalRecord(rec) {
  const type = String(rec.type || '').toUpperCase();
  const name = String(rec.name ?? '@').toLowerCase();
  const ttl = Number(rec.ttl) > 0 ? Number(rec.ttl) : 3600;
  if (type === 'A' || type === 'AAAA') return { type, name, ttl, address: rec.address || rec.value || rec.content || '' };
  if (type === 'CNAME' || type === 'ALIAS') return { type, name, ttl, cname: rec.cname || rec.target || rec.value || rec.content || '' };
  if (type === 'TXT') return { type, name, ttl, value: rec.value ?? rec.content ?? '' };
  if (type === 'MX') {
    const { preference, exchange } = parseMx(rec.exchange ?? rec.value ?? rec.content ?? '', rec.preference ?? rec.priority ?? 10);
    return { type, name, ttl, preference, exchange };
  }
  return { type, name, ttl, value: rec.value ?? rec.content ?? '' };
}
