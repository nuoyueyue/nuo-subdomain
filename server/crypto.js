import crypto from 'node:crypto';
import fs from 'node:fs';

/**
 * 对称加密：AES-256-GCM
 * 主密钥不直接当 AES key 用，先经 scrypt 派生，每个密文自带独立 salt / iv。
 * 附带 AAD，防止密文被搬到别处复用。
 */

export const ALG = 'aes-256-gcm';
const AAD = Buffer.from('subhub.secrets.v1');
const KDF = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function deriveKey(masterKey, salt) {
  return crypto.scryptSync(String(masterKey), salt, 32, KDF);
}

/** 生成新的主密钥（64 位 hex，256 bit 熵） */
export function newMasterKey() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * 解析主密钥：支持 `file:/run/secrets/subhub_key` 引用，便于用 KMS / systemd LoadCredential
 * 把主密钥与密文分开放置，而不是同写在 .env 里。
 */
export function resolveMasterKey(raw) {
  const value = String(raw || '').trim();
  if (!value.startsWith('file:')) return value;
  const file = value.slice(5).trim();
  if (!file) return '';
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (err) {
    console.error(`[crypto] 无法读取主密钥文件 ${file}: ${err.message}`);
    return '';
  }
}

/** 主密钥是否看起来合法：允许 32+ 位任意字符，但必须够长 */
export function isWeakMasterKey(mk) {
  if (!mk) return true;
  return String(mk).length < 32;
}

export function encrypt(plaintext, masterKey) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(masterKey, salt);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  cipher.setAAD(AAD);
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return {
    v: 1,
    alg: ALG,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
    createdAt: new Date().toISOString(),
  };
}

export function decrypt(payload, masterKey) {
  if (!payload || payload.v !== 1) throw new Error('密文格式不正确');
  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const tag = Buffer.from(payload.tag, 'base64');
  const key = deriveKey(masterKey, salt);
  const decipher = crypto.createDecipheriv(ALG, key, iv);
  decipher.setAAD(AAD);
  decipher.setAuthTag(tag);
  const out = Buffer.concat([decipher.update(Buffer.from(payload.data, 'base64')), decipher.final()]);
  return out.toString('utf8');
}

/** 32 字节随机令牌 → sha256，用于会话存储（库里不留明文） */
export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

export function mask(secret, keep = 4) {
  const s = String(secret || '');
  if (!s) return '（空）';
  if (s.length <= keep * 2) return '•'.repeat(s.length);
  return `${s.slice(0, keep)}${'•'.repeat(Math.min(18, s.length - keep * 2))}${s.slice(-keep)}`;
}
