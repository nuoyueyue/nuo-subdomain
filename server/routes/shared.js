/* 路由模块共用的工具与写操作限流器 */
import { db } from '../store.js';
import { createWindowLimiter } from '../limits.js';
import { config } from '../config.js';
import { InputError } from '../domains.js';

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const userWriteMinute = createWindowLimiter({ windowMs: 60_000, max: config.writePerMinute, name: 'user-write-min' });
const userWriteDay = createWindowLimiter({ windowMs: 86400_000, max: config.writePerDay, name: 'user-write-day' });
// 管理员不再豁免写限流：独立额度（默认 36 次/分钟、900 次/天），防止会话被劫持后无限改解析
const adminWriteMinute = createWindowLimiter({ windowMs: 60_000, max: config.adminWritePerMinute, name: 'admin-write-min' });
const adminWriteDay = createWindowLimiter({ windowMs: 86400_000, max: config.adminWritePerDay, name: 'admin-write-day' });

export function gateUserWrite(req) {
  if (!req.user) return;
  const isAdmin = req.user.role === 'admin';
  const minLimiter = isAdmin ? adminWriteMinute : userWriteMinute;
  const dayLimiter = isAdmin ? adminWriteDay : userWriteDay;
  const minGate = minLimiter.peek(req.user.id);
  if (!minGate.ok) throw new InputError(`操作过于频繁，请 ${minGate.retryAfter} 秒后再试`, 429);
  const dayGate = dayLimiter.peek(req.user.id);
  if (!dayGate.ok) throw new InputError('今日解析修改次数已达上限，请明天再试', 429);
  minLimiter.hit(req.user.id);
  dayLimiter.hit(req.user.id);
}

export function writeGate(req) {
  if (db.settings.paused) throw new InputError('平台当前处于维护暂停状态，暂时无法修改解析，请稍后再试', 503);
  gateUserWrite(req);
}
