import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config, mockMode } from './config.js';

const DB_FILE = path.join(config.dataDir, 'subhub.sqlite');
const LEGACY_FILE = path.join(config.dataDir, 'db.json');

const defaultSettings = () => ({
  siteName: config.siteName,
  tagline: '给你的项目一个干净、稳定的二级域名',
  allowRegister: config.allowRegister,
  autoApprove: config.autoApprove,
  maxPerUser: config.maxPerUser,
  zones: config.baseZone
    ? [{ domain: config.baseZone, enabled: true, defaultTarget: config.defaultTarget, note: '' }]
    : [],
  reserved: [
    'www', 'mail', 'smtp', 'pop', 'imap', 'mx', 'ns', 'ns1', 'ns2', 'ns3', 'dns',
    'ftp', 'api', 'admin', 'administrator', 'root', 'system', 'support', 'help',
    'billing', 'pay', 'payment', 'secure', 'login', 'signin', 'auth', 'account',
    'vpn', 'proxy', 'cdn', 'webmail', 'autodiscover', 'localhost', 'internal',
    'reg', 'panel', 'app', 'dev', 'staging', 'static', 'img', 'assets',
  ],
  requireApprovalNote: '请勿用于钓鱼、赌博、色情等违法违规用途，违规将被直接删除。',
  reviewFirstSubdomain: config.reviewFirstSubdomain,
  paused: false,
  pruneUnknown: false,
});

function freshDb() {
  return {
    meta: { version: 2, createdAt: new Date().toISOString() },
    users: [],
    sessions: [],
    subdomains: [],
    logs: [],
    reports: [],
    settings: defaultSettings(),
    mockRecords: {},
    orphans: [],
    passwordRequests: [],
  };
}

export const db = freshDb();

let sqlite = null;
let lastDataVersion = null;
const persisted = {
  users: new Map(),
  sessions: new Map(),
  subdomains: new Map(),
  reports: new Map(),
  logs: new Map(),
  orphans: new Map(),
  passwordRequests: new Map(),
  settings: '',
  mockRecords: '',
};

/* ---------------- SQLite 初始化 ---------------- */

function openSqlite() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const database = new DatabaseSync(DB_FILE);
  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS subdomains (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS reports (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS logs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orphans (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS password_requests (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  `);
  return database;
}

function readDataVersion() {
  try {
    const row = sqlite.prepare('PRAGMA data_version').get();
    return row ? Number(row.data_version) : 0;
  } catch {
    return 0;
  }
}

function parseKv(key, fallback) {
  const row = sqlite.prepare('SELECT value FROM kv WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

function loadAll() {
  const next = freshDb();
  const storedMeta = parseKv('meta', null);
  if (storedMeta && typeof storedMeta === 'object') next.meta = { ...next.meta, ...storedMeta };

  const storedSettings = parseKv('settings', null);
  if (storedSettings && typeof storedSettings === 'object') {
    next.settings = { ...defaultSettings(), ...storedSettings };
    if (!Array.isArray(next.settings.zones)) next.settings.zones = [];
  }
  const storedMock = parseKv('mockRecords', null);
  if (storedMock && typeof storedMock === 'object') next.mockRecords = storedMock;

  next.users = sqlite.prepare('SELECT data FROM users ORDER BY rowid').all().map((r) => JSON.parse(r.data));
  next.sessions = sqlite.prepare('SELECT data FROM sessions ORDER BY rowid').all().map((r) => JSON.parse(r.data));
  next.subdomains = sqlite.prepare('SELECT data FROM subdomains ORDER BY rowid').all().map((r) => JSON.parse(r.data));
  next.reports = sqlite.prepare('SELECT data FROM reports ORDER BY rowid DESC').all().map((r) => JSON.parse(r.data));
  next.logs = sqlite.prepare('SELECT data FROM logs ORDER BY rowid DESC LIMIT ?').all(config.logLimit).map((r) => JSON.parse(r.data));
  next.orphans = sqlite.prepare('SELECT data FROM orphans ORDER BY rowid DESC').all().map((r) => JSON.parse(r.data));
  next.passwordRequests = sqlite.prepare('SELECT data FROM password_requests ORDER BY rowid DESC').all().map((r) => JSON.parse(r.data));
  return next;
}

function mapOf(list, keyFn) {
  const map = new Map();
  for (const item of list) map.set(String(keyFn(item)), JSON.stringify(item));
  return map;
}

function refreshSnapshot() {
  persisted.users = mapOf(db.users, (u) => u.id);
  persisted.sessions = mapOf(db.sessions, (s) => s.tokenHash || s.token || '');
  persisted.subdomains = mapOf(db.subdomains, (s) => s.id);
  persisted.reports = mapOf(db.reports, (r) => r.id);
  persisted.logs = mapOf(db.logs, (l) => l.id);
  persisted.orphans = mapOf(db.orphans || [], (o) => o.id);
  persisted.passwordRequests = mapOf(db.passwordRequests || [], (r) => r.id);
  persisted.settings = JSON.stringify(db.settings);
  persisted.mockRecords = JSON.stringify(db.mockRecords || {});
}

function applyMigrations(next) {
  // 配额上调：旧库默认 5 个，一次性提到 10 个（管理员手动改过的其它值不动）
  if (!next.settings.quotaMigrated) {
    if (Number(next.settings.maxPerUser) === 5) next.settings.maxPerUser = 10;
    next.settings.quotaMigrated = true;
  }
  if (!next.settings.zones) next.settings.zones = [];
  return next;
}

/** 兼容迁移：旧版 data/db.json 存在且 SQLite 还是空库时，导入一次并改名为 .migrated */
function migrateLegacyJson() {
  if (!fs.existsSync(LEGACY_FILE)) return false;
  const hasData = sqlite.prepare('SELECT 1 FROM users LIMIT 1').get()
    || sqlite.prepare("SELECT 1 FROM kv WHERE key = 'settings'").get();
  if (hasData) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'));
    const next = freshDb();
    Object.assign(next, parsed);
    if (!Array.isArray(next.orphans)) next.orphans = [];
    if (!Array.isArray(next.passwordRequests)) next.passwordRequests = [];
    next.settings = { ...defaultSettings(), ...(parsed.settings || {}) };
    applyMigrations(next);
    Object.assign(db, next);
    saveNow();
    fs.renameSync(LEGACY_FILE, `${LEGACY_FILE}.migrated`);
    console.log('[store] 已将旧版 db.json 迁移到 SQLite：data/subhub.sqlite');
    return true;
  } catch (err) {
    console.error('[store] 旧版 db.json 迁移失败，已跳过：', err.message);
    return false;
  }
}

export function initStore() {
  if (sqlite) return db;
  sqlite = openSqlite();
  const migrated = migrateLegacyJson();
  if (!migrated) {
    let next;
    try {
      next = applyMigrations(loadAll());
    } catch (err) {
      console.error('[store] 读取 SQLite 失败，已重建空库：', err.message);
      next = freshDb();
    }
    Object.assign(db, next);
    refreshSnapshot();
    saveNow();
  }
  lastDataVersion = readDataVersion();
  return db;
}

/** 多实例同步：其他进程写入后（PRAGMA data_version 变化）重新加载内存视图 */
export function syncFromDb() {
  if (!sqlite) return false;
  let version = readDataVersion();
  if (lastDataVersion === null) lastDataVersion = version;
  if (version === lastDataVersion) return false;
  // 其他实例有新写入：先把本地还没落盘的日志写掉，再重载，避免被覆盖丢失
  if (pendingLogFlush) {
    flushLogs();
    version = readDataVersion();
    if (version === lastDataVersion) return false;
  }
  lastDataVersion = version;
  try {
    const next = applyMigrations(loadAll());
    Object.assign(db, next);
    refreshSnapshot();
    return true;
  } catch (err) {
    console.error('[store] 同步 SQLite 失败：', err.message);
    return false;
  }
}

/* ---------------- 日志批量落盘 ----------------
 * log() 只改内存并调度一次延迟提交（默认 1 秒），把短时间内的多条日志合并成一次事务；
 * 业务 save() 会顺带把它们写掉；进程退出 / closeStore / 跨进程同步前也会 flush。
 */
let logFlushTimer = null;
let pendingLogFlush = false;

/** 调度日志批量落盘（多次调用只挂一个定时器） */
export function scheduleLogFlush(delay = 1000) {
  if (!sqlite) return;
  pendingLogFlush = true;
  if (logFlushTimer) return;
  logFlushTimer = setTimeout(() => {
    logFlushTimer = null;
    if (pendingLogFlush) flushLogs();
  }, Math.max(0, delay));
  if (typeof logFlushTimer.unref === 'function') logFlushTimer.unref();
}

/** 立即提交待落盘日志（只写 logs 表） */
export function flushLogs() {
  if (!sqlite || !pendingLogFlush) return false;
  if (logFlushTimer) { clearTimeout(logFlushTimer); logFlushTimer = null; }
  pendingLogFlush = false;
  saveNow({ logsOnly: true });
  return true;
}

/**
 * 写穿：按行 diff 后只 upsert / delete 发生变化的记录（事务）。
 * logsOnly=true 时只提交日志表（日志批量落盘用，避免高频日志每条都 diff 全库）。
 */
export function saveNow(opts = {}) {
  if (!sqlite) return;
  const logsOnly = Boolean(opts.logsOnly);
  try {
    const cur = logsOnly ? { logs: mapOf(db.logs, (l) => l.id) } : {
      users: mapOf(db.users, (u) => u.id),
      sessions: mapOf(db.sessions, (s) => s.tokenHash || s.token || ''),
      subdomains: mapOf(db.subdomains, (s) => s.id),
      reports: mapOf(db.reports, (r) => r.id),
      logs: mapOf(db.logs, (l) => l.id),
      orphans: mapOf(db.orphans || [], (o) => o.id),
      passwordRequests: mapOf(db.passwordRequests || [], (r) => r.id),
      settings: JSON.stringify(db.settings),
      mockRecords: JSON.stringify(db.mockRecords || {}),
    };

    const upsertUser = sqlite.prepare('INSERT INTO users (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delUser = sqlite.prepare('DELETE FROM users WHERE id = ?');
    const upsertSession = sqlite.prepare('INSERT INTO sessions (token_hash, data) VALUES (?, ?) ON CONFLICT(token_hash) DO UPDATE SET data = excluded.data');
    const delSession = sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?');
    const upsertSub = sqlite.prepare('INSERT INTO subdomains (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delSub = sqlite.prepare('DELETE FROM subdomains WHERE id = ?');
    const upsertRep = sqlite.prepare('INSERT INTO reports (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delRep = sqlite.prepare('DELETE FROM reports WHERE id = ?');
    const upsertLog = sqlite.prepare('INSERT INTO logs (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delLog = sqlite.prepare('DELETE FROM logs WHERE id = ?');
    const upsertOrphan = sqlite.prepare('INSERT INTO orphans (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delOrphan = sqlite.prepare('DELETE FROM orphans WHERE id = ?');
    const upsertPwReq = sqlite.prepare('INSERT INTO password_requests (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data');
    const delPwReq = sqlite.prepare('DELETE FROM password_requests WHERE id = ?');
    const upsertKv = sqlite.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

    sqlite.exec('BEGIN IMMEDIATE');
    try {
      if (!logsOnly) {
        syncTable(cur.users, persisted.users, upsertUser, delUser);
        syncTable(cur.sessions, persisted.sessions, upsertSession, delSession);
        syncTable(cur.subdomains, persisted.subdomains, upsertSub, delSub);
        syncTable(cur.reports, persisted.reports, upsertRep, delRep, { reverse: true });
      }
      // logs 数组是最新在前：倒序插入新行，让最新日志拿到最大 rowid
      syncLogs(cur.logs, persisted.logs, upsertLog, delLog);
      if (!logsOnly) {
        syncTable(cur.orphans, persisted.orphans, upsertOrphan, delOrphan, { reverse: true });
        syncTable(cur.passwordRequests, persisted.passwordRequests, upsertPwReq, delPwReq, { reverse: true });

        if (cur.settings !== persisted.settings) upsertKv.run('settings', cur.settings);
        if (cur.mockRecords !== persisted.mockRecords) upsertKv.run('mockRecords', cur.mockRecords);
        upsertKv.run('meta', JSON.stringify(db.meta || {}));
      }
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }

    if (!logsOnly) {
      persisted.users = cur.users;
      persisted.sessions = cur.sessions;
      persisted.subdomains = cur.subdomains;
      persisted.reports = cur.reports;
      persisted.orphans = cur.orphans;
      persisted.passwordRequests = cur.passwordRequests;
      persisted.settings = cur.settings;
      persisted.mockRecords = cur.mockRecords;
    }
    persisted.logs = cur.logs;
    // 全量提交也顺带把待落盘日志写掉了，清掉调度标记
    pendingLogFlush = false;
    if (logFlushTimer) { clearTimeout(logFlushTimer); logFlushTimer = null; }
    lastDataVersion = readDataVersion();
  } catch (err) {
    console.error('[store] 写入失败：', err.message);
  }
}

function syncTable(cur, prev, upsert, del, { reverse = false } = {}) {
  for (const id of prev.keys()) {
    if (!cur.has(id)) del.run(id);
  }
  const entries = [...cur.entries()];
  // reverse：数组最新在前（reports），倒序插入让最新一条拿到最大 rowid
  if (reverse) entries.reverse();
  for (const [id, json] of entries) {
    if (prev.get(id) !== json) upsert.run(id, json);
  }
}

function syncLogs(cur, prev, upsert, del) {
  for (const id of prev.keys()) {
    if (!cur.has(id)) del.run(id);
  }
  const order = [...cur.entries()];
  for (let i = order.length - 1; i >= 0; i -= 1) {
    const [id, json] = order[i];
    if (!prev.has(id)) upsert.run(id, json);
  }
}

/** 立即提交（SQLite 行级写入足够快，同时保证多进程可见） */
export function save() {
  saveNow();
}

export function closeStore() {
  if (!sqlite) return;
  if (logFlushTimer) { clearTimeout(logFlushTimer); logFlushTimer = null; }
  saveNow();
  try { sqlite.close(); } catch { /* ignore */ }
  sqlite = null;
}

export const uid = (prefix = '') => prefix + crypto.randomBytes(9).toString('hex');

let lastPrune = 0;
function pruneOldLogs(now = Date.now()) {
  const days = config.logRetentionDays;
  if (!days || days <= 0) return;
  if (now - lastPrune < 60 * 60_000) return;
  lastPrune = now;
  // 日志按最新在前排序，找到最后一条仍在保留期内的位置后截断
  const cutoff = now - days * 86400_000;
  let keep = db.logs.length;
  for (let i = db.logs.length - 1; i >= 0; i -= 1) {
    const ts = new Date(db.logs[i].ts).getTime();
    if (Number.isFinite(ts) && ts < cutoff) { keep = i; break; }
  }
  if (keep < db.logs.length) db.logs.length = keep;
}

export function log(level, action, detail = '', actor = 'system') {
  db.logs.unshift({
    id: uid('log_'),
    ts: new Date().toISOString(),
    level,
    actor,
    action,
    detail: typeof detail === 'string' ? detail : JSON.stringify(detail),
  });
  pruneOldLogs();
  if (db.logs.length > config.logLimit) db.logs.length = config.logLimit;
  scheduleLogFlush();
}

/** 健康检查：DB 可读 + 文件大小（供 /healthz 使用） */
export function healthCheck() {
  if (!sqlite) return { ok: false, error: 'store not initialised' };
  try {
    sqlite.prepare('SELECT 1').get();
    let size = 0;
    try { size = fs.statSync(DB_FILE).size; } catch { /* ignore */ }
    return { ok: true, size, logs: db.logs.length, orphans: (db.orphans || []).length };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** 序列化给前端的用户对象（去掉密码哈希） */
export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    username: u.username || '',
    level: u.level || 'free',
    role: u.role,
    status: u.status,
    mustChangePassword: Boolean(u.mustChangePassword),
    twoFactorEnabled: Boolean(u.twoFactor?.enabled),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || null,
  };
}

export function publicSub(s, ownerEmail) {
  return {
    id: s.id,
    zone: s.zone,
    label: s.label,
    fqdn: `${s.label}.${s.zone}`,
    type: s.type,
    target: s.target,
    ttl: s.ttl,
    recordCount: Array.isArray(s.records) && s.records.length ? s.records.length : (s.type ? 1 : 0),
    status: s.status,
    message: s.message || '',
    flagged: s.flagged ? {
      at: s.flagged.at || null,
      sources: Number(s.flagged.sources) || 0,
      reasons: Array.isArray(s.flagged.reasons) ? s.flagged.reasons : [],
    } : null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    ownerEmail: ownerEmail || undefined,
    ownerId: s.userId,
  };
}

export function publicSettings() {
  const s = db.settings;
  return {
    siteName: s.siteName,
    tagline: s.tagline,
    allowRegister: s.allowRegister,
    autoApprove: s.autoApprove,
    maxPerUser: s.maxPerUser,
    zones: s.zones.map((z) => ({
      domain: z.domain,
      enabled: z.enabled !== false,
      defaultTarget: z.defaultTarget || '',
      note: z.note || '',
    })),
    reserved: s.reserved,
    requireApprovalNote: s.requireApprovalNote,
    reviewFirstSubdomain: s.reviewFirstSubdomain !== false,
    paused: Boolean(s.paused),
    pruneUnknown: Boolean(s.pruneUnknown),
    mockMode,
  };
}

export function addUser({ email, password, name, role = 'user' }) {
  const { hashPassword } = authHelpers;
  const user = {
    id: uid('usr_'),
    email: email.toLowerCase(),
    name: name || email.split('@')[0],
    passwordHash: hashPassword(password),
    role,
    status: 'active',
    createdAt: new Date().toISOString(),
    lastLoginAt: null,
  };
  db.users.push(user);
  save();
  return user;
}

// 延迟注入，避免与 auth.js 循环依赖
export const authHelpers = {};
