/* 公共接口：站点配置、前缀探测、公开举报 */
import dns from 'node:dns/promises';
import { db, save, log, uid, publicUser, publicSettings } from '../store.js';
import { config } from '../config.js';
import { turnstileEnabled } from '../turnstile.js';
import { createWindowLimiter, createTtlCache } from '../limits.js';
import {
  InputError, findZone, normalizeLabel, flagSubdomain, reportThreatSummary,
} from '../domains.js';
import { getClientIp } from '../net-guard.js';
import { hashToken } from '../crypto.js';
import { wrap } from './shared.js';

const checkLimiter = createWindowLimiter({ windowMs: 60_000, max: 40, name: 'public-check' });
const reportLimiter = createWindowLimiter({ windowMs: 60_000, max: 20, name: 'public-report' });
const checkCache = createTtlCache({ ttlMs: 20_000, maxKeys: 2000 });

const REPORT_REASONS = ['钓鱼欺诈', '违法违规内容', '侵权盗版', '垃圾广告', '恶意软件', '其他'];

export function registerPublicRoutes(api) {
  api.get('/config', (req, res) => {
    const live = db.subdomains.filter((s) => s.status !== 'rejected');
    res.json({
      ...publicSettings(),
      user: publicUser(req.user),
      publicUrl: config.publicUrl,
      turnstileSiteKey: turnstileEnabled() ? config.turnstileSiteKey : '',
      recordTypes: ['A', 'AAAA', 'CNAME', 'TXT'],
      stats: {
        subdomains: live.length,
        active: live.filter((s) => s.status === 'active').length,
        users: db.users.length,
      },
    });
  });

  /* 根域名泛解析探测：用随机前缀向公共 DNS 试探，结果缓存 5 分钟 */
  const wildcardCache = createTtlCache({ ttlMs: 5 * 60_000, maxKeys: 500 });
  async function wildcardValues(zone) {
    const hit = wildcardCache.get(zone);
    if (hit) return hit;

    const values = new Set();
    const probe = `zz-probe-${Math.random().toString(36).slice(2, 8)}.${zone}`;
    try {
      const rs = await Promise.allSettled([
        dns.resolve4(probe),
        dns.resolve6(probe),
        dns.resolveCname(probe),
      ]);
      for (const r of rs) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          for (const v of r.value) values.add(String(v).toLowerCase());
        }
      }
    } catch { /* 没有泛解析时这里本来就是空集 */ }

    wildcardCache.set(zone, values);
    return values;
  }

  api.post('/public/check', wrap(async (req, res) => {
    const ipGate = checkLimiter.hit(getClientIp(req));
    if (!ipGate.ok) throw new InputError(`查询过于频繁，请 ${ipGate.retryAfter} 秒后再试`, 429);
    const zone = String(req.body?.zone || '').trim().toLowerCase();
    const label = normalizeLabel(req.body?.label);
    const z = findZone(zone);
    if (!z || z.enabled === false) throw new InputError('根域名不可用');
    if (!label) throw new InputError('请输入前缀');
    if (db.settings.paused) return res.json({ ok: false, available: false, reason: '平台维护中，暂停申请' });
    const cacheKey = `${z.domain}|${label}`;
    const cached = checkCache.get(cacheKey);
    if (cached) return res.json(cached);
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      return res.json({ ok: false, available: false, reason: '格式不合法：仅支持小写字母、数字与中划线' });
    }
    if (db.settings.reserved.map((x) => x.toLowerCase()).includes(label)) {
      return res.json({ ok: false, available: false, reason: '该前缀为系统保留' });
    }
    const fqdn = `${label}.${z.domain}`;
    let wildcardHint = false;
    const taken = db.subdomains.find((s) => `${s.label}.${s.zone}` === fqdn && s.status !== 'rejected');
    if (taken) return res.json({ ok: true, available: false, fqdn, reason: '已被其他用户占用' });

    let live = null;
    try {
      const rs = await Promise.allSettled([
        dns.resolve4(fqdn),
        dns.resolve6(fqdn),
        dns.resolveCname(fqdn),
      ]);
      const values = [];
      for (const r of rs) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          for (const v of r.value) values.push(String(v).toLowerCase());
        }
      }
      // 关键：根域名若配了泛解析 `*`，任何前缀都会“解析成功”，
      // 必须把通配兜底的值排除掉，否则所有前缀都会被误判为已占用。
      if (values.length) {
        const wild = await wildcardValues(z.domain);
        const real = values.filter((v) => !wild.has(v));
        if (real.length) live = real[0].slice(0, 120);
        else wildcardHint = true;
      }
    } catch { /* 忽略探测失败 */ }

    const out = {
      ok: true,
      available: !live,
      fqdn,
      reason: live ? `该地址已有解析记录（${live}），可能已被占用` : '',
      priceHint: wildcardHint ? '当前无人占用，申请后即可使用' : '现在就可以申请',
    };
    checkCache.set(cacheKey, out);
    res.json(out);
  }));

  /* 举报滥用：公开提交，落库给管理员处理 */
  api.post('/public/report', wrap(async (req, res) => {
    const ipGate = reportLimiter.hit(getClientIp(req));
    if (!ipGate.ok) throw new InputError(`提交过于频繁，请 ${ipGate.retryAfter} 秒后再试`, 429);

    const raw = String(req.body?.fqdn || '').trim().toLowerCase();
    const fqdn = raw.replace(/^https?:\/\//, '').split('/')[0].replace(/\.$/, '');
    if (!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(fqdn)) {
      throw new InputError('请填写要举报的完整域名，例如 bad.example.com');
    }

    const reason = String(req.body?.reason || '').trim();
    if (!REPORT_REASONS.includes(reason)) throw new InputError('请选择举报类型');

    const detail = String(req.body?.detail || '').trim().slice(0, 1000);
    const contact = String(req.body?.contact || '').trim().slice(0, 120);
    const zoneHit = (db.settings.zones || []).some((z) => fqdn === z.domain || fqdn.endsWith(`.${z.domain}`));

    // 来源指纹：哈希后的客户端 IP，只用于计数与同来源去重，库里不存明文 IP
    const ip = getClientIp(req);
    const source = hashToken(`report-ip|${config.sessionSecret || ''}|${ip}`).slice(0, 16);

    // 同一域名 + 同一类型 + 同一来源，24 小时内不重复入库（避免单人刷屏）；
    // 不同来源 IP 各自计数，因此「不同来源」不会被去重折叠
    const dup = db.reports.find(
      (r) => r.fqdn === fqdn && r.reason === reason && r.source === source
        && Date.now() - new Date(r.createdAt).getTime() < 86400_000
    );
    if (!dup) {
      db.reports.unshift({
        id: uid('rep_'),
        fqdn,
        reason,
        detail,
        contact,
        source,
        inZone: zoneHit,
        status: 'open',
        createdAt: new Date().toISOString(),
        handledAt: null,
        handledBy: null,
      });
      if (db.reports.length > 1000) db.reports.length = 1000;
      save();
      log('warn', 'report.create', `${fqdn} · ${reason}`, contact || '匿名');
    }

    // 自动处置：24 小时内同一域名被足够多「不同来源 IP」举报，或出现足够多举报类型时，
    // 标记待复核（不中断解析），等待管理员核实；管理员可一键「核实无问题」解除或「暂停解析」
    if (zoneHit && config.reportAutoSuspend > 0) {
      const threat = reportThreatSummary(db.reports, fqdn);
      if (threat.sources >= config.reportAutoSuspend || threat.distinctReasons >= config.reportAutoSuspend) {
        const sub = db.subdomains.find((x) => `${x.label}.${x.zone}` === fqdn && x.status !== 'rejected');
        if (sub && sub.status !== 'suspended') {
          flagSubdomain(sub, { sources: threat.sources, reasons: threat.reasons }, 'system:report');
        }
      }
    }

    res.json({ ok: true, message: '已收到举报，我们会在 24 小时内核查。' });
  }));

  api.get('/public/report-reasons', (req, res) => {
    res.json({ reasons: REPORT_REASONS });
  });
}
