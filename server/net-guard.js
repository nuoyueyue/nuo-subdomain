/**
 * 网络地址工具：
 *  - getClientIp：统一从请求里取客户端 IP（按 TRUST_PROXY 决定是否采信 X-Forwarded-For）
 *  - isPublicIp：判断 IPv4 / IPv6 是否为公网可路由地址（拦截私网、回环、链路本地等）
 */
import net from 'node:net';
import { config } from './config.js';

function normalizeIp(raw) {
  let ip = String(raw || '').trim();
  if (!ip) return '';
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  // IPv4-mapped IPv6：::ffff:1.2.3.4 → 1.2.3.4
  const mapped = ip.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (mapped) ip = mapped[1];
  const zone = ip.indexOf('%');
  if (zone > 0) ip = ip.slice(0, zone);
  return ip.toLowerCase();
}

export function isLoopbackIp(ip) {
  const n = normalizeIp(ip);
  return n === '127.0.0.1' || n === '::1' || n.startsWith('127.');
}

/**
 * 取客户端 IP。
 * 默认（TRUST_PROXY=1）只信任本机回环反向代理（Nginx / Caddy 同机部署）：
 * 此时取 X-Forwarded-For 最右侧一项（由最近一层代理写入，客户端伪造的会被忽略）。
 * TRUST_PROXY=0 完全忽略 XFF；TRUST_PROXY=N 表示前面有 N 层可信代理（CDN + Nginx 等）。
 */
export function getClientIp(req) {
  const sock = normalizeIp(req.socket?.remoteAddress || '');
  const trust = Number.isFinite(Number(config.trustProxy)) ? Number(config.trustProxy) : 0;
  const xff = String(req.headers?.['x-forwarded-for'] || '')
    .split(',')
    .map((s) => normalizeIp(s))
    .filter(Boolean);

  if (trust > 0 && isLoopbackIp(sock) && xff.length) {
    const idx = Math.max(0, xff.length - trust);
    const candidate = xff[idx];
    if (net.isIP(candidate)) return candidate;
  }
  return sock || 'unknown';
}

function ipv4IsPublic(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b, c] = parts;
  if (a === 0) return false;                       // 0.0.0.0/8
  if (a === 10) return false;                      // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64.0.0/10 CGNAT
  if (a === 127) return false;                     // 127.0.0.0/8
  if (a === 169 && b === 254) return false;        // 169.254.0.0/16 链路本地 / 云元数据
  if (a === 172 && b >= 16 && b <= 31) return false;  // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return false;  // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return false;  // TEST-NET-1
  if (a === 192 && b === 168) return false;        // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return false; // 198.18.0.0/15 基准测试
  if (a === 198 && b === 51 && c === 100) return false;  // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false;   // TEST-NET-3
  if (a >= 224) return false;                      // 组播 + 保留 + 广播
  return true;
}

function ipv6IsPublic(ip) {
  const n = ip.toLowerCase();
  if (n === '::' || n === '::1') return false;
  if (n.startsWith('::ffff:')) return false; // 映射地址已在 normalize 时转成 v4，走到这里视为异常
  if (n.startsWith('fc') || n.startsWith('fd')) return false; // ULA fc00::/7
  if (/^fe[89ab]/.test(n)) return false;        // 链路本地 fe80::/10
  if (/^fec/.test(n)) return false;             // 旧站点本地
  if (n.startsWith('ff')) return false;         // 组播
  if (n.startsWith('2001:db8:')) return false;  // 文档示例
  if (n.startsWith('2001:0:')) return false;    // Teredo
  if (n.startsWith('64:ff9b:')) return false;   // NAT64 可能映射内网
  // 未压缩的 0:0:0:0:0:0:0:1 / 0:0:0:0:0:0:0:0
  if (/^0(:0){2,}(:0)*(:1)?$/.test(n)) return false;
  return true;
}

/** 是否为公网可路由 IP（私网 / 回环 / 链路本地 / 保留段都返回 false） */
export function isPublicIp(raw) {
  const ip = normalizeIp(raw);
  const v = net.isIP(ip);
  if (v === 4) return ipv4IsPublic(ip);
  if (v === 6) return ipv6IsPublic(ip);
  return false;
}

/**
 * 校验「默认指向 IP」/ 根域名默认目标：
 * 申请子域时 assertPublicAddress 会拒绝内网、回环与保留地址，
 * 因此安装向导与后台设置必须用同一把尺子，避免装完才在申请接口吃 400。
 * 返回空串表示通过，否则返回可直接展示的中文错误。
 */
export function defaultTargetProblem(raw, { allowPrivateIps = false } = {}) {
  const ip = String(raw || '').trim();
  if (!ip) return '';
  if (net.isIP(ip) !== 4) return '不是合法的 IPv4 地址，例如 1.2.3.4';
  if (!allowPrivateIps && !isPublicIp(ip)) {
    return '不能是内网、回环或保留地址（如 127.0.0.1 / 10.x / 192.168.x / 169.254.x），否则申请子域时会被安全策略拒绝；请填写服务器公网 IP，或留空';
  }
  return '';
}

export { normalizeIp };
