import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { initStore, syncFromDb, log, saveNow, healthCheck, db } from './store.js';
import { ensureAdmin, attachUser } from './auth.js';
import { getMetrics } from './metrics.js';
import { isLoopbackIp } from './net-guard.js';
import { api } from './api.js';
import { dns } from './dns/facade.js';
import { serveStatic, decorate } from './http.js';
import { needsSetup, handleSetupApi, serveSetupPage, ensureSetupToken } from './setup.js';

initStore();
// 还没完成网页安装向导时不能提前建管理员，否则会被误判成「已安装」
const admin = needsSetup() ? null : ensureAdmin();
// 未安装时生成一次性安装令牌（写入 data/setup.token，并打印在启动日志里）
const setupToken = ensureSetupToken();

const server = http.createServer(async (req, res) => {
  syncFromDb(); // 多实例：其他进程写入后自动刷新内存视图
  decorate(res);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  const tsOrigin = config.turnstileSiteKey ? ' https://challenges.cloudflare.com' : '';
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self'${tsOrigin}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'${tsOrigin}; frame-src 'self'${tsOrigin}; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'`
  );
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  // HSTS 只在 HTTPS 上下文下发（RFC 6797：HTTP 响应里的 HSTS 会被浏览器忽略）：
  // 直连 TLS、反代传 X-Forwarded-Proto: https，或 PUBLIC_URL 本身是 https 时
  if (req.socket.encrypted || proto === 'https' || /^https:\/\//i.test(config.publicUrl || '')) {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pending = needsSetup();

  // 健康检查：进程存活 + SQLite 可读；DB 异常返回 503
  if (url.pathname === '/healthz') {
    const h = healthCheck();
    res.statusCode = h.ok ? 200 : 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({
      ok: Boolean(h.ok) && !pending,
      db: h.ok ? 'ok' : 'error',
      setupRequired: pending,
      uptime: Math.round(process.uptime()),
      ...(h.error ? { error: h.error } : {}),
    }));
    return;
  }

  // 运行指标：需管理员会话，或匹配 METRICS_TOKEN（本机 curl / Prometheus 抓取）
  if (url.pathname === '/metrics') {
    const token = config.metricsToken;
    const given = String(req.headers['x-metrics-token'] || url.searchParams.get('token') || '');
    let allowed = Boolean(token) && given.length === token.length
      && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(token));
    if (!allowed) {
      const probe = { headers: req.headers || {}, socket: req.socket };
      attachUser(probe, res);
      if (probe.user && probe.user.role === 'admin') allowed = true;
    }
    if (!allowed && !token && isLoopbackIp(req.socket.remoteAddress || '')) allowed = true;
    if (!allowed) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Forbidden: admin session or METRICS_TOKEN required\n');
      return;
    }
    const m = getMetrics();
    const h = healthCheck();
    const byStatus = {};
    for (const s of db.subdomains) byStatus[s.status] = (byStatus[s.status] || 0) + 1;
    const lines = [
      '# HELP subhub_uptime_seconds Process uptime in seconds',
      `subhub_uptime_seconds ${Math.round(process.uptime())}`,
      `subhub_db_size_bytes ${h.ok ? h.size || 0 : 0}`,
      `subhub_users ${db.users.length}`,
      `subhub_subdomains_total ${db.subdomains.length}`,
      ...Object.entries(byStatus).map(([k, v]) => `subhub_subdomains{status="${k}"} ${v}`),
      `subhub_logs_rows ${db.logs.length}`,
      `subhub_orphans ${(db.orphans || []).length}`,
      `subhub_password_requests_open ${(db.passwordRequests || []).filter((r) => r.status === 'open').length}`,
      `subhub_rate_limit_rejects_total ${m.rate_limit_rejects_total}`,
      `subhub_dns_write_failures_total ${m.dns_write_failures_total}`,
      `subhub_report_flags_total ${m.report_flags_total}`,
    ];
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(`${lines.join('\n')}\n`);
    return;
  }

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    const sub = url.pathname.slice(4) || '/';
    // 安装状态接口始终可用：已安装后返回 needsSetup:false，供部署脚本 / 运维探活
    if (sub.startsWith('/setup/')) return handleSetupApi(req, res, sub, url);
    if (pending) {
      return res.status(503).json({ error: '站点尚未安装，请先打开 /install 完成安装向导', setupRequired: true });
    }
    return api.handle(req, res, sub, url.searchParams);
  }

  if (pending) {
    if (url.pathname === '/install' || url.pathname === '/install/' || url.pathname === '/install.html') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.end('Method Not Allowed');
        return;
      }
      return serveSetupPage(req, res);
    }
    const isAsset = url.pathname.startsWith('/assets/') && (req.method === 'GET' || req.method === 'HEAD');
    if (!isAsset) return res.redirect('/install', 302);
  } else if (url.pathname === '/install' || url.pathname === '/install/') {
    return res.redirect('/', 302);
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.end('Method Not Allowed');
    return;
  }

  const publicDir = path.join(ROOT, 'public');
  const ok = serveStatic(publicDir, req, res, url.pathname);
  if (!ok) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not Found');
  }
});

server.listen(config.port, config.host, () => {
  const mode = dns.status();
  const label = mode.mode === 'live'
    ? `${mode.providerName} 真实 API`
    : mode.mode === 'mock'
      ? '本地模拟（不会写入真实 DNS）'
      : '未配置凭证';
  console.log('');
  console.log(`  ${config.siteName}`);
  console.log('  ─────────────────────────────────────────');
  const wildcard = config.host === '0.0.0.0' || config.host === '::';
  const localHost = config.host === '::1' ? '[::1]' : config.host;
  console.log(`  监听地址   http://${wildcard ? '127.0.0.1' : localHost}:${config.port}  (bind ${config.host})`);
  if (needsSetup()) {
    console.log(`  安装向导   尚未初始化，请用浏览器打开  http://${wildcard ? '<服务器IP>' : localHost}:${config.port}/install`);
    if (!wildcard) console.log('             默认仅监听本机：公网请用 Nginx 反代到该地址，或以 HOST=0.0.0.0 启动后直连 IP');
    if (setupToken) {
      console.log(`  安装令牌   ${setupToken}`);
      console.log('             （填写在向导最后一步；也可在 data/setup.token 查看，安装完成后自动失效）');
    }
    console.log('');
    return;
  }
  console.log(`  DNS 模式   ${label}`);
  console.log(`  凭证来源   ${mode.source === 'encrypted' ? 'AES-256-GCM 加密文件 data/secrets.enc' : mode.source === 'env' ? '环境变量明文（建议迁移加密）' : '未配置'}`);
  if (mode.error) console.log(`  凭证异常   ${mode.error}`);
  if (mode.mode !== 'live') {
    console.log('  提示       用 node server/secrets-cli.js set 录入凭证（加密落盘），或临时在 .env 填 SPACESHIP_API_KEY / SECRET');
  }
  console.log(`  管理员     ${admin ? admin.username || admin.email || '(已存在)' : '(已存在)'}`);
  console.log('');
});

function shutdown() {
  saveNow();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('unhandledRejection', (err) => {
  console.error('[unhandled]', err);
  log('error', 'unhandledRejection', String(err && err.message ? err.message : err).slice(0, 300));
});

export { server };
