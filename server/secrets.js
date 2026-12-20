import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encrypt, decrypt, isWeakMasterKey } from './crypto.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
export const SECRETS_FILE = path.join(DATA_DIR, 'secrets.enc');

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

/** 原子写：先写临时文件再 rename，避免中断留下半个密文 */
function writeAtomic(file, content) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, content, { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function readRaw() {
  if (!fs.existsSync(SECRETS_FILE)) return null;
  try {
    return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8'));
  } catch {
    return { corrupted: true };
  }
}

export function fileExists() {
  return fs.existsSync(SECRETS_FILE);
}

/** 把明文对象整理成 { provider: { key, secret } }，兼容旧的顶层 apiKey/apiSecret（视为 Spaceship） */
function normalizeProviders(obj) {
  const out = {};
  const map = obj && typeof obj === 'object' && obj.providers && typeof obj.providers === 'object' ? obj.providers : {};
  for (const [pid, cred] of Object.entries(map)) {
    if (!cred || typeof cred !== 'object') continue;
    out[pid] = { key: String(cred.key || ''), secret: String(cred.secret || '') };
  }
  if (!out.spaceship && obj && (obj.apiKey || obj.apiSecret)) {
    out.spaceship = { key: String(obj.apiKey || ''), secret: String(obj.apiSecret || '') };
  }
  return out;
}

/** 读取并解密已有凭证；失败时返回空对象，供增量写入合并 */
function readPlain(masterKey) {
  const raw = readRaw();
  if (!raw || raw.corrupted || !raw.cipher) return {};
  if (isWeakMasterKey(masterKey)) return {};
  try {
    const obj = JSON.parse(decrypt(raw.cipher, masterKey));
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    return {};
  }
}

/**
 * 写入加密凭证。masterKey 必须由调用方从环境变量取，不落盘。
 * 可写字段：providers（按平台合并写入）、apiKey/apiSecret（兼容旧调用，等同 Spaceship）。
 */
export function saveSecrets({ apiKey, apiSecret, providers } = {}, masterKey) {
  if (isWeakMasterKey(masterKey)) {
    throw new Error('APP_MASTER_KEY 缺失或过短（至少 32 字符），拒绝写入');
  }
  const prev = readPlain(masterKey);
  const mergedProviders = normalizeProviders(prev);

  if (providers && typeof providers === 'object') {
    for (const [pid, cred] of Object.entries(providers)) {
      if (!cred || typeof cred !== 'object') continue;
      const old = mergedProviders[pid] || {};
      mergedProviders[pid] = {
        key: cred.key !== undefined ? String(cred.key) : String(old.key || ''),
        secret: cred.secret !== undefined ? String(cred.secret) : String(old.secret || ''),
      };
    }
  }

  // 兼容旧调用：apiKey / apiSecret 就是 Spaceship 的凭证
  if (apiKey !== undefined || apiSecret !== undefined) {
    const old = mergedProviders.spaceship || {};
    mergedProviders.spaceship = {
      key: apiKey !== undefined ? String(apiKey) : String(old.key || ''),
      secret: apiSecret !== undefined ? String(apiSecret) : String(old.secret || ''),
    };
  }

  const sp = mergedProviders.spaceship || { key: '', secret: '' };
  const merged = {
    apiKey: String(sp.key || ''),
    apiSecret: String(sp.secret || ''),
    providers: mergedProviders,
  };
  const payload = {
    version: 2,
    cipher: encrypt(JSON.stringify(merged), masterKey),
  };
  writeAtomic(SECRETS_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  return payload;
}

/**
 * 加载凭证，优先级：加密文件 > 环境变量明文（兼容旧部署）
 * 返回 { apiKey, apiSecret, providers, source, error }
 *   source: 'encrypted' | 'env' | 'none'
 *   providers: { spaceship: { key, secret }, cloudflare: {...}, aliyun: {...}, tencent: {...} }
 */
export function loadSecrets({ masterKey, envKey, envSecret } = {}) {
  const raw = readRaw();
  const empty = { apiKey: '', apiSecret: '', providers: {} };

  if (raw) {
    if (raw.corrupted) {
      return { ...empty, source: 'none', error: 'secrets.enc 已损坏，请重新执行 node server/secrets-cli.js set' };
    }
    if (isWeakMasterKey(masterKey)) {
      return {
        ...empty,
        source: 'none',
        error: '存在加密凭证 secrets.enc，但 .env 里没有可用的 APP_MASTER_KEY，无法解密',
      };
    }
    try {
      const plain = decrypt(raw.cipher, masterKey);
      const obj = JSON.parse(plain);
      const providers = normalizeProviders(obj);
      const apiKey = String(obj.apiKey || (providers.spaceship && providers.spaceship.key) || '');
      const apiSecret = String(obj.apiSecret || (providers.spaceship && providers.spaceship.secret) || '');
      if (!apiKey && !apiSecret && !Object.values(providers).some((p) => p.key || p.secret)) {
        return { ...empty, source: 'none', error: '加密凭证内容不完整' };
      }
      return {
        apiKey,
        apiSecret,
        providers,
        source: 'encrypted',
        updatedAt: raw.cipher.createdAt || null,
      };
    } catch {
      return {
        ...empty,
        source: 'none',
        error: '解密失败：APP_MASTER_KEY 与 secrets.enc 不匹配（是否换过主密钥？）',
      };
    }
  }

  if (envKey || envSecret) {
    const providers = { spaceship: { key: envKey || '', secret: envSecret || '' } };
    return {
      apiKey: envKey || '',
      apiSecret: envSecret || '',
      providers,
      source: 'env',
    };
  }

  return { ...empty, source: 'none' };
}
