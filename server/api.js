import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { createRouter, httpError } from './http.js';
import {
  db, save, log, publicUser, publicSub, publicSettings, uid,
} from './store.js';
import {
  attachUser, requireAuth, requireAuthAllowPasswordChange, requireAdmin, createSession, destroySession, destroyAllSessions,
  verifyPassword, hashPassword, checkLoginRate, resetLoginRate,
  checkAccountLoginRate, resetAccountLoginRate, ensureAdmin,
} from './auth.js';
import {
  createSubdomain, updateSubdomain, deleteSubdomain, approveSubdomain,
  rejectSubdomain, reconcile, suspendSubdomain, flagSubdomain, unflagSubdomain, reportThreatSummary,
  retryOrphan, InputError, findZone, normalizeLabel,
  validateRequest, addRecord, patchRecord, removeRecordById, ensureRecords,
  RECORD_TYPES, MAX_RECORDS,
} from './domains.js';
import { createWindowLimiter, createTtlCache } from './limits.js';
import { getClientIp, defaultTargetProblem } from './net-guard.js';
import { passwordProblem } from './password-policy.js';
import { hashToken } from './crypto.js';
import { dns as dnsApi, ApiError } from './dns/facade.js';
import { saveProviderConfig } from './provider-config.js';
import { sslInfo, dnsLookup, zoneMeta } from './inspect.js';
import { config, mockMode } from './config.js';

export const api = createRouter();

api.use(attachUser);

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ================= 限流器（内存，带过期清理与容量上限） ================= */

const checkLimiter = createWindowLimiter({ windowMs: 60_000, max: 40, name: 'public-check' });
const reportLimiter = createWindowLimiter({ windowMs: 60_000, max: 20, name: 'public-report' });
const registerIpLimiter = createWindowLimiter({ windowMs: 3600_000, max: config.registerPerIpHour, name: 'register-ip' });
const registerDailyLimiter = createWindowLimiter({ windowMs: 86400_000, max: config.registerDailyLimit, name: 'register-daily' });
const userWriteMinute = createWindowLimiter({ windowMs: 60_000, max: config.writePerMinute, name: 'user-write-min' });
const userWriteDay = createWindowLimiter({ windowMs: 86400_000, max: config.writePerDay, name: 'user-write-day' });
const detailLimiter = createWindowLimiter({ windowMs: 60_000, max: 60, name: 'detail' });
const refreshLimiter = createWindowLimiter({ windowMs: 60_000, max: 6, name: 'detail-refresh' });
const checkCache = createTtlCache({ ttlMs: 20_000, maxKeys: 2000 });

function gateUserWrite(req) {
  if (!req.user || req.user.role === 'admin') return;
  const minGate = userWriteMinute.peek(req.user.id);
  if (!minGate.ok) throw new InputError(`操作过于频繁，请 ${minGate.retryAfter} 秒后再试`, 429);
  const dayGate = userWriteDay.peek(req.user.id);
  if (!dayGate.ok) throw new InputError('今日解析修改次数已达上限，请明天再试', 429);
  userWriteMinute.hit(req.user.id);
  userWriteDay.hit(req.user.id);
}

function writeGate(req) {
  if (db.settings.paused) throw new InputError('平台当前处于维护暂停状态，暂时无法修改解析，请稍后再试', 503);
  gateUserWrite(req);
}

function randomTempPassword(len = 14) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(len);
  for (let i = 0; i < len; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/* ================= 公共 ================= */

api.get('/config', (req, res) => {
  const live = db.subdomains.filter((s) => s.status !== 'rejected');
  res.json({
    ...publicSettings(),
    user: publicUser(req.user),
    publicUrl: config.publicUrl,
    recordTypes: ['A', 'AAAA', 'CNAME', 'TXT'],
    stats: {
      subdomains: live.length,
      active: live.filter((s) => s.status === 'active').length,
      users: db.users.length,
    },
  });
});


/* 根域名泛解析探测：用随机前缀向公共 DNS 试探，结果缓存 5 分钟 */
const wildcardCache = createTtlCache({ ttlMs: 5 * 60_000, maxKeys: 500 });
async function wildcardValues(zone) {
  const hit = wildcardCache.get(zone);
  if (hit) return hit;

  const values = new Set();
  const probe = `zz-probe-${Math.random().toString(36).slice(2, 8)}.${zone}`;
  try {
    const rs = await Promise.allSettled([
      dns.resolve4(probe),
      dns.resolve6(probe),
      dns.resolveCname(probe),
    ]);
    for (const r of rs) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        for (const v of r.value) values.add(String(v).toLowerCase());
      }
    }
  } catch { /* 没有泛解析时这里本来就是空集 */ }

  wildcardCache.set(zone, values);
  return values;
}

api.post('/public/check', wrap(async (req, res) => {
  const ipGate = checkLimiter.hit(getClientIp(req));
  if (!ipGate.ok) throw new InputError(`查询过于频繁，请 ${ipGate.retryAfter} 秒后再试`, 429);
  const zone = String(req.body?.zone || '').trim().toLowerCase();
  const label = normalizeLabel(req.body?.label);
  const z = findZone(zone);
  if (!z || z.enabled === false) throw new InputError('根域名不可用');
  if (!label) throw new InputError('请输入前缀');
  if (db.settings.paused) return res.json({ ok: false, available: false, reason: '平台维护中，暂停申请' });
  const cacheKey = `${z.domain}|${label}`;
  const cached = checkCache.get(cacheKey);
  if (cached) return res.json(cached);
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
    return res.json({ ok: false, available: false, reason: '格式不合法：仅支持小写字母、数字与中划线' });
  }
  if (db.settings.reserved.map((x) => x.toLowerCase()).includes(label)) {
    return res.json({ ok: false, available: false, reason: '该前缀为系统保留' });
  }
  const fqdn = `${label}.${z.domain}`;
  let wildcardHint = false;
  const taken = db.subdomains.find((s) => `${s.label}.${s.zone}` === fqdn && s.status !== 'rejected');
  if (taken) return res.json({ ok: true, available: false, fqdn, reason: '已被其他用户占用' });

  let live = null;
  try {
    const rs = await Promise.allSettled([
      dns.resolve4(fqdn),
      dns.resolve6(fqdn),
      dns.resolveCname(fqdn),
    ]);
    const values = [];
    for (const r of rs) {
      if (r.status === 'fulfilled' && Array.isArray(r.value)) {
        for (const v of r.value) values.push(String(v).toLowerCase());
      }
    }
    // 关键：根域名若配了泛解析 `*`，任何前缀都会“解析成功”，
    // 必须把通配兜底的值排除掉，否则所有前缀都会被误判为已占用。
    if (values.length) {
      const wild = await wildcardValues(z.domain);
      const real = values.filter((v) => !wild.has(v));
      if (real.length) live = real[0].slice(0, 120);
      else wildcardHint = true;
    }
  } catch { /* 忽略探测失败 */ }

  const out = {
    ok: true,
    available: !live,
    fqdn,
    reason: live ? `该地址已有解析记录（${live}），可能已被占用` : '',
    priceHint: wildcardHint ? '当前无人占用，申请后即可使用' : '现在就可以申请',
  };
  checkCache.set(cacheKey, out);
  res.json(out);
}));

/* 举报滥用：公开提交，落库给管理员处理 */
const REPORT_REASONS = ['钓鱼欺诈', '违法违规内容', '侵权盗版', '垃圾广告', '恶意软件', '其他'];

api.post('/public/report', wrap(async (req, res) => {
  const ipGate = reportLimiter.hit(getClientIp(req));
  if (!ipGate.ok) throw new InputError(`提交过于频繁，请 ${ipGate.retryAfter} 秒后再试`, 429);

  const raw = String(req.body?.fqdn || '').trim().toLowerCase();
  const fqdn = raw.replace(/^https?:\/\//, '').split('/')[0].replace(/\.$/, '');
  if (!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(fqdn)) {
    throw new InputError('请填写要举报的完整域名，例如 bad.example.com');
  }

  const reason = String(req.body?.reason || '').trim();
  if (!REPORT_REASONS.includes(reason)) throw new InputError('请选择举报类型');

  const detail = String(req.body?.detail || '').trim().slice(0, 1000);
  const contact = String(req.body?.contact || '').trim().slice(0, 120);
  const zoneHit = (db.settings.zones || []).some((z) => fqdn === z.domain || fqdn.endsWith(`.${z.domain}`));

  // 来源指纹：哈希后的客户端 IP，只用于计数与同来源去重，库里不存明文 IP
  const ip = getClientIp(req);
  const source = hashToken(`report-ip|${config.sessionSecret || ''}|${ip}`).slice(0, 16);

  // 同一域名 + 同一类型 + 同一来源，24 小时内不重复入库（避免单人刷屏）；
  // 不同来源 IP 各自计数，因此「不同来源」不会被去重折叠
  const dup = db.reports.find(
    (r) => r.fqdn === fqdn && r.reason === reason && r.source === source
      && Date.now() - new Date(r.createdAt).getTime() < 86400_000
  );
  if (!dup) {
    db.reports.unshift({
      id: uid('rep_'),
      fqdn,
      reason,
      detail,
      contact,
      source,
      inZone: zoneHit,
      status: 'open',
      createdAt: new Date().toISOString(),
      handledAt: null,
      handledBy: null,
    });
    if (db.reports.length > 1000) db.reports.length = 1000;
    save();
    log('warn', 'report.create', `${fqdn} · ${reason}`, contact || '匿名');
  }

  // 自动处置：24 小时内同一域名被足够多「不同来源 IP」举报，或出现足够多举报类型时，
  // 标记待复核（不中断解析），等待管理员核实；管理员可一键「核实无问题」解除或「暂停解析」
  if (zoneHit && config.reportAutoSuspend > 0) {
    const threat = reportThreatSummary(db.reports, fqdn);
    if (threat.sources >= config.reportAutoSuspend || threat.distinctReasons >= config.reportAutoSuspend) {
      const sub = db.subdomains.find((x) => `${x.label}.${x.zone}` === fqdn && x.status !== 'rejected');
      if (sub && sub.status !== 'suspended') {
        flagSubdomain(sub, { sources: threat.sources, reasons: threat.reasons }, 'system:report');
      }
    }
  }

  res.json({ ok: true, message: '已收到举报，我们会在 24 小时内核查。' });
}));

api.get('/public/report-reasons', (req, res) => {
  res.json({ reasons: REPORT_REASONS });
});

/* ================= 认证 ================= */

api.post('/auth/register', wrap(async (req, res) => {
  if (!db.settings.allowRegister) throw new InputError('本站暂未开放注册', 403);
  const ip = getClientIp(req);
  const ipGate = registerIpLimiter.hit(ip);
  if (!ipGate.ok) throw new InputError(`注册过于频繁，请 ${Math.ceil(ipGate.retryAfter / 60)} 分钟后再试`, 429);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const name = String(req.body?.name || '').trim().slice(0, 30);

  if (config.inviteCode && String(req.body?.inviteCode || '').trim() !== config.inviteCode) {
    throw new InputError('请输入正确的邀请码', 403);
  }
  if (!EMAIL_RE.test(email)) throw new InputError('请输入合法的邮箱地址');
  const pwdProblem = passwordProblem(password, { email });
  if (pwdProblem) throw new InputError(pwdProblem);
  if (db.users.some((u) => u.email === email)) throw new InputError('该邮箱已注册', 409);
  const dailyGate = registerDailyLimiter.hit('global');
  if (!dailyGate.ok) throw new InputError('本站今日注册名额已满，请明天再试', 429);

  const user = {
    id: uid('usr_'),
    email,
    name: name || email.split('@')[0],
    passwordHash: hashPassword(password),
    role: 'user',
    status: 'active',
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };
  db.users.push(user);
  save();
  createSession(user.id, res);
  log('info', 'user.register', email, email);
  res.json({ user: publicUser(user) });
}));

api.post('/auth/login', wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const rlKey = `${getClientIp(req)}|${email}`;
  const gate = checkLoginRate(rlKey);
  if (!gate.ok) throw new InputError(`尝试过于频繁，请 ${gate.retryAfter} 秒后再试`, 429);
  const acctGate = checkAccountLoginRate(email);
  if (!acctGate.ok) throw new InputError(`该账号尝试过于频繁，请 ${acctGate.retryAfter} 秒后再试`, 429);

  const user = db.users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    throw new InputError('邮箱或密码不正确', 401);
  }
  if (user.status !== 'active') throw new InputError('账号已被停用，请联系管理员', 403);

  resetLoginRate(rlKey);
  resetAccountLoginRate(email);
  user.lastLoginAt = new Date().toISOString();
  createSession(user.id, res);
  save();
  res.json({ user: publicUser(user) });
}));

api.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// 退出所有设备：作废该账号名下全部会话
api.post('/auth/logout-all', requireAuthAllowPasswordChange, (req, res) => {
  destroySession(req, res);
  destroyAllSessions(req.user.id);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

/* ================= 用户 ================= */

api.get('/me/subdomains', requireAuth, (req, res) => {
  const list = db.subdomains
    .filter((s) => s.userId === req.user.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((s) => publicSub(s));
  const quotaMax = Number.isFinite(Number(req.user.quota)) && Number(req.user.quota) > 0
    ? Number(req.user.quota)
    : db.settings.maxPerUser;
  res.json({
    items: list,
    // 已驳回与被暂停（管理员处置中）的子域不占用额度
    quota: { used: list.filter((s) => s.status !== 'rejected' && s.status !== 'suspended').length, max: quotaMax },
  });
});

api.post('/me/subdomains', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = await createSubdomain(req.user, req.body || {});
  res.json({ item: publicSub(sub), settings: { autoApprove: db.settings.autoApprove } });
}));

api.patch('/me/subdomains/:id', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  if (sub.status === 'rejected' || sub.status === 'suspended') throw new InputError('该域名当前不可修改', 400);
  await updateSubdomain(sub, { target: req.body?.target, ttl: req.body?.ttl }, req.user);
  res.json({ item: publicSub(sub) });
}));

api.get('/me/subdomains/:id', requireAuth, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  ensureRecords(sub);
  const fqdn = `${sub.label}.${sub.zone}`;

  const dGate = detailLimiter.hit(req.user.id);
  if (!dGate.ok) throw new InputError(`刷新过于频繁，请 ${dGate.retryAfter} 秒后再试`, 429);
  const force = req.query.refresh === '1';
  if (force) {
    const rGate = refreshLimiter.hit(req.user.id);
    if (!rGate.ok) throw new InputError(`刷新过于频繁，请 ${rGate.retryAfter} 秒后再试`, 429);
  }
  const [ssl, zone, lookup] = await Promise.all([
    sslInfo(fqdn, { force }),
    zoneMeta(sub.zone),
    dnsLookup(fqdn, { force }),
  ]);

  res.json({
    item: publicSub(sub),
    records: sub.records.map((r) => ({
      id: r.id,
      type: r.type,
      host: r.host || '@',
      fqdn: r.host === '@' ? fqdn : `${r.host}.${fqdn}`,
      value: r.value,
      ttl: r.ttl || 3600,
      createdAt: r.createdAt || null,
      updatedAt: r.updatedAt || null,
    })),
    ssl,
    zone,
    lookup,
    refreshedAt: new Date().toISOString(),
    quick: force,
    limits: { maxRecords: MAX_RECORDS, recordTypes: RECORD_TYPES },
  });
}));

api.post('/me/subdomains/:id/records', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  if (sub.status === 'rejected') throw new InputError('该申请已被驳回，无法添加记录', 400);
  await addRecord(sub, req.user, req.body || {});
  res.json({ item: publicSub(sub), records: sub.records });
}));

api.patch('/me/subdomains/:id/records/:rid', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  await patchRecord(sub, req.params.rid, req.user, req.body || {});
  res.json({ item: publicSub(sub), records: sub.records });
}));

api.delete('/me/subdomains/:id/records/:rid', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  await removeRecordById(sub, req.params.rid, req.user);
  res.json({ item: publicSub(sub), records: sub.records });
}));

api.delete('/me/subdomains/:id', requireAuth, wrap(async (req, res) => {
  writeGate(req);
  const sub = db.subdomains.find((s) => s.id === req.params.id && s.userId === req.user.id);
  if (!sub) throw new InputError('记录不存在', 404);
  await deleteSubdomain(sub, req.user);
  res.json({ ok: true });
}));

api.patch('/me/profile', requireAuthAllowPasswordChange, wrap(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name) req.user.name = name.slice(0, 30);
  const pwd = String(req.body?.password || '');
  if (pwd) {
    const problem = passwordProblem(pwd, { email: req.user.email });
    if (problem) throw new InputError(problem);
    if (!verifyPassword(String(req.body?.currentPassword || ''), req.user.passwordHash)) {
      throw new InputError('当前密码不正确', 401);
    }
    req.user.passwordHash = hashPassword(pwd);
    // 使用临时密码 / 管理员重置密码的用户：改密成功后解除强制改密标记
    req.user.mustChangePassword = false;
    // 改密后注销该账号其它设备上的会话，只保留当前会话
    const keep = hashToken(req.sessionToken || '');
    db.sessions = db.sessions.filter((s) => s.userId !== req.user.id || s.tokenHash === keep);
  }
  save();
  res.json({ user: publicUser(req.user) });
}));

/* ================= 管理端 ================= */

/** 管理员危险操作二次校验：需输入当前管理员密码（暂停解析 / 删除用户域名等） */
function assertAdminPassword(req, what) {
  const pw = String(req.body?.password || '');
  if (!pw || !verifyPassword(pw, req.user.passwordHash)) {
    throw new InputError(`${what}需要输入当前管理员密码`, 403);
  }
}

/** 批量忽略某域名下所有待处理举报（管理员核实无问题 / 恢复解析时调用） */
function ignoreReportsForFqdn(fqdn, admin, status = 'ignored') {
  const now = new Date().toISOString();
  const who = admin?.email || admin?.username || 'admin';
  let n = 0;
  for (const r of db.reports) {
    if (r.fqdn !== fqdn || r.status !== 'open') continue;
    r.status = status;
    r.handledAt = now;
    r.handledBy = who;
    n += 1;
  }
  if (n) {
    save();
    log('info', 'report.batch_ignore', `${fqdn} 批量忽略 ${n} 条待处理举报`, who);
  }
  return n;
}

api.get('/admin/reports', requireAdmin, (req, res) => {
  const status = String(req.query.status || '');
  const list = db.reports.filter((r) => !status || r.status === status);
  res.json({
    items: list,
    stats: {
      open: db.reports.filter((r) => r.status === 'open').length,
      total: db.reports.length,
    },
  });
});

api.post('/admin/reports/ignore-fqdn', requireAdmin, wrap(async (req, res) => {
  const fqdn = String(req.body?.fqdn || '').trim().toLowerCase();
  if (!fqdn) throw new InputError('缺少域名');
  const ignored = ignoreReportsForFqdn(fqdn, req.user);
  res.json({ ok: true, ignored });
}));

api.patch('/admin/reports/:id', requireAdmin, (req, res) => {
  const rep = db.reports.find((r) => r.id === req.params.id);
  if (!rep) throw new InputError('举报不存在', 404);
  const status = String(req.body?.status || '');
  if (!['open', 'handled', 'ignored'].includes(status)) throw new InputError('状态不合法');
  rep.status = status;
  rep.handledAt = status === 'open' ? null : new Date().toISOString();
  rep.handledBy = status === 'open' ? null : (req.user.username || req.user.email || 'admin');
  save();
  log('info', 'report.update', `${rep.fqdn} -> ${status}`, rep.handledBy || '');
  res.json({ ok: true });
});

api.get('/admin/overview', requireAdmin, (req, res) => {
  const users = db.users;
  const subs = db.subdomains;
  const byStatus = subs.reduce((acc, s) => {
    acc[s.status] = (acc[s.status] || 0) + 1;
    return acc;
  }, {});
  res.json({
    stats: {
      users: users.length,
      usersActive: users.filter((u) => u.status === 'active').length,
      subdomains: subs.filter((s) => s.status !== 'rejected').length,
      active: byStatus.active || 0,
      pending: byStatus.pending || 0,
      error: byStatus.error || 0,
      rejected: byStatus.rejected || 0,
      flagged: subs.filter((s) => s.flagged && s.status !== 'rejected').length,
    },
    spaceship: dnsApi.status(),
    zones: db.settings.zones.length,
    logs: db.logs.slice(0, 20),
    orphans: (db.orphans || []).slice(0, 50),
  });
});

api.get('/admin/subdomains', requireAdmin, (req, res) => {
  const status = String(req.query.status || '').trim();
  const items = db.subdomains
    .filter((s) => {
      if (!status) return true;
      if (status === 'flagged') return Boolean(s.flagged) && s.status !== 'rejected';
      return s.status === status;
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((s) => {
      const owner = db.users.find((u) => u.id === s.userId);
      return { ...publicSub(s, owner?.email || '(已注销)'), ownerName: owner?.name || '' };
    });
  res.json({ items });
});

api.post('/admin/subdomains/:id/approve', requireAdmin, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id);
  if (!sub) throw new InputError('记录不存在', 404);
  const wasSuspended = sub.status === 'suspended';
  await approveSubdomain(sub, req.user);
  // 暂停后恢复解析 = 管理员已核实处理过，顺带把该域名的待处理举报批量结案
  const ignoredReports = wasSuspended ? ignoreReportsForFqdn(`${sub.label}.${sub.zone}`, req.user) : 0;
  res.json({ item: publicSub(sub), ignoredReports });
}));

/** 核实无问题：解除待复核标记，并批量忽略该域名的待处理举报 */
api.post('/admin/subdomains/:id/unflag', requireAdmin, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id);
  if (!sub) throw new InputError('记录不存在', 404);
  if (!sub.flagged) throw new InputError('该域名当前没有被标记待复核', 400);
  unflagSubdomain(sub, req.user);
  const ignoredReports = ignoreReportsForFqdn(`${sub.label}.${sub.zone}`, req.user);
  res.json({ ok: true, item: publicSub(sub), ignoredReports });
}));

/** 管理员手动暂停解析（确认违规时使用），会先清掉待复核标记并移除线上记录 */
api.post('/admin/subdomains/:id/suspend', requireAdmin, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id);
  if (!sub) throw new InputError('记录不存在', 404);
  if (sub.status === 'rejected') throw new InputError('已驳回的记录不能暂停', 400);
  assertAdminPassword(req, '暂停解析');
  const reason = String(req.body?.reason || '').trim().slice(0, 120) || '管理员已暂停解析，等待复核';
  await suspendSubdomain(sub, reason, req.user.email || 'admin');
  res.json({ item: publicSub(sub) });
}));

api.post('/admin/subdomains/:id/reject', requireAdmin, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id);
  if (!sub) throw new InputError('记录不存在', 404);
  await rejectSubdomain(sub, req.user, String(req.body?.reason || '').slice(0, 120));
  res.json({ item: publicSub(sub) });
}));

api.delete('/admin/subdomains/:id', requireAdmin, wrap(async (req, res) => {
  const sub = db.subdomains.find((s) => s.id === req.params.id);
  if (!sub) throw new InputError('记录不存在', 404);
  assertAdminPassword(req, '删除域名');
  await deleteSubdomain(sub, req.user);
  res.json({ ok: true });
}));

api.get('/admin/users', requireAdmin, (req, res) => {
  const items = db.users.map((u) => ({
    ...publicUser(u),
    quota: Number.isFinite(Number(u.quota)) && Number(u.quota) > 0 ? Number(u.quota) : null,
    subCount: db.subdomains.filter((s) => s.userId === u.id && s.status !== 'rejected' && s.status !== 'suspended').length,
  }));
  res.json({ items, defaultQuota: db.settings.maxPerUser });
});

api.patch('/admin/users/:id', requireAdmin, wrap(async (req, res) => {
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) throw new InputError('用户不存在', 404);
  if (user.id === req.user.id && req.body?.status === 'disabled') {
    throw new InputError('不能停用自己的账号');
  }
  if (['active', 'disabled'].includes(req.body?.status)) {
    user.status = req.body.status;
    if (user.status === 'disabled') destroyAllSessions(user.id);
  }
  if (['user', 'admin'].includes(req.body?.role)) user.role = req.body.role;
  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'quota')) {
    const q = req.body.quota;
    if (q === null || q === '' || q === undefined) {
      delete user.quota;
    } else {
      const n = Number(q);
      if (!Number.isInteger(n) || n < 1 || n > 1000) throw new InputError('额度应为 1 - 1000 的整数');
      user.quota = n;
    }
  }
  save();
  log('info', 'admin.user.update', `${user.email} -> ${user.status}/${user.role}${user.quota ? ` 额度 ${user.quota}` : ''}`, req.user.email);
  res.json({ user: publicUser(user) });
}));

// 管理员重置用户密码（不依赖邮件服务）：可指定新密码，或留空生成随机临时密码
api.post('/admin/users/:id/reset-password', requireAdmin, wrap(async (req, res) => {
  const user = db.users.find((u) => u.id === req.params.id);
  if (!user) throw new InputError('用户不存在', 404);
  const given = String(req.body?.newPassword || '');
  let pwd = given;
  if (pwd) {
    const problem = passwordProblem(pwd, { email: user.email });
    if (problem) throw new InputError(problem);
  } else {
    pwd = randomTempPassword(14);
  }
  user.passwordHash = hashPassword(pwd);
  // 强制改密：下次用临时密码登录后，改密前所有业务接口都会被拒绝
  user.mustChangePassword = true;
  destroyAllSessions(user.id);
  save();
  log('info', 'admin.user.reset_password', `${user.email}（需首次登录改密）`, req.user.email);
  res.json({ ok: true, password: pwd, mustChangePassword: true });
}));

api.get('/admin/settings', requireAdmin, (req, res) => {
  res.json({ settings: publicSettings(), spaceship: dnsApi.status(), dns: dnsApi.status(), raw: { mockMode } });
});

api.put('/admin/settings', requireAdmin, wrap(async (req, res) => {
  const body = req.body || {};
  const next = { ...db.settings };

  if (typeof body.siteName === 'string' && body.siteName.trim()) next.siteName = body.siteName.trim().slice(0, 40);
  if (typeof body.tagline === 'string') next.tagline = body.tagline.trim().slice(0, 80);
  if (typeof body.allowRegister === 'boolean') next.allowRegister = body.allowRegister;
  if (typeof body.autoApprove === 'boolean') next.autoApprove = body.autoApprove;
  if (typeof body.reviewFirstSubdomain === 'boolean') next.reviewFirstSubdomain = body.reviewFirstSubdomain;
  if (typeof body.paused === 'boolean') next.paused = body.paused;
  if (typeof body.pruneUnknown === 'boolean') next.pruneUnknown = body.pruneUnknown;
  if (typeof body.allowPrivateIps === 'boolean') next.allowPrivateIps = body.allowPrivateIps;
  if (body.maxPerUser !== undefined) {
    const n = Number(body.maxPerUser);
    if (!Number.isFinite(n) || n < 1 || n > 1000) throw new InputError('单用户上限需在 1 - 1000 之间');
    next.maxPerUser = Math.round(n);
  }
  if (Array.isArray(body.reserved)) {
    next.reserved = [...new Set(body.reserved.map((x) => String(x).trim().toLowerCase()).filter(Boolean))].slice(0, 400);
  }
  if (typeof body.requireApprovalNote === 'string') next.requireApprovalNote = body.requireApprovalNote.slice(0, 200);
  if (Array.isArray(body.zones)) {
    const seen = new Set();
    next.zones = body.zones.map((z) => {
      const domain = String(z.domain || '').trim().toLowerCase().replace(/\.$/, '');
      if (!/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
        throw new InputError(`根域名格式不正确：${domain || '(空)'}`);
      }
      if (seen.has(domain)) throw new InputError(`根域名重复：${domain}`);
      seen.add(domain);
      const defaultTarget = String(z.defaultTarget || '').trim().slice(0, 200);
      // 默认目标会成为新申请子域的默认 A 记录，必须是公网 IPv4（开启 allowPrivateIps 时放行）
      const targetProblem = defaultTargetProblem(defaultTarget, { allowPrivateIps: Boolean(next.allowPrivateIps) });
      if (targetProblem) throw new InputError(`${domain} 的默认指向 IP ${targetProblem}`);
      return {
        domain,
        enabled: z.enabled !== false,
        defaultTarget,
        note: String(z.note || '').trim().slice(0, 80),
      };
    });
  }

  // 根域名列表发生增删时要求校验当前管理员密码（防止会话被 XSS/CSRF 后静默改根域名）
  const oldZones = (db.settings.zones || []).map((z) => z.domain).sort().join(',');
  const newZones = (next.zones || []).map((z) => z.domain).sort().join(',');
  if (oldZones !== newZones) {
    const pw = String(body.password || '');
    if (!pw || !verifyPassword(pw, req.user.passwordHash)) {
      throw new InputError('增加或删除根域名需要输入当前管理员密码', 403);
    }
  }

  db.settings = next;
  save();
  log('info', 'admin.settings.update', `${next.zones.length} 个根域名${next.paused ? ' · 已暂停写入' : ''}`, req.user.email);
  res.json({ settings: publicSettings() });
}));

api.get('/admin/logs', requireAdmin, (req, res) => {
  res.json({ items: db.logs.slice(0, 500) });
});

api.post('/admin/spaceship/test', requireAdmin, wrap(async (req, res) => {
  try {
    const out = await dnsApi.testConnection();
    log('info', 'dns.test', `success ${dnsApi.provider}`, req.user.email);
    res.json(out);
  } catch (err) {
    log('error', 'dns.test', err.message, req.user.email);
    throw new InputError(`连接失败：${err.message}${err.status ? `（HTTP ${err.status}）` : ''}`, 502);
  }
}));

api.post('/admin/dns/provider', requireAdmin, wrap(async (req, res) => {
  const body = req.body || {};
  if (!verifyPassword(String(body.password || ''), req.user.passwordHash)) {
    throw new InputError('切换或保存 DNS 平台需要输入当前管理员密码', 403);
  }
  try {
    const status = saveProviderConfig({
      provider: body.provider,
      key: body.key,
      secret: body.secret,
    });
    log('info', 'dns.provider.save', `${status.providerName}（${status.mode}）`, req.user.email);
    res.json({ ok: true, dns: status, spaceship: status });
  } catch (err) {
    throw new InputError(err.message || '保存失败', 400);
  }
}));

api.get('/admin/spaceship/domains', requireAdmin, wrap(async (req, res) => {
  let items;
  try {
    items = await dnsApi.listDomains();
  } catch (err) {
    if (err.status === 403) {
      throw new InputError(`${dnsApi.name} 凭证缺少读取域名列表的权限，无法自动拉取域名。请到对应平台控制台补上权限，或直接在下方手动添加根域名。`, 403);
    }
    if (err.status === 401) {
      throw new InputError(`${dnsApi.name} 凭证无效，请检查凭证是否填写正确。`, 401);
    }
    throw err;
  }
  const existing = new Set(db.settings.zones.map((z) => z.domain));
  res.json({
    items: items.map((d) => ({
      domain: d.unicodeName || d.name,
      ascii: d.name,
      status: d.lifecycleStatus || '',
      expires: d.expirationDate || '',
      provider: d.nameservers?.provider || '',
      added: existing.has((d.name || '').toLowerCase()),
    })),
  });
}));

api.post('/admin/sync', requireAdmin, wrap(async (req, res) => {
  const report = await reconcile(req.user);
  res.json(report);
}));

/* ================= 孤儿记录 / 导出 ================= */

api.get('/admin/orphans', requireAdmin, (req, res) => {
  res.json({ items: db.orphans || [] });
});

api.post('/admin/orphans/:id/retry', requireAdmin, wrap(async (req, res) => {
  const orphan = (db.orphans || []).find((o) => o.id === req.params.id);
  if (!orphan) throw new InputError('待清理记录不存在', 404);
  const out = await retryOrphan(orphan, req.user);
  res.json(out);
}));

api.delete('/admin/orphans/:id', requireAdmin, (req, res) => {
  db.orphans = (db.orphans || []).filter((o) => o.id !== req.params.id);
  save();
  log('info', 'dns.orphan.dismiss', req.params.id, req.user.email);
  res.json({ ok: true });
});

api.get('/admin/export/subdomains.csv', requireAdmin, (req, res) => {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['id', 'fqdn', 'zone', 'label', 'type', 'target', 'ttl', 'status', 'ownerEmail', 'createdAt'];
  const rows = db.subdomains.map((s) => {
    const owner = db.users.find((u) => u.id === s.userId);
    return [s.id, `${s.label}.${s.zone}`, s.zone, s.label, s.type, s.target, s.ttl, s.status, owner?.email || '', s.createdAt]
      .map(esc).join(',');
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="subhub-subdomains.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.end(`\uFEFF${header.join(',')}\n${rows.join('\n')}\n`);
});

api.get('/admin/export/all.json', requireAdmin, (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="subhub-export.json"');
  res.json({
    generatedAt: new Date().toISOString(),
    settings: publicSettings(),
    users: db.users.map((u) => ({
      ...publicUser(u),
      quota: u.quota || null,
      subCount: db.subdomains.filter((s) => s.userId === u.id && s.status !== 'rejected' && s.status !== 'suspended').length,
    })),
    subdomains: db.subdomains.map((s) => ({ ...publicSub(s), records: ensureRecords(s) })),
    reports: db.reports,
    orphans: db.orphans || [],
    logs: db.logs.slice(0, config.logLimit),
  });
});

/* ================= 兜底（未匹配路由由路由器返回 404） ================= */
