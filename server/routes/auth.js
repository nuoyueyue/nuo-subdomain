/* 认证与两步验证（登录 / 注册 / 忘记密码 / TOTP） */
import crypto from 'node:crypto';
import { db, save, log, publicUser, uid } from '../store.js';
import {
  requireAuth, requireAuthAllowPasswordChange, createSession, destroySession, destroyAllSessions,
  verifyPassword, hashPassword, checkLoginRate, resetLoginRate,
  checkAccountLoginRate, resetAccountLoginRate,
} from '../auth.js';
import { InputError } from '../domains.js';
import { createWindowLimiter } from '../limits.js';
import { getClientIp } from '../net-guard.js';
import { passwordProblem } from '../password-policy.js';
import { hashToken } from '../crypto.js';
import { config } from '../config.js';
import { verifyTurnstile } from '../turnstile.js';
import {
  generateTotpSecret, verifyTotp, otpauthUri, generateRecoveryCodes, normalizeRecoveryCode,
} from '../totp.js';
import { wrap, EMAIL_RE } from './shared.js';

const registerIpLimiter = createWindowLimiter({ windowMs: 3600_000, max: config.registerPerIpHour, name: 'register-ip' });
const registerDailyLimiter = createWindowLimiter({ windowMs: 86400_000, max: config.registerDailyLimit, name: 'register-daily' });
const twoFactorLimiter = createWindowLimiter({ windowMs: 10 * 60_000, max: 5, maxKeys: 20_000, name: '2fa-verify' });
const forgotLimiter = createWindowLimiter({ windowMs: 3600_000, max: 5, maxKeys: 20_000, name: 'forgot-password' });

const TWO_FACTOR_CHALLENGE_TTL_MS = 5 * 60_000;

/** 登录挑战令牌：无状态 HMAC 签名（多实例部署下任意节点都能校验） */
function signTwoFactorChallenge(userId) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + TWO_FACTOR_CHALLENGE_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', config.sessionSecret || 'subhub-2fa').update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function readTwoFactorChallenge(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expect = crypto.createHmac('sha256', config.sessionSecret || 'subhub-2fa').update(payload).digest('base64url');
  if (sig.length !== expect.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
  try {
    const obj = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (!obj.uid || !Number.isFinite(obj.exp) || obj.exp < Date.now()) return null;
    return obj;
  } catch {
    return null;
  }
}

function findRecoveryIndex(user, code) {
  const norm = normalizeRecoveryCode(code);
  if (!norm) return -1;
  const hashed = hashToken(norm);
  const list = user.twoFactor?.recoveryCodes || [];
  return list.findIndex((h) => h === hashed);
}

/** 校验 TOTP 或一次性恢复码；恢复码用掉即删除。返回 { ok, recovery } */
function consumeSecondFactor(user, code) {
  const raw = String(code || '').trim();
  if (!user.twoFactor?.enabled) return { ok: false };
  if (/^\d{6}$/.test(raw)) {
    if (verifyTotp(user.twoFactor.secret, raw)) return { ok: true, recovery: false };
  }
  const idx = findRecoveryIndex(user, raw);
  if (idx >= 0) {
    user.twoFactor.recoveryCodes.splice(idx, 1);
    save();
    log('warn', '2fa.recovery_used', `${user.email} 使用恢复码登录，剩余 ${user.twoFactor.recoveryCodes.length} 个`, user.email);
    return { ok: true, recovery: true };
  }
  return { ok: false };
}

export function registerAuthRoutes(api) {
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
    const ts = await verifyTurnstile(req.body?.turnstileToken, ip);
    if (!ts.ok) throw new InputError(ts.error, 403);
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

    // 已开启两步验证：先返回一次性挑战令牌，校验验证码后才真正下发会话
    if (user.twoFactor?.enabled) {
      const challengeToken = signTwoFactorChallenge(user.id);
      return res.json({ twoFactorRequired: true, challengeToken });
    }

    user.lastLoginAt = new Date().toISOString();
    createSession(user.id, res);
    save();
    res.json({ user: publicUser(user) });
  }));

  /** 登录第二步：校验 TOTP 或一次性恢复码 */
  api.post('/auth/login/2fa', wrap(async (req, res) => {
    const token = String(req.body?.challengeToken || '').trim();
    const code = String(req.body?.code || '').trim();
    const challenge = readTwoFactorChallenge(token);
    if (!challenge) throw new InputError('验证已过期，请重新登录', 401);
    const user = db.users.find((u) => u.id === challenge.uid);
    if (!user || !user.twoFactor?.enabled) {
      throw new InputError('账号状态异常，请重新登录', 401);
    }
    if (user.status !== 'active') throw new InputError('账号已被停用，请联系管理员', 403);
    const gate = twoFactorLimiter.hit(user.id);
    if (!gate.ok) throw new InputError(`验证码尝试过于频繁，请 ${gate.retryAfter} 秒后再试`, 429);

    const used = consumeSecondFactor(user, code);
    if (!used.ok) throw new InputError('验证码不正确或已过期', 401);

    twoFactorLimiter.reset(user.id);
    resetAccountLoginRate(user.email);
    user.lastLoginAt = new Date().toISOString();
    createSession(user.id, res);
    save();
    log('info', 'auth.login.2fa', user.email, user.email);
    res.json({ user: publicUser(user) });
  }));

  /** 提交「忘记密码」申请：不泄露邮箱是否注册，统一返回受理成功 */
  api.post('/auth/forgot-password', wrap(async (req, res) => {
    const ip = getClientIp(req);
    const gate = forgotLimiter.hit(ip);
    if (!gate.ok) throw new InputError(`提交过于频繁，请 ${Math.ceil(gate.retryAfter / 60)} 分钟后再试`, 429);
    const email = String(req.body?.email || '').trim().toLowerCase();
    const note = String(req.body?.note || '').trim().slice(0, 120);
    const reply = { ok: true, message: '如果该邮箱已注册，申请已提交，请等待管理员处理' };
    if (!EMAIL_RE.test(email)) return res.json(reply);
    const user = db.users.find((u) => u.email === email);
    if (!user) return res.json(reply);
    const cutoff = Date.now() - 86400_000;
    const dup = (db.passwordRequests || []).find(
      (r) => r.userId === user.id && r.status === 'open' && new Date(r.createdAt).getTime() >= cutoff
    );
    if (!dup) {
      db.passwordRequests.unshift({
        id: uid('pwr_'),
        userId: user.id,
        email: user.email,
        note,
        status: 'open',
        createdAt: new Date().toISOString(),
        handledAt: null,
        handledBy: null,
      });
      if (db.passwordRequests.length > 500) db.passwordRequests.length = 500;
      save();
      log('info', 'auth.forgot_password', `${user.email} 提交重置密码申请`, 'public');
    }
    res.json(reply);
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

  /* ================= 两步验证（TOTP，所有账号可用） ================= */

  api.get('/me/2fa/setup', requireAuth, (req, res) => {
    if (req.user.twoFactor?.enabled) throw new InputError('两步验证已开启', 400);
    const secret = generateTotpSecret();
    req.user.twoFactorPending = { secret, exp: Date.now() + 10 * 60_000 };
    save();
    res.json({
      secret,
      otpauthUri: otpauthUri(req.user.email, secret, 'SubHub'),
      issuer: 'SubHub',
      digits: 6,
      period: 30,
    });
  });

  api.post('/me/2fa/enable', requireAuth, wrap(async (req, res) => {
    if (req.user.twoFactor?.enabled) throw new InputError('两步验证已开启', 400);
    const pending = req.user.twoFactorPending;
    if (!pending?.secret || !Number.isFinite(pending.exp) || pending.exp < Date.now()) {
      throw new InputError('绑定已过期，请重新获取密钥', 400);
    }
    const code = String(req.body?.code || '').trim();
    if (!verifyTotp(pending.secret, code)) throw new InputError('验证码不正确，请确认手机时间准确后重试', 400);
    const recoveryCodes = generateRecoveryCodes(8);
    req.user.twoFactor = {
      enabled: true,
      secret: pending.secret,
      recoveryCodes: recoveryCodes.map((c) => hashToken(normalizeRecoveryCode(c))),
      enabledAt: new Date().toISOString(),
    };
    delete req.user.twoFactorPending;
    save();
    log('info', '2fa.enabled', req.user.email, req.user.email);
    // 恢复码只在此处明文展示一次
    res.json({ ok: true, recoveryCodes, user: publicUser(req.user) });
  }));

  api.post('/me/2fa/disable', requireAuth, wrap(async (req, res) => {
    if (!req.user.twoFactor?.enabled) throw new InputError('两步验证未开启', 400);
    if (!verifyPassword(String(req.body?.password || ''), req.user.passwordHash)) {
      throw new InputError('当前密码不正确', 401);
    }
    const used = consumeSecondFactor(req.user, req.body?.code || '');
    if (!used.ok) throw new InputError('验证码不正确或恢复码无效', 400);
    delete req.user.twoFactor;
    save();
    log('warn', '2fa.disabled', req.user.email, req.user.email);
    res.json({ ok: true, user: publicUser(req.user) });
  }));
}
