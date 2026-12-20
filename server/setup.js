/**
 * 网页安装向导（首次启动时生效）
 *
 * 判定「未安装」：data/install.json 不存在，且库里还没有管理员。
 * 这时服务只放行 /install 页面、/assets/* 与 /api/setup/*，
 * 其它页面一律跳到安装向导，其它接口返回 503。
 *
 * 向导提交后：生成 .env / 加密写入 data/secrets.enc / 建管理员与根域名，
 * 同时热更新内存里的 config，无需重启即可进入正常站点。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { config, ROOT, refreshModeState } from './config.js';
import { PROVIDER_IDS, providerMeta, credsComplete, publicProviderMeta } from './dns/meta.js';
import { db, save, saveNow, uid } from './store.js';
import { saveSecrets } from './secrets.js';
import { newMasterKey } from './crypto.js';
import { hashPassword, createSession } from './auth.js';
import { passwordProblem } from './password-policy.js';
import { getClientIp, isLoopbackIp, isPublicIp, defaultTargetProblem } from './net-guard.js';

export const INSTALL_FILE = path.join(config.dataDir, 'install.json');
export const SETUP_TOKEN_FILE = path.join(config.dataDir, 'setup.token');
// DATA_DIR 被显式覆盖时（测试 / 沙箱），.env 也写进该目录，避免污染项目根目录
const ENV_FILE = process.env.DATA_DIR ? path.join(config.dataDir, '.env') : path.join(ROOT, '.env');

let finished = false;

/* ---------------- 安装令牌（防止公网部署时被抢注管理员） ---------------- */

export function readSetupToken() {
  const envToken = String(process.env.SETUP_TOKEN || '').trim();
  if (envToken) return envToken;
  try {
    const t = fs.readFileSync(SETUP_TOKEN_FILE, 'utf8').trim();
    return t || '';
  } catch {
    return '';
  }
}

/** 首次启动且尚未安装时生成一次性安装令牌，写入 data/setup.token（600），并返回给它打印到终端 */
export function ensureSetupToken() {
  if (!needsSetup()) return '';
  const existing = readSetupToken();
  if (existing) return existing;
  const token = crypto.randomBytes(12).toString('base64url');
  fs.mkdirSync(path.dirname(SETUP_TOKEN_FILE), { recursive: true });
  fs.writeFileSync(SETUP_TOKEN_FILE, `${token}\n`, { mode: 0o600 });
  try { fs.chmodSync(SETUP_TOKEN_FILE, 0o600); } catch { /* 非 POSIX 忽略 */ }
  return token;
}

function clearSetupToken() {
  try { fs.unlinkSync(SETUP_TOKEN_FILE); } catch { /* 忽略 */ }
}

export function needsSetup() {
  if (finished) return false;
  if (fs.existsSync(INSTALL_FILE)) return false;
  // 兼容已有部署（升级场景）：库里已经有管理员，视为完成过安装
  if (Array.isArray(db.users) && db.users.some((u) => u.role === 'admin')) return false;
  return true;
}

/* ---------------- 工具 ---------------- */

const ZONE_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validIpv4(ip) {
  if (!IPV4_RE.test(ip)) return false;
  return ip.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export function randomPassword() {
  // 12 位，去掉易混淆字符
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

let ipCache = { t: 0, ip: '' };
function detectPublicIp() {
  if (Date.now() - ipCache.t < 10 * 60_000) return Promise.resolve(ipCache.ip);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ip) => {
      if (done) return;
      done = true;
      ipCache = { t: Date.now(), ip: ip || '' };
      resolve(ip || '');
    };
    let r;
    try {
      r = https.get('https://api.ipify.org', { timeout: 2500 }, (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          data += c;
          if (data.length > 64) r.destroy();
        });
        res.on('end', () => {
          const ip = data.trim();
          // 只接受公网 IPv4：探测到的是内网 / 保留地址（如出口经过 NAT 或代理）时宁可不预填
          finish(validIpv4(ip) && isPublicIp(ip) ? ip : '');
        });
        res.on('error', () => finish(''));
      });
      r.on('timeout', () => {
        r.destroy();
        finish('');
      });
      r.on('error', () => finish(''));
    } catch {
      finish('');
    }
    setTimeout(() => {
      if (r) r.destroy();
      finish('');
    }, 3000);
  });
}

function writeEnvFile(env) {
  const lines = ['# 由网页安装向导生成，可手动修改后重启服务'];
  for (const [k, v] of Object.entries(env)) {
    lines.push(`${k}=${String(v ?? '').replace(/\r?\n/g, ' ')}`);
  }
  const tmp = `${ENV_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${lines.join('\n')}\n`, { mode: 0o600 });
  fs.renameSync(tmp, ENV_FILE);
  try { fs.chmodSync(ENV_FILE, 0o600); } catch { /* 非 POSIX 文件系统忽略 */ }
}

/* ---------------- 接口 ---------------- */

export async function handleSetupApi(req, res, sub, url) {
  try {
    if (sub === '/setup/status' && req.method === 'GET') {
      const pending = needsSetup();
      // 已安装时不必探测公网 IP，避免外部请求拖慢探活接口
      const ip = pending ? await detectPublicIp() : '';
      return res.json({
        needsSetup: pending,
        defaults: {
          siteName: '',
          detectedIp: ip,
          port: config.port,
          productName: 'SubHub',
          tokenRequired: pending ? Boolean(readSetupToken()) : false,
          allowPrivateIps: Boolean(db.settings && db.settings.allowPrivateIps),
          providers: publicProviderMeta(),
        },
      });
    }

    if (sub === '/setup/complete' && req.method === 'POST') {
      if (!needsSetup()) {
        return res.status(409).json({ error: '已经安装完成，无需重复安装' });
      }
      const body = await readJsonBody(req);
      const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

      // 一次性安装令牌校验：install.sh / 首次启动会生成并打印，防止公网端口在安装窗口被他人抢注管理员
      const expectToken = readSetupToken();
      if (expectToken) {
        const given = Buffer.from(clean(body.setupToken, 120));
        const want = Buffer.from(expectToken);
        if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) {
          return res.status(403).json({
            error: '安装令牌不正确，请查看服务器终端输出或 /opt/subhub/data/setup.token',
            field: 'setupToken',
          });
        }
      } else if (!isLoopbackIp(getClientIp(req)) && !isLoopbackIp(req.socket?.remoteAddress || '')) {
        return res.status(403).json({ error: '未配置安装令牌，仅允许从本机回环地址完成安装', field: 'setupToken' });
      }

      const siteName = clean(body.siteName, 40) || 'SubHub';
      const baseZone = clean(body.baseZone, 253).toLowerCase().replace(/\.$/, '');
      const defaultTarget = clean(body.defaultTarget, 64);
      const panelHost = clean(body.panelHost, 253).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      const adminEmail = clean(body.adminEmail, 120).toLowerCase();
      const adminPassword = String(body.adminPassword ?? '');
      const maxPerUser = Number(body.maxPerUser);
      const autoApprove = body.autoApprove !== false;
      const allowRegister = body.allowRegister !== false;
      const dnsProvider = (clean(body.dnsProvider ?? body.provider, 20) || 'spaceship').toLowerCase();
      if (!PROVIDER_IDS.includes(dnsProvider)) {
        return res.status(400).json({ error: '不支持的 DNS 平台', field: 'dnsProvider' });
      }
      const providerKey = clean(body.providerKey ?? body.spKey, 400);
      const providerSecret = clean(body.providerSecret ?? body.spSecret, 400);
      const providerCreds = { key: providerKey, secret: dnsProvider === 'cloudflare' ? '' : providerSecret };

      if (!ZONE_RE.test(baseZone)) return res.status(400).json({ error: '根域名格式不正确，例如 example.com', field: 'baseZone' });
      // 与申请子域时的 assertPublicAddress 保持一致：安装时就拦下内网 / 回环地址，避免装完每次申请都 400
      const targetProblem = defaultTargetProblem(defaultTarget, { allowPrivateIps: Boolean(db.settings && db.settings.allowPrivateIps) });
      if (targetProblem) {
        return res.status(400).json({
          error: `默认指向 IP ${targetProblem}`,
          field: 'defaultTarget',
        });
      }
      if (panelHost && !ZONE_RE.test(panelHost)) return res.status(400).json({ error: '面板访问域名格式不正确，例如 domain.example.com', field: 'panelHost' });
      if (!EMAIL_RE.test(adminEmail)) return res.status(400).json({ error: '管理员邮箱格式不正确', field: 'adminEmail' });
      const pwdProblem = passwordProblem(adminPassword, { email: adminEmail, minLength: 8 });
      if (pwdProblem) return res.status(400).json({ error: pwdProblem, field: 'adminPassword' });
      if (!Number.isInteger(maxPerUser) || maxPerUser < 1 || maxPerUser > 1000) return res.status(400).json({ error: '每用户额度应为 1-1000 的整数', field: 'maxPerUser' });
      const credsTouched = Boolean(providerKey || providerSecret);
      const hasCreds = credsTouched && credsComplete(dnsProvider, providerCreds);
      if (credsTouched && !hasCreds) {
        const meta = providerMeta(dnsProvider);
        return res.status(400).json({
          error: `请完整填写 ${meta.name} 的 ${meta.fields.map((f) => f.label).join(' 与 ')}，或全部留空（模拟模式）`,
          field: 'providerKey',
        });
      }

      // 不再用请求的 Host 头拼 PUBLIC_URL（可被 Host 注入污染），优先显式面板域名
      const publicUrl = panelHost
        ? `https://${panelHost}`
        : `http://${defaultTarget || '127.0.0.1'}:${config.port}`;

      const sessionSecret = crypto.randomBytes(32).toString('hex');
      const masterKey = newMasterKey();

      // 1) 凭证加密落盘
      if (hasCreds) {
        saveSecrets({ providers: { [dnsProvider]: providerCreds } }, masterKey);
      }

      // 2) 写 .env（下次重启直接读取）
      writeEnvFile({
        PORT: config.port,
        SESSION_SECRET: sessionSecret,
        PUBLIC_URL: publicUrl,
        DNS_PROVIDER: dnsProvider,
        APP_MASTER_KEY: masterKey,
        SITE_NAME: siteName,
        BASE_ZONE: baseZone,
        DEFAULT_TARGET: defaultTarget,
        AUTO_APPROVE: autoApprove ? 'true' : 'false',
        MAX_PER_USER: maxPerUser,
        ALLOW_REGISTER: allowRegister ? 'true' : 'false',
        ADMIN_EMAIL: adminEmail,
        MOCK_DNS: 'false',
        CNAME_FIELD: config.cnameField || 'cname',
      });
      process.env.APP_MASTER_KEY = masterKey;
      process.env.DNS_PROVIDER = dnsProvider;

      // 3) 热更新内存配置
      config.siteName = siteName;
      config.baseZone = baseZone;
      config.defaultTarget = defaultTarget;
      config.autoApprove = autoApprove;
      config.maxPerUser = maxPerUser;
      config.allowRegister = allowRegister;
      config.adminEmail = adminEmail;
      config.sessionSecret = sessionSecret;
      config.publicUrl = publicUrl;
      config.dns.provider = dnsProvider;
      if (hasCreds) {
        config.dns.credentials[dnsProvider] = providerCreds;
        config.dns.source = 'encrypted';
        config.dns.updatedAt = new Date().toISOString();
        config.dns.error = '';
      }
      refreshModeState();

      // 4) 初始化站点设置与管理员
      db.settings.siteName = siteName;
      db.settings.allowRegister = allowRegister;
      db.settings.autoApprove = autoApprove;
      db.settings.maxPerUser = maxPerUser;
      db.settings.reviewFirstSubdomain = body.reviewFirstSubdomain !== false;
      db.settings.paused = false;
      db.settings.pruneUnknown = Boolean(body.pruneUnknown);
      db.settings.zones = [{
        domain: baseZone,
        enabled: true,
        defaultTarget,
        note: '',
      }];

      let admin = db.users.find((u) => u.email === adminEmail);
      if (!admin) {
        admin = {
          id: uid('usr_'),
          email: adminEmail,
          name: '管理员',
          passwordHash: hashPassword(adminPassword),
          role: 'admin',
          status: 'active',
          createdAt: new Date().toISOString(),
          lastLoginAt: null,
        };
        db.users.push(admin);
      } else {
        admin.role = 'admin';
        admin.status = 'active';
        admin.passwordHash = hashPassword(adminPassword);
      }

      fs.mkdirSync(path.dirname(INSTALL_FILE), { recursive: true });
      fs.writeFileSync(INSTALL_FILE, JSON.stringify({
        installedAt: new Date().toISOString(),
        siteName,
        baseZone,
      }, null, 2));

      finished = true;
      clearSetupToken();
      save();
      saveNow();

      // 5) 直接签发会话，前端跳回首页时已是登录状态
      createSession(admin.id, res);
      return res.json({
        ok: true,
        siteName,
        baseZone,
        adminEmail,
        publicUrl,
        dnsProvider,
        providerName: providerMeta(dnsProvider).name,
        mode: hasCreds ? 'live' : 'mock',
      });
    }

    return res.status(404).json({ error: '接口不存在' });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[setup]', err);
    if (!res.writableEnded) res.status(status).json({ error: err.message || '安装失败，请查看服务日志' });
  }
}

/* ---------------- 页面 ---------------- */

export function serveSetupPage(req, res) {
  const file = path.join(ROOT, 'public', 'install.html');
  try {
    const html = fs.readFileSync(file, 'utf8');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(req.method === 'HEAD' ? undefined : html);
  } catch {
    res.statusCode = 500;
    res.end('安装向导页面缺失（public/install.html）');
  }
}
