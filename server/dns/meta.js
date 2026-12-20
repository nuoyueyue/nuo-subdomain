/**
 * DNS 服务商元数据（前后端共用的字段说明；前端通过 /api/setup/status 与 /api/admin/settings 获取）
 */
export const PROVIDERS = [
  {
    id: 'spaceship',
    name: 'Spaceship',
    fields: [
      { key: 'key', label: 'API Key', placeholder: 'X-Api-Key' },
      { key: 'secret', label: 'API Secret', placeholder: 'X-Api-Secret', secret: true },
    ],
    console: 'https://www.spaceship.com/application/api-manager/',
    hint: '在 Spaceship → API Manager 创建 Key，至少勾选 dnsrecords:read、dnsrecords:write（建议同时勾 domains:read）',
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    fields: [
      { key: 'key', label: 'API Token', placeholder: 'Zone:DNS:Edit 权限的 Token', secret: true },
    ],
    console: 'https://dash.cloudflare.com/profile/api-tokens',
    hint: '创建 API Token，权限至少包含 Zone → DNS → Edit 与 Zone → Zone → Read；域名需托管在 Cloudflare',
  },
  {
    id: 'aliyun',
    name: '阿里云 DNS',
    fields: [
      { key: 'key', label: 'AccessKey ID', placeholder: 'LTAI...' },
      { key: 'secret', label: 'AccessKey Secret', placeholder: '', secret: true },
    ],
    console: 'https://ram.console.aliyun.com/users',
    hint: '建议使用 RAM 用户并授予 AliyunDNSFullAccess；域名需托管在阿里云云解析 DNS（免费版 TTL 最小 600）',
  },
  {
    id: 'tencent',
    name: '腾讯云 DNSPod',
    fields: [
      { key: 'key', label: 'SecretId', placeholder: 'AKID...' },
      { key: 'secret', label: 'SecretKey', placeholder: '', secret: true },
    ],
    console: 'https://console.cloud.tencent.com/cam',
    hint: '建议使用 CAM 子账号并授予 QcloudDNSPodFullAccess；域名需托管在腾讯云 DNSPod（免费版 TTL 最小 600）',
  },
];

export const PROVIDER_IDS = PROVIDERS.map((p) => p.id);

export function providerMeta(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

export function requiredCredFields(providerId) {
  return providerMeta(providerId).fields.map((f) => f.key);
}

/** 某个平台的凭证是否齐全（Cloudflare 只需要 Token 一个字段） */
export function credsComplete(providerId, cred = {}) {
  return requiredCredFields(providerId).every((k) => String((cred && cred[k]) || '').trim().length > 0);
}

/** 暴露给前端的元数据（不含任何凭证） */
export function publicProviderMeta() {
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    hint: p.hint,
    console: p.console,
    fields: p.fields.map((f) => ({
      key: f.key,
      label: f.label,
      placeholder: f.placeholder || '',
      secret: Boolean(f.secret),
    })),
  }));
}
