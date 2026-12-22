/**
 * 内存限流工具：固定时间窗 + 定期清理 + 容量上限，避免被随机键撑爆内存。
 */
import { incMetric } from './metrics.js';

export function createWindowLimiter({ windowMs = 60_000, max = 60, maxKeys = 50_000, name = 'limiter' } = {}) {
  const buckets = new Map();
  let lastSweep = 0;

  function sweep(now) {
    if (now - lastSweep < Math.min(windowMs, 60_000) && buckets.size <= maxKeys) return;
    lastSweep = now;
    for (const [key, rec] of buckets) {
      if (now - rec.t >= windowMs) buckets.delete(key);
    }
    // 仍然超限时淘汰最旧的键（Map 保持插入顺序）
    while (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value;
      buckets.delete(oldest);
    }
  }

  return {
    /** 只检查不计数 */
    peek(key, now = Date.now()) {
      sweep(now);
      const rec = buckets.get(key);
      if (!rec || now - rec.t >= windowMs) return { ok: true, remaining: max, retryAfter: 0 };
      const remaining = max - rec.n;
      if (remaining <= 0) incMetric('rate_limit_rejects_total');
      return {
        ok: remaining > 0,
        remaining: Math.max(0, remaining),
        retryAfter: Math.ceil((windowMs - (now - rec.t)) / 1000),
      };
    },
    /** 计数一次并返回是否放行 */
    hit(key, now = Date.now()) {
      sweep(now);
      let rec = buckets.get(key);
      if (!rec || now - rec.t >= windowMs) {
        buckets.set(key, { t: now, n: 1 });
        while (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value);
        return { ok: true, remaining: max - 1, retryAfter: 0 };
      }
      // 已存在的键：先看容量，再判断是否超限
      if (rec.n >= max) {
        incMetric('rate_limit_rejects_total');
        return { ok: false, remaining: 0, retryAfter: Math.ceil((windowMs - (now - rec.t)) / 1000) };
      }
      rec.n += 1;
      return { ok: true, remaining: max - rec.n, retryAfter: 0 };
    },
    reset(key) {
      buckets.delete(key);
    },
    get size() {
      return buckets.size;
    },
    get windowMs() {
      return windowMs;
    },
    get max() {
      return max;
    },
    get name() {
      return name;
    },
  };
}

/** 简单的带 TTL 容量受控缓存（供 DNS 查询等热点结果使用） */
export function createTtlCache({ ttlMs = 60_000, maxKeys = 2000 } = {}) {
  const map = new Map();
  return {
    get(key, now = Date.now()) {
      const rec = map.get(key);
      if (!rec) return null;
      if (now - rec.t >= ttlMs) {
        map.delete(key);
        return null;
      }
      return rec.v;
    },
    set(key, value, now = Date.now()) {
      if (map.size >= maxKeys && !map.has(key)) {
        const oldest = map.keys().next().value;
        map.delete(oldest);
      }
      map.set(key, { t: now, v: value });
    },
    delete(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
    get size() {
      return map.size;
    },
  };
}
