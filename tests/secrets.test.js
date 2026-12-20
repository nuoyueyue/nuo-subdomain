import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'subhub-sec-'));
process.env.DATA_DIR = dir;

const cryptoMod = await import('../server/crypto.js');
const secrets = await import('../server/secrets.js');

const KEY = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

test('AES-256-GCM：加密后可还原，且两次密文不同', () => {
  const a = cryptoMod.encrypt('hello subhub', KEY);
  const b = cryptoMod.encrypt('hello subhub', KEY);
  assert.equal(cryptoMod.decrypt(a, KEY), 'hello subhub');
  assert.notEqual(a.data, b.data);
  assert.notEqual(a.iv, b.iv);
});

test('AES-256-GCM：错误主密钥或篡改密文会失败', () => {
  const c = cryptoMod.encrypt('secret-value', KEY);
  assert.throws(() => cryptoMod.decrypt(c, OTHER));
  const tampered = { ...c, data: Buffer.from('hacked-data').toString('base64') };
  assert.throws(() => cryptoMod.decrypt(tampered, KEY));
});

test('主密钥强度判断：少于 32 位视为弱密钥', () => {
  assert.equal(cryptoMod.isWeakMasterKey(''), true);
  assert.equal(cryptoMod.isWeakMasterKey('short-key'), true);
  assert.equal(cryptoMod.isWeakMasterKey('x'.repeat(32)), false);
  assert.equal(cryptoMod.isWeakMasterKey(KEY), false);
});

test('凭证加密读写：多平台凭证加密落盘并可解密读回', () => {
  secrets.saveSecrets({ providers: { cloudflare: { key: 'cf-token-123456' }, aliyun: { key: 'LTAI123', secret: 'ali-secret' } } }, KEY);
  assert.ok(fs.existsSync(secrets.SECRETS_FILE));
  const rawText = fs.readFileSync(secrets.SECRETS_FILE, 'utf8');
  assert.equal(rawText.includes('cf-token-123456'), false);
  assert.equal(rawText.includes('ali-secret'), false);

  const out = secrets.loadSecrets({ masterKey: KEY });
  assert.equal(out.source, 'encrypted');
  assert.equal(out.providers.cloudflare.key, 'cf-token-123456');
  assert.equal(out.providers.aliyun.secret, 'ali-secret');
});

test('凭证加密读写：合并写入不丢失已保存的其它平台', () => {
  secrets.saveSecrets({ providers: { tencent: { key: 'AKIDxx', secret: 'tc-secret' } } }, KEY);
  const out = secrets.loadSecrets({ masterKey: KEY });
  assert.equal(out.providers.cloudflare.key, 'cf-token-123456');
  assert.equal(out.providers.tencent.secret, 'tc-secret');
});

test('旧版凭证格式兼容：顶层 apiKey/apiSecret 视为 Spaceship', () => {
  const legacyPlain = JSON.stringify({ apiKey: 'old-key', apiSecret: 'old-secret' });
  const payload = { version: 2, cipher: cryptoMod.encrypt(legacyPlain, KEY) };
  fs.writeFileSync(secrets.SECRETS_FILE, JSON.stringify(payload), 'utf8');
  const out = secrets.loadSecrets({ masterKey: KEY });
  assert.equal(out.providers.spaceship.key, 'old-key');
  assert.equal(out.providers.spaceship.secret, 'old-secret');
});

test('凭证解密失败：主密钥不匹配时返回明确错误而不是崩溃', () => {
  const out = secrets.loadSecrets({ masterKey: OTHER });
  assert.equal(out.source, 'none');
  assert.match(out.error, /解密失败/);
});

test('弱主密钥写入被拒绝', () => {
  assert.throws(() => secrets.saveSecrets({ providers: { cloudflare: { key: 'x' } } }, 'too-short'), /APP_MASTER_KEY/);
});
