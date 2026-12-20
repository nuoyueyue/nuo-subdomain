/* 极简 HTTP 框架：路由器 + 中间件 + 静态文件，零依赖 */
import fs from 'node:fs';
import path from 'node:path';

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function serializeCookie(name, value, opts = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${opts.path || '/'}`);
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(opts.maxAge / 1000)}`);
  if (opts.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${opts.sameSite || 'Lax'}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export function decorate(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (data) => {
    if (res.writableEnded) return res;
    const body = JSON.stringify(data);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
    return res;
  };
  res.send = (text, type = 'text/plain; charset=utf-8') => {
    if (res.writableEnded) return res;
    res.setHeader('Content-Type', type);
    res.end(text);
    return res;
  };
  res.cookie = (name, value, opts) => {
    const prev = res.getHeader('Set-Cookie');
    const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
    list.push(serializeCookie(name, value, opts));
    res.setHeader('Set-Cookie', list);
    return res;
  };
  res.redirect = (location, status = 302) => {
    if (res.writableEnded) return res;
    res.statusCode = status;
    res.setHeader('Location', location);
    res.setHeader('Cache-Control', 'no-store');
    res.end();
    return res;
  };
  res.clearCookie = (name, opts = {}) => {
    const prev = res.getHeader('Set-Cookie');
    const list = prev ? (Array.isArray(prev) ? prev : [prev]) : [];
    list.push(serializeCookie(name, '', { ...opts, maxAge: 0 }));
    res.setHeader('Set-Cookie', list);
    return res;
  };
  return res;
}

function readBody(req, limit = 131072) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(httpError(413, '请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function matchParts(pattern, actual) {
  if (pattern.length !== actual.length) return null;
  const params = {};
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i];
    if (p.startsWith(':')) params[p.slice(1)] = decodeURIComponent(actual[i]);
    else if (p !== actual[i]) return null;
  }
  return params;
}

export function createRouter() {
  const middlewares = [];
  const routes = [];

  const add = (method, pattern, handlers) => {
    routes.push({ method, parts: pattern.split('/').filter(Boolean), handlers });
  };

  async function handle(req, res, pathname, searchParams) {
    req.path = pathname;
    req.query = Object.fromEntries(searchParams.entries());
    req.params = {};

    try {
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
        // CSRF 兜底：跨站来源的写请求直接拒绝（浏览器同源请求会带 Origin / Sec-Fetch-Site）
        const origin = String(req.headers.origin || '');
        if (origin) {
          let oHost = '';
          try { oHost = new URL(origin).host; } catch { oHost = ''; }
          const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
          if (!oHost || (reqHost && oHost !== reqHost)) throw httpError(403, '跨站请求被拒绝');
        }
        if (req.headers['sec-fetch-site'] === 'cross-site') throw httpError(403, '跨站请求被拒绝');
        const raw = await readBody(req);
        req.rawBody = raw;
        const ct = String(req.headers['content-type'] || '');
        if (raw.length && ct.includes('application/json')) {
          try {
            req.body = JSON.parse(raw.toString('utf8'));
          } catch {
            throw httpError(400, '请求体不是合法 JSON');
          }
        } else {
          req.body = {};
        }
      } else {
        req.body = {};
      }

      for (const mw of middlewares) {
        await mw(req, res);
        if (res.writableEnded) return;
      }

      const segs = pathname.split('/').filter(Boolean);
      let matched = null;
      let params = {};
      for (const route of routes) {
        if (route.method !== req.method) continue;
        const p = matchParts(route.parts, segs);
        if (p) { matched = route; params = p; break; }
      }
      if (!matched) return res.status(404).json({ error: '接口不存在' });

      req.params = params;
      for (const fn of matched.handlers) {
        await fn(req, res);
        if (res.writableEnded) return;
      }
      if (!res.writableEnded) res.status(204).end();
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error('[http]', err);
      if (res.writableEnded) return;
      res.status(status).json({ error: err.message || '服务器内部错误', ...(err.code ? { code: err.code } : {}) });
    }
  }

  return {
    decorate,
    use(fn) { middlewares.push(fn); },
    get: (p, ...h) => add('GET', p, h),
    post: (p, ...h) => add('POST', p, h),
    put: (p, ...h) => add('PUT', p, h),
    patch: (p, ...h) => add('PATCH', p, h),
    delete: (p, ...h) => add('DELETE', p, h),
    handle,
  };
}

export function serveStatic(root, req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.status(400).send('Bad Request');
    return true;
  }
  if (rel.includes('\0')) {
    res.status(400).send('Bad Request');
    return true;
  }
  if (rel.endsWith('/')) rel += 'index.html';
  // 显式拒绝点文件 / 点目录（.env、.git、.. 等）
  if (rel.split('/').some((seg) => seg.startsWith('.'))) {
    res.status(403).send('Forbidden');
    return true;
  }
  const rootAbs = path.resolve(root);
  const file = path.resolve(rootAbs, '.' + rel);
  const relative = path.relative(rootAbs, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    res.status(403).send('Forbidden');
    return true;
  }
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    stat = null;
  }
  if (!stat || stat.isDirectory()) {
    if (path.extname(rel)) return false;
    return sendFile(path.join(root, 'index.html'), req, res, true);
  }
  return sendFile(file, req, res, false);
}

function sendFile(file, req, res, noCache) {
  let data;
  try {
    data = fs.readFileSync(file);
  } catch {
    return false;
  }
  const ext = path.extname(file).toLowerCase();
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', noCache ? 'no-cache' : 'public, max-age=3600');
  res.setHeader('Last-Modified', new Date().toUTCString());
  res.end(data);
  return true;
}
