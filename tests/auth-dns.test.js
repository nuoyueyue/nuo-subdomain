import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-auth-'));
process.env.DATA_DIR = dir;
process.env.BASE_ZONE = 'example.com';

const store = await import('../server/store.js');
store.initStore();
const auth = await import('../server/auth.js');
const meta = await import('../server/dns/meta.js');
const common = await import('../server/dns/common.js');

test('密码哈希：scrypt 加盐，可校验且同密码两次哈希不同', () => {
  const h1 = auth.hashPassword('password123');
  const h2 = auth.hashPassword('password123');
  assert.notEqual(h1, h2);
  assert.equal(auth.verifyPassword('password123', h1), true);
  assert.equal(auth.verifyPassword('wrongpass', h1), false);
  assert.equal(auth.verifyPassword('password123', 'garbage'), false);
});

test('登录限流：同一 key 10 分钟内超过 8 次被限制，重置后恢复', () => {
  for (let i = 0; i < 8; i += 1) assert.equal(auth.checkLoginRate('ip|u@example.com').ok, true);
  const blocked = auth.checkLoginRate('ip|u@example.com');
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfter > 0);
  auth.resetLoginRate('ip|u@example.com');
  assert.equal(auth.checkLoginRate('ip|u@example.com').ok, true);
});

test('DNS 平台元数据：各平台凭证完整性判断', () => {
  assert.equal(meta.credsComplete('cloudflare', { key: 'token' }), true);
  assert.equal(meta.credsComplete('cloudflare', { key: '' }), false);
  assert.equal(meta.credsComplete('aliyun', { key: 'id' }), false);
  assert.equal(meta.credsComplete('aliyun', { key: 'id', secret: 'sec' }), true);
  assert.equal(meta.credsComplete('spaceship', { key: 'k', secret: 's' }), true);
  assert.equal(meta.credsComplete('tencent', { key: '', secret: 's' }), false);
  assert.equal(meta.publicProviderMeta().some((p) => p.id === 'aliyun'), true);
});

test('DNS 公共工具：记录值提取与相对主机名归一化', () => {
  assert.equal(common.recordValue({ type: 'A', address: '1.2.3.4' }), '1.2.3.4');
  assert.equal(common.recordValue({ type: 'CNAME', cname: 'x.example.net' }), 'x.example.net');
  assert.equal(common.recordValue({ type: 'MX', preference: 10, exchange: 'mail.example.net' }), '10 mail.example.net');
  assert.equal(common.relativeName('www.example.com', 'example.com'), 'www');
  assert.equal(common.relativeName('example.com', 'example.com'), '@');
  assert.equal(common.relativeName('','example.com'), '@');
});

test('写操作串行队列：任务按顺序执行', async () => {
  const q = common.createQueue(1);
  const order = [];
  await Promise.all([
    q(async () => { order.push(1); }),
    q(async () => { order.push(2); }),
    q(async () => { order.push(3); }),
  ]);
  assert.deepEqual(order, [1, 2, 3]);
});
