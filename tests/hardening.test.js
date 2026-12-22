import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-hard-'));
process.env.DATA_DIR = dir;
process.env.BASE_ZONE = 'example.com';
process.env.MOCK_DNS = 'true';

const store = await import('../server/store.js');
store.initStore();
const domains = await import('../server/domains.js');
const mockDns = await import('../server/dns/mock.js');
const facade = await import('../server/dns/facade.js');
const { isPublicIp, getClientIp, defaultTargetProblem } = await import('../server/net-guard.js');
const { passwordProblem } = await import('../server/password-policy.js');
const { createWindowLimiter, createTtlCache } = await import('../server/limits.js');
const { config } = await import('../server/config.js');
const auth = await import('../server/auth.js');
const totp = await import('../server/totp.js');
const { verifyTurnstile } = await import('../server/turnstile.js');
const { describeSettingsChanges } = await import('../server/api.js');
const { sliceLogs } = await import('../server/routes/admin.js');

store.db.settings.zones = [{ domain: 'example.com', enabled: true, defaultTarget: '1.2.3.4', note: '' }];
store.db.settings.autoApprove = true;
store.db.settings.reviewFirstSubdomain = false;
store.db.settings.maxPerUser = 10;
store.db.settings.reserved = ['www', 'admin'];
store.save();

const user = { id: 'usr_h1', email: 'h1@example.com', name: 'H1', role: 'user', status: 'active' };
const admin = { id: 'usr_ha', email: 'admin@example.com', name: 'Admin', role: 'admin', status: 'active' };
store.db.users.push(user, admin);
store.save();

test('内网地址判定：公网 / 私网 / 回环 / 链路本地 / IPv6', () => {
  assert.equal(isPublicIp('1.2.3.4'), true);
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('2606:4700:4700::1111'), true);
  assert.equal(isPublicIp('10.0.0.5'), false);
  assert.equal(isPublicIp('127.0.0.1'), false);
  assert.equal(isPublicIp('169.254.169.254'), false);
  assert.equal(isPublicIp('192.168.1.1'), false);
  assert.equal(isPublicIp('172.16.0.1'), false);
  assert.equal(isPublicIp('100.64.0.1'), false);
  assert.equal(isPublicIp('224.0.0.1'), false);
  assert.equal(isPublicIp('::1'), false);
  assert.equal(isPublicIp('fc00::1'), false);
  assert.equal(isPublicIp('fe80::1'), false);
  assert.equal(isPublicIp('::ffff:127.0.0.1'), false);
});

test('客户端 IP：仅本机回环代理时采信 XFF 最右项，公网直连忽略伪造头', () => {
  const prev = config.trustProxy;
  config.trustProxy = 1;
  const viaProxy = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '6.6.6.6, 8.8.8.8' } };
  assert.equal(getClientIp(viaProxy), '8.8.8.8');
  const direct = { socket: { remoteAddress: '9.9.9.9' }, headers: { 'x-forwarded-for': '1.1.1.1' } };
  assert.equal(getClientIp(direct), '9.9.9.9');
  config.trustProxy = 0;
  assert.equal(getClientIp(viaProxy), '127.0.0.1');
  config.trustProxy = prev;
});

test('密码策略：拒绝弱密码 / 过短 / 与邮箱相同', () => {
  assert.match(passwordProblem('short', { email: 'a@example.com' }), /至少 8 位/);
  assert.match(passwordProblem('password', { email: 'a@example.com' }), /常见/);
  assert.match(passwordProblem('12345678', { email: 'a@example.com' }), /常见/);
  assert.match(passwordProblem('aaaaaaaa', { email: 'a@example.com' }), /重复/);
  assert.match(passwordProblem('a@example.com', { email: 'a@example.com' }), /邮箱/);
  assert.equal(passwordProblem('Str0ng-Pass-2026', { email: 'a@example.com' }), '');
});

test('限流器与 TTL 缓存：按窗口计数且带容量上限', () => {
  const lim = createWindowLimiter({ windowMs: 1000, max: 2, maxKeys: 3 });
  const t = 100000;
  assert.equal(lim.hit('k', t).ok, true);
  assert.equal(lim.hit('k', t).ok, true);
  assert.equal(lim.hit('k', t).ok, false);
  assert.equal(lim.hit('k', t + 1001).ok, true);
  for (let i = 0; i < 10; i += 1) lim.hit(`x${i}`, t);
  assert.ok(lim.size <= 3);

  const cache = createTtlCache({ ttlMs: 1000, maxKeys: 2 });
  cache.set('a', 1, t);
  assert.equal(cache.get('a', t + 500), 1);
  assert.equal(cache.get('a', t + 1001), null);
  cache.set('b', 2, t);
  cache.set('c', 3, t);
  assert.ok(cache.size <= 2);
});

test('校验：A/AAAA 禁止私网与回环，公网地址正常通过', () => {
  for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.10', '169.254.169.254', '172.16.0.9']) {
    assert.throws(
      () => domains.validateRequest({ zone: 'example.com', label: 'privtest', type: 'A', target: ip }),
      /内网|回环|保留/,
    );
  }
  assert.throws(
    () => domains.validateRequest({ zone: 'example.com', label: 'privv6', type: 'AAAA', target: '::1' }),
    /内网|回环|保留/,
  );
  assert.equal(domains.validateRequest({ zone: 'example.com', label: 'pubok', type: 'A', target: '1.2.3.4' }).target, '1.2.3.4');
});

test('校验：申请与记录编辑的 TTL 上下限一致（60 - 86400）', () => {
  assert.equal(domains.validateRequest({ zone: 'example.com', label: 'ttla', type: 'A', target: '1.2.3.4', ttl: 999999 }).ttl, 86400);
  const sub = { label: 'ttlb', zone: 'example.com', records: [] };
  assert.equal(domains.normalizeRecord(sub, { type: 'A', host: '@', value: '1.2.3.4', ttl: 999999 }).ttl, 86400);
  assert.equal(domains.normalizeRecord(sub, { type: 'A', host: '@', value: '1.2.3.4', ttl: 1 }).ttl, 60);
});

test('删除失败：非鉴权错误进入孤儿队列，重试成功后移除', async () => {
  const sub = await domains.createSubdomain(user, { zone: 'example.com', label: 'orphantest', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal(sub.status, 'active');
  const orig = facade.dns.deleteSubdomainRecords;
  facade.dns.deleteSubdomainRecords = async () => { throw new Error('provider timeout'); };
  try {
    await domains.deleteSubdomain(sub, user);
  } finally {
    facade.dns.deleteSubdomainRecords = orig;
  }
  assert.equal(store.db.subdomains.some((s) => s.id === sub.id), false);
  const orphan = store.db.orphans.find((o) => o.label === 'orphantest');
  assert.ok(orphan, '应进入待清理队列');
  assert.equal(orphan.attempts, 0);

  const retry = await domains.retryOrphan(orphan, admin);
  assert.equal(retry.ok, true);
  assert.equal(store.db.orphans.some((o) => o.id === orphan.id), false);
});

test('对账反向差集：发现线上非平台记录，开启 pruneUnknown 后清理', async () => {
  await domains.createSubdomain(user, { zone: 'example.com', label: 'tracked', type: 'A', target: '1.2.3.4', ttl: 600 });
  await mockDns.replaceSubdomainRecords('example.com', 'evil', [
    { type: 'A', name: 'evil', ttl: 600, address: '2.2.2.2' },
  ]);
  let report = await domains.reconcile(admin);
  assert.ok(report.unknownCount >= 1);
  assert.equal(report.unknown.some((r) => r.name === 'evil'), true);
  assert.equal(report.pruned, 0);

  store.db.settings.pruneUnknown = true;
  store.save();
  report = await domains.reconcile(admin);
  assert.ok(report.pruned >= 1);
  const live = await mockDns.getRecords('example.com');
  assert.equal(live.some((r) => r.name === 'evil'), false);
});

test('举报暂停：suspendSubdomain 将状态置为 suspended 并移除线上解析', async () => {
  const sub = await domains.createSubdomain(user, { zone: 'example.com', label: 'reported', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal((await mockDns.getRecords('example.com')).some((r) => r.name === 'reported'), true);
  await domains.suspendSubdomain(sub, '因多次举报已暂停解析，等待管理员复核', 'test');
  assert.equal(sub.status, 'suspended');
  assert.equal((await mockDns.getRecords('example.com')).some((r) => r.name === 'reported'), false);
});

test('首个子域人工审核开关：新普通用户首个子域进入 pending', async () => {
  store.db.settings.reviewFirstSubdomain = true;
  const fresh = { id: 'usr_new', email: 'new@example.com', name: 'New', role: 'user', status: 'active' };
  store.db.users.push(fresh);
  store.save();
  const sub = await domains.createSubdomain(fresh, { zone: 'example.com', label: 'firstone', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal(sub.status, 'pending');
  assert.match(sub.message, /审核/);
});

test('用户单独额度：user.quota 覆盖站点默认额度', async () => {
  store.db.settings.maxPerUser = 1;
  store.db.settings.reviewFirstSubdomain = false;
  const vip = { id: 'usr_vip', email: 'vip@example.com', name: 'VIP', role: 'user', status: 'active', quota: 2 };
  store.db.users.push(vip);
  store.save();
  await domains.createSubdomain(vip, { zone: 'example.com', label: 'vipone', type: 'A', target: '1.2.3.4', ttl: 600 });
  await domains.createSubdomain(vip, { zone: 'example.com', label: 'viptwo', type: 'A', target: '1.2.3.4', ttl: 600 });
  await assert.rejects(
    () => domains.createSubdomain(vip, { zone: 'example.com', label: 'vipthree', type: 'A', target: '1.2.3.4', ttl: 600 }),
    /最多可持有 2 个/,
  );
});

test('默认指向 IP 校验：与申请子域同一把尺子，拒绝私网 / 回环 / 保留地址', () => {
  assert.equal(defaultTargetProblem(''), '');
  assert.equal(defaultTargetProblem('1.2.3.4'), '');
  assert.equal(defaultTargetProblem(' 8.8.8.8 '), '');
  assert.match(defaultTargetProblem('127.0.0.1'), /内网、回环或保留地址/);
  assert.match(defaultTargetProblem('192.168.1.10'), /内网、回环或保留地址/);
  assert.match(defaultTargetProblem('10.0.0.5'), /内网、回环或保留地址/);
  assert.match(defaultTargetProblem('169.254.169.254'), /内网、回环或保留地址/);
  assert.match(defaultTargetProblem('not-an-ip'), /合法的 IPv4/);
  // 开启 allowPrivateIps 后放行私网（仅内网测试场景）
  assert.equal(defaultTargetProblem('127.0.0.1', { allowPrivateIps: true }), '');
  assert.match(defaultTargetProblem('127.0.0.1', { allowPrivateIps: false }), /拒绝/);
});

test('举报威胁口径：不同来源 IP 与不同类型分别计数，旧数据不夸大', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const at = (mins) => new Date(now - mins * 60_000).toISOString();
  const rows = [
    { id: 'r1', fqdn: 'a.example.com', reason: '钓鱼欺诈', source: 'ip1', status: 'open', createdAt: at(10) },
    { id: 'r2', fqdn: 'a.example.com', reason: '钓鱼欺诈', source: 'ip1', status: 'open', createdAt: at(10) }, // 同源同类型重复
    { id: 'r3', fqdn: 'a.example.com', reason: '垃圾广告', source: 'ip1', status: 'open', createdAt: at(20) },
    { id: 'r4', fqdn: 'a.example.com', reason: '钓鱼欺诈', source: 'ip2', status: 'open', createdAt: at(30) },
    { id: 'r5', fqdn: 'a.example.com', reason: '钓鱼欺诈', source: 'ip3', status: 'handled', createdAt: at(5) }, // 已处理不计
    { id: 'r6', fqdn: 'a.example.com', reason: '钓鱼欺诈', source: 'ip4', status: 'open', createdAt: at(60 * 25) }, // 超出 24h
    { id: 'r7', fqdn: 'b.example.com', reason: '其他', source: 'ip1', status: 'open', createdAt: at(1) },
  ];
  const t = domains.reportThreatSummary(rows, 'a.example.com', now);
  assert.equal(t.total, 4);
  assert.equal(t.sources, 2); // ip1 + ip2（r1/r2 同源只算一次）
  assert.equal(t.distinctReasons, 2); // 钓鱼欺诈 + 垃圾广告
  assert.equal(t.reasons.includes('垃圾广告'), true);

  // 旧数据没有 source：同类型只按 1 个来源计，避免升级前历史举报把新域名误标
  const legacy = [
    { id: 'l1', fqdn: 'old.example.com', reason: '其他', status: 'open', createdAt: at(1) },
    { id: 'l2', fqdn: 'old.example.com', reason: '其他', status: 'open', createdAt: at(2) },
    { id: 'l3', fqdn: 'old.example.com', reason: '恶意软件', status: 'open', createdAt: at(3) },
  ];
  const t2 = domains.reportThreatSummary(legacy, 'old.example.com', now);
  assert.equal(t2.total, 3);
  assert.equal(t2.sources, 2);
  assert.equal(t2.distinctReasons, 2);
});

test('待复核标记：flagSubdomain 不中断解析、不改状态；unflag 清除', async () => {
  const recsBefore = (await mockDns.getRecords('example.com')).filter((r) => r.name === 'flagme').length;
  const sub = {
    id: 'sub_flagme', userId: user.id, zone: 'example.com', label: 'flagme', type: 'A', target: '1.2.3.4', ttl: 600,
    records: [{ id: 'rec_flagme', type: 'A', host: '@', value: '1.2.3.4', ttl: 600, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }],
    status: 'active', message: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  store.db.subdomains.push(sub);
  store.save();
  await mockDns.replaceSubdomainRecords('example.com', 'flagme', [{ type: 'A', name: 'flagme', ttl: 600, address: '1.2.3.4' }]);

  const fresh = domains.flagSubdomain(sub, { sources: 3, reasons: ['钓鱼欺诈', '垃圾广告'] }, 'system:report');
  assert.equal(fresh, true);
  assert.equal(sub.status, 'active');
  assert.equal(sub.flagged.sources, 3);
  assert.deepEqual(sub.flagged.reasons, ['钓鱼欺诈', '垃圾广告']);
  // 重复标记不刷新首次时间，解析记录仍在线
  const firstAt = sub.flagged.at;
  const again = domains.flagSubdomain(sub, { sources: 4, reasons: ['钓鱼欺诈'] }, 'system:report');
  assert.equal(again, false);
  assert.equal(sub.flagged.at, firstAt);
  assert.equal(sub.flagged.sources, 4);
  assert.equal((await mockDns.getRecords('example.com')).some((r) => r.name === 'flagme'), true);
  assert.equal(sub.status, 'active');
  // publicSub 输出 flagged 供前端渲染黄条
  const pub = store.publicSub(sub);
  assert.equal(pub.flagged.sources, 4);

  assert.equal(domains.unflagSubdomain(sub, admin), true);
  assert.equal(sub.flagged, null);
  assert.equal(domains.unflagSubdomain(sub, admin), false);
  assert.equal(store.publicSub(sub).flagged, null);
});

test('暂停解析会清掉待复核标记；已驳回域名不会被标记', async () => {
  const sub = {
    id: 'sub_flag2', userId: user.id, zone: 'example.com', label: 'flagtwo', type: 'A', target: '1.2.3.4', ttl: 600,
    records: [{ id: 'rec_flag2', type: 'A', host: '@', value: '1.2.3.4', ttl: 600 }],
    status: 'active', message: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  };
  store.db.subdomains.push(sub);
  store.save();
  await mockDns.replaceSubdomainRecords('example.com', 'flagtwo', [{ type: 'A', name: 'flagtwo', ttl: 600, address: '1.2.3.4' }]);
  domains.flagSubdomain(sub, { sources: 3, reasons: ['钓鱼欺诈'] });
  assert.ok(sub.flagged);
  await domains.suspendSubdomain(sub, '管理员已暂停解析', 'admin');
  assert.equal(sub.status, 'suspended');
  assert.equal(sub.flagged, null);
  assert.equal((await mockDns.getRecords('example.com')).some((r) => r.name === 'flagtwo'), false);

  const rejected = { id: 'sub_rej', status: 'rejected' };
  assert.equal(domains.flagSubdomain(rejected, { sources: 9, reasons: ['其他'] }), false);
  assert.equal(rejected.flagged, undefined);
});

test('配置默认值：默认仅监听本机回环，日志留存 20000 条 / 180 天', () => {
  if (!process.env.HOST) assert.equal(config.host, '127.0.0.1');
  assert.equal(config.logLimit, 20000);
  assert.equal(config.logRetentionDays, 180);
  if (!process.env.ADMIN_WRITE_PER_MINUTE) assert.equal(config.adminWritePerMinute, 36);
  if (!process.env.ADMIN_WRITE_PER_DAY) assert.equal(config.adminWritePerDay, 900);
});

test('管理员写操作不再豁免限流：普通用户 12/分、管理员 36/分，超出返回 429', async () => {
  const { gateUserWrite } = await import('../server/api.js');
  // 管理员：前 36 次放行，第 37 次 429
  const adminReq = { user: { id: 'usr_admin_gate', role: 'admin' } };
  for (let i = 0; i < 36; i += 1) assert.doesNotThrow(() => gateUserWrite(adminReq));
  assert.throws(() => gateUserWrite(adminReq), (e) => e.status === 429 && /操作过于频繁/.test(e.message));
  // 普通用户：额度仍是 12/分
  const userReq = { user: { id: 'usr_user_gate', role: 'user' } };
  for (let i = 0; i < 12; i += 1) assert.doesNotThrow(() => gateUserWrite(userReq));
  assert.throws(() => gateUserWrite(userReq), (e) => e.status === 429);
  // 两者互不占用对方额度：管理员的额外请求不影响普通用户新账号
  for (let i = 0; i < 12; i += 1) assert.doesNotThrow(() => gateUserWrite({ user: { id: 'usr_user_gate2', role: 'user' } }));
  assert.throws(() => gateUserWrite({ user: { id: 'usr_user_gate2', role: 'user' } }), (e) => e.status === 429);
});

test('临时密码强制改密：mustChangePassword 拦截业务接口，宽松鉴权只放行改密/登出', () => {
  const u = { id: 'usr_temp', email: 'temp@example.com', role: 'user', status: 'active', mustChangePassword: true };
  assert.throws(() => auth.requireAuth({ user: u }), (e) => e.status === 403 && e.code === 'MUST_CHANGE_PASSWORD');
  assert.throws(() => auth.requireAdmin({ user: { ...u, role: 'admin' } }), (e) => e.status === 403 && e.code === 'MUST_CHANGE_PASSWORD');
  assert.doesNotThrow(() => auth.requireAuthAllowPasswordChange({ user: u }));
  u.mustChangePassword = false;
  assert.doesNotThrow(() => auth.requireAuth({ user: u }));
  // 未登录仍然 401
  assert.throws(() => auth.requireAuthAllowPasswordChange({}), (e) => e.status === 401);
  // publicUser 暴露标记供前端强制跳转改密页
  const pub = store.publicUser(u);
  assert.equal(pub.mustChangePassword, false);
  assert.equal(store.publicUser({ ...u, mustChangePassword: true }).mustChangePassword, true);
});

test('额度口径：暂停（suspended）的域名不占配额，可继续申请新子域', async () => {
  const prevReview = store.db.settings.reviewFirstSubdomain;
  const prevMax = store.db.settings.maxPerUser;
  store.db.settings.reviewFirstSubdomain = false;
  store.db.settings.maxPerUser = 1;
  store.save();
  const u = { id: 'usr_quota_s', email: 'quota-s@example.com', name: 'QS', role: 'user', status: 'active' };
  store.db.users.push(u);
  store.save();
  const first = await domains.createSubdomain(u, { zone: 'example.com', label: 'quotas', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal(first.status, 'active');
  await domains.suspendSubdomain(first, '管理员暂停测试', 'admin');
  assert.equal(first.status, 'suspended');
  const second = await domains.createSubdomain(u, { zone: 'example.com', label: 'quotas2', type: 'A', target: '1.2.3.4', ttl: 600 });
  assert.equal(second.status, 'active');
  // 暂停的不计入额度、但也不允许被当成新申请占用同前缀
  await assert.rejects(
    () => domains.createSubdomain(u, { zone: 'example.com', label: 'quotas3', type: 'A', target: '1.2.3.4', ttl: 600 }),
    /最多可持有 1 个子域/,
  );
  store.db.settings.reviewFirstSubdomain = prevReview;
  store.db.settings.maxPerUser = prevMax;
  store.save();
});

test('TOTP：RFC 6238 测试向量、窗口容错、otpauth URI 与恢复码', () => {
  // RFC 6238 附录 B：ASCII secret "12345678901234567890" 的 Base32
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp.base32Encode(Buffer.from('12345678901234567890')), secret);
  assert.equal(totp.base32Decode(secret).toString(), '12345678901234567890');
  // T=59s → counter=1 → 6 位 287082
  assert.equal(totp.generateTotp(secret, { time: 59_000 }), '287082');
  assert.equal(totp.verifyTotp(secret, '287082', { time: 59_000 }), true);
  // ±1 个时间步（30s）容错
  assert.equal(totp.verifyTotp(secret, '287082', { time: 89_000 }), true);
  assert.equal(totp.verifyTotp(secret, '287082', { time: 95_000, window: 1 }), false);
  // 非法输入
  assert.equal(totp.verifyTotp(secret, 'abcdef', { time: 59_000 }), false);
  assert.equal(totp.verifyTotp(secret, '', { time: 59_000 }), false);
  assert.equal(totp.verifyTotp('', '287082'), false);
  // 随机密钥格式
  const fresh = totp.generateTotpSecret();
  assert.match(fresh, /^[A-Z2-7]{32}$/);
  const uri = totp.otpauthUri('admin@example.com', fresh, 'SubHub');
  assert.match(uri, /^otpauth:\/\/totp\/SubHub%3Aadmin%40example\.com\?/);
  assert.match(uri, new RegExp(`secret=${fresh}`));
  assert.match(uri, /issuer=SubHub/);
  // 恢复码：8 个互不相同，格式 XXXX-XXXX，归一化去掉连字符
  const codes = totp.generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.equal(new Set(codes).size, 8);
  for (const c of codes) assert.match(c, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(totp.normalizeRecoveryCode(codes[0].toLowerCase()), codes[0].replace('-', ''));
});

test('Turnstile：未配置时跳过，配置后空令牌直接拒绝', async () => {
  assert.deepEqual(await verifyTurnstile('', '1.2.3.4'), { ok: true, skipped: true });
  config.turnstileSiteKey = 'site-key';
  config.turnstileSecretKey = 'secret-key';
  try {
    const r = await verifyTurnstile('', '1.2.3.4');
    assert.equal(r.ok, false);
    assert.match(r.error, /人机验证/);
  } finally {
    config.turnstileSiteKey = '';
    config.turnstileSecretKey = '';
  }
});

test('设置变更日志：输出 旧值 → 新值，密钥类字段不入日志', () => {
  const oldS = { siteName: '旧站', paused: false, maxPerUser: 10, zones: [{ domain: 'a.com' }], reserved: ['www'] };
  const newS = { siteName: '新站', paused: true, maxPerUser: 10, zones: [{ domain: 'a.com' }, { domain: 'b.com' }], reserved: ['www', 'api'] };
  const d = describeSettingsChanges(oldS, newS);
  assert.match(d, /站点名称: 旧站 → 新站/);
  assert.match(d, /维护暂停: 关 → 开/);
  assert.match(d, /根域名: a\.com → a\.com,b\.com/);
  assert.match(d, /保留词数量: 1 → 2/);
  assert.doesNotMatch(d, /默认额度/); // 未变化不出现
  assert.equal(describeSettingsChanges(oldS, oldS), '无字段变更');
});

test('健康检查：SQLite 可读并返回文件大小；改密申请可持久化', async () => {
  const h = store.healthCheck();
  assert.equal(h.ok, true);
  assert.equal(typeof h.size, 'number');
  assert.ok(h.size > 0);
  store.db.passwordRequests.push({
    id: 'pwr_test_1', userId: user.id, email: user.email, note: '忘了', status: 'open',
    createdAt: new Date().toISOString(), handledAt: null, handledBy: null,
  });
  store.save();
  store.closeStore();
  store.initStore();
  const found = store.db.passwordRequests.find((r) => r.id === 'pwr_test_1');
  assert.ok(found);
  assert.equal(found.status, 'open');
  assert.equal('twoFactorEnabled' in store.publicUser({ ...user, twoFactor: { enabled: true } }), true);
  assert.equal(store.publicUser({ ...user, twoFactor: { enabled: true } }).twoFactorEnabled, true);
});

test('管理端日志分页：可翻到第 501 条，支持游标与时间范围', () => {
  const base = Date.UTC(2026, 0, 1);
  const logs = Array.from({ length: 620 }, (_, i) => ({
    id: `log_${i}`,
    ts: new Date(base - i * 1000).toISOString(),
  }));
  const p3 = sliceLogs(logs, { page: '3', pageSize: '200' });
  assert.equal(p3.total, 620);
  assert.equal(p3.page, 3);
  assert.equal(p3.items.length, 200);
  assert.equal(p3.items[0].id, 'log_400');
  assert.equal(p3.items[100].id, 'log_500'); // 第 501 条（列表按时间倒序，index 500）
  assert.equal(p3.hasMore, true);
  // 游标：取比最后一条更早的记录
  const next = sliceLogs(logs, { before: p3.nextBefore, pageSize: '200' });
  assert.equal(next.items[0].id, 'log_600');
  assert.equal(next.hasMore, false);
  // 时间范围过滤 + 每页上限 500
  const ranged = sliceLogs(logs, { from: logs[100].ts, to: logs[10].ts, pageSize: '9999' });
  assert.equal(ranged.total, 91);
  assert.equal(ranged.pageSize, 500);
  assert.equal(ranged.items[0].id, 'log_10');
});
