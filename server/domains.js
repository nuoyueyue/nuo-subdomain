import net from 'node:net';
import { db, save, log, uid } from './store.js';
import { dns } from './dns/facade.js';
import { config } from './config.js';
import { isPublicIp } from './net-guard.js';
import { incMetric } from './metrics.js';

export const RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX'];
export const MAX_RECORDS = 20;
export const TTL_MIN = 60;
export const TTL_MAX = 86400;

function assertNotPaused() {
  if (db.settings && db.settings.paused) {
    throw new InputError('平台当前处于维护暂停状态，暂时无法修改解析，请稍后再试', 503);
  }
}

function assertPublicAddress(ip, label) {
  if (db.settings && db.settings.allowPrivateIps) return;
  if (!isPublicIp(ip)) {
    throw new InputError(`${label}不能指向内网、回环或保留地址（如 10.x / 127.x / 192.168.x / 169.254.x）`);
  }
}

function assertAllowedTarget(host) {
  const blocked = config.blockedSuffixes || [];
  if (!blocked.length) return;
  const h = String(host || '').toLowerCase();
  if (blocked.some((suf) => h === suf || h.endsWith(`.${suf}`))) {
    throw new InputError('目标域名在平台禁止列表内，请更换');
  }
}

const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
// 主机名允许以下划线开头（_dmarc、_acme-challenge、_verify 这类验证记录）
const HOST_LABEL_RE = /^_?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const HOST_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function normalizeLabel(input) {
  return String(input || '').trim().toLowerCase();
}

export function findZone(domain) {
  const zones = db.settings.zones || [];
  return zones.find((z) => z.domain === String(domain || '').trim().toLowerCase()) || null;
}

/* ==========================================================================
   一个子域名下的 DNS 记录集合
   兼容旧数据：老记录只有 type/target/ttl，这里自动补成「主机名为 @」的一条
   ========================================================================== */

export function ensureRecords(sub) {
  if (!Array.isArray(sub.records)) sub.records = [];
  if (!sub.records.length && sub.type && sub.target) {
    sub.records.push({
      id: uid('rec_'),
      type: String(sub.type).toUpperCase(),
      host: '@',
      value: sub.target,
      ttl: sub.ttl || 3600,
      createdAt: sub.createdAt || new Date().toISOString(),
      updatedAt: sub.updatedAt || new Date().toISOString(),
    });
  }
  return sub.records;
}

/** 主机名归一化：空 / 完整域名都当成 @，允许 * 与多级前缀（如 a.b） */
export function normalizeHost(host, fqdn = '') {
  let h = String(host ?? '').trim().toLowerCase();
  if (!h) return '@';
  if (h === '@' || h === '*') return h;
  h = h.replace(/\.$/, '');
  if (fqdn && h === fqdn) return '@';
  if (fqdn && h.endsWith(`.${fqdn}`)) h = h.slice(0, -(fqdn.length + 1));
  if (!h) return '@';
  const labels = h.split('.');
  if (labels.length > 3) throw new InputError('主机名层级过深，最多 3 级');
  if (h.length > 100) throw new InputError('主机名过长');
  for (const l of labels) {
    if (!HOST_LABEL_RE.test(l)) throw new InputError('主机名只能包含小写字母、数字、中划线，允许 _ 开头');
  }
  return h;
}

/** 记录值归一化与校验 */
export function normalizeValue(type, raw) {
  let value = String(raw ?? '').trim().replace(/\.$/, '');
  if (!value) throw new InputError('请填写记录值');
  if (value.length > 500) throw new InputError('记录值过长');

  if (type === 'A') {
    if (net.isIP(value) !== 4) throw new InputError('A 记录需填写合法的 IPv4 地址，如 1.2.3.4');
    assertPublicAddress(value, 'A 记录');
    return value;
  }
  if (type === 'AAAA') {
    if (net.isIP(value) !== 6) throw new InputError('AAAA 记录需填写合法的 IPv6 地址');
    assertPublicAddress(value, 'AAAA 记录');
    return value;
  }
  if (type === 'CNAME') {
    value = value.toLowerCase();
    if (!HOST_RE.test(value)) throw new InputError('CNAME 目标需为合法域名，如 myapp.vercel.app');
    assertAllowedTarget(value);
    return value;
  }
  if (type === 'MX') {
    const parts = value.split(/\s+/);
    let priority = 10;
    let exchange = parts[0];
    if (parts.length > 1) {
      priority = Number(parts[0]);
      exchange = parts.slice(1).join('');
      if (!Number.isInteger(priority) || priority < 0 || priority > 65535) {
        throw new InputError('MX 优先级需为 0 - 65535 的整数，格式：10 mail.example.com');
      }
    }
    exchange = exchange.toLowerCase();
    if (!HOST_RE.test(exchange)) throw new InputError('MX 记录需填写邮件服务器域名，如 10 mail.example.com');
    assertAllowedTarget(exchange);
    return `${priority} ${exchange}`;
  }
  // TXT 等文本记录
  return value;
}

/** 校验并生成一条记录（编辑时忽略自身） */
export function normalizeRecord(sub, input = {}, ignoreId = null) {
  const fqdn = `${sub.label}.${sub.zone}`;
  const type = String(input.type || 'A').toUpperCase();
  if (!RECORD_TYPES.includes(type)) throw new InputError('不支持的记录类型');
  const host = normalizeHost(input.host, fqdn);
  const value = normalizeValue(type, input.value ?? input.target);

  if (type === 'CNAME' && host === '*') throw new InputError('泛解析不支持 CNAME，请改用 A 记录');
  if (type === 'CNAME' && value === fqdn) throw new InputError('CNAME 不能指向自身');

  let ttlNum = Number(input.ttl);
  if (!Number.isFinite(ttlNum)) ttlNum = 3600;
  ttlNum = Math.min(TTL_MAX, Math.max(TTL_MIN, Math.round(ttlNum)));

  const recs = ensureRecords(sub).filter((r) => r.id !== ignoreId);
  const sameHost = recs.filter((r) => normalizeHost(r.host, fqdn) === host);
  if (sameHost.some((r) => r.type === type)) {
    throw new InputError(`主机名 ${host === '@' ? fqdn : `${host}.${fqdn}`} 已存在 ${type} 记录`, 409);
  }
  if (type === 'CNAME' && sameHost.length) throw new InputError('CNAME 不能与其它记录共存于同一主机名');
  if (type !== 'CNAME' && sameHost.some((r) => r.type === 'CNAME')) {
    throw new InputError('该主机名已有 CNAME 记录，请先删除再添加其它类型');
  }

  return { type, host, value, ttl: ttlNum };
}

/** 把一条业务记录转成 Spaceship DNS 记录 */
export function buildRecordFrom(sub, r) {
  const name = r.host === '@' ? sub.label : `${r.host}.${sub.label}`;
  const base = { type: r.type, name, ttl: r.ttl || 3600 };
  if (r.type === 'A' || r.type === 'AAAA') return { ...base, address: r.value };
  if (r.type === 'CNAME') return { ...base, [config.cnameField]: r.value };
  if (r.type === 'MX') {
    const [p, ex] = String(r.value).split(/\s+/);
    return { ...base, preference: Number(p) || 10, exchange: ex || '' };
  }
  return { ...base, value: r.value };
}

/** 兼容：旧的单条记录构建 */
export function buildRecord(sub) {
  return buildRecordFrom(sub, { type: sub.type, host: '@', value: sub.target, ttl: sub.ttl || 3600 });
}

/** 该 DNS 记录是否属于这个子域（name 为 label 或以 .label 结尾） */
function inScope(sub, name) {
  const n = String(name || '').toLowerCase().replace(/\.$/, '');
  const l = String(sub.label || '').toLowerCase();
  return n === l || n.endsWith(`.${l}`);
}

function isAuthError(err) {
  return err && (err.status === 401 || err.status === 403);
}

/** 用子域当前的 records 覆盖它在 DNS 里的记录（各平台内部按记录差异增删改） */
export async function writeSubRecords(sub) {
  ensureRecords(sub);
  sub.updatedAt = new Date().toISOString();
  try {
    await dns.replaceSubdomainRecords(sub.zone, sub.label, sub.records.map((r) => buildRecordFrom(sub, r)));
    sub.status = 'active';
    sub.message = '';
    syncLegacy(sub);
    save();
    return true;
  } catch (err) {
    sub.status = 'error';
    sub.message = err.message || '写入 DNS 失败';
    save();
    log('error', 'dns.write.fail', `${sub.label}.${sub.zone}: ${sub.message}`);
    return false;
  }
}

/** 删除整个子域在 DNS 里的记录（失败直接抛出，由调用方决定重试或进待清理队列） */
async function removeSubRecords(sub) {
  await dns.deleteSubdomainRecords(sub.zone, sub.label);
}

/** 非鉴权失败（超时 / 5xx / 网络）时，把残留子域放进待清理队列，管理端可见并可重试 */
function addOrphan(sub, errMessage) {
  incMetric('dns_write_failures_total');
  if (!Array.isArray(db.orphans)) db.orphans = [];
  const fqdn = `${sub.label}.${sub.zone}`;
  if (!db.orphans.some((o) => o.zone === sub.zone && o.label === sub.label)) {
    db.orphans.unshift({
      id: uid('orp_'),
      zone: sub.zone,
      label: sub.label,
      fqdn,
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastError: errMessage || '未知错误',
    });
    if (db.orphans.length > 500) db.orphans.length = 500;
    save();
  }
}

/** 重试清理一条孤儿记录 */
export async function retryOrphan(orphan, actor) {
  try {
    await dns.deleteSubdomainRecords(orphan.zone, orphan.label);
    db.orphans = (db.orphans || []).filter((o) => o.id !== orphan.id);
    save();
    log('info', 'dns.orphan.cleaned', orphan.fqdn, actor?.email || 'system');
    return { ok: true };
  } catch (err) {
    orphan.attempts = (orphan.attempts || 0) + 1;
    orphan.lastError = err.message || '删除失败';
    save();
    log('warn', 'dns.orphan.retry_fail', `${orphan.fqdn}: ${orphan.lastError}`, actor?.email || 'system');
    return { ok: false, error: orphan.lastError };
  }
}

/** 暂停某个子域的解析（多来源举报时自动触发，等待管理员复核） */
export async function suspendSubdomain(sub, reason, actor = 'system') {
  if (!sub || sub.status === 'rejected') return false;
  sub.status = 'suspended';
  sub.message = reason || '管理员已暂停解析，等待复核';
  sub.flagged = null; // 已暂停即进入 suspended 状态，不再保留「待复核」标记
  sub.updatedAt = new Date().toISOString();
  save();
  try {
    await dns.deleteSubdomainRecords(sub.zone, sub.label);
  } catch (err) {
    addOrphan(sub, err.message);
    log('warn', 'dns.suspend.delete_fail', `${sub.label}.${sub.zone}: ${err.message}`);
  }
  log('warn', 'subdomain.suspend', `${sub.label}.${sub.zone} ${sub.message}`, actor);
  return true;
}

/**
 * 统计某子域 24 小时内未处理举报的威胁口径：
 *  - sources：不同来源 IP 数（旧数据无 source 时同一类型只算 1 个来源，避免历史记录被夸大）
 *  - distinctReasons：不同举报类型数
 * 同一来源 IP 对同一域名同一类型 24 小时内的重复提交在入库时已去重，不重复计数。
 */
export function reportThreatSummary(reports, fqdn, now = Date.now(), windowMs = 86400_000) {
  const cutoff = now - windowMs;
  const open = (Array.isArray(reports) ? reports : []).filter((r) =>
    r && r.fqdn === fqdn && r.status === 'open' && new Date(r.createdAt).getTime() >= cutoff);
  const sourceSet = new Set();
  const reasonSet = new Set();
  for (const r of open) {
    sourceSet.add(r.source || `legacy:${r.reason || 'unknown'}`);
    reasonSet.add(r.reason || 'unknown');
  }
  return {
    total: open.length,
    sources: sourceSet.size,
    distinctReasons: reasonSet.size,
    reasons: [...reasonSet],
  };
}

/**
 * 标记待复核（flagged）：24 小时内多个来源举报时给子域打标，不中断解析。
 * 管理员核实无问题后调用 unflagSubdomain 解除；确认违规用 suspendSubdomain 暂停解析。
 */
export function flagSubdomain(sub, { sources = 0, reasons = [] } = {}, actor = 'system') {
  if (!sub || sub.status === 'rejected' || sub.status === 'suspended') return false;
  const now = new Date().toISOString();
  const isNew = !sub.flagged;
  sub.flagged = {
    at: sub.flagged?.at || now,
    updatedAt: now,
    sources: Math.max(0, Number(sources) || 0),
    reasons: (Array.isArray(reasons) ? reasons : []).slice(0, 8),
  };
  sub.updatedAt = now;
  save();
  if (isNew) {
    log('warn', 'subdomain.flag', `${sub.label}.${sub.zone} 24h 内 ${sources} 个来源举报，标记待复核（解析未中断）`, actor);
  }
  return isNew;
}

/** 核实无问题：清除待复核标记 */
export function unflagSubdomain(sub, admin) {
  if (!sub || !sub.flagged) return false;
  sub.flagged = null;
  sub.updatedAt = new Date().toISOString();
  save();
  log('info', 'subdomain.unflag', `${sub.label}.${sub.zone} 核实无问题，解除标记`, admin?.email || admin?.username || 'admin');
  return true;
}

/** 列表页仍按「第一条记录」显示类型与指向 */
function syncLegacy(sub) {
  const first = sub.records && sub.records[0];
  if (!first) return;
  sub.type = first.type;
  sub.target = first.value;
  sub.ttl = first.ttl;
}

/* ==========================================================================
   子域申请与管理
   ========================================================================== */

export function validateRequest({ zone, label, type, target, ttl, ignoreId = null }) {
  assertNotPaused();
  const z = findZone(zone);
  if (!z) throw new InputError('根域名不存在或未开放');
  if (z.enabled === false) throw new InputError('该根域名暂停分发');

  const lb = normalizeLabel(label);
  if (!lb) throw new InputError('请输入子域前缀');
  if (lb.length < 2 || lb.length > 40) throw new InputError('前缀长度需在 2 - 40 个字符之间');
  if (!LABEL_RE.test(lb)) throw new InputError('前缀只能包含小写字母、数字与中划线，且不能以中划线开头或结尾');
  if (lb.startsWith('xn--')) throw new InputError('不支持 punycode 前缀');
  if (db.settings.reserved.map((x) => x.toLowerCase()).includes(lb)) {
    throw new InputError(`「${lb}」为系统保留前缀，请换一个`);
  }
  const fqdn = `${lb}.${z.domain}`;
  const taken = db.subdomains.find(
    (s) => `${s.label}.${s.zone}` === fqdn && s.status !== 'rejected' && s.id !== ignoreId
  );
  if (taken) throw new InputError(`${fqdn} 已被占用`, 409);

  const t = String(type || 'A').toUpperCase();
  if (!['A', 'AAAA', 'CNAME', 'TXT'].includes(t)) throw new InputError('不支持的记录类型');

  let value = String(target || '').trim().replace(/\.$/, '');
  if (!value) throw new InputError('请填写记录指向');
  if (value.length > 500) throw new InputError('记录内容过长');

  if (t === 'A') {
    if (net.isIP(value) !== 4) throw new InputError('A 记录需填写合法的 IPv4 地址，如 1.2.3.4');
    assertPublicAddress(value, 'A 记录');
  } else if (t === 'AAAA') {
    if (net.isIP(value) !== 6) throw new InputError('AAAA 记录需填写合法的 IPv6 地址');
    assertPublicAddress(value, 'AAAA 记录');
  } else if (t === 'CNAME') {
    value = value.toLowerCase();
    if (!HOST_RE.test(value)) throw new InputError('CNAME 目标需为合法域名，如 myapp.vercel.app');
    if (value === fqdn || value.endsWith(`.${z.domain}`)) throw new InputError('CNAME 不能指向本根域名下的地址');
    assertAllowedTarget(value);
  }
  if (t === 'TXT' && value.length > 500) throw new InputError('TXT 记录内容不能超过 500 字符');

  let ttlNum = Number(ttl);
  if (!Number.isFinite(ttlNum)) ttlNum = 3600;
  ttlNum = Math.min(TTL_MAX, Math.max(TTL_MIN, Math.round(ttlNum)));

  return { zone: z.domain, label: lb, fqdn, type: t, target: value, ttl: ttlNum };
}

export async function createSubdomain(user, input) {
  const v = validateRequest(input);
  const zone = findZone(v.zone);
  // 额度口径：已驳回与已暂停（管理员处置中）不占用额度
  const mine = db.subdomains.filter((s) => s.userId === user.id && s.status !== 'rejected' && s.status !== 'suspended');
  const quota = Number.isFinite(Number(user.quota)) && Number(user.quota) > 0
    ? Number(user.quota)
    : db.settings.maxPerUser;
  if (mine.length >= quota) {
    throw new InputError(`最多可持有 ${quota} 个子域，如需更多请联系管理员`, 429);
  }

  // 新账号首个子域强制人工审核（与「自动通过」开关解耦），防止批量注册后自动生效
  const firstForUser = mine.length === 0;
  const needManualReview = !db.settings.autoApprove
    || (db.settings.reviewFirstSubdomain && firstForUser && user.role !== 'admin');

  const now = new Date().toISOString();
  const sub = {
    id: uid('sub_'),
    userId: user.id,
    zone: v.zone,
    label: v.label,
    type: v.type,
    target: v.target,
    ttl: v.ttl,
    records: [{ id: uid('rec_'), type: v.type, host: '@', value: v.target, ttl: v.ttl, createdAt: now, updatedAt: now }],
    status: 'pending',
    message: needManualReview ? (firstForUser && db.settings.autoApprove ? '新账号首个子域需管理员审核' : '等待管理员审核') : '',
    createdAt: now,
    updatedAt: now,
    approvedBy: null,
    approvedAt: null,
  };
  db.subdomains.push(sub);
  save();
  log('info', 'subdomain.create', `${v.fqdn} ${v.type} ${v.target}`, user.email);

  if (!needManualReview) {
    sub.approvedAt = now;
    sub.approvedBy = 'auto';
    await writeSubRecords(sub);
  } else if (!zone.defaultTarget && v.type === 'A') {
    sub.message = sub.message || '等待管理员审核';
  }
  return sub;
}

export async function approveSubdomain(sub, admin) {
  sub.approvedAt = new Date().toISOString();
  sub.approvedBy = admin.email;
  sub.message = '';
  if (sub.flagged) {
    sub.flagged = null;
    log('info', 'subdomain.unflag', `${sub.label}.${sub.zone} 审核通过，清除待复核标记`, admin.email);
  }
  await writeSubRecords(sub);
  log(sub.status === 'active' ? 'info' : 'error', 'subdomain.approve', `${sub.label}.${sub.zone}`, admin.email);
  return sub;
}

export async function rejectSubdomain(sub, admin, reason = '') {
  sub.status = 'rejected';
  sub.message = reason || '申请被管理员驳回';
  sub.updatedAt = new Date().toISOString();
  save();
  log('info', 'subdomain.reject', `${sub.label}.${sub.zone} ${reason}`, admin.email);
  return sub;
}

/** 修改第一条记录（兼容旧的「修改指向」弹窗） */
export async function updateSubdomain(sub, { target, ttl }, actor) {
  assertNotPaused();
  const v = validateRequest({
    zone: sub.zone,
    label: sub.label,
    type: sub.type,
    target: target ?? sub.target,
    ttl: ttl ?? sub.ttl,
    ignoreId: sub.id,
  });
  const recs = ensureRecords(sub);
  const first = recs[0];
  if (first && first.value === v.target && first.ttl === v.ttl) return sub;

  if (first) {
    first.value = v.target;
    first.ttl = v.ttl;
    first.updatedAt = new Date().toISOString();
  } else {
    const now = new Date().toISOString();
    recs.push({ id: uid('rec_'), type: v.type, host: '@', value: v.target, ttl: v.ttl, createdAt: now, updatedAt: now });
  }
  syncLegacy(sub);
  await writeSubRecords(sub);
  log('info', 'subdomain.update', `${sub.label}.${sub.zone} -> ${v.target}`, actor?.email || 'system');
  return sub;
}

export async function deleteSubdomain(sub, actor) {
  if (['active', 'error', 'suspended'].includes(sub.status)) {
    try {
      await removeSubRecords(sub);
    } catch (err) {
      if (isAuthError(err)) {
        throw new InputError(`删除 DNS 记录失败：${err.message}`, 502);
      }
      // 非鉴权失败：进待清理队列，仍然把子域从用户侧移除，由后台重试清理线上残留
      addOrphan(sub, err.message);
      log('warn', 'dns.delete.orphan', `${sub.label}.${sub.zone}: ${err.message}`, actor?.email || 'system');
    }
  }
  db.subdomains = db.subdomains.filter((s) => s.id !== sub.id);
  save();
  log('info', 'subdomain.delete', `${sub.label}.${sub.zone}`, actor?.email || 'system');
}

/* ==========================================================================
   单条 DNS 记录增删改
   ========================================================================== */

export async function addRecord(sub, actor, input) {
  assertNotPaused();
  const recs = ensureRecords(sub);
  if (recs.length >= MAX_RECORDS) {
    throw new InputError(`每个域名最多 ${MAX_RECORDS} 条记录，请先删除不用的记录`);
  }
  const v = normalizeRecord(sub, input);
  const now = new Date().toISOString();
  const rec = { id: uid('rec_'), ...v, createdAt: now, updatedAt: now };
  recs.push(rec);
  syncLegacy(sub);
  const ok = await writeSubRecords(sub);
  if (!ok) {
    sub.records = sub.records.filter((r) => r.id !== rec.id);
    syncLegacy(sub);
    save();
    throw new InputError(`写入 DNS 失败：${sub.message}`, 502);
  }
  log('info', 'dns.record.add', `${rec.host === '@' ? sub.label : `${rec.host}.${sub.label}`}.${sub.zone} ${rec.type} ${rec.value}`, actor?.email || 'system');
  return rec;
}

export async function patchRecord(sub, id, actor, input) {
  assertNotPaused();
  const recs = ensureRecords(sub);
  const rec = recs.find((r) => r.id === id);
  if (!rec) throw new InputError('记录不存在', 404);
  const v = normalizeRecord(sub, { ...rec, ...input }, id);
  Object.assign(rec, v, { updatedAt: new Date().toISOString() });
  syncLegacy(sub);
  const ok = await writeSubRecords(sub);
  if (!ok) throw new InputError(`写入 DNS 失败：${sub.message}`, 502);
  log('info', 'dns.record.update', `${sub.label}.${sub.zone} ${rec.type} ${rec.value}`, actor?.email || 'system');
  return rec;
}

export async function removeRecordById(sub, id, actor) {
  assertNotPaused();
  const recs = ensureRecords(sub);
  const rec = recs.find((r) => r.id === id);
  if (!rec) throw new InputError('记录不存在', 404);
  if (recs.length <= 1) throw new InputError('至少要保留一条记录，如需清空请直接删除域名');
  sub.records = recs.filter((r) => r.id !== id);
  syncLegacy(sub);
  const ok = await writeSubRecords(sub);
  if (!ok) throw new InputError(`删除记录失败：${sub.message}`, 502);
  log('info', 'dns.record.delete', `${sub.label}.${sub.zone} ${rec.type} ${rec.value}`, actor?.email || 'system');
}

/** 对账：① 补回缺失记录 ② 找出线上多出来的非平台记录（可选自动清理）③ 重试待清理孤儿 */
export async function reconcile(actor) {
  const zones = [...new Set(db.subdomains.map((s) => s.zone))];
  const report = { checked: 0, fixed: 0, failed: 0, unknown: [], unknownCount: 0, pruned: 0, orphansCleaned: 0, details: [] };
  const valueOf = (rec) => String(rec.address || rec.cname || rec.target || rec.value || '').toLowerCase();
  const keyOf = (rec) => `${String(rec.type || '').toUpperCase()}|${String(rec.name || '').toLowerCase()}|${valueOf(rec)}`;

  for (const zone of zones) {
    let records;
    try {
      records = await dns.getRecords(zone);
    } catch (err) {
      report.details.push({ zone, error: err.message });
      continue;
    }
    const keys = new Set(records.map(keyOf));
    const tracked = db.subdomains.filter((s) => s.zone === zone && s.status !== 'rejected');
    const expected = new Set();
    for (const sub of tracked) {
      for (const r of ensureRecords(sub)) expected.add(keyOf(buildRecordFrom(sub, r)));
    }

    for (const sub of tracked) {
      report.checked += 1;
      const recs = ensureRecords(sub).map((r) => buildRecordFrom(sub, r));
      const allThere = recs.every((rec) => keys.has(keyOf(rec)));
      if (allThere) {
        if (sub.status !== 'active') {
          sub.status = 'active';
          sub.message = '';
          report.fixed += 1;
        }
        continue;
      }
      const ok = await writeSubRecords(sub);
      if (ok) report.fixed += 1;
      else {
        report.failed += 1;
        report.details.push({ zone, fqdn: `${sub.label}.${sub.zone}`, error: sub.message });
      }
    }

    // 反向差集：线上有哪些记录既不在预期里，也不属于任何已纳管子域
    const inScope = (name) => tracked.some((sub) => {
      const n = String(name || '').toLowerCase().replace(/\.$/, '');
      const l = String(sub.label || '').toLowerCase();
      return n === l || n.endsWith(`.${l}`);
    });
    for (const r of records) {
      const type = String(r.type || '').toUpperCase();
      if (!['A', 'AAAA', 'CNAME', 'TXT', 'MX'].includes(type)) continue;
      const name = String(r.name || '').toLowerCase().replace(/\.$/, '');
      if (!name || name === '@' || name === zone) continue;
      if (expected.has(keyOf(r))) continue;
      if (inScope(name)) continue; // 属于已纳管子域的额外记录会在 writeSubRecords 时被替换清理
      report.unknown.push({ zone, name, type, value: valueOf(r).slice(0, 200) });
      report.unknownCount += 1;
    }
  }

  if (db.settings.pruneUnknown && report.unknown.length) {
    for (const item of report.unknown) {
      const label = item.name.endsWith(`.${item.zone}`)
        ? item.name.slice(0, -(item.zone.length + 1))
        : item.name;
      if (!label || label === '@') continue;
      try {
        await dns.deleteSubdomainRecords(item.zone, label);
        report.pruned += 1;
      } catch (err) {
        report.details.push({ zone: item.zone, name: item.name, error: err.message });
      }
    }
  }
  if (report.unknown.length > 100) report.unknown = report.unknown.slice(0, 100);

  // 顺带重试待清理的孤儿记录
  for (const orphan of [...(db.orphans || [])]) {
    const res = await retryOrphan(orphan, actor);
    if (res.ok) report.orphansCleaned += 1;
  }

  save();
  log(
    'info',
    'dns.reconcile',
    `检查 ${report.checked} 条 · 修复 ${report.fixed} 条 · 失败 ${report.failed} 条 · 异常记录 ${report.unknownCount} 条`,
    actor?.email || 'system',
  );
  return report;
}
