import crypto from 'node:crypto';
import { db, save, authHelpers, uid } from './store.js';
import { config } from './config.js';
import { hashToken } from './crypto.js';
import { createWindowLimiter } from './limits.js';

const SESSION_COOKIE = 'sh_sid';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_USER = 10;

/* ---------------- 密码 ---------------- */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hash, 'hex');
  if (calc.length !== target.length) return false;
  return crypto.timingSafeEqual(calc, target);
}

authHelpers.hashPassword = hashPassword;

/* ---------------- 会话 ---------------- */

export function createSession(userId, res) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  // 库里只存令牌的 sha256，拿到数据库文件也无法直接冒用会话
  db.sessions.push({ tokenHash: hashToken(token), userId, createdAt: now, expiresAt });
  // 顺手清理过期会话，并限制单账号最多保留 10 个活跃会话（超出时踢掉最早的）
  db.sessions = db.sessions.filter((s) => s.expiresAt > now && s.tokenHash);
  const mine = db.sessions.filter((s) => s.userId === userId);
  if (mine.length > MAX_SESSIONS_PER_USER) {
    const drop = new Set(mine.slice(0, mine.length - MAX_SESSIONS_PER_USER).map((s) => s.tokenHash));
    db.sessions = db.sessions.filter((s) => !drop.has(s.tokenHash));
  }
  save();
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd && (config.publicUrl || '').startsWith('https'),
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
  return token;
}

export function destroySession(req, res) {
  const token = readCookie(req, SESSION_COOKIE);
  if (token) {
    const h = hashToken(token);
    db.sessions = db.sessions.filter((s) => s.tokenHash !== h);
    save();
  }
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** 让某个用户的全部会话失效（退出所有设备 / 停用账号 / 重置密码时调用） */
export function destroyAllSessions(userId) {
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => s.userId !== userId);
  if (db.sessions.length !== before) save();
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** 挂载 req.user（本站账号会话，只认哈希后的令牌） */
export function attachUser(req, _res) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return;
  const h = hashToken(token);
  const now = Date.now();
  const session = db.sessions.find((s) => s.tokenHash === h && s.expiresAt > now);
  if (!session) return;
  const user = db.users.find((u) => u.id === session.userId);
  if (user && user.status === 'active') {
    req.user = user;
    req.sessionToken = token;
  }
}

function mustChangePasswordError() {
  const err = new Error('该账号使用临时密码，请先修改密码后再继续操作');
  err.status = 403;
  err.code = 'MUST_CHANGE_PASSWORD';
  return err;
}

/** 已登录即可（不强制要求已改密），仅用于「改密 / 退出所有设备」这类白名单接口 */
export function requireAuthAllowPasswordChange(req) {
  if (!req.user) {
    const err = new Error('请先登录');
    err.status = 401;
    throw err;
  }
}

export function requireAuth(req) {
  requireAuthAllowPasswordChange(req);
  // 管理员重置 / 临时密码：服务端强制先改密，未改密前所有业务接口都拒绝
  if (req.user.mustChangePassword) throw mustChangePasswordError();
}

export function requireAdmin(req) {
  if (!req.user) {
    const err = new Error('请先登录');
    err.status = 401;
    throw err;
  }
  if (req.user.mustChangePassword) throw mustChangePasswordError();
  if (req.user.role !== 'admin') {
    const err = new Error('需要管理员权限');
    err.status = 403;
    throw err;
  }
}

/* ---------------- 登录失败限流 ----------------
 * 两层：
 *  - ip 维度（IP|邮箱）严阈值 8 次 / 10 分钟，防爆破；
 *  - 账号维度宽阈值 50 次 / 10 分钟，防止「知道邮箱就能把管理员锁死」。
 * 两个限流器都带过期清理与容量上限，不会被海量随机键撑爆内存。
 */
const loginIpLimiter = createWindowLimiter({ windowMs: 10 * 60_000, max: 8, maxKeys: 50_000, name: 'login-ip' });
const loginAccountLimiter = createWindowLimiter({ windowMs: 10 * 60_000, max: 50, maxKeys: 20_000, name: 'login-account' });

export function checkLoginRate(key) {
  return loginIpLimiter.hit(key);
}

export function resetLoginRate(key) {
  loginIpLimiter.reset(key);
}

export function checkAccountLoginRate(email) {
  return loginAccountLimiter.hit(String(email || '').toLowerCase());
}

export function resetAccountLoginRate(email) {
  loginAccountLimiter.reset(String(email || '').toLowerCase());
}

/** 确保存在一个管理员账号 */
export function ensureAdmin() {
  const hasAdmin = db.users.some((u) => u.role === 'admin');
  if (hasAdmin) return null;
  const email = config.adminEmail.toLowerCase();
  if (db.users.some((u) => u.email === email)) {
    // 安全兜底：不把已存在的普通用户静默提权，避免「注册了 .env 里的邮箱 → 重启变管理员」
    console.warn(`[auth] ADMIN_EMAIL=${email} 已存在且不是管理员，已跳过自动提权；请登录后台手动调整角色`);
    return null;
  }
  const admin = {
    id: uid('usr_'),
    email,
    name: '管理员',
    passwordHash: hashPassword(config.adminPassword),
    role: 'admin',
    status: 'active',
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };
  db.users.push(admin);
  save();
  return admin;
}
