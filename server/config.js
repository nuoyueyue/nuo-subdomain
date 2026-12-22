import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadSecrets } from './secrets.js';
import { resolveMasterKey } from './crypto.js';
import { PROVIDER_IDS, credsComplete } from './dns/meta.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 极简 .env 解析，避免额外依赖 */
function loadEnvFile() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvFile();

const bool = (v, d = false) => {
  if (v === undefined || v === '') return d;
  return /^(1|true|yes|on)$/i.test(String(v).trim());
};
const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

const secretState = loadSecrets({
  masterKey: resolveMasterKey(process.env.APP_MASTER_KEY || ''),
  envKey: process.env.SPACESHIP_API_KEY || '',
  envSecret: process.env.SPACESHIP_API_SECRET || '',
});

const stored = secretState.providers || {};
const str = (v) => String(v || '').trim();

/* ---------------- DNS 服务商 ---------------- */

const requestedProvider = str(process.env.DNS_PROVIDER).toLowerCase();
const dnsProvider = PROVIDER_IDS.includes(requestedProvider) ? requestedProvider : 'spaceship';

/** 每个平台的凭证：加密文件优先，其次环境变量明文（兼容旧部署 / 手工配置） */
const providerCredentials = {
  spaceship: {
    key: str(stored.spaceship && stored.spaceship.key) || str(process.env.SPACESHIP_API_KEY),
    secret: str(stored.spaceship && stored.spaceship.secret) || str(process.env.SPACESHIP_API_SECRET),
  },
  cloudflare: {
    key: str(stored.cloudflare && stored.cloudflare.key) || str(process.env.CLOUDFLARE_API_TOKEN),
    secret: str(stored.cloudflare && stored.cloudflare.secret),
  },
  aliyun: {
    key: str(stored.aliyun && stored.aliyun.key) || str(process.env.ALIYUN_ACCESS_KEY_ID),
    secret: str(stored.aliyun && stored.aliyun.secret) || str(process.env.ALIYUN_ACCESS_KEY_SECRET),
  },
  tencent: {
    key: str(stored.tencent && stored.tencent.key) || str(process.env.TENCENT_SECRET_ID || process.env.TENCENTCLOUD_SECRET_ID),
    secret: str(stored.tencent && stored.tencent.secret) || str(process.env.TENCENT_SECRET_KEY || process.env.TENCENTCLOUD_SECRET_KEY),
  },
};

export const config = {
  /** 默认只监听本机回环：公网直连需显式 HOST=0.0.0.0，或由 Nginx/Caddy 反代 */
  host: (process.env.HOST || '127.0.0.1').trim(),
  port: num(process.env.PORT, 3000),
  /** 可信反向代理层数：仅当连接来自本机回环时才采信 X-Forwarded-For（0 = 永不采信） */
  trustProxy: num(process.env.TRUST_PROXY, 1),
  sessionSecret: process.env.SESSION_SECRET || 'dev-insecure-secret-change-me',
  publicUrl: process.env.PUBLIC_URL || '',
  siteName: process.env.SITE_NAME || 'SubHub',
  baseZone: (process.env.BASE_ZONE || '').trim().toLowerCase().replace(/\.$/, ''),
  defaultTarget: process.env.DEFAULT_TARGET || '',
  autoApprove: bool(process.env.AUTO_APPROVE, true),
  maxPerUser: num(process.env.MAX_PER_USER, 10),
  allowRegister: bool(process.env.ALLOW_REGISTER, true),
  inviteCode: (process.env.REGISTER_INVITE_CODE || '').trim(),
  registerPerIpHour: num(process.env.REGISTER_PER_IP_HOUR, 5),
  registerDailyLimit: num(process.env.REGISTER_DAILY_LIMIT, 50),
  reviewFirstSubdomain: bool(process.env.REVIEW_FIRST_SUBDOMAIN, true),
  writePerMinute: num(process.env.DNS_WRITE_PER_MINUTE, 12),
  writePerDay: num(process.env.DNS_WRITE_PER_DAY, 300),
  // 管理员同样受限（会话被劫持时避免无限下发 DNS 记录），默认普通用户的 3 倍
  adminWritePerMinute: num(process.env.ADMIN_WRITE_PER_MINUTE, 36),
  adminWritePerDay: num(process.env.ADMIN_WRITE_PER_DAY, 900),
  logLimit: num(process.env.LOG_LIMIT, 20000),
  logRetentionDays: num(process.env.LOG_RETENTION_DAYS, 180),
  // 可选人机验证（注册）：Cloudflare Turnstile，两项都配置后生效
  turnstileSiteKey: (process.env.TURNSTILE_SITE_KEY || '').trim(),
  turnstileSecretKey: (process.env.TURNSTILE_SECRET_KEY || '').trim(),
  backupDir: (process.env.BACKUP_DIR || '/var/backups/subhub').trim(),
  backupKeep: num(process.env.BACKUP_KEEP, 7),
  metricsToken: (process.env.METRICS_TOKEN || '').trim(),
  reportAutoSuspend: num(process.env.REPORT_AUTO_SUSPEND, 3),
  blockedSuffixes: String(process.env.BLOCKED_CNAME_SUFFIXES || '')
    .split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
  adminEmail: process.env.ADMIN_EMAIL || 'admin@example.com',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin88888',
  mockDns: bool(process.env.MOCK_DNS, false),
  cnameField: (process.env.CNAME_FIELD || 'cname').trim(),
  dataDir: process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data'),
  isProd: process.env.NODE_ENV === 'production',

  dns: {
    provider: dnsProvider,
    credentials: providerCredentials,
    source: secretState.source,           // encrypted | env | none
    updatedAt: secretState.updatedAt || null,
    error: secretState.error || '',
    timeoutMs: num(process.env.API_TIMEOUT_MS, 20000),
    spaceshipBase: (process.env.SPACESHIP_BASE || 'https://spaceship.dev/api/v1').replace(/\/$/, ''),
    cloudflareBase: (process.env.CLOUDFLARE_BASE || 'https://api.cloudflare.com/client/v4').replace(/\/$/, ''),
    aliyunEndpoint: process.env.ALIYUN_DNS_ENDPOINT || 'https://alidns.aliyuncs.com/',
    tencentEndpoint: process.env.TENCENT_DNS_ENDPOINT || 'https://dnspod.tencentcloudapi.com',
  },

};

/** 当前启用的 DNS 平台凭证是否齐全 */
export function currentCredentialsReady() {
  return credsComplete(config.dns.provider, config.dns.credentials[config.dns.provider] || {});
}

export let credentialsReady = currentCredentialsReady();
export let mockMode = config.mockDns || !credentialsReady;

/** 切换平台 / 写入凭证后，热更新这两个派生状态（ESM 实时绑定，导入方立刻生效） */
export function refreshModeState() {
  credentialsReady = currentCredentialsReady();
  mockMode = config.mockDns || !credentialsReady;
}
