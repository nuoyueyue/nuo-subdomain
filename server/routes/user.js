/* 用户接口：子域申请 / 记录管理 / 个人资料 */
import { db, save, publicSub, publicUser } from '../store.js';
import {
  requireAuth, requireAuthAllowPasswordChange, verifyPassword, hashPassword,
} from '../auth.js';
import {
  createSubdomain, updateSubdomain, deleteSubdomain, ensureRecords,
  addRecord, patchRecord, removeRecordById, InputError, MAX_RECORDS, RECORD_TYPES,
} from '../domains.js';
import { createWindowLimiter } from '../limits.js';
import { passwordProblem } from '../password-policy.js';
import { hashToken } from '../crypto.js';
import { sslInfo, dnsLookup, zoneMeta } from '../inspect.js';
import { wrap, writeGate } from './shared.js';

const detailLimiter = createWindowLimiter({ windowMs: 60_000, max: 60, name: 'detail' });
const refreshLimiter = createWindowLimiter({ windowMs: 60_000, max: 6, name: 'detail-refresh' });

export function registerUserRoutes(api) {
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
}
