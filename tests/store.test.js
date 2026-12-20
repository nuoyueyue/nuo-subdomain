import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-store-'));
process.env.DATA_DIR = dir;
process.env.BASE_ZONE = 'example.com';

const store = await import('../server/store.js');
await import('../server/auth.js'); // 注入 hashPassword
const { DatabaseSync } = await import('node:sqlite');

function sqlCount(table) {
  const d = new DatabaseSync(path.join(dir, 'subhub.sqlite'));
  try {
    return d.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  } finally {
    d.close();
  }
}

test('initStore：创建 SQLite 数据库并写入基础数据', () => {
  store.initStore();
  assert.ok(fs.existsSync(path.join(dir, 'subhub.sqlite')));
  assert.equal(fs.existsSync(path.join(dir, 'db.json')), false);
  store.addUser({ email: 'a@example.com', password: 'password123' });
  assert.equal(sqlCount('users'), 1);
});

test('SQLite 行级更新：修改子域只更新对应行，重启后仍保留', () => {
  store.db.subdomains.push({
    id: 'sub_test01', userId: 'usr_x', zone: 'example.com', label: 'demo',
    type: 'A', target: '1.1.1.1', ttl: 600, status: 'pending', records: [], createdAt: '2026-01-01T00:00:00.000Z',
  });
  store.save();
  store.db.subdomains[0].status = 'active';
  store.saveNow();
  assert.equal(store.db.subdomains[0].status, 'active');

  store.closeStore();
  store.initStore();
  const row = store.db.subdomains.find((s) => s.id === 'sub_test01');
  assert.ok(row);
  assert.equal(row.status, 'active');
});

test('设置持久化：写回后重新加载保持一致', () => {
  store.db.settings.siteName = 'SQLite 测试站';
  store.db.settings.maxPerUser = 7;
  store.save();
  const snap = JSON.stringify(store.db.settings);
  store.closeStore();
  store.initStore();
  assert.equal(JSON.stringify(store.db.settings), snap);
  assert.equal(store.db.settings.siteName, 'SQLite 测试站');
  assert.equal(store.publicSettings().maxPerUser, 7);
});

test('日志批量落盘：log 只调度不立即提交，flushLogs 合并写入并可重复调用', () => {
  store.flushLogs(); // 清空之前测试可能遗留的 pending
  store.log('info', 'batch.one', '1');
  store.log('info', 'batch.two', '2');
  assert.equal(store.flushLogs(), true);
  assert.equal(store.flushLogs(), false);
  store.closeStore();
  store.initStore();
  assert.equal(store.db.logs[0].action, 'batch.two');
  assert.equal(store.db.logs[1].action, 'batch.one');
});

test('日志：写入后按最新在前排序并落库', () => {
  const before = store.db.logs.length;
  store.log('info', 'test.one', 'first');
  store.log('warn', 'test.two', 'second');
  assert.equal(store.db.logs[0].action, 'test.two');
  assert.equal(store.db.logs[1].action, 'test.one');
  assert.ok(store.db.logs.length <= Math.max(before + 2, 2));
  store.closeStore();
  store.initStore();
  assert.equal(store.db.logs[0].action, 'test.two');
  assert.equal(store.db.logs[1].action, 'test.one');
});

test('会话：只存 tokenHash，重新加载后仍可查询', () => {
  store.db.sessions.push({ tokenHash: 'hash_abc', userId: 'usr_x', createdAt: Date.now(), expiresAt: Date.now() + 100000 });
  store.save();
  store.closeStore();
  store.initStore();
  assert.equal(store.db.sessions.some((s) => s.tokenHash === 'hash_abc'), true);
});

test('旧版 db.json 迁移：自动导入用户与设置并改名备份', () => {
  store.closeStore();
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-legacy-'));
  fs.writeFileSync(path.join(dir2, 'db.json'), JSON.stringify({
    users: [{ id: 'usr_legacy', email: 'old@example.com', name: 'Old', role: 'admin', status: 'active' }],
    settings: { siteName: '旧站', maxPerUser: 5 },
    subdomains: [],
    logs: [],
    reports: [],
    sessions: [],
  }), 'utf8');
  process.env.DATA_DIR = dir2;
  // 用子进程验证：配置模块在启动时读取 DATA_DIR
  const out = execFileSync(process.execPath, [
    '--input-type=module', '-e',
    "const s = await import('./server/store.js'); s.initStore(); console.log(JSON.stringify({ n: s.db.users.length, email: s.db.users[0].email, site: s.db.settings.siteName, max: s.db.settings.maxPerUser }));",
  ], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, DATA_DIR: dir2 }, encoding: 'utf8' });
  const info = JSON.parse(out.trim().split('\n').pop());
  assert.equal(info.n, 1);
  assert.equal(info.email, 'old@example.com');
  assert.equal(info.site, '旧站');
  assert.equal(info.max, 10); // 旧默认配额 5 自动上调到 10
  assert.equal(fs.existsSync(path.join(dir2, 'db.json.migrated')), true);
  assert.equal(fs.existsSync(path.join(dir2, 'subhub.sqlite')), true);
});
