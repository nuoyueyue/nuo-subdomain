/* 管理端接口：举报 / 审核 / 用户 / 设置 / 日志 / 对账 / 导出 */
import crypto from 'node:crypto';
import { db, save, log, publicUser, publicSub, publicSettings } from '../store.js';
import { requireAdmin, verifyPassword, hashPassword, destroyAllSessions } from '../auth.js';
import {
  deleteSubdomain, approveSubdomain, rejectSubdomain, reconcile, suspendSubdomain,
  unflagSubdomain, retryOrphan, InputError, ensureRecords,
} from '../domains.js';
import { passwordProblem } from '../password-policy.js';
import { dns as dnsApi } from '../dns/facade.js';
import { saveProviderConfig } from '../provider-config.js';
import { defaultTargetProblem } from '../net-guard.js';
import { config, mockMode } from '../config.js';
import { wrap } from './shared.js';

function randomTempPassword(len = 14) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const bytes = crypto.randomBytes(len);
  for (let i = 0; i < len; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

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

/** 将某用户所有待处理的忘记密码申请标记为已处理 / 已忽略 */
function closePasswordRequests(userId, admin, status) {
  const now = new Date().toISOString();
  const who = admin?.email || admin?.username || 'admin';
  let n = 0;
  for (const r of db.passwordRequests || []) {
    if (r.userId !== userId || r.status !== 'open') continue;
    r.status = status;
    r.handledAt = now;
    r.handledBy = who;
    n += 1;
  }
  return n;
}

const SETTING_LABELS = {
  siteName: '站点名称',
  tagline: '副标题',
  allowRegister: '开放注册',
  autoApprove: '自动通过',
  reviewFirstSubdomain: '首域审核',
  paused: '维护暂停',
  pruneUnknown: '清理非平台记录',
  allowPrivateIps: '允许内网 IP',
  maxPerUser: '默认额度',
  requireApprovalNote: '审批说明',
};

/** 生成「键: 旧值 → 新值」格式的设置变更摘要（供审计日志使用） */
export function describeSettingsChanges(oldS = {}, newS = {}) {
  const fmt = (v) => {
    if (typeof v === 'boolean') return v ? '开' : '关';
    const s = String(v ?? '');
    return s.length > 40 ? `${s.slice(0, 40)}…` : (s || '（空）');
  };
  const parts = [];
  for (const key of Object.keys(SETTING_LABELS)) {
    if (JSON.stringify(oldS[key]) === JSON.stringify(newS[key])) continue;
    parts.push(`${SETTING_LABELS[key]}: ${fmt(oldS[key])} → ${fmt(newS[key])}`);
  }
  const oldZones = (oldS.zones || []).map((z) => z.domain).join(',');
  const newZones = (newS.zones || []).map((z) => z.domain).join(',');
  if (oldZones !== newZones) parts.push(`根域名: ${fmt(oldZones)} → ${fmt(newZones)}`);
  const oldRes = (oldS.reserved || []).length;
  const newRes = (newS.reserved || []).length;
  if (oldRes !== newRes) parts.push(`保留词数量: ${oldRes} → ${newRes}`);
  return parts.join('；') || '无字段变更';
}

function parseTimeParam(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = new Date(String(v)).getTime();
  return Number.isFinite(n) ? n : null;
}

/** 日志分页：?page / ?pageSize，或游标 ?before=<ISO 时间>；可选 ?from= / ?to= 时间范围 */
export function sliceLogs(logs, query = {}) {
  const pageSizeRaw = Number(query.pageSize ?? query.limit ?? 200);
  const pageSize = Number.isInteger(pageSizeRaw) && pageSizeRaw > 0 ? Math.min(pageSizeRaw, 500) : 200;
  const from = parseTimeParam(query.from);
  const to = parseTimeParam(query.to);
  let list = logs;
  if (from !== null) list = list.filter((l) => new Date(l.ts).getTime() >= from);
  if (to !== null) list = list.filter((l) => new Date(l.ts).getTime() <= to);
  const total = list.length;

  let start;
  const before = parseTimeParam(query.before);
  if (before !== null) {
    start = list.findIndex((l) => new Date(l.ts).getTime() < before);
    if (start < 0) start = total;
  } else {
    const pageRaw = Number(query.page ?? 1);
    const page = Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    start = (page - 1) * pageSize;
  }
  const items = list.slice(start, start + pageSize);
  const page = Math.floor(start / pageSize) + 1;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    items,
    total,
    page,
    pageSize,
    totalPages,
    hasMore: start + items.length < total,
    nextBefore: items.length ? items[items.length - 1].ts : null,
  };
}

export function registerAdminRoutes(api) {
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
    closePasswordRequests(user.id, req.user, 'handled');
    save();
    log('info', 'admin.user.reset_password', `${user.email}（需首次登录改密）`, req.user.email);
    res.json({ ok: true, password: pwd, mustChangePassword: true });
  }));

  api.get('/admin/password-requests', requireAdmin, (req, res) => {
    const items = (db.passwordRequests || []).map((r) => {
      const u = db.users.find((x) => x.id === r.userId);
      return { ...r, userName: u?.name || '', userStatus: u?.status || 'unknown' };
    });
    res.json({ items, open: items.filter((r) => r.status === 'open').length });
  });

  api.post('/admin/password-requests/:id/resolve', requireAdmin, wrap(async (req, res) => {
    const pr = (db.passwordRequests || []).find((r) => r.id === req.params.id);
    if (!pr) throw new InputError('申请不存在', 404);
    if (pr.status !== 'open') throw new InputError('该申请已处理', 400);
    const user = db.users.find((u) => u.id === pr.userId);
    if (!user) throw new InputError('对应用户不存在', 404);
    const pwd = randomTempPassword(14);
    user.passwordHash = hashPassword(pwd);
    user.mustChangePassword = true;
    destroyAllSessions(user.id);
    closePasswordRequests(user.id, req.user, 'handled');
    save();
    log('info', 'admin.password_request.resolve', `${user.email} 已生成临时密码`, req.user.email);
    res.json({ ok: true, email: user.email, password: pwd, mustChangePassword: true });
  }));

  api.post('/admin/password-requests/:id/ignore', requireAdmin, wrap(async (req, res) => {
    const pr = (db.passwordRequests || []).find((r) => r.id === req.params.id);
    if (!pr) throw new InputError('申请不存在', 404);
    if (pr.status !== 'open') throw new InputError('该申请已处理', 400);
    pr.status = 'ignored';
    pr.handledAt = new Date().toISOString();
    pr.handledBy = req.user.email;
    save();
    log('info', 'admin.password_request.ignore', pr.email, req.user.email);
    res.json({ ok: true });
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

    const changes = describeSettingsChanges(db.settings, next);
    db.settings = next;
    save();
    log('info', 'admin.settings.update', `${changes}（${next.zones.length} 个根域名${next.paused ? '，已暂停写入' : ''}）`.slice(0, 400), req.user.email);
    res.json({ settings: publicSettings() });
  }));

  // 日志分页：?page=1&pageSize=200，或游标 ?before=<ISO 时间>；可选 ?from=&to= 时间范围
  api.get('/admin/logs', requireAdmin, (req, res) => {
    res.json(sliceLogs(db.logs, req.query));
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
}
