/**
 * DNS 服务商门面：按当前配置分发到 spaceship / cloudflare / aliyun / tencent。
 * 未配置凭证（或 MOCK_DNS=true）时走本地模拟实现。
 */
import { config, mockMode, credentialsReady } from '../config.js';
import { db } from '../store.js';
import { PROVIDER_IDS, providerMeta, credsComplete, publicProviderMeta } from './meta.js';
import { ApiError } from './common.js';
import * as spaceshipImpl from './spaceship.js';
import * as cloudflareImpl from './cloudflare.js';
import * as aliyunImpl from './aliyun.js';
import * as tencentImpl from './tencent.js';
import * as mockImpl from './mock.js';

const IMPLS = {
  spaceship: spaceshipImpl,
  cloudflare: cloudflareImpl,
  aliyun: aliyunImpl,
  tencent: tencentImpl,
};

function impl() {
  if (mockMode) return mockImpl;
  return IMPLS[config.dns.provider] || IMPLS.spaceship;
}

export const dns = {
  get provider() {
    return config.dns.provider;
  },
  get name() {
    return providerMeta(config.dns.provider).name;
  },
  get mock() {
    return mockMode;
  },
  get ready() {
    return credentialsReady;
  },

  status() {
    const meta = providerMeta(config.dns.provider);
    const configured = {};
    for (const id of PROVIDER_IDS) configured[id] = credsComplete(id, config.dns.credentials[id] || {});
    const readyNow = credsComplete(config.dns.provider, config.dns.credentials[config.dns.provider] || {});
    const base = {
      provider: config.dns.provider,
      providerName: meta.name,
      source: readyNow ? (config.dns.source === 'encrypted' ? 'encrypted' : 'env') : (config.dns.source || 'none'),
      encrypted: config.dns.source === 'encrypted',
      error: config.dns.error || '',
      updatedAt: config.dns.updatedAt || null,
      configured,
      providers: publicProviderMeta(),
    };
    if (config.mockDns) return { ...base, mode: 'mock', ready: true };
    if (credentialsReady) return { ...base, mode: 'live', ready: true };
    return { ...base, mode: 'unconfigured', ready: false, reason: `${meta.name} 凭证尚未配置` };
  },

  async testConnection() {
    if (mockMode) {
      return {
        ok: true,
        mock: true,
        message: config.mockDns
          ? '当前为模拟模式（MOCK_DNS=true），未调用真实接口'
          : `${this.name} 凭证尚未配置，当前为模拟模式，未调用真实接口`,
      };
    }
    const out = { ok: true, mock: false, total: null, dns: null, warnings: [] };
    const p = impl();
    const probeRes = await p.probe();
    out.total = probeRes.total === undefined ? null : probeRes.total;
    if (Array.isArray(probeRes.warnings)) out.warnings.push(...probeRes.warnings);

    const zone = (db.settings.zones || []).find((z) => z && z.domain && z.enabled !== false);
    if (zone) {
      try {
        const recs = await this.getRecords(zone.domain);
        out.dns = { ok: true, zone: zone.domain, count: recs.length };
      } catch (err) {
        out.dns = { ok: false, zone: zone.domain, message: err.message, status: err.status || 0 };
        if (err.status === 403) out.warnings.push(`对 ${zone.domain} 缺少 DNS 读取权限`);
      }
    } else {
      out.warnings.push('还没有配置根域名，先在下方添加一个再测试 DNS 读写');
    }
    return out;
  },

  listDomains() {
    return impl().listDomains();
  },

  getRecords(zone) {
    return impl().getRecords(zone);
  },

  replaceSubdomainRecords(zone, label, desired) {
    return impl().replaceSubdomainRecords(zone, label, desired);
  },

  deleteSubdomainRecords(zone, label) {
    return impl().deleteSubdomainRecords(zone, label);
  },
};

export { ApiError, publicProviderMeta, providerMeta, PROVIDER_IDS, credsComplete };
