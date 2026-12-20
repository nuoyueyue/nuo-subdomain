import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-val-'));
process.env.BASE_ZONE = 'example.com';

const {
  validateRequest, normalizeRecord, normalizeHost, buildRecordFrom, InputError,
} = await import('../server/domains.js');

test('validateRequest：合法 A 记录通过并归一化', () => {
  const v = validateRequest({ zone: 'example.com', label: 'My-App', type: 'a', target: ' 1.2.3.4 ', ttl: '120' });
  assert.equal(v.label, 'my-app');
  assert.equal(v.fqdn, 'my-app.example.com');
  assert.equal(v.type, 'A');
  assert.equal(v.target, '1.2.3.4');
  assert.equal(v.ttl, 120);
});

test('validateRequest：前缀长度 / 非法字符 / punycode 被拒绝', () => {
  assert.throws(() => validateRequest({ zone: 'example.com', label: 'a', type: 'A', target: '1.1.1.1' }), /2 - 40/);
  assert.throws(() => validateRequest({ zone: 'example.com', label: '-bad', type: 'A', target: '1.1.1.1' }), /只能包含/);
  assert.throws(() => validateRequest({ zone: 'example.com', label: 'xn--abc', type: 'A', target: '1.1.1.1' }), /punycode/);
});

test('validateRequest：系统保留前缀被拒绝', () => {
  assert.throws(() => validateRequest({ zone: 'example.com', label: 'www', type: 'A', target: '1.1.1.1' }), /保留前缀/);
});

test('validateRequest：A / AAAA 地址校验', () => {
  assert.throws(() => validateRequest({ zone: 'example.com', label: 'v4bad', type: 'A', target: '999.1.1.1' }), /IPv4/);
  assert.throws(() => validateRequest({ zone: 'example.com', label: 'v6bad', type: 'AAAA', target: '1.2.3.4' }), /IPv6/);
  const v6 = validateRequest({ zone: 'example.com', label: 'v6ok', type: 'AAAA', target: '2606:4700:4700::1111' });
  assert.equal(v6.target, '2606:4700:4700::1111');
});

test('validateRequest：CNAME 不能指向本根域名下，外部域名转为小写', () => {
  assert.throws(
    () => validateRequest({ zone: 'example.com', label: 'cn1', type: 'CNAME', target: 'app.example.com' }),
    /根域名下/,
  );
  const v = validateRequest({ zone: 'example.com', label: 'cn2', type: 'CNAME', target: 'MyApp.Vercel.App' });
  assert.equal(v.target, 'myapp.vercel.app');
});

test('validateRequest：TTL 夹到 60 - 86400 秒（申请与记录编辑上限一致）', () => {
  const low = validateRequest({ zone: 'example.com', label: 'ttl1', type: 'A', target: '1.1.1.1', ttl: 5 });
  const high = validateRequest({ zone: 'example.com', label: 'ttl2', type: 'A', target: '1.1.1.1', ttl: 999999 });
  assert.equal(low.ttl, 60);
  assert.equal(high.ttl, 86400);
});

test('normalizeHost：完整域名归一为 @，多级主机名与非法层级校验', () => {
  assert.equal(normalizeHost('app.example.com', 'app.example.com'), '@');
  assert.equal(normalizeHost('api.app.example.com', 'app.example.com'), 'api');
  assert.equal(normalizeHost('', 'app.example.com'), '@');
  assert.throws(() => normalizeHost('a.b.c.d.example.com', 'app.example.com'), /层级过深/);
});

test('normalizeRecord：同一主机名同类型重复记录被拒绝（409）', () => {
  const sub = {
    label: 'demo', zone: 'example.com',
    records: [{ id: 'r1', type: 'A', host: '@', value: '1.1.1.1', ttl: 600 }],
  };
  assert.throws(
    () => normalizeRecord(sub, { type: 'A', host: '@', value: '2.2.2.2' }),
    (err) => err instanceof InputError && err.status === 409,
  );
});

test('normalizeRecord：CNAME 不能与同主机其它记录共存', () => {
  const sub = {
    label: 'demo', zone: 'example.com',
    records: [{ id: 'r1', type: 'A', host: '@', value: '1.1.1.1', ttl: 600 }],
  };
  assert.throws(() => normalizeRecord(sub, { type: 'CNAME', host: '@', value: 'x.example.net' }), /CNAME 不能与其它记录共存/);
  const onlyCname = { label: 'demo', zone: 'example.com', records: [{ id: 'r1', type: 'CNAME', host: '@', value: 'x.example.net', ttl: 600 }] };
  assert.throws(() => normalizeRecord(onlyCname, { type: 'A', host: '@', value: '1.1.1.1' }), /已有 CNAME/);
});

test('normalizeRecord：泛解析 CNAME 与 MX 格式校验', () => {
  const sub = { label: 'demo', zone: 'example.com', records: [] };
  assert.throws(() => normalizeRecord(sub, { type: 'CNAME', host: '*', value: 'x.example.net' }), /泛解析/);
  const mx = normalizeRecord(sub, { type: 'MX', host: '@', value: 'mail.example.net' });
  assert.equal(mx.value, '10 mail.example.net');
  assert.throws(() => normalizeRecord(sub, { type: 'MX', host: '@', value: '70000 mail.example.net' }), /优先级/);
});

test('buildRecordFrom：生成各类型 DNS 记录结构', () => {
  const sub = { label: 'demo', zone: 'example.com' };
  assert.deepEqual(buildRecordFrom(sub, { type: 'A', host: '@', value: '1.2.3.4', ttl: 600 }), { type: 'A', name: 'demo', ttl: 600, address: '1.2.3.4' });
  assert.deepEqual(buildRecordFrom(sub, { type: 'CNAME', host: 'www', value: 'x.example.net', ttl: 600 }), { type: 'CNAME', name: 'www.demo', ttl: 600, cname: 'x.example.net' });
  assert.deepEqual(buildRecordFrom(sub, { type: 'MX', host: '@', value: '10 mail.example.net', ttl: 600 }), { type: 'MX', name: 'demo', ttl: 600, preference: 10, exchange: 'mail.example.net' });
  assert.deepEqual(buildRecordFrom(sub, { type: 'TXT', host: '_verify', value: 'abc', ttl: 600 }), { type: 'TXT', name: '_verify.demo', ttl: 600, value: 'abc' });
});
