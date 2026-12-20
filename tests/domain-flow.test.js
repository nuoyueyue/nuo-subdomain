import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-flow-'));
process.env.DATA_DIR = dir;
process.env.BASE_ZONE = 'example.com';
process.env.MOCK_DNS = 'true';

const store = await import('../server/store.js');
store.initStore();
const domains = await import('../server/domains.js');
const mockDns = await import('../server/dns/mock.js');

store.db.settings.zones = [{ domain: 'example.com', enabled: true, defaultTarget: '1.2.3.4', note: '' }];
store.db.settings.autoApprove = true;
store.db.settings.reviewFirstSubdomain = false;
store.db.settings.maxPerUser = 2;
store.db.settings.reserved = ['www', 'admin'];
store.save();

const user = { id: 'usr_flow', email: 'flow@example.com', name: 'Flow', role: 'user', status: 'active' };
const admin = { id: 'usr_admin', email: 'admin@example.com', name: 'Admin', role: 'admin', status: 'active' };
store.db.users.push(user, admin);
store.save();

test('创建子域：自动通过后写入模拟 DNS 并变为 active', async () => {
  const sub = await domains.createSubdomain(user, { zone: 'example.com', label: 'alpha', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal(sub.status, 'active');
  const recs = await mockDns.getRecords('example.com');
  assert.equal(recs.some((r) => r.name === 'alpha' && r.address === '1.2.3.4'), true);
});

test('去重：同一 FQDN 不能重复申请（409）', async () => {
  await assert.rejects(
    () => domains.createSubdomain(user, { zone: 'example.com', label: 'ALPHA', type: 'A', target: '5.6.7.8', ttl: 600 }),
    (err) => err.status === 409 && /已被占用/.test(err.message),
  );
});

test('配额：超过每用户上限被拒绝（429）', async () => {
  await domains.createSubdomain(user, { zone: 'example.com', label: 'beta', type: 'A', target: '1.2.3.5', ttl: 600 });
  await assert.rejects(
    () => domains.createSubdomain(user, { zone: 'example.com', label: 'gamma', type: 'A', target: '1.2.3.6', ttl: 600 }),
    (err) => err.status === 429 && /最多可持有 2 个/.test(err.message),
  );
});

test('驳回后释放配额，可以重新申请新前缀', async () => {
  const beta = store.db.subdomains.find((s) => s.label === 'beta');
  await domains.rejectSubdomain(beta, admin, '测试驳回');
  assert.equal(beta.status, 'rejected');
  const gamma = await domains.createSubdomain(user, { zone: 'example.com', label: 'gamma', type: 'A', target: '1.2.3.6', ttl: 600 });
  assert.equal(gamma.status, 'active');
});

test('记录增删改：添加 TXT、修改 TTL、删除后同步模拟 DNS', async () => {
  const sub = store.db.subdomains.find((s) => s.label === 'alpha');
  const rec = await domains.addRecord(sub, user, { type: 'TXT', host: '_verify', value: 'token-123', ttl: 600 });
  assert.equal(rec.host, '_verify');
  assert.equal(sub.records.length, 2);
  let live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.type === 'TXT' && r.name === '_verify.alpha' && r.value === 'token-123'), true);

  await domains.patchRecord(sub, rec.id, user, { value: 'token-456' });
  live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.type === 'TXT' && r.value === 'token-456'), true);

  await domains.removeRecordById(sub, rec.id, user);
  assert.equal(sub.records.length, 1);
  live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.type === 'TXT'), false);
});

test('对账：线上记录缺失时自动补回并纠正状态', async () => {
  const alpha = store.db.subdomains.find((s) => s.label === 'alpha');
  // 模拟线上记录被误删
  await mockDns.deleteSubdomainRecords('example.com', 'alpha');
  alpha.status = 'active';
  store.save();
  const report = await domains.reconcile(admin);
  assert.ok(report.checked >= 2);
  assert.ok(report.fixed >= 1);
  const live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.name === 'alpha' && r.address === '1.2.3.4'), true);
});

test('对账：线上记录齐全但状态为 error 时自动纠正为 active', async () => {
  const gamma = store.db.subdomains.find((s) => s.label === 'gamma');
  gamma.status = 'error';
  gamma.message = '旧错误';
  store.save();
  const report = await domains.reconcile(admin);
  assert.ok(report.fixed >= 1);
  assert.equal(gamma.status, 'active');
  assert.equal(gamma.message, '');
});

test('审核通过：手动审核模式下 pending → active', async () => {
  store.db.settings.autoApprove = false;
  const sub = await domains.createSubdomain(admin, { zone: 'example.com', label: 'manual', type: 'A', target: '9.9.9.9', ttl: 600 });
  assert.equal(sub.status, 'pending');
  await domains.approveSubdomain(sub, admin);
  assert.equal(sub.status, 'active');
  const live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.name === 'manual' && r.address === '9.9.9.9'), true);
});
