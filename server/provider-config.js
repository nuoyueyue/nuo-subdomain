/** 切换 DNS 平台 / 保存平台凭证（写 secrets.enc 与 .env，并热更新内存配置） */
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT, refreshModeState } from './config.js';
import { PROVIDER_IDS, providerMeta, credsComplete } from './dns/meta.js';
import { saveSecrets } from './secrets.js';
import { newMasterKey, isWeakMasterKey, resolveMasterKey } from './crypto.js';
import { dns } from './dns/facade.js';

export const ENV_FILE = path.join(ROOT, '.env');

export function readEnvFile() {
  if (!fs.existsSync(ENV_FILE)) return {};
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

/** 原地改写 .env 的一个键，保留其它行与注释 */
export function setEnvKey(key, value) {
  let text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(text)) {
    text = text.replace(re, `${key}=${value}`);
  } else {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `${key}=${value}\n`;
  }
  fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  try { fs.chmodSync(ENV_FILE, 0o600); } catch { /* 非 POSIX 文件系统忽略 */ }
}

/** 确保存在可用的 APP_MASTER_KEY（没有就生成并写回 .env） */
export function ensureMasterKey() {
  const raw = process.env.APP_MASTER_KEY || readEnvFile().APP_MASTER_KEY || '';
  if (String(raw).trim().startsWith('file:')) {
    const refKey = resolveMasterKey(raw);
    if (isWeakMasterKey(refKey)) throw new Error(`主密钥文件不可读或长度不足：${raw}`);
    process.env.APP_MASTER_KEY = raw;
    return { masterKey: refKey, created: false };
  }
  let mk = raw;
  if (isWeakMasterKey(mk)) {
    mk = newMasterKey();
    setEnvKey('APP_MASTER_KEY', mk);
    process.env.APP_MASTER_KEY = mk;
    return { masterKey: mk, created: true };
  }
  process.env.APP_MASTER_KEY = mk;
  return { masterKey: mk, created: false };
}

/** 只切换平台（凭证必须已经存在） */
export function switchProvider(provider) {
  const pid = String(provider || '').trim().toLowerCase();
  if (!PROVIDER_IDS.includes(pid)) throw new Error('不支持的 DNS 平台');
  const meta = providerMeta(pid);
  const existing = config.dns.credentials[pid] || {};
  if (!credsComplete(pid, existing)) {
    throw new Error(`${meta.name} 还没有配置凭证，请填写后再切换`);
  }
  config.dns.provider = pid;
  process.env.DNS_PROVIDER = pid;
  setEnvKey('DNS_PROVIDER', pid);
  refreshModeState();
  return dns.status();
}

/**
 * 保存某平台的凭证，并把它设为当前平台。
 * 若 key/secret 都为空则等同于「只切换平台」。
 */
export function saveProviderConfig({ provider, key, secret } = {}) {
  const pid = String(provider || '').trim().toLowerCase();
  if (!PROVIDER_IDS.includes(pid)) throw new Error('不支持的 DNS 平台');
  const meta = providerMeta(pid);
  const k = String(key ?? '').trim();
  const s = String(secret ?? '').trim();
  const touched = Boolean(k || s);

  if (!touched) {
    const existing = config.dns.credentials[pid] || {};
    if (!credsComplete(pid, existing)) {
      throw new Error(`${meta.name} 还没有配置凭证：请填写 ${meta.fields.map((f) => f.label).join(' 与 ')}`);
    }
  } else {
    // Cloudflare 只需要 API Token；其余平台两个字段都要
    const normalized = { key: k, secret: pid === 'cloudflare' ? '' : s };
    if (!credsComplete(pid, normalized)) {
      throw new Error(`请完整填写 ${meta.name} 的 ${meta.fields.map((f) => f.label).join(' 与 ')}`);
    }
    const { masterKey } = ensureMasterKey();
    saveSecrets({ providers: { [pid]: normalized } }, masterKey);
    config.dns.credentials[pid] = normalized;
    config.dns.source = 'encrypted';
    config.dns.updatedAt = new Date().toISOString();
    config.dns.error = '';
  }

  config.dns.provider = pid;
  process.env.DNS_PROVIDER = pid;
  setEnvKey('DNS_PROVIDER', pid);
  refreshModeState();
  return dns.status();
}
