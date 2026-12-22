/* ==========================================================================
   SubHub 前端
   ========================================================================== */

const state = {
  config: null,
  user: null,
  subs: [],
  quota: null,
  adminSubs: [],
  adminTab: 'all',
  settingsDraft: null,
  logPage: 1,
  logPageSize: 100,
};

const view = document.getElementById('view');
const nav = document.getElementById('nav');

/* ------------------------------ 图标 ------------------------------ */
const PATHS = {
  layers: '<path d="M12 2.6l8.5 4.7L12 12 3.5 7.3 12 2.6z"/><path d="M3.5 12.2L12 16.9l8.5-4.7"/><path d="M3.5 16.9L12 21.6l8.5-4.7"/>',
  zap: '<path d="M13.2 2.5L4 13.6h6.6l-1 7.9 9.4-11.4h-6.7l.9-7.6z"/>',
  shield: '<path d="M12 21.5s7.4-3.6 7.4-9.2V5.6L12 2.5 4.6 5.6v6.7c0 5.6 7.4 9.2 7.4 9.2z"/><path d="M9.2 11.8l2 2 3.6-3.8"/>',
  refresh: '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 3.5V9h-5.4"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2.2"/><path d="M5.6 15H4.5A2 2 0 0 1 2.5 13V4.5a2 2 0 0 1 2-2H13a2 2 0 0 1 2 2v1.1"/>',
  edit: '<path d="M11.5 4.5H4.8A2.3 2.3 0 0 0 2.5 6.8v12.4a2.3 2.3 0 0 0 2.3 2.3h12.4a2.3 2.3 0 0 0 2.3-2.3v-6.7"/><path d="M18.2 2.6a2.1 2.1 0 0 1 3 3L12 14.8l-4 .9.9-4 9.3-9.1z"/>',
  trash: '<path d="M3.5 6.5h17"/><path d="M8.5 6.5V4.2h7v2.3"/><path d="M6 6.5l.9 13.3h10.2L18 6.5"/>',
  plus: '<path d="M12 5.2v13.6"/><path d="M5.2 12h13.6"/>',
  check: '<path d="M20 6.5L9.2 17.3 4 12.1"/>',
  x: '<path d="M18.2 5.8L5.8 18.2"/><path d="M5.8 5.8l12.4 12.4"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 21v-1.2a7.5 7.5 0 0 1 15 0V21"/>',
  sliders: '<path d="M4 7h10"/><path d="M18 7h2"/><circle cx="16" cy="7" r="2"/><path d="M4 17h5"/><path d="M13 17h7"/><circle cx="11" cy="17" r="2"/>',
  list: '<path d="M8.5 6.5h12"/><path d="M8.5 12h12"/><path d="M8.5 17.5h12"/><path d="M4 6.5h.01"/><path d="M4 12h.01"/><path d="M4 17.5h.01"/>',
  activity: '<path d="M22 12h-4.2l-2.8 8.4L9 3.6 6.2 12H2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3.2 12h17.6"/><path d="M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z"/>',
  key: '<circle cx="7.5" cy="15.5" r="3.6"/><path d="M10.2 12.8L20 3"/><path d="M17.2 5.8l2.6 2.6"/><path d="M14.6 8.4l2.6 2.6"/>',
  logout: '<path d="M9.5 21H5.2a2.2 2.2 0 0 1-2.2-2.2V5.2A2.2 2.2 0 0 1 5.2 3h4.3"/><path d="M16 16.5l4.5-4.5L16 7.5"/><path d="M20.5 12H9.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.8V12l3.4 2"/>',
  search: '<circle cx="10.8" cy="10.8" r="7.2"/><path d="M16.2 16.2L21 21"/>',
  arrow: '<path d="M4.5 12h14"/><path d="M13 6.5l5.5 5.5L13 17.5"/>',
  alert: '<path d="M12 3.2l9 15.6H3L12 3.2z"/><path d="M12 9.4v4.2"/><path d="M12 16.6h.01"/>',
  server: '<rect x="2.8" y="3.2" width="18.4" height="7" rx="2"/><rect x="2.8" y="13.8" width="18.4" height="7" rx="2"/><path d="M6.5 6.7h.01"/><path d="M6.5 17.3h.01"/>',
  external: '<path d="M18 13.2v6.3a2 2 0 0 1-2 2H4.8a2 2 0 0 1-2-2V8.3a2 2 0 0 1 2-2h6.3"/><path d="M15 2.8h6.2v6.2"/><path d="M10.5 13.5L21 3"/>',
  folder: '<path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h4l2 2.6h7.6A2.2 2.2 0 0 1 21 9.8v8A2.2 2.2 0 0 1 18.8 20H5.2A2.2 2.2 0 0 1 3 17.8V7.2z"/>',
  inbox: '<path d="M21 12.5V18a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18v-5.5"/><path d="M3 12.5l2.8-7A2 2 0 0 1 7.7 4h8.6a2 2 0 0 1 1.9 1.5l2.8 7"/><path d="M3 12.5h5l1.3 2.4h5.4L16 12.5h5"/>',
  lock: '<rect x="4.2" y="10.2" width="15.6" height="10.4" rx="2.4"/><path d="M8 10.2V7.4a4 4 0 0 1 8 0v2.8"/><path d="M12 14.4v2.4"/>',
  flag: '<path d="M5.4 21V3.4"/><path d="M5.4 4.4h12.4l-2.5 4.3 2.5 4.3H5.4z"/>',
  users: '<circle cx="9" cy="8" r="3.6"/><path d="M2.8 20.5v-1a6.2 6.2 0 0 1 12.4 0v1"/><path d="M16.5 4.6a3.6 3.6 0 0 1 0 6.9"/><path d="M17.6 14.6a6.2 6.2 0 0 1 3.6 5.9"/>',
  download: '<path d="M12 3.5v11.5"/><path d="M7.4 10.6L12 15.2l4.6-4.6"/><path d="M4 20.5h16"/>',
};

function ic(name, size = 16, cls = '') {
  const p = PATHS[name] || PATHS.layers;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

const LOGO = `<svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
  <rect x="1" y="1" width="30" height="30" rx="8.5" fill="rgba(107,140,255,.1)" stroke="rgba(107,140,255,.32)"/>
  <path d="M16 7.2l7.6 4.3v8.9L16 24.8l-7.6-4.4v-8.9L16 7.2z" stroke="#8fa8ff" stroke-width="1.6" stroke-linejoin="round"/>
  <path d="M8.4 11.5L16 15.9l7.6-4.4M16 15.9v8.9" stroke="#3ddc97" stroke-width="1.6" stroke-linejoin="round"/>
</svg>`;

/* ------------------------------ 工具 ------------------------------ */
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fromNow(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

function initials(email, name) {
  const src = (name || email || '?').trim();
  return esc(src.slice(0, 1).toUpperCase());
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || `请求失败（${res.status}）`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function toast(msg, type = 'ok') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `${ic(type === 'ok' ? 'check' : 'alert', 15)}<div>${esc(msg)}</div>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .25s, transform .25s';
    el.style.opacity = '0';
    el.style.transform = 'translateX(10px)';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function openModal({ title, body, footer = '', width = 470, onMount }) {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'overlay';
  overlay.innerHTML = `
    <div class="modal" style="max-width:${width}px" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${esc(title)}</h3>
        <button class="btn btn-ghost btn-icon" data-close aria-label="关闭">${ic('x', 15)}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
    </div>`;
  root.appendChild(overlay);
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-close]')) close();
  });
  if (onMount) onMount(overlay.querySelector('.modal'), close);
  return close;
}

function confirmDialog({ title, desc, confirmText = '确认', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(val);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish(false); };
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `
      <div class="modal" style="max-width:440px" role="dialog" aria-modal="true">
        <div class="modal-head"><h3>${esc(title)}</h3></div>
        <div class="modal-body"><p style="color:var(--text-2);font-size:13px;line-height:1.7">${esc(desc)}</p></div>
        <div class="modal-foot">
          <button class="btn" data-close>取消</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>
        </div>
      </div>`;
    document.getElementById('modal-root').appendChild(overlay);
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-close]')) return finish(false);
      if (e.target.closest('[data-ok]')) return finish(true);
    });
  });
}

function updateMockBanner() {
  const el = document.getElementById('mock-banner');
  if (el) el.hidden = !(state.config && state.config.mockMode);
}

/* ------------------------------ 导航 ------------------------------ */
function renderNav() {
  const path = currentPath();
  const base = [
    { href: '#/', label: '首页', key: '/' },
    { href: '#/#tld', label: '域名后缀', key: 'tld' },
    { href: '#/help', label: '使用帮助', key: '/help' },
  ];
  const links = state.user
    ? [
        ...base,
        { href: '#/overview', label: '控制台', key: '/overview' },
        ...(state.user.role === 'admin' ? [{ href: '#/admin', label: '管理后台', key: '/admin' }] : []),
      ]
    : [...base, { href: '#/terms', label: '用户协议', key: '/terms' }];

  nav.innerHTML = `
    <a class="brand" href="#/">
      ${LOGO}
      <div>
        <div class="brand-name">${esc(state.config?.siteName || 'SubHub')}</div>
        <div class="brand-tag">免费二级域名</div>
      </div>
    </a>
    <nav class="nav-links">
      ${links.map((l) => `<a class="nav-link ${path === l.key ? 'is-active' : ''}" href="${l.href}">${l.label}</a>`).join('')}
      <button class="nav-link nav-btn nav-report ${path === '/report' ? 'is-active' : ''}" data-report>${ic('flag', 14)} 举报滥用</button>
    </nav>
    <div class="nav-spacer"></div>
    <div class="nav-right">
      <button class="btn btn-ghost btn-icon nav-report-m" data-report title="举报滥用">${ic('flag', 16)}</button>
      ${state.user
        ? `<a class="nav-user" href="#/account" title="账户设置">
             <span class="avatar">${initials(state.user.username || state.user.email, state.user.name)}</span>
             <span class="nav-user-name">${esc(state.user.name)}</span>
             ${state.user.role === 'admin' ? '<span class="badge-admin">ADMIN</span>' : ''}
           </a>
           <button class="btn btn-ghost btn-icon" id="nav-logout" title="退出登录">${ic('logout', 16)}</button>`
        : `<a class="btn btn-ghost" href="#/login">登录</a>
           <a class="btn btn-primary" href="#/register">免费注册</a>`}
    </div>`;

  const out = nav.querySelector('#nav-logout');
  if (out) {
    out.addEventListener('click', async () => {
      await api('/auth/logout', { method: 'POST' }).catch(() => {});
      state.user = null;
      toast('已退出登录');
      go('/');
    });
  }
}

/* ------------------------------ 路由 ------------------------------ */
function currentPath() {
  const raw = location.hash.replace(/^#/, '') || '/';
  // 兼容 #/#check 这种「首页 + 锚点」写法：锚点不参与路由
  return raw.split(/[?#]/)[0] || '/';
}

function go(path) {
  if (currentPath() === path) renderRoute();
  else location.hash = '#' + path;
}

let routeToken = 0;
async function renderRoute() {
  const token = ++routeToken;
  const path = currentPath();
  updateMockBanner();
  renderNav();

  if (!state.user && (path.startsWith('/app') || path.startsWith('/admin') || path.startsWith('/d/') || path.startsWith('/overview') || path === '/account')) {
    sessionStorage.setItem('sh_after_login', path);
    go('/login');
    return;
  }
  // 管理员重置密码 / 临时密码：未改密前强制停留在改密页（服务端同样拦截业务接口）
  if (state.user?.mustChangePassword) {
    renderForcePassword();
    return;
  }
  if (state.user && (path === '/login' || path === '/register')) {
    go('/overview');
    return;
  }

  try {
    if (path === '/') return renderLanding();
    if (path === '/login') return renderAuth('login');
    if (path === '/register') return renderAuth('register');
    if (path === '/overview') return await renderOverview(token);
    if (path === '/app') return await renderDashboard(token);
    if (path.startsWith('/d/')) return await renderDomainDetail(token);
    if (path === '/account') return renderAccount();
    if (path === '/help') return renderHelp();
    if (path === '/report') return renderReport();
    if (path === '/admin') return await renderAdmin(token, 'overview');
    if (path === '/admin/requests') return await renderAdmin(token, 'requests');
    if (path === '/admin/users') return await renderAdmin(token, 'users');
    if (path === '/admin/settings') return await renderAdmin(token, 'settings');
    if (path === '/admin/logs') return await renderAdmin(token, 'logs');
    if (path === '/admin/reports') return await renderAdmin(token, 'reports');
    if (path === '/terms') return renderTerms();
    view.innerHTML = notFound();
  } catch (err) {
    view.innerHTML = `<div class="wrap" style="padding-top:60px"><div class="card card-pad">
      <h2 style="font-size:16px;margin-bottom:8px">页面加载失败</h2>
      <p style="color:var(--muted);font-size:13px">${esc(err.message)}</p>
    </div></div>`;
  }
}

function renderForcePassword() {
  const u = state.user || {};
  view.innerHTML = `
  <div class="auth-wrap">
    <div class="auth-card card">
      <div class="auth-head">
        <h2>请修改临时密码</h2>
        <p>该账号的密码已被管理员重置，修改后才能继续使用 SubHub。</p>
      </div>
      <form id="fp-form">
        <div class="field">
          <label class="field-label" for="fp-cur">当前临时密码</label>
          <input class="input" id="fp-cur" type="password" autocomplete="current-password" required />
        </div>
        <div class="field">
          <label class="field-label" for="fp-new">新密码（至少 8 位）</label>
          <input class="input" id="fp-new" type="password" autocomplete="new-password" required />
        </div>
        <div class="field">
          <label class="field-label" for="fp-new2">确认新密码</label>
          <input class="input" id="fp-new2" type="password" autocomplete="new-password" required />
        </div>
        <div id="fp-error" style="display:none;margin-bottom:12px" class="alert alert-warn">${ic('alert', 15)}<span></span></div>
        <button class="btn btn-primary btn-block" type="submit" id="fp-submit">修改密码并继续</button>
      </form>
      <div class="auth-switch" style="display:flex;justify-content:center;gap:14px;margin-top:14px">
        <span>${esc(u.email || '')}</span>
        <a href="#/" data-side-logout>退出登录</a>
      </div>
    </div>
  </div>`;

  const form = view.querySelector('#fp-form');
  const errBox = view.querySelector('#fp-error');
  const btn = view.querySelector('#fp-submit');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    const cur = view.querySelector('#fp-cur').value;
    const pwd = view.querySelector('#fp-new').value;
    const pwd2 = view.querySelector('#fp-new2').value;
    if (pwd.length < 8) { errBox.style.display = 'flex'; errBox.querySelector('span').textContent = '新密码至少 8 位'; return; }
    if (pwd !== pwd2) { errBox.style.display = 'flex'; errBox.querySelector('span').textContent = '两次输入的新密码不一致'; return; }
    btn.disabled = true;
    try {
      const r = await api('/me/profile', { method: 'PATCH', body: { currentPassword: cur, password: pwd } });
      state.user = r.user;
      toast('密码已修改');
      go(state.user.role === 'admin' ? '/admin' : '/app');
    } catch (err) {
      errBox.style.display = 'flex';
      errBox.querySelector('span').textContent = err.message;
      btn.disabled = false;
    }
  });
}

function notFound() {
  return `<div class="wrap"><div class="empty" style="padding-top:100px">
    ${ic('search', 34)}<h4>页面不存在</h4><p><a href="#/" style="color:var(--accent-2)">返回首页</a></p>
  </div></div>`;
}

/* ------------------------------ 首页 ------------------------------ */
function renderLanding() {
  const cfg = state.config || { zones: [], siteName: 'SubHub', recordTypes: ['A', 'AAAA', 'CNAME', 'TXT'] };
  const zones = cfg.zones.filter((z) => z.enabled);
  const stats = cfg.stats || { subdomains: 0, active: 0, users: 0 };
  const primaryZone = zones[0];
  const quota = cfg.maxPerUser || 10;
  // 页脚显示当前访问的域名，避免配置里残留旧地址
  const host = location.host || String(cfg.publicUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, '');

  view.innerHTML = `
  <div class="wrap">
    <section class="hero">
      <div>
        <span class="eyebrow"><span class="pulse"></span> 免费二级域名 · 即时生效</span>
        <h1>免费二级域名<br /><em>注册即可使用</em></h1>
        <p class="hero-lead">
          每人可免费申请 <strong>${quota} 个</strong>二级域名，绑定你自己的服务器、博客或项目。
          不需要信用卡，不限解析次数，随时可改指向或删除。
        </p>
        <div class="hero-actions">
          <a class="btn btn-primary btn-lg" href="#/register">免费注册，领取 ${quota} 个域名</a>
          <a class="btn btn-lg btn-ghost" href="#/#check">查询可用前缀</a>
        </div>
        <div class="hero-stats">
          <div class="hero-stat"><div class="n">${stats.subdomains}<span> 个</span></div><div class="k">已注册域名</div></div>
          <div class="hero-stat"><div class="n">${stats.active}<span> 个</span></div><div class="k">正在解析</div></div>
          <div class="hero-stat"><div class="n">${stats.users}<span> 人</span></div><div class="k">注册用户</div></div>
        </div>
        <div class="hero-trust">
          <span>${ic('check', 13)} 无需信用卡</span>
          <span>${ic('check', 13)} 不限解析次数</span>
          <span>${ic('check', 13)} 支持 A / AAAA / CNAME / TXT</span>
        </div>
      </div>

      <div class="card check-card">
        <div class="check-body">
          <div class="check-title">
            ${ic('search', 15)}
            <span>检查域名可用性</span>
            <span class="spacer"></span>
            ${cfg.mockMode ? '<span class="badge badge-pending"><span class="dot"></span>演示</span>' : '<span class="badge badge-active"><span class="dot"></span>实时</span>'}
          </div>
          <div class="check-row">
            <div class="input-group">
              <input class="input" id="q-label" placeholder="yourname" autocomplete="off" spellcheck="false" maxlength="40" />
              <span class="input-suffix" id="q-suffix">.${esc(primaryZone?.domain || 'example.com')}</span>
            </div>
            <button class="btn btn-primary btn-lg" id="q-btn">${ic('search', 15)} 检查</button>
          </div>
          <div class="check-result" id="q-result">${ic('globe', 15)}<span>输入前缀，即时检查是否可用</span></div>
          ${zones.length > 1
            ? `<div class="zone-list">${zones.map((z, i) => `<button class="zone-chip ${i === 0 ? 'is-active' : ''}" data-zone-chip="${esc(z.domain)}">*.${esc(z.domain)}</button>`).join('')}</div>`
            : `<div class="check-foot">可用后缀 <span class="mono">*.${esc(primaryZone?.domain || '')}</span></div>`}
        </div>
      </div>
    </section>

    <section class="section" style="padding:6px 0 0">
      <div class="quota-grid">
        <div class="quota-card">
          <div class="quota-n">${quota}<span> 个</span></div>
          <div class="quota-k">免费额度</div>
          <p>注册账号即得，不花钱、不需要信用卡，也不会自动扣费。</p>
        </div>
        <div class="quota-card">
          <div class="quota-n">0<span> 元</span></div>
          <div class="quota-k">长期免费</div>
          <p>申请、解析、修改指向、删除全部免费，没有隐藏套餐。</p>
        </div>
        <div class="quota-card">
          <div class="quota-n">1<span> 分钟</span></div>
          <div class="quota-k">解析生效</div>
          <p>提交后自动写入 DNS，通常一分钟内全球生效。</p>
        </div>
      </div>
    </section>

    <section class="section" style="padding:52px 0 40px">
      <div class="section-head">
        <div class="kicker">Why us</div>
        <h2>为什么选择这里</h2>
        <p>简单、快速、够用的二级域名分发服务。</p>
      </div>
      <div class="feature-grid">
        <div class="feature">
          <div class="feature-ico">${ic('zap', 17)}</div>
          <h4>完全免费</h4>
          <p>每人 ${quota} 个免费额度，注册即用，不用绑定支付方式。</p>
        </div>
        <div class="feature">
          <div class="feature-ico">${ic('clock', 17)}</div>
          <h4>即时生效</h4>
          <p>提交后立即写入 DNS 区域，多数地区一分钟内即可访问。</p>
        </div>
        <div class="feature">
          <div class="feature-ico">${ic('sliders', 17)}</div>
          <h4>解析自由配置</h4>
          <p>支持 A、AAAA、CNAME、TXT，随时改指向，指向自己的服务器即可。</p>
        </div>
        <div class="feature">
          <div class="feature-ico">${ic('shield', 17)}</div>
          <h4>稳定可控</h4>
          <p>记录实时对账，写入异常会标注原因，可一键重试补齐。</p>
        </div>
      </div>
    </section>

    <section class="section" style="padding-top:6px">
      <div class="section-head">
        <div class="kicker">Get started</div>
        <h2>三步拿到你的域名</h2>
      </div>
      <div class="steps">
        <div class="step">
          <div class="step-n">STEP 01</div>
          <h4>注册并登录</h4>
          <p>用统一账号登录，不需要绑定手机号。</p>
        </div>
        <div class="step">
          <div class="step-n">STEP 02</div>
          <h4>选前缀填指向</h4>
          <p>A 记录填服务器 IP，CNAME 填目标域名，几秒钟完成。</p>
        </div>
        <div class="step">
          <div class="step-n">STEP 03</div>
          <h4>等待解析生效</h4>
          <p>状态变为「生效中」即可访问，随时可改指向或删除。</p>
        </div>
      </div>
    </section>

    <section class="section" id="tld" style="padding-top:6px">
      <div class="section-head">
        <div class="kicker">Suffixes</div>
        <h2>可用的域名后缀</h2>
        <p>选一个顺眼的后缀，前缀自己起。</p>
      </div>
      <div class="tld-grid">
        ${zones.length ? zones.map((z, i) => `
        <div class="tld-card">
          <div class="tld-top tld-${'abcdef'[i % 6]}">.${esc(z.domain)}</div>
          <div class="tld-body">
            <div class="n">免费申请 · ${quota} 个额度</div>
            <div class="d">A / AAAA / CNAME / TXT</div>
          </div>
        </div>`).join('') : `
        <div class="tld-card" style="grid-column:1/-1">
          <div class="tld-top tld-a">待配置</div>
          <div class="tld-body"><div class="n">管理员还没有配置根域名</div><div class="d">稍后再来看看</div></div>
        </div>`}
      </div>
    </section>

    <section class="section" style="padding-top:6px">
      <div class="section-head">
        <div class="kicker">FAQ</div>
        <h2>常见问题</h2>
      </div>
      <div class="faq-list">
        <details class="faq"><summary>真的完全免费吗？</summary><p>是的。注册、申请、解析、修改指向都不收费，也不需要绑定信用卡或支付方式。</p></details>
        <details class="faq"><summary>一个人可以申请几个？</summary><p>每个账号默认 ${quota} 个免费额度。删除不用的域名后，额度会立即释放，可以重新申请。</p></details>
        <details class="faq"><summary>支持哪些解析记录？</summary><p>支持 A、AAAA、CNAME、TXT 四种，覆盖建站、博客、API、域名验证等常见场景。</p></details>
        <details class="faq"><summary>可以绑定自己的服务器吗？</summary><p>可以。A 记录填写你的服务器 IP，CNAME 填写目标域名，保存后自动生效。</p></details>
        <details class="faq"><summary>域名可以长期使用吗？</summary><p>只要不违规、不删除，就会一直有效。长期闲置或被举报违规的域名可能被回收。</p></details>
      </div>
    </section>

    <footer class="footer">
      <div class="footer-inner">
        <span>${esc(cfg.siteName)} · 免费二级域名</span>
        <span class="spacer"></span>
        <a href="#" data-report>举报滥用</a>
        <span class="dot-sep">·</span>
        <a href="#/terms" data-terms>使用条款</a>
        <span class="dot-sep">·</span>
        <span class="mono" style="font-size:11px">${esc(host)}</span>
      </div>
    </footer>
  </div>`;

  const suffix = view.querySelector('#q-suffix');
  const input = view.querySelector('#q-label');
  const result = view.querySelector('#q-result');
  let currentZone = primaryZone?.domain || '';

  view.querySelectorAll('[data-zone-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      currentZone = chip.dataset.zoneChip;
      suffix.textContent = `.${currentZone}`;
      view.querySelectorAll('[data-zone-chip]').forEach((c) => c.classList.toggle('is-active', c === chip));
    });
  });

  async function check() {
    const label = input.value.trim().toLowerCase();
    if (!label) { input.focus(); return; }
    result.className = 'check-result';
    result.innerHTML = `${ic('clock', 15, 'spin')}<span>正在检查 <span class="mono">${esc(label)}.${esc(currentZone)}</span> …</span>`;
    try {
      const r = await api('/public/check', { method: 'POST', body: { label, zone: currentZone } });
      if (r.available) {
        result.className = 'check-result ok';
        result.innerHTML = `${ic('check', 16)}<div><span class="mono">${esc(r.fqdn)}</span> 可用 —— ${esc(r.priceHint || '现在就可以申请')}</div>`;
      } else {
        result.className = 'check-result bad';
        result.innerHTML = `${ic('x', 16)}<div><span class="mono">${esc(r.fqdn || label)}</span> 不可用 —— ${esc(r.reason || '已被占用')}</div>`;
      }
    } catch (err) {
      result.className = 'check-result bad';
      result.innerHTML = `${ic('alert', 16)}<div>${esc(err.message)}</div>`;
    }
  }

  view.querySelector('#q-btn')?.addEventListener('click', check);
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });

  view.querySelectorAll('[data-terms]').forEach((el) => el.addEventListener('click', (e) => {
    e.preventDefault();
    go('/terms');
  }));

  if (location.hash.includes('tld')) {
    setTimeout(() => document.getElementById('tld')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  }
  if (location.hash.includes('check')) setTimeout(() => input?.focus(), 200);
}

/* 举报滥用：公开表单，不需要登录 */
/* 举报表单：弹窗与独立页面共用 */
function reportFormHTML(prefill = '') {
  return `
    <div class="form-grid">
      <div class="field">
        <label class="field-label" for="rp-fqdn">违规域名</label>
        <input class="input" id="rp-fqdn" placeholder="bad.${esc(state.config?.zones?.[0]?.domain || 'example.com')}" value="${esc(prefill)}" />
      </div>
      <div class="field">
        <label class="field-label" for="rp-reason">举报类型</label>
        <select class="input" id="rp-reason">
          <option value="">请选择</option>
          <option>钓鱼欺诈</option>
          <option>违法违规内容</option>
          <option>侵权盗版</option>
          <option>垃圾广告</option>
          <option>恶意软件</option>
          <option>其他</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="rp-detail">具体情况<span class="field-hint">（选填，便于我们核查）</span></label>
        <textarea class="input" id="rp-detail" rows="3" maxlength="1000" placeholder="页面内容、发生时间、相关链接等"></textarea>
      </div>
      <div class="field">
        <label class="field-label" for="rp-contact">联系方式<span class="field-hint">（选填）</span></label>
        <input class="input" id="rp-contact" placeholder="邮箱或其他联系方式" maxlength="120" />
      </div>
    </div>`;
}

function bindReportForm(root, onDone) {
  const msg = root.querySelector('#rp-msg');
  const showMsg = (text) => {
    if (!msg) return;
    msg.style.display = 'flex';
    const span = msg.querySelector('span');
    if (span) span.textContent = text;
  };
  const btn = root.querySelector('#rp-send');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const fqdn = root.querySelector('#rp-fqdn').value.trim();
    const reason = root.querySelector('#rp-reason').value;
    if (msg) msg.style.display = 'none';
    if (!fqdn) { root.querySelector('#rp-fqdn').focus(); return; }
    if (!reason) { showMsg('请选择举报类型'); return; }
    btn.disabled = true;
    btn.textContent = '提交中…';
    try {
      const r = await api('/public/report', {
        method: 'POST',
        body: {
          fqdn,
          reason,
          detail: root.querySelector('#rp-detail').value,
          contact: root.querySelector('#rp-contact').value,
        },
      });
      onDone?.(r);
    } catch (err) {
      showMsg(err.message);
      btn.disabled = false;
      btn.textContent = '提交举报';
    }
  });
}

function openReportDialog(prefill = '') {
  openModal({
    title: '举报滥用',
    width: 500,
    body: `${reportFormHTML(prefill)}
      <div id="rp-msg" class="alert alert-warn" style="display:none">${ic('alert', 15)}<span></span></div>`,
    footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="rp-send">提交举报</button>`,
    onMount(root, close) {
      bindReportForm(root, (r) => {
        close();
        toast(r?.message || '已收到举报，感谢反馈');
      });
    },
  });
}

/* 独立举报页：左边栏进得来，也能直接分享链接 */
function renderReport() {
  view.innerHTML = `
  <div class="wrap" style="max-width:760px;padding-top:44px;padding-bottom:70px">
    <h1 class="ov-title">举报滥用</h1>
    <p class="ov-sub">发现有人用本站域名发布违规内容，在这里提交即可，不需要登录。</p>

    <div class="card" style="margin-top:20px">
      <div class="card-head">
        <h3>${ic('flag', 15)} 举报表单</h3>
        <span class="spacer"></span>
        <span class="card-sub">24 小时内核查</span>
      </div>
      <div class="card-pad">
        <div id="rp-msg" class="alert alert-warn" style="display:none">${ic('alert', 15)}<span></span></div>
        <div id="rp-form" style="margin-top:4px"></div>
        <div style="display:flex;justify-content:flex-end;margin-top:18px">
          <button class="btn btn-primary" id="rp-send">提交举报</button>
        </div>
      </div>
    </div>

    <div class="help-card" style="margin-top:16px">
      <h3>${ic('shield', 16)} 我们会怎么处理</h3>
      <ul>
        <li>收到举报后 24 小时内核查域名当前内容。</li>
        <li>确认违规的，先暂停解析，再通知持有人限期整改。</li>
        <li>涉及诈骗、赌博、色情等严重违规的，直接删除且不予恢复。</li>
      </ul>
    </div>
  </div>`;

  view.querySelector('#rp-form').innerHTML = reportFormHTML();
  bindReportForm(view, (r) => {
    toast(r?.message || '已收到举报，感谢反馈');
    const form = view.querySelector('#rp-form');
    form.innerHTML = reportFormHTML();
  });
}

/* ------------------------------ 使用帮助 ------------------------------ */
function renderHelp() {
  const zone = state.config?.zones?.find((z) => z.enabled)?.domain || 'your-domain.com';
  const quota = state.config?.maxPerUser || 10;
  view.innerHTML = `
  <div class="wrap" style="max-width:1000px;padding-top:44px;padding-bottom:70px">
    <h1 class="ov-title">使用帮助</h1>
    <p class="ov-sub">从申请到解析生效，常见问题都在这里。</p>

    <div class="help-grid" style="margin-top:22px">
      <div class="help-card">
        <h3>${ic('plus', 16)} 申请一个子域名</h3>
        <ol>
          <li>登录后进入「控制台 → 注册域名」。</li>
          <li>填写前缀（如 <span class="mono">blog</span>），后缀选 <span class="mono">.${esc(zone)}</span>。</li>
          <li>记录类型选 A（填服务器 IP）或 CNAME（填目标域名）。</li>
          <li>提交后状态变成「生效中」就可以访问了。</li>
        </ol>
      </div>

      <div class="help-card">
        <h3>${ic('sliders', 16)} 解析记录怎么填</h3>
        <ul>
          <li><b>A</b>：指向 IPv4，例如 <span class="mono">1.2.3.4</span></li>
          <li><b>AAAA</b>：指向 IPv6</li>
          <li><b>CNAME</b>：指向另一个域名，例如 <span class="mono">xxx.vercel.app</span></li>
          <li><b>TXT</b>：域名验证用，填一段文本</li>
        </ul>
        <span class="help-code">dig +short blog.${esc(zone)}
curl -I http://blog.${esc(zone)}</span>
      </div>

      <div class="help-card">
        <h3>${ic('clock', 16)} 多久生效</h3>
        <p>提交后记录会立刻写入 DNS。多数地区 1 分钟内生效，运营商缓存最长约 10 分钟。改指向后同样要等缓存过期。</p>
      </div>

      <div class="help-card">
        <h3>${ic('shield', 16)} 额度和回收</h3>
        <p>每个账号默认 ${quota} 个免费额度，删除域名后立即释放。长期闲置、无法访问或被举报违规的域名会被回收。</p>
      </div>

      <div class="help-card">
        <h3>${ic('lock', 16)} 账号与登录</h3>
        <p>本站使用统一账号登录，不单独保存密码。在认证中心退出后，这里的会话会在 1 分钟内失效。</p>
      </div>

      <div class="help-card">
        <h3>${ic('flag', 16)} 遇到问题</h3>
        <p>域名被占用、解析不生效、怀疑被冒用，都可以提交举报，附上域名和现象描述即可。</p>
        <div class="help-list"><a class="btn btn-primary" href="#/report">${ic('flag', 14)} 提交举报</a></div>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 登录 / 注册 ------------------------------ */
let turnstileToken = '';
function loadTurnstileScript(cb) {
  if (window.turnstile) { cb(); return; }
  const sc = document.createElement('script');
  sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  sc.async = true;
  sc.onload = cb;
  sc.onerror = () => toast('人机验证脚本加载失败，请刷新页面重试', 'err');
  document.head.appendChild(sc);
}

function finishAuth(user, isLogin) {
  state.user = user;
  const next = sessionStorage.getItem('sh_after_login');
  sessionStorage.removeItem('sh_after_login');
  toast(isLogin ? '欢迎回来' : '账号已创建');
  go(next || (state.user.role === 'admin' ? '/admin' : '/app'));
}

function renderTwoFactorStep(challengeToken) {
  view.innerHTML = `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="auth-head">
        <div style="display:flex;justify-content:center;margin-bottom:14px">${LOGO}</div>
        <h2>两步验证</h2>
        <p>请输入验证器 App 中的 6 位动态码，或输入一个未使用的恢复码</p>
      </div>
      <form class="form-grid" id="tf-form" novalidate>
        <div class="field">
          <label class="field-label" for="tf-code">验证码 / 恢复码</label>
          <input class="input mono" id="tf-code" placeholder="6 位数字，或 ABCD-EFGH" autocomplete="one-time-code" required />
        </div>
        <div id="tf-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit" id="tf-submit">验证并登录</button>
      </form>
      <div class="auth-switch"><a href="#/login" id="tf-back">返回重新登录</a></div>
    </div>
  </div>`;
  const form = view.querySelector('#tf-form');
  const errBox = view.querySelector('#tf-error');
  const btn = view.querySelector('#tf-submit');
  view.querySelector('#tf-back').addEventListener('click', () => renderAuth('login'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    btn.disabled = true;
    try {
      const r = await api('/auth/login/2fa', {
        method: 'POST',
        body: { challengeToken, code: view.querySelector('#tf-code').value.trim() },
      });
      finishAuth(r.user, true);
    } catch (err) {
      errBox.style.display = 'flex';
      errBox.querySelector('span').textContent = err.message;
      btn.disabled = false;
    }
  });
}

function renderAuth(mode) {
  const isLogin = mode === 'login';
  const tsKey = !isLogin ? (state.config?.turnstileSiteKey || '') : '';
  turnstileToken = '';
  view.innerHTML = `
  <div class="auth-wrap">
    <div class="card auth-card">
      <div class="auth-head">
        <div style="display:flex;justify-content:center;margin-bottom:14px">${LOGO}</div>
        <h2>${isLogin ? '登录控制台' : '创建账号'}</h2>
        <p>${isLogin ? '管理你已申请的二级域名' : '注册后即可申请属于自己的子域'}</p>
      </div>
      <form class="form-grid" id="auth-form" novalidate>
        ${isLogin ? '' : `
        <div class="field">
          <label class="field-label" for="a-name">昵称</label>
          <input class="input" id="a-name" placeholder="怎么称呼你" maxlength="30" autocomplete="nickname" />
        </div>`}
        <div class="field">
          <label class="field-label" for="a-email">邮箱</label>
          <input class="input" id="a-email" type="email" placeholder="you@example.com" autocomplete="email" required />
        </div>
        <div class="field">
          <label class="field-label" for="a-pass">密码</label>
          <input class="input" id="a-pass" type="password" placeholder="${isLogin ? '输入密码' : '至少 8 位字符'}" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required />
        </div>
        ${isLogin ? `<div style="text-align:right;margin-top:-8px"><button type="button" class="btn btn-ghost btn-sm" id="a-forgot" style="padding:0;height:auto;color:var(--muted);font-size:12px">忘记密码？</button></div>` : ''}
        ${tsKey ? `<div class="field"><label class="field-label">人机验证</label><div id="ts-widget"></div></div>` : ''}
        <div id="auth-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>
        <button class="btn btn-primary btn-lg btn-block" type="submit" id="auth-submit">${isLogin ? '登录' : '注册并进入'}</button>
      </form>
      <div class="auth-switch">
        ${isLogin
          ? '还没有账号？<a href="#/register">立即注册</a>'
          : (state.config?.allowRegister ? '已有账号？<a href="#/login">去登录</a>' : '注册暂未开放，请联系管理员')}
      </div>
    </div>
  </div>`;

  if (tsKey) {
    loadTurnstileScript(() => {
      const el = view.querySelector('#ts-widget');
      if (!el || !window.turnstile) return;
      window.turnstile.render(el, {
        sitekey: tsKey,
        callback: (tok) => { turnstileToken = tok; },
        'expired-callback': () => { turnstileToken = ''; },
        'error-callback': () => { turnstileToken = ''; },
      });
    });
  }

  const form = view.querySelector('#auth-form');
  const errBox = view.querySelector('#auth-error');
  const btn = view.querySelector('#auth-submit');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    btn.disabled = true;
    const payload = {
      email: view.querySelector('#a-email').value.trim(),
      password: view.querySelector('#a-pass').value,
      name: view.querySelector('#a-name')?.value.trim() || '',
    };
    if (!isLogin && tsKey) payload.turnstileToken = turnstileToken;
    try {
      const r = await api(isLogin ? '/auth/login' : '/auth/register', { method: 'POST', body: payload });
      if (isLogin && r.twoFactorRequired) {
        renderTwoFactorStep(r.challengeToken);
        return;
      }
      finishAuth(r.user, isLogin);
    } catch (err) {
      errBox.style.display = 'flex';
      errBox.querySelector('span').textContent = err.message;
      btn.disabled = false;
      if (!isLogin && tsKey && window.turnstile) {
        try { window.turnstile.reset(); } catch { /* ignore */ }
        turnstileToken = '';
      }
    }
  });

  view.querySelector('#a-forgot')?.addEventListener('click', () => {
    const prefill = view.querySelector('#a-email').value.trim();
    openModal({
      title: '忘记密码',
      body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">提交后管理员会在后台看到重置申请，并为你生成临时密码。管理员处理后请通过约定渠道把临时密码交给你，首次登录必须修改密码。</p>
             <div class="field"><label class="field-label">注册邮箱</label>
               <input class="input" id="fp-email" type="email" value="${esc(prefill)}" placeholder="you@example.com" /></div>
             <div class="field"><label class="field-label">备注（可选）</label>
               <input class="input" id="fp-note" maxlength="120" placeholder="例如：原邮箱无法使用 / 用户名" /></div>
             <div id="fp-out" style="margin-top:10px"></div>`,
      footer: `<button class="btn" data-close>关闭</button><button class="btn btn-primary" id="fp-send">提交申请</button>`,
      onMount(el, close) {
        el.querySelector('#fp-send').addEventListener('click', async (ev) => {
          ev.currentTarget.disabled = true;
          try {
            const r = await api('/auth/forgot-password', {
              method: 'POST',
              body: { email: el.querySelector('#fp-email').value.trim(), note: el.querySelector('#fp-note').value.trim() },
            });
            el.querySelector('#fp-out').innerHTML = `<div class="alert alert-ok" style="margin:0">${ic('check', 15)}<span>${esc(r.message || '申请已提交，请等待管理员处理')}</span></div>`;
            ev.currentTarget.hidden = true;
          } catch (err) {
            el.querySelector('#fp-out').innerHTML = `<div class="alert alert-warn" style="margin:0">${ic('alert', 15)}<span>${esc(err.message)}</span></div>`;
            ev.currentTarget.disabled = false;
          }
        });
      },
    });
  });
}

/* ------------------------------ 控制台 ------------------------------ */
const STATUS_MAP = {
  active: { cls: 'badge-active', text: '生效中' },
  pending: { cls: 'badge-pending', text: '待审核' },
  error: { cls: 'badge-error', text: '写入失败' },
  failed: { cls: 'badge-error', text: '写入失败' },
  rejected: { cls: 'badge-rejected', text: '已驳回' },
  suspended: { cls: 'badge-error', text: '已暂停' },
};

function statusBadge(status) {
  const s = STATUS_MAP[status] || { cls: 'badge-muted', text: status };
  return `<span class="badge ${s.cls}"><span class="dot"></span>${s.text}</span>`;
}

function sidebarHTML(active) {
  const pending = state.pendingCount || 0;
  const u = state.user || {};
  const item = (key, href, icon, label, count) => `
    <a class="side-item ${active === key ? 'is-active' : ''}" href="${href}">
      ${ic(icon, 16)}<span>${label}</span>
      ${count ? `<span class="side-count">${count}</span>` : ''}
    </a>`;
  return `
  <aside class="sidebar">
    <div class="side-group">
      <div class="side-title">控制台</div>
      ${item('overview', '#/overview', 'activity', '概览')}
      ${item('app', '#/app', 'folder', '我的域名')}
      ${item('new', '#/app?new=1', 'plus', '注册域名')}
      ${item('report', '#/report', 'flag', '举报滥用')}
      ${item('help', '#/help', 'inbox', '使用帮助')}
      ${item('account', '#/account', 'user', '账户安全')}
    </div>
    ${u.role === 'admin' ? `
    <div class="side-group">
      <div class="side-title">管理</div>
      ${item('overview-admin', '#/admin', 'sliders', '管理概览')}
      ${item('requests', '#/admin/requests', 'inbox', '域名审核', pending)}
      ${item('users', '#/admin/users', 'users', '用户')}
      ${item('reports', '#/admin/reports', 'flag', '举报处理', state.reportCount)}
      ${item('settings', '#/admin/settings', 'sliders', '站点设置')}
      ${item('logs', '#/admin/logs', 'list', '操作日志')}
    </div>` : ''}
    <div class="side-foot">
      <div class="side-user">
        <span class="avatar">${initials(u.username || u.email, u.name)}</span>
        <div class="side-user-meta">
          <div class="side-user-name">${esc(u.name || u.username || '用户')}</div>
          <div class="side-user-role">${u.role === 'admin' ? '管理员' : '免费用户'}</div>
        </div>
      </div>
      <button class="side-logout" data-side-logout>${ic('logout', 15)}<span>退出登录</span></button>
    </div>
  </aside>`;
}

/* ------------------------------ 概览 ------------------------------ */
async function renderOverview(token) {
  const [data, cfg] = await Promise.all([api('/me/subdomains'), api('/config')]);
  if (token !== routeToken) return;
  state.subs = data.items;
  state.quota = data.quota;
  state.config = cfg;

  const used = data.quota.used;
  const max = data.quota.max;
  const active = data.items.filter((s) => s.status === 'active').length;
  const pending = data.items.filter((s) => s.status === 'pending').length;
  const zones = cfg.zones.filter((z) => z.enabled);
  const recent = [...data.items]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 5);
  const pct = Math.min(100, Math.round((used / Math.max(1, max)) * 100));
  const name = state.user.name || state.user.username || '用户';

  view.innerHTML = `
  <div class="shell">
    ${sidebarHTML('overview')}
    <div class="main">
      <h1 class="ov-title">概览</h1>
      <p class="ov-sub">${esc(name)}，欢迎回来。可用后缀：${zones.map((z) => `<span class="mono">*.${esc(z.domain)}</span>`).join('、') || '暂未配置'}。</p>

      <div class="ov-grid">
        <div class="ov-box">
          <div class="k">${ic('folder', 14)} 已用额度</div>
          <div class="v">${used}<small>/ ${max}</small></div>
          <div class="ov-bar"><i style="width:${pct}%"></i></div>
        </div>
        <div class="ov-box"><div class="k">${ic('globe', 14)} 生效中</div><div class="v">${active}</div></div>
        <div class="ov-box"><div class="k">${ic('clock', 14)} 待审核</div><div class="v">${pending}</div></div>
        <div class="ov-box"><div class="k">${ic('server', 14)} 可用后缀</div><div class="v">${zones.length}</div></div>
      </div>

      <div class="quick-grid">
        <div class="quick" data-new-sub>
          <div class="quick-ico">${ic('plus', 18)}</div>
          <div><h4>注册新域名</h4><p>选一个前缀，填服务器 IP 或目标域名，一分钟生效。</p></div>
        </div>
        <div class="quick" data-go="/app">
          <div class="quick-ico">${ic('folder', 18)}</div>
          <div><h4>管理我的域名</h4><p>修改指向、查看状态、删除不用的子域。</p></div>
        </div>
        <div class="quick" data-go="/report">
          <div class="quick-ico">${ic('flag', 18)}</div>
          <div><h4>举报滥用</h4><p>发现钓鱼、违法或侵权内容，在这里提交给我们。</p></div>
        </div>
      </div>

      <div class="card" style="margin-top:18px">
        <div class="card-head">
          <h3>最近申请</h3><span class="spacer"></span>
          <a class="btn btn-sm" href="#/app">全部域名 ${ic('arrow', 13)}</a>
        </div>
        ${recent.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr><th class="col-domain">域名</th><th class="col-type">类型</th><th class="col-target">指向</th><th class="col-status">状态</th></tr></thead>
            <tbody>${recent.map((s) => `<tr>
              <td class="col-domain"><div class="cell-domain">${esc(s.fqdn)}</div></td>
              <td class="col-type"><span class="type-tag">${esc(s.type)}</span></td>
              <td class="col-target"><div class="mono" style="font-size:12px;color:var(--text-2);max-width:280px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.target)}</div></td>
              <td class="col-status">${statusBadge(s.status)}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>` : `<div class="empty">${ic('folder', 30)}<h4>还没有申请过域名</h4><p>点上面的「注册新域名」开始。</p></div>`}
      </div>

      <div class="report-cta" style="margin-top:18px">
        <div class="ico">${ic('shield', 17)}</div>
        <div>
          <div class="t">发现违规使用？</div>
          <div class="s">钓鱼、诈骗、侵权内容都可以直接举报，24 小时内核查。</div>
        </div>
        <div class="spacer"></div>
        <a class="btn" href="#/report">${ic('flag', 14)} 举报滥用</a>
      </div>
    </div>
  </div>`;

  view.querySelectorAll('[data-go]').forEach((el) => el.addEventListener('click', () => go(el.dataset.go)));
  view.querySelector('[data-new-sub]')?.addEventListener('click', () => openCreateModal());
}

async function renderDashboard(token) {
  const [data, cfg] = await Promise.all([api('/me/subdomains'), api('/config')]);
  if (token !== routeToken) return;
  state.subs = data.items;
  state.quota = data.quota;
  state.config = cfg;

  const zones = cfg.zones.filter((z) => z.enabled);
  const used = data.quota.used;
  const max = data.quota.max;
  const activeCount = data.items.filter((s) => s.status === 'active').length;
  const pendingCount = data.items.filter((s) => s.status === 'pending').length;

  view.innerHTML = `
  <div class="shell">
    ${sidebarHTML('app')}
    <div class="main">
      <div class="page-head">
        <div>
          <h1>我的域名</h1>
          <p>管理你在 ${zones.map((z) => esc(z.domain)).join('、') || '根域名'} 下的二级域名</p>
        </div>
        <div class="spacer"></div>
        <button class="btn btn-primary" id="new-sub">${ic('plus', 15)} 申请子域</button>
      </div>

      ${!zones.length ? `<div class="warn-strip" style="margin-bottom:18px">${ic('alert', 16)}
        <span>管理员尚未配置可用的根域名，暂时无法申请。${state.user.role === 'admin' ? ' <a href="#/admin/settings" style="color:inherit;text-decoration:underline">去配置</a>' : ''}</span></div>` : ''}

      <div class="stat-grid">
        <div class="stat">
          <div class="stat-k">${ic('folder', 13)} 已持有</div>
          <div class="stat-v">${used}<small> / ${max}</small></div>
          <div class="stat-bar"><i style="width:${Math.min(100, (used / Math.max(1, max)) * 100)}%"></i></div>
        </div>
        <div class="stat">
          <div class="stat-k">${ic('globe', 13)} 生效中</div>
          <div class="stat-v">${activeCount}</div>
        </div>
        <div class="stat">
          <div class="stat-k">${ic('clock', 13)} 待审核</div>
          <div class="stat-v">${pendingCount}</div>
        </div>
        <div class="stat">
          <div class="stat-k">${ic('server', 13)} 可用根域名</div>
          <div class="stat-v">${zones.length}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3>域名列表</h3>
          <span class="badge badge-muted">${data.items.length} 条</span>
          <span class="spacer"></span>
          <span class="card-sub">${cfg.autoApprove ? '提交后自动生效' : '提交后需管理员审核'}</span>
        </div>
        ${data.items.length ? `
        <div class="table-wrap">
          <table>
            <thead><tr>
              <th>域名</th><th>类型</th><th>指向</th><th class="col-status">状态</th><th class="col-time">更新时间</th><th class="t-actions">操作</th>
            </tr></thead>
            <tbody>
              ${data.items.map((s) => `
              <tr data-id="${s.id}">
                <td class="col-domain">
                  <a class="cell-domain cell-link" href="#/d/${s.id}">${esc(s.fqdn)}</a>
                  <div class="cell-sub">${fromNow(s.createdAt)}申请 · ${s.recordCount || 1} 条解析</div>
                </td>
                <td class="col-type"><span class="type-tag">${esc(s.type)}</span></td>
                <td class="col-target"><div class="mono" style="font-size:12px;color:var(--text-2);max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(s.target)}">${esc(s.target)}</div>
                  ${s.message ? `<div class="cell-sub" style="color:${s.status === 'pending' ? 'var(--amber)' : 'var(--rose)'}">${esc(s.message)}</div>` : ''}</td>
                <td class="col-status">${statusBadge(s.status)}${s.flagged ? `<div style="margin-top:4px"><span class="badge badge-pending" title="24 小时内收到多个来源的举报，管理员正在核实">${ic('flag', 11)} 待复核</span></div>` : ''}</td>
                <td class="col-time"><span style="color:var(--muted);font-size:12px">${fmtDate(s.updatedAt)}</span></td>
                <td class="t-actions">
                  <div class="row-actions">
                    <button class="btn btn-ghost btn-icon copy-btn" data-copy="${esc(s.fqdn)}" title="复制域名">${ic('copy', 14)}</button>
                    <a class="btn btn-ghost btn-icon" href="#/d/${s.id}" title="管理解析">${ic('sliders', 14)}</a>
                    ${s.status !== 'rejected' ? `<button class="btn btn-ghost btn-icon" data-edit="${s.id}" title="修改指向">${ic('edit', 14)}</button>` : ''}
                    <button class="btn btn-ghost btn-icon" data-del="${s.id}" title="删除">${ic('trash', 14)}</button>
                  </div>
                </td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : `
        <div class="empty">
          ${ic('folder', 32)}
          <h4>还没有子域名</h4>
          <p>点击右上角「申请子域」，几十秒后就能拿到一个可访问的地址</p>
        </div>`}
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head"><h3>使用提示</h3></div>
        <div class="card-pad" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:22px">
          <div>
            <div style="font-size:12.5px;color:var(--text-2);margin-bottom:4px;display:flex;align-items:center;gap:7px">${ic('clock', 13)} 解析生效时间</div>
            <p style="font-size:12px;color:var(--muted);line-height:1.7">新建记录通常 1 - 5 分钟生效；修改指向后需等待原 TTL 缓存过期，把 TTL 调小可加快切换。</p>
          </div>
          <div>
            <div style="font-size:12.5px;color:var(--text-2);margin-bottom:4px;display:flex;align-items:center;gap:7px">${ic('globe', 13)} A 记录还是 CNAME</div>
            <p style="font-size:12px;color:var(--muted);line-height:1.7">自有服务器用 A 记录填 IP；指向 Vercel、Netlify、Cloudflare Pages 等平台时用 CNAME 填平台给的域名。</p>
          </div>
          <div>
            <div style="font-size:12.5px;color:var(--text-2);margin-bottom:4px;display:flex;align-items:center;gap:7px">${ic('trash', 13)} 删除即回收</div>
            <p style="font-size:12px;color:var(--muted);line-height:1.7">删除后线上 DNS 记录会立即移除，域名回到公共池，其他人可以再次申请，操作不可撤销。</p>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  bindDashboard();

  // 侧栏「注册域名」用 #/app?new=1 直达新建弹窗
  if (location.hash.includes('new=1')) {
    setTimeout(() => {
      if (state.quota && state.quota.used >= state.quota.max) {
        toast(`已达配额上限（${state.quota.max} 个），删除不用的子域后再申请`, 'err');
        return;
      }
      openCreateModal();
    }, 60);
  }
}

function bindDashboard() {
  view.querySelector('#new-sub')?.addEventListener('click', () => {
    if (state.quota && state.quota.used >= state.quota.max) {
      toast(`已达配额上限（${state.quota.max} 个），删除不用的子域后再申请`, 'err');
      return;
    }
    openCreateModal();
  });
  view.querySelectorAll('[data-copy]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy);
        toast('已复制到剪贴板');
      } catch {
        toast('复制失败，请手动选择文本', 'err');
      }
    });
  });
  view.querySelectorAll('[data-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      const sub = state.subs.find((s) => s.id === b.dataset.edit);
      if (sub) openEditModal(sub);
    });
  });
  view.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const sub = state.subs.find((s) => s.id === b.dataset.del);
      if (!sub) return;
      const ok = await confirmDialog({
        title: '删除子域名',
        desc: `确定删除 ${sub.fqdn} 吗？线上 DNS 记录会一并移除，且无法恢复。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/me/subdomains/${sub.id}`, { method: 'DELETE' });
        toast('已删除');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  });
}

/* ------------------------------ 域名详情 ------------------------------ */
const SSL_MAP = {
  valid: { text: '证书有效', cls: 'ok' },
  expiring: { text: '即将到期', cls: 'warn' },
  expired: { text: '已过期', cls: 'bad' },
  mismatch: { text: '域名不匹配', cls: 'bad' },
  blocked: { text: '内网地址 · 已跳过', cls: 'muted' },
  mock: { text: '模拟模式 · 未检测', cls: 'muted' },
  none: { text: '未检测到证书', cls: 'muted' },
};

function daysText(n) {
  if (n === null || n === undefined) return '—';
  if (n < 0) return `已过期 ${Math.abs(n)} 天`;
  if (n === 0) return '今天到期';
  return `${n} 天`;
}

function sslCardHTML(ssl) {
  const m = SSL_MAP[ssl?.status] || SSL_MAP.none;
  const note = (ssl?.status === 'none' || ssl?.status === 'blocked' || ssl?.status === 'mock')
    ? esc(ssl.message || 'DNS 生效后可自动检测')
    : `${esc(ssl.issuer || '未知签发机构')}<br>${ssl.validTo ? `${fmtDate(ssl.validTo).slice(0, 10)} 到期` : ''}`;
  return `
    <div class="dtl-card">
      <div class="dtl-k">${ic('lock', 13)} SSL 证书</div>
      <div class="dtl-v">${ssl?.daysLeft === null || ssl?.daysLeft === undefined ? '—' : daysText(ssl.daysLeft)}</div>
      <div class="dtl-state ${m.cls}"><span class="dot"></span>${m.text}</div>
      <div class="dtl-note">${note}</div>
    </div>`;
}

function zoneCardHTML(zone) {
  const sample = Boolean(zone?.sample);
  const note = sample
    ? '示例数据 · 模拟模式下不读取真实到期时间'
    : (zone?.expiresAt ? `${fmtDate(zone.expiresAt).slice(0, 10)} 到期 · 由服务商自动续期` : '到期时间由服务商托管');
  return `
    <div class="dtl-card">
      <div class="dtl-k">${ic('globe', 13)} 根域名到期${sample ? ' <span class="badge badge-muted" style="font-size:10px;padding:1px 6px">示例数据</span>' : ''}</div>
      <div class="dtl-v">${sample || zone?.daysLeft === null || zone?.daysLeft === undefined ? '—' : daysText(zone.daysLeft)}</div>
      <div class="dtl-state ${sample ? 'muted' : zone?.daysLeft !== null && zone?.daysLeft < 30 ? 'warn' : 'ok'}"><span class="dot"></span>${esc(zone?.domain || '')}</div>
      <div class="dtl-note">${note}</div>
    </div>`;
}

function dnsModeCardHTML(zone, lookup) {
  const mock = zone?.mode === 'mock';
  const mode = mock ? '本地模拟' : '权威 DNS';
  const ns = (zone?.nameservers || []).slice(0, 2).join(' · ');
  const resolved = lookup?.resolved
    ? [...(lookup.a || []), ...(lookup.cname || [])].slice(0, 2).join('，')
    : '';
  return `
    <div class="dtl-card">
      <div class="dtl-k">${ic('server', 13)} 解析模式</div>
      <div class="dtl-v" style="font-size:17px">${mode}</div>
      <div class="dtl-state ${mock ? 'muted' : lookup?.resolved ? 'ok' : 'muted'}"><span class="dot"></span>${mock ? '模拟模式不查询真实解析' : lookup?.resolved ? '解析已生效' : '暂未解析'}</div>
      <div class="dtl-note">${esc(mock ? '配置真实 DNS 平台后显示实际解析结果' : (resolved || ns || '记录写入后 1 - 5 分钟生效'))}</div>
    </div>`;
}

async function renderDomainDetail(token, force = false) {
  const id = currentPath().slice('/d/'.length);
  let d;
  let cfg = state.config;
  view.innerHTML = `<div class="wrap"><div class="empty" style="padding-top:80px">
    ${ic('refresh', 30, 'spin')}<h4>${force ? '正在重新检测证书与解析' : '正在读取解析与证书'}</h4>
    <p>已缓存的结果会立即显示，首次检测最多需要几秒</p>
  </div></div>`;
  try {
    [d, cfg] = await Promise.all([
      api(`/me/subdomains/${encodeURIComponent(id)}${force ? '?refresh=1' : ''}`),
      api('/config'),
    ]);
  } catch (err) {
    if (token !== routeToken) return;
    view.innerHTML = `<div class="wrap"><div class="empty" style="padding-top:90px">
      ${ic('alert', 32)}<h4>打不开这个域名</h4><p>${esc(err.message)}</p>
      <p style="margin-top:14px"><a class="btn btn-sm" href="#/app">返回我的域名</a></p>
    </div></div>`;
    return;
  }
  if (token !== routeToken) return;
  state.config = cfg;
  state.subs = d.item ? [d.item] : state.subs;

  // 刷新检测反馈：结果未变化时也明确告知用户「已重新检测」，避免以为按钮没生效
  const fp = JSON.stringify({ ssl: d.ssl, zone: d.zone, lookup: d.lookup });
  state.detailFp = state.detailFp || {};
  const prevFp = state.detailFp[id];
  state.detailFp[id] = fp;
  if (force) {
    const stamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    setTimeout(() => {
      toast(fp === prevFp ? `已重新检测（${stamp}），未发现变化` : `已重新检测（${stamp}），结果已更新`, 'ok');
    }, 60);
  }

  const sub = d.item;
  const fqdn = sub.fqdn;
  const recs = d.records || [];
  const max = d.limits?.maxRecords || 20;
  const status = statusBadge(sub.status);

  view.innerHTML = `
  <div class="shell">
    ${sidebarHTML('app')}
    <div class="main">
      <a class="dtl-back" href="#/app">${ic('arrow', 14)} 我的域名</a>

      <div class="page-head">
        <div>
          <h1 class="dtl-title">${esc(fqdn)}</h1>
          <p>${recs.length} 条解析记录 · 创建于 ${fmtDate(sub.createdAt)}</p>
        </div>
        <div class="spacer"></div>
        <div class="dtl-actions">
          ${status}
          <button class="btn btn-sm copy-btn" data-copy="${esc(fqdn)}">${ic('copy', 14)} 复制</button>
          <a class="btn btn-sm" href="https://${esc(fqdn)}" target="_blank" rel="noopener">${ic('external', 14)} 访问</a>
          <button class="btn btn-sm" id="dtl-refresh">${ic('refresh', 14)} 刷新检测</button>
        </div>
      </div>

      ${sub.message ? `<div class="warn-strip" style="margin-bottom:16px">${ic('alert', 16)}<span>${esc(sub.message)}</span></div>` : ''}
      ${sub.flagged ? `<div class="warn-strip" style="margin-bottom:16px">${ic('flag', 16)}<span>该子域 24 小时内收到多个来源的举报，管理员正在核实（解析暂不受影响）；核实无问题后标记会自动解除。</span></div>` : ''}

      <div class="dtl-grid">
        ${sslCardHTML(d.ssl)}
        ${zoneCardHTML(d.zone)}
        ${dnsModeCardHTML(d.zone, d.lookup)}
        <div class="dtl-card">
          <div class="dtl-k">${ic('list', 13)} DNS 记录</div>
          <div class="dtl-v">${recs.length}<small> / ${max}</small></div>
          <div class="dtl-state accent"><span class="dot"></span>${esc([...new Set(recs.map((r) => r.type))].join(' · ') || '—')}</div>
          <div class="dtl-note">支持 A、AAAA、CNAME、TXT、MX</div>
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <div class="card-head">
          <h3>DNS 记录</h3>
          <span class="badge badge-muted">${recs.length} 条</span>
          <span class="spacer"></span>
          <button class="btn btn-sm btn-primary" id="add-record">${ic('plus', 14)} 添加记录</button>
        </div>
        ${recs.length ? `
        <div class="table-wrap table-scroll">
          <table>
            <thead><tr>
              <th class="col-type">类型</th><th>主机名</th><th>记录值</th><th class="col-ttl">TTL</th><th class="t-actions">操作</th>
            </tr></thead>
            <tbody>
              ${recs.map((r) => `
              <tr>
                <td><span class="type-tag">${esc(r.type)}</span></td>
                <td>
                  <div class="mono rec-host">${esc(r.host)}</div>
                  <div class="cell-sub">${esc(r.fqdn)}</div>
                </td>
                <td><div class="mono rec-value" title="${esc(r.value)}">${esc(r.value)}</div></td>
                <td><span class="rec-ttl">${r.ttl || 3600}s</span></td>
                <td class="t-actions">
                  <div class="row-actions">
                    <button class="btn btn-ghost btn-icon copy-btn" data-copy="${esc(r.value)}" title="复制记录值">${ic('copy', 14)}</button>
                    <button class="btn btn-ghost btn-icon" data-rec-edit="${r.id}" title="编辑">${ic('edit', 14)}</button>
                    <button class="btn btn-ghost btn-icon" data-rec-del="${r.id}" title="删除">${ic('trash', 14)}</button>
                  </div>
                </td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>` : `
        <div class="empty">${ic('list', 30)}<h4>还没有解析记录</h4><p>点击右上角「添加记录」，把域名指向你的服务器或部署平台</p></div>`}
      </div>

      <div class="card" style="margin-top:14px">
        <div class="card-head"><h3>接入指引</h3><span class="card-sub">以 A 记录为例</span></div>
        <div class="card-pad">
          <p style="font-size:12.5px;color:var(--text-2);line-height:1.9">
            在服务器上把站点绑定到 <b class="mono">${esc(fqdn)}</b>，然后：
          </p>
          <code class="help-code">A     @     你的服务器 IP     3600
A     www   你的服务器 IP     3600
CNAME blog  myapp.vercel.app  3600</code>
          <p style="font-size:12px;color:var(--muted);margin-top:10px;line-height:1.8">
            主机名填 <b>@</b> 表示 ${esc(fqdn)} 本身，填 <b>www</b> 表示 www.${esc(fqdn)}，填 <b>*</b> 表示所有未单独配置的子域。
          </p>
        </div>
      </div>
    </div>
  </div>`;

  view.querySelectorAll('[data-copy]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(b.dataset.copy);
        toast('已复制到剪贴板');
      } catch {
        toast('复制失败，请手动选择文本', 'err');
      }
    });
  });

  view.querySelector('#dtl-refresh')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${ic('refresh', 14, 'spin')} 检测中…`;
    toast('正在重新检测证书与解析…');
    renderDomainDetail(token, true).catch(() => renderRoute());
  });
  view.querySelector('#add-record')?.addEventListener('click', () => openRecordModal(sub, d.limits));
  view.querySelectorAll('[data-rec-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = recs.find((r) => r.id === b.dataset.recEdit);
      if (rec) openRecordModal(sub, d.limits, rec);
    });
  });
  view.querySelectorAll('[data-rec-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const rec = recs.find((r) => r.id === b.dataset.recDel);
      if (!rec) return;
      if (recs.length <= 1) {
        toast('至少要保留一条记录，如需清空请直接删除域名', 'err');
        return;
      }
      const ok = await confirmDialog({
        title: '删除解析记录',
        desc: `删除 ${rec.fqdn} 的 ${rec.type} 记录（${rec.value}）？线上解析会立即移除。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      try {
        await api(`/me/subdomains/${sub.id}/records/${rec.id}`, { method: 'DELETE' });
        toast('记录已删除');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
      }
    });
  });
}

function recordValueHint(type) {
  if (type === 'A') return '填写服务器公网 IPv4，例如 1.2.3.4';
  if (type === 'AAAA') return '填写服务器 IPv6，例如 2001:db8::1';
  if (type === 'CNAME') return '填写目标域名，例如 myapp.vercel.app';
  if (type === 'MX') return '优先级 + 邮件服务器，例如 10 mail.example.com';
  return '任意文本，例如 google-site-verification=xxx';
}

function recordPlaceholder(type) {
  if (type === 'A') return '1.2.3.4';
  if (type === 'AAAA') return '2001:db8::1';
  if (type === 'CNAME') return 'myapp.vercel.app';
  if (type === 'MX') return '10 mail.example.com';
  return '验证字符串';
}

function openRecordModal(sub, limits, rec) {
  const fqdn = sub.fqdn;
  const editing = Boolean(rec);
  const types = limits?.recordTypes || ['A', 'AAAA', 'CNAME', 'TXT', 'MX'];
  const ttls = [60, 300, 600, 1800, 3600, 7200, 86400];

  openModal({
    title: editing ? '编辑 DNS 记录' : '添加 DNS 记录',
    width: 520,
    body: `
      <div class="form-row">
        <div class="field">
          <label class="field-label">记录类型</label>
          <select class="select" id="r-type">
            ${types.map((t) => `<option value="${t}" ${editing && rec.type === t ? 'selected' : ''}>${t} · ${t === 'A' ? 'IPv4 地址' : t === 'AAAA' ? 'IPv6 地址' : t === 'CNAME' ? '指向另一个域名' : t === 'MX' ? '邮件服务器' : '文本'}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label">TTL</label>
          <select class="select" id="r-ttl">
            ${ttls.map((v) => `<option value="${v}" ${(editing ? rec.ttl : 3600) === v ? 'selected' : ''}>${v} 秒</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label class="field-label">主机名</label>
        <div class="input-group">
          <input class="input" id="r-host" placeholder="@ 表示根域名，或填 www、*" autocomplete="off" spellcheck="false" value="${esc(editing ? rec.host : '@')}" />
          <span class="input-suffix" id="r-suffix">.${esc(fqdn)}</span>
        </div>
        <span class="field-hint">@ 表示 ${esc(fqdn)} 本身；www 表示 www.${esc(fqdn)}</span>
      </div>
      <div class="field">
        <label class="field-label">记录值</label>
        <input class="input" id="r-value" placeholder="${recordPlaceholder(editing ? rec.type : 'A')}" autocomplete="off" spellcheck="false" value="${esc(editing ? rec.value : '')}" />
        <span class="field-hint" id="r-hint">${recordValueHint(editing ? rec.type : 'A')}</span>
      </div>
      <div class="preview-line" id="r-preview">${esc(editing && rec.host !== '@' ? `${rec.host}.${fqdn}` : fqdn)}</div>
      <div id="r-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>`,
    footer: `<button class="btn" data-close>取消</button>
             <button class="btn btn-primary" id="r-submit">${ic('check', 14)} ${editing ? '保存修改' : '添加记录'}</button>`,
    onMount(root, close) {
      const typeEl = root.querySelector('#r-type');
      const hostEl = root.querySelector('#r-host');
      const valueEl = root.querySelector('#r-value');
      const hintEl = root.querySelector('#r-hint');
      const preview = root.querySelector('#r-preview');
      const errBox = root.querySelector('#r-error');
      const btn = root.querySelector('#r-submit');

      const syncPreview = () => {
        const h = hostEl.value.trim().toLowerCase();
        preview.textContent = !h || h === '@' ? fqdn : (h.endsWith(`.${fqdn}`) ? h : `${h}.${fqdn}`);
      };
      typeEl.addEventListener('change', () => {
        hintEl.textContent = recordValueHint(typeEl.value);
        valueEl.placeholder = recordPlaceholder(typeEl.value);
      });
      hostEl.addEventListener('input', syncPreview);
      syncPreview();

      setTimeout(() => (editing ? valueEl : hostEl).focus(), 60);

      btn.addEventListener('click', async () => {
        errBox.style.display = 'none';
        btn.disabled = true;
        const old = btn.innerHTML;
        btn.textContent = '保存中…';
        const payload = {
          type: typeEl.value,
          host: hostEl.value.trim(),
          value: valueEl.value.trim(),
          ttl: Number(root.querySelector('#r-ttl').value),
        };
        try {
          if (editing) {
            await api(`/me/subdomains/${sub.id}/records/${rec.id}`, { method: 'PATCH', body: payload });
          } else {
            await api(`/me/subdomains/${sub.id}/records`, { method: 'POST', body: payload });
          }
          close();
          toast(editing ? '记录已更新' : '记录已添加，稍等 1 - 5 分钟生效');
          renderRoute();
        } catch (err) {
          errBox.style.display = 'flex';
          errBox.querySelector('span').textContent = err.message;
          btn.disabled = false;
          btn.innerHTML = old;
        }
      });
    },
  });
}


function targetHint(type) {
  if (type === 'A') return '例如 1.2.3.4（IPv4 地址）';
  if (type === 'AAAA') return '例如 2001:db8::1（IPv6 地址）';
  if (type === 'CNAME') return '例如 myapp.vercel.app';
  return '任意文本，例如 验证字符串';
}

function openCreateModal() {
  const zones = state.config.zones.filter((z) => z.enabled);
  if (!zones.length) {
    toast('暂无可用根域名，请先让管理员配置', 'err');
    return;
  }
  const types = ['A', 'AAAA', 'CNAME', 'TXT'];
  const first = zones[0];

  openModal({
    title: '申请子域名',
    width: 500,
    body: `
      ${zones.length > 1 ? `
      <div class="form-row">
        <div class="field">
          <label class="field-label">前缀</label>
          <div class="input-group">
            <input class="input" id="m-label" placeholder="myapp" autocomplete="off" spellcheck="false" maxlength="40" />
            <span class="input-suffix" id="m-suffix">.${esc(first.domain)}</span>
          </div>
        </div>
        <div class="field">
          <label class="field-label">根域名</label>
          <select class="select" id="m-zone">
            ${zones.map((z) => `<option value="${esc(z.domain)}">${esc(z.domain)}</option>`).join('')}
          </select>
        </div>
      </div>` : `
      <div class="field">
        <label class="field-label">前缀</label>
        <div class="input-group">
          <input class="input" id="m-label" placeholder="myapp" autocomplete="off" spellcheck="false" maxlength="40" />
          <span class="input-suffix" id="m-suffix">.${esc(first.domain)}</span>
        </div>
      </div>`}
      <div class="preview-line" id="m-preview">myapp.${esc(first.domain)}</div>
      <div class="form-row">
        <div class="field">
          <label class="field-label">记录类型</label>
          <select class="select" id="m-type">
            ${types.map((t) => `<option value="${t}">${t}${t === 'A' ? ' · 指向 IPv4' : t === 'AAAA' ? ' · 指向 IPv6' : t === 'CNAME' ? ' · 指向域名' : ' · 文本'}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field-label">TTL</label>
          <select class="select" id="m-ttl">
            ${[60, 300, 600, 1800, 3600].map((v) => `<option value="${v}" ${v === 3600 ? 'selected' : ''}>${v} 秒</option>`).join('')}
          </select>
        </div>
      </div>
      <div class="field">
        <label class="field-label">指向</label>
        <input class="input" id="m-target" placeholder="${targetHint('A')}" autocomplete="off" spellcheck="false" />
        <span class="field-hint">A 记录填服务器 IP；CNAME 填目标域名（如 Vercel、Netlify 分配的地址）</span>
      </div>
      <div id="m-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>
      <p class="hint-inline">${esc(state.config.requireApprovalNote || '')}</p>`,
    footer: `<button class="btn" data-close>取消</button>
             <button class="btn btn-primary" id="m-submit">${ic('zap', 14)} 提交申请</button>`,
    onMount(el, close) {
      const labelEl = el.querySelector('#m-label');
      const zoneEl = el.querySelector('#m-zone');
      const typeEl = el.querySelector('#m-type');
      const targetEl = el.querySelector('#m-target');
      const preview = el.querySelector('#m-preview');
      const errBox = el.querySelector('#m-error');
      const btn = el.querySelector('#m-submit');

      const sync = () => {
        const zone = zoneEl ? zoneEl.value : first.domain;
        const l = labelEl.value.trim().toLowerCase() || 'myapp';
        preview.textContent = `${l}.${zone}`;
        const z = zones.find((x) => x.domain === zone);
        el.querySelector('#m-suffix').textContent = `.${zone}`;
        if (!targetEl.dataset.touched && z?.defaultTarget && typeEl.value === 'A') {
          targetEl.value = z.defaultTarget;
        }
      };
      const syncType = () => {
        targetEl.placeholder = targetHint(typeEl.value);
        if (typeEl.value !== 'A' && !targetEl.dataset.touched) targetEl.value = '';
      };

      labelEl.addEventListener('input', sync);
      zoneEl?.addEventListener('change', sync);
      typeEl.addEventListener('change', syncType);
      targetEl.addEventListener('input', () => { targetEl.dataset.touched = '1'; });
      sync();

      setTimeout(() => labelEl.focus(), 60);

      btn.addEventListener('click', async () => {
        errBox.style.display = 'none';
        btn.disabled = true;
        btn.innerHTML = `${ic('clock', 14, 'spin')} 正在写入`;
        try {
          await api('/me/subdomains', {
            method: 'POST',
            body: {
              label: labelEl.value.trim(),
              zone: zoneEl ? zoneEl.value : first.domain,
              type: typeEl.value,
              target: targetEl.value.trim(),
              ttl: Number(el.querySelector('#m-ttl').value),
            },
          });
          close();
          toast(state.config.autoApprove ? '提交成功，DNS 记录已写入' : '已提交，等待管理员审核');
          renderRoute();
        } catch (err) {
          errBox.style.display = 'flex';
          errBox.querySelector('span').textContent = err.message;
          btn.disabled = false;
          btn.innerHTML = `${ic('zap', 14)} 提交申请`;
        }
      });
    },
  });
}

function openEditModal(sub) {
  openModal({
    title: `修改 ${sub.fqdn}`,
    body: `
      <div class="field">
        <label class="field-label">记录类型</label>
        <div><span class="type-tag">${esc(sub.type)}</span> <span class="hint-inline">类型不可修改，如需更换请删除后重新申请</span></div>
      </div>
      <div class="field">
        <label class="field-label">指向</label>
        <input class="input" id="e-target" value="${esc(sub.target)}" spellcheck="false" />
      </div>
      <div class="field">
        <label class="field-label">TTL</label>
        <select class="select" id="e-ttl">
          ${[60, 300, 600, 1800, 3600].map((v) => `<option value="${v}" ${Number(sub.ttl) === v ? 'selected' : ''}>${v} 秒</option>`).join('')}
        </select>
      </div>
      <div id="e-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>`,
    footer: `<button class="btn" data-close>取消</button>
             <button class="btn btn-primary" id="e-submit">保存并同步</button>`,
    onMount(el, close) {
      const btn = el.querySelector('#e-submit');
      const errBox = el.querySelector('#e-error');
      btn.addEventListener('click', async () => {
        errBox.style.display = 'none';
        btn.disabled = true;
        btn.textContent = '同步中…';
        try {
          await api(`/me/subdomains/${sub.id}`, {
            method: 'PATCH',
            body: {
              target: el.querySelector('#e-target').value.trim(),
              ttl: Number(el.querySelector('#e-ttl').value),
            },
          });
          close();
          toast('已更新并同步到 DNS');
          renderRoute();
        } catch (err) {
          errBox.style.display = 'flex';
          errBox.querySelector('span').textContent = err.message;
          btn.disabled = false;
          btn.textContent = '保存并同步';
        }
      });
    },
  });
}

/* ------------------------------ 账户 ------------------------------ */
function renderAccount() {
  const u = state.user;
  view.innerHTML = `
  <div class="shell">
    ${sidebarHTML('account')}
    <div class="main" style="max-width:760px">
      <div class="page-head"><div><h1>账户</h1><p>修改昵称与登录密码</p></div></div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><h3>基本信息</h3></div>
          <div class="card-pad">
            <div class="kv"><span class="k">邮箱</span><span class="v">${esc(u.email)}</span></div>
            <div class="kv"><span class="k">角色</span><span class="v">${u.role === 'admin' ? '管理员' : '普通用户'}</span></div>
            <div class="kv"><span class="k">注册时间</span><span class="v">${fmtDate(u.createdAt)}</span></div>
            <div class="kv"><span class="k">上次登录</span><span class="v">${fmtDate(u.lastLoginAt)}</span></div>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>修改资料</h3></div>
          <div class="card-pad">
            <form class="form-grid" id="p-form">
              <div class="field">
                <label class="field-label" for="p-name">显示昵称</label>
                <input class="input" id="p-name" value="${esc(u.name)}" maxlength="30" />
              </div>
              <div class="form-row">
                <div class="field">
                  <label class="field-label" for="p-cur">当前密码</label>
                  <input class="input" id="p-cur" type="password" placeholder="修改密码时填写" autocomplete="current-password" />
                </div>
                <div class="field">
                  <label class="field-label" for="p-new">新密码</label>
                  <input class="input" id="p-new" type="password" placeholder="至少 8 位" autocomplete="new-password" />
                </div>
              </div>
              <div id="p-error" style="display:none" class="alert alert-warn">${ic('alert', 15)}<span></span></div>
              <div><button class="btn btn-primary" type="submit">保存修改</button></div>
            </form>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>两步验证（2FA）</h3><span class="badge ${u.twoFactorEnabled ? 'badge-active' : 'badge-muted'}">${u.twoFactorEnabled ? '已开启' : '未开启'}</span></div>
          <div class="card-pad">
            <p class="hint-inline" style="margin-bottom:10px">开启后，登录时除密码外还需输入验证器 App（Google Authenticator、1Password、Microsoft Authenticator 等）生成的 6 位动态码。管理员账号强烈建议开启；开启时会展示 8 个一次性恢复码，请妥善离线保存。</p>
            <button class="btn ${u.twoFactorEnabled ? '' : 'btn-primary'}" id="p-2fa-toggle">${ic('lock', 14)} ${u.twoFactorEnabled ? '关闭两步验证' : '开启两步验证'}</button>
          </div>
        </div>
        <div class="card">
          <div class="card-head"><h3>登录设备</h3></div>
          <div class="card-pad">
            <p class="hint-inline" style="margin-bottom:10px">怀疑账号在其它设备登录过？退出所有设备会作废该账号全部会话（包括当前浏览器），需要重新登录。</p>
            <button class="btn" id="p-logout-all">${ic('logout', 14)} 退出所有设备</button>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  view.querySelector('#p-2fa-toggle')?.addEventListener('click', async () => {
    if (!u.twoFactorEnabled) {
      let setup;
      try {
        setup = await api('/me/2fa/setup');
      } catch (err) {
        toast(err.message, 'err');
        return;
      }
      openModal({
        title: '开启两步验证',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.75">1. 在验证器 App 中「添加账号 → 输入设置密钥」，手动输入下面的密钥（类型选「基于时间」）：</p>
               <div class="alert alert-warn" style="margin:8px 0"><span>密钥：<b class="mono" style="user-select:all;font-size:14px">${esc(setup.secret)}</b></span></div>
               <p style="font-size:12px;color:var(--muted);line-height:1.7;word-break:break-all">或使用链接：<span class="mono" style="user-select:all">${esc(setup.otpauthUri)}</span></p>
               <div class="field" style="margin-top:12px"><label class="field-label">输入 App 当前显示的 6 位验证码</label>
                 <input class="input mono" id="tfa-code" maxlength="6" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" /></div>
               <div id="tfa-out" style="margin-top:8px"></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="tfa-ok">验证并开启</button>`,
        onMount(el, close) {
          el.querySelector('#tfa-ok').addEventListener('click', async (ev) => {
            ev.currentTarget.disabled = true;
            try {
              const r = await api('/me/2fa/enable', { method: 'POST', body: { code: el.querySelector('#tfa-code').value.trim() } });
              state.user = r.user;
              // 用恢复码替换弹窗内容（只展示一次）
              el.querySelector('.modal-body').innerHTML = `<div class="alert alert-warn" style="margin:0 0 12px">${ic('alert', 15)}<span>两步验证已开启。请立即保存下面 8 个一次性恢复码（每个只能用一次，用于手机丢失时登录）：</span></div>
                <div class="mono" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;user-select:all">${r.recoveryCodes.map((c) => `<span>${esc(c)}</span>`).join('')}</div>
                <p style="font-size:12px;color:var(--muted);margin-top:12px">关闭弹窗前请确认已复制保存；恢复码不会再次显示。</p>`;
              const foot = el.querySelector('.modal-foot');
              foot.innerHTML = '<button class="btn btn-primary" id="tfa-done">我已保存</button>';
              foot.querySelector('#tfa-done').addEventListener('click', () => { close(); renderRoute(); });
            } catch (err) {
              el.querySelector('#tfa-out').innerHTML = `<div class="alert alert-warn" style="margin:0">${ic('alert', 15)}<span>${esc(err.message)}</span></div>`;
              ev.currentTarget.disabled = false;
            }
          });
        },
      });
    } else {
      openModal({
        title: '关闭两步验证',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">关闭后登录只需要密码。需要验证当前密码与动态码 / 恢复码。</p>
               <div class="field"><label class="field-label">当前密码</label>
                 <input class="input" id="tfd-pass" type="password" autocomplete="current-password" /></div>
               <div class="field"><label class="field-label">动态码或恢复码</label>
                 <input class="input mono" id="tfd-code" placeholder="6 位数字，或 ABCD-EFGH" autocomplete="one-time-code" /></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-danger" id="tfd-ok">确认关闭</button>`,
        onMount(el, close) {
          el.querySelector('#tfd-ok').addEventListener('click', async (ev) => {
            ev.currentTarget.disabled = true;
            try {
              const r = await api('/me/2fa/disable', {
                method: 'POST',
                body: { password: el.querySelector('#tfd-pass').value, code: el.querySelector('#tfd-code').value.trim() },
              });
              state.user = r.user;
              close();
              toast('两步验证已关闭', 'ok');
              renderRoute();
            } catch (err) {
              toast(err.message, 'err');
              ev.currentTarget.disabled = false;
            }
          });
        },
      });
    }
  });

  view.querySelector('#p-logout-all')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: '退出所有设备', desc: '所有已登录设备（含当前浏览器）都会退出登录，确定继续？', confirmText: '全部退出', danger: true });
    if (!ok) return;
    try {
      await api('/auth/logout-all', { method: 'POST' });
      state.user = null;
      toast('已退出所有设备');
      go('/login');
    } catch (err) { toast(err.message, 'err'); }
  });

  const form = view.querySelector('#p-form');
  const errBox = view.querySelector('#p-error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.style.display = 'none';
    try {
      const r = await api('/me/profile', {
        method: 'PATCH',
        body: {
          name: view.querySelector('#p-name').value.trim(),
          currentPassword: view.querySelector('#p-cur')?.value || '',
          password: view.querySelector('#p-new')?.value || '',
        },
      });
      state.user = r.user;
      renderNav();
      toast('资料已更新');
    } catch (err) {
      errBox.style.display = 'flex';
      errBox.querySelector('span').textContent = err.message;
    }
  });
}

/* ------------------------------ 管理后台 ------------------------------ */
async function renderAdmin(token, tab) {
  if (state.user.role !== 'admin') {
    view.innerHTML = `<div class="wrap"><div class="empty" style="padding-top:100px">${ic('shield', 32)}<h4>需要管理员权限</h4></div></div>`;
    return;
  }

  const [overview, cfg, rep] = await Promise.all([
    api('/admin/overview'),
    state.config ? Promise.resolve(state.config) : api('/config'),
    api('/admin/reports').catch(() => ({ stats: { open: 0 } })),
  ]);
  if (token !== routeToken) return;
  state.config = cfg;
  state.overview = overview;
  state.pendingCount = overview.stats.pending;
  state.reportCount = rep.stats?.open || 0;

  let body = '';
  if (tab === 'overview') body = adminOverviewHTML(overview);
  else if (tab === 'requests') body = await adminRequestsHTML(token);
  else if (tab === 'users') body = await adminUsersHTML(token);
  else if (tab === 'settings') body = await adminSettingsHTML(token);
  else if (tab === 'logs') body = await adminLogsHTML(token);
  else if (tab === 'reports') body = await adminReportsHTML(token);

  view.innerHTML = `
  <div class="shell">
    ${sidebarHTML(tab === 'overview' ? 'overview-admin' : tab)}
    <div class="main">${body}</div>
  </div>`;

  if (tab === 'overview') bindAdminOverview();
  if (tab === 'requests') bindAdminRequests();
  if (tab === 'users') bindAdminUsers();
  if (tab === 'settings') bindAdminSettings();
  if (tab === 'logs') bindAdminLogs();
  if (tab === 'reports') bindAdminReports();
}

function adminOverviewHTML(o) {
  const s = o.stats;
  const modeText = o.spaceship.mode === 'live' ? '已连接' : o.spaceship.mode === 'mock' ? '模拟模式' : '未配置';
  return `
  <div class="page-head">
    <div><h1>概览</h1><p>平台运行状态与最近操作</p></div>
    <div class="spacer"></div>
    <a class="btn" href="/api/admin/export/all.json" title="导出用户、域名、日志等数据">${ic('download', 15)} 导出数据</a>
    <button class="btn" id="a-sync">${ic('refresh', 15)} 对账 DNS</button>
    <button class="btn btn-primary" id="a-new">${ic('plus', 15)} 申请子域</button>
  </div>
  <div class="stat-grid">
    <div class="stat"><div class="stat-k">${ic('users', 13)} 注册用户</div><div class="stat-v">${s.users}<small> / ${s.usersActive} 活跃</small></div></div>
    <div class="stat"><div class="stat-k">${ic('folder', 13)} 已分发</div><div class="stat-v">${s.subdomains}</div></div>
    <div class="stat"><div class="stat-k">${ic('globe', 13)} 生效中</div><div class="stat-v">${s.active}</div></div>
    <div class="stat"><div class="stat-k">${ic('clock', 13)} 待审核</div><div class="stat-v" style="color:${s.pending ? 'var(--amber)' : 'inherit'}">${s.pending}${s.flagged ? `<small> / ${s.flagged} 待复核</small>` : ''}</div></div>
  </div>
  <div class="grid-2">
    <div class="card">
      <div class="card-head"><h3>最近操作</h3><span class="spacer"></span><a class="btn btn-ghost btn-sm" href="#/admin/logs">全部</a></div>
      <div class="log-list">
        ${o.logs.length ? o.logs.map(logItemHTML).join('') : '<div class="empty" style="padding:30px">暂无日志</div>'}
      </div>
    </div>
    <div class="stack">
      <div class="card">
        <div class="card-head"><h3>DNS 服务</h3></div>
        <div class="card-pad">
          <div class="kv"><span class="k">平台</span><span class="v">${esc(o.spaceship.providerName || 'Spaceship')}</span></div>
          <div class="kv"><span class="k">模式</span><span class="v">${modeText}</span></div>
          <div class="kv"><span class="k">根域名</span><span class="v">${o.zones} 个</span></div>
          <div class="kv"><span class="k">失败记录</span><span class="v" style="color:${s.error ? 'var(--rose)' : 'inherit'}">${s.error} 条</span></div>
          <button class="btn btn-block" style="margin-top:14px" id="a-test">${ic('server', 15)} 测试连接</button>
          <div id="a-test-out" class="hint-inline" style="margin-top:9px;min-height:18px"></div>
        </div>
      </div>
      ${(o.orphans && o.orphans.length) ? `
      <div class="card">
        <div class="card-head"><h3>待清理的 DNS 残留</h3><span class="spacer"></span><span class="card-sub">${o.orphans.length} 条</span></div>
        <div class="card-pad">
          <p class="hint-inline" style="margin-bottom:10px">这些子域已从用户侧删除，但线上解析删除失败，需重试清理。</p>
          ${o.orphans.map((x) => `<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line)">
            <div style="min-width:0;flex:1">
              <div class="mono" style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.fqdn)}</div>
              <div class="cell-sub" style="white-space:normal">${esc(x.lastError || '')}</div>
            </div>
            <button class="btn btn-sm" data-orphan-retry="${x.id}">重试</button>
          </div>`).join('')}
        </div>
      </div>` : ''}
      <div class="card">
        <div class="card-head"><h3>申请状态分布</h3></div>
        <div class="card-pad" style="display:flex;flex-direction:column;gap:9px">
          ${[['生效中', s.active, 'var(--mint)'], ['待审核', s.pending, 'var(--amber)'], ['写入失败', s.error, 'var(--rose)'], ['已驳回', s.rejected, 'var(--muted)']]
            .map(([k, v, c]) => `<div style="display:flex;align-items:center;gap:9px;font-size:12.5px">
              <span style="width:6px;height:6px;border-radius:50%;background:${c}"></span>
              <span style="color:var(--text-2)">${k}</span>
              <span style="margin-left:auto;font-family:var(--mono);color:var(--text)">${v}</span>
            </div>`).join('')}
        </div>
      </div>
    </div>
  </div>`;
}

function logItemHTML(l) {
  const lvl = l.level === 'error' ? 'error' : l.level === 'warn' ? 'warn' : '';
  return `<div class="log-item ${lvl}">
    <span class="log-time">${fmtDate(l.ts).slice(5)}</span>
    <span class="log-act">${esc(l.action)}</span>
    <span class="log-detail" title="${esc(l.detail)}">${esc(l.actor)} · ${esc(l.detail)}</span>
  </div>`;
}

function bindAdminOverview() {
  view.querySelector('#a-test')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const out = view.querySelector('#a-test-out');
    btn.disabled = true;
    out.textContent = '正在连接…';
    try {
      const r = await api('/admin/spaceship/test', { method: 'POST' });
      out.innerHTML = `<span style="color:var(--mint)">连接正常${r.mock ? '（模拟模式）' : r.total !== null ? `，账号下 ${r.total} 个域名` : ''}</span>`;
    } catch (err) {
      out.innerHTML = `<span style="color:var(--rose)">${esc(err.message)}</span>`;
    }
    btn.disabled = false;
  });
  view.querySelector('#a-sync')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${ic('clock', 15, 'spin')} 对账中`;
    try {
      const r = await api('/admin/sync', { method: 'POST' });
      const extra = r.unknownCount ? `，发现 ${r.unknownCount} 条非平台记录${r.pruned ? `（已清理 ${r.pruned} 条）` : ''}` : '';
      toast(`对账完成：检查 ${r.checked} 条，修复 ${r.fixed} 条，失败 ${r.failed} 条${extra}`);
      renderRoute();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.innerHTML = `${ic('refresh', 15)} 对账 DNS`;
    }
  });
  view.querySelector('#a-new')?.addEventListener('click', () => openCreateModal());
  view.querySelectorAll('[data-orphan-retry]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      b.textContent = '清理中…';
      try {
        const r = await api(`/admin/orphans/${b.dataset.orphanRetry}/retry`, { method: 'POST' });
        toast(r.ok ? '已清理线上残留记录' : `仍然失败：${r.error}`, r.ok ? 'ok' : 'err');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
        b.textContent = '重试';
      }
    });
  });
}

async function adminRequestsHTML(token) {
  const data = await api('/admin/subdomains' + (state.adminTab !== 'all' ? `?status=${state.adminTab}` : ''));
  if (token !== routeToken) return '';
  state.adminSubs = data.items;
  const tabs = [['all', '全部'], ['pending', '待审核'], ['active', '生效中'], ['flagged', '待复核'], ['error', '写入失败'], ['suspended', '已暂停'], ['rejected', '已驳回']];
  return `
  <div class="page-head"><div><h1>域名审核</h1><p>审批用户申请、修正失败记录</p></div>
    <div class="spacer"></div>
    <a class="btn" href="/api/admin/export/subdomains.csv">${ic('download', 15)} 导出 CSV</a>
  </div>
  <div class="tabs" style="margin-bottom:16px">
    ${tabs.map(([k, label]) => `<button class="tab ${state.adminTab === k ? 'is-active' : ''}" data-tab="${k}">${label}</button>`).join('')}
  </div>
  <div class="card">
    ${data.items.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>域名</th><th>类型 / 指向</th><th>申请人</th><th class="col-status">状态</th><th class="col-time">时间</th><th class="t-actions">操作</th></tr></thead>
      <tbody>
        ${data.items.map((s) => `
        <tr>
          <td class="col-domain"><div class="cell-domain">${esc(s.fqdn)}</div><div class="cell-sub">${esc(s.zone)}</div></td>
          <td class="col-target"><span class="type-tag">${esc(s.type)}</span>
            <div class="mono" style="font-size:11.5px;color:var(--muted);margin-top:3px;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(s.target)}">${esc(s.target)}</div></td>
          <td class="col-owner"><div style="font-size:12.5px">${esc(s.ownerName || '—')}</div><div class="cell-sub">${esc(s.ownerEmail || '')}</div></td>
          <td class="col-status">${statusBadge(s.status)}${s.flagged ? `<div style="margin-top:4px"><span class="badge badge-pending" title="24 小时内 ${s.flagged.sources} 个来源举报：${esc((s.flagged.reasons || []).join(' / '))}">${ic('flag', 11)} 待复核 · ${s.flagged.sources} 来源</span></div>` : ''}${s.message ? `<div class="cell-sub" style="color:${s.status === 'pending' ? 'var(--amber)' : 'var(--rose)'};max-width:150px;white-space:normal">${esc(s.message)}</div>` : ''}</td>
          <td class="col-time"><span style="color:var(--muted);font-size:12px">${fmtDate(s.createdAt)}</span></td>
          <td class="t-actions"><div class="row-actions">
            ${s.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-approve="${s.id}">通过</button>
              <button class="btn btn-sm" data-reject="${s.id}">驳回</button>` : ''}
            ${s.status === 'error' ? `<button class="btn btn-sm" data-approve="${s.id}">${ic('refresh', 13)} 重试</button>` : ''}
            ${s.status === 'suspended' ? `<button class="btn btn-sm btn-primary" data-approve="${s.id}">恢复解析</button>` : ''}
            ${s.flagged ? `<button class="btn btn-sm btn-primary" data-unflag="${s.id}">核实无问题</button>` : ''}
            ${s.status === 'active' ? `<button class="btn btn-sm" data-suspend="${s.id}">暂停解析</button>` : ''}
            <button class="btn btn-ghost btn-icon" data-del="${s.id}" title="删除">${ic('trash', 14)}</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>` : `<div class="empty">${ic('inbox', 30)}<h4>这里没有记录</h4><p>切换上方筛选条件看看</p></div>`}
  </div>`;
}

function bindAdminRequests() {
  view.querySelectorAll('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => { state.adminTab = b.dataset.tab; renderRoute(); });
  });
  view.querySelectorAll('[data-approve]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api(`/admin/subdomains/${b.dataset.approve}/approve`, { method: 'POST' });
        toast(r.item.status === 'active' ? '已通过并写入 DNS' : `通过，但写入失败：${r.item.message}`, r.item.status === 'active' ? 'ok' : 'err');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    });
  });
  view.querySelectorAll('[data-unflag]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api(`/admin/subdomains/${b.dataset.unflag}/unflag`, { method: 'POST' });
        toast(`已解除标记${r.ignoredReports ? `，并忽略 ${r.ignoredReports} 条举报` : ''}`, 'ok');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    });
  });
  view.querySelectorAll('[data-suspend]').forEach((b) => {
    b.addEventListener('click', () => {
      const sub = (state.adminSubs || []).find((x) => x.id === b.dataset.suspend);
      openModal({
        title: '暂停解析',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">将立即移除 <b class="mono">${esc(sub ? sub.fqdn : '该子域')}</b> 的线上解析记录，并结案相关举报。</p>
               <div class="field"><label class="field-label">原因（可选，会展示给用户）</label>
                 <input class="input" id="sp-reason" placeholder="例如：涉嫌钓鱼内容，等待复核" maxlength="120" /></div>
               <div class="field"><label class="field-label">当前管理员密码</label>
                 <input class="input" id="sp-pass" type="password" autocomplete="current-password" placeholder="危险操作需输入密码确认" /></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-danger" id="sp-ok">确认暂停</button>`,
        onMount(el, close) {
          el.querySelector('#sp-ok').addEventListener('click', async (ev) => {
            const pw = el.querySelector('#sp-pass').value;
            if (!pw) { toast('请输入管理员密码', 'err'); return; }
            ev.currentTarget.disabled = true;
            try {
              await api(`/admin/subdomains/${b.dataset.suspend}/suspend`, {
                method: 'POST',
                body: { reason: el.querySelector('#sp-reason').value.trim(), password: pw },
              });
              close();
              toast('已暂停解析', 'ok');
              renderRoute();
            } catch (err) {
              toast(err.message, 'err');
              ev.currentTarget.disabled = false;
            }
          });
        },
      });
    });
  });
  view.querySelectorAll('[data-reject]').forEach((b) => {
    b.addEventListener('click', () => {
      openModal({
        title: '驳回申请',
        body: `<div class="field"><label class="field-label">驳回原因（可选，会展示给用户）</label>
               <textarea class="textarea" id="r-reason" placeholder="例如：前缀涉及品牌名，请更换"></textarea></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-danger" id="r-ok">确认驳回</button>`,
        onMount(el, close) {
          el.querySelector('#r-ok').addEventListener('click', async () => {
            try {
              await api(`/admin/subdomains/${b.dataset.reject}/reject`, {
                method: 'POST',
                body: { reason: el.querySelector('#r-reason').value.trim() },
              });
              close();
              toast('已驳回');
              renderRoute();
            } catch (err) { toast(err.message, 'err'); }
          });
        },
      });
    });
  });
  view.querySelectorAll('[data-del]').forEach((b) => {
    b.addEventListener('click', () => {
      const sub = (state.adminSubs || []).find((x) => x.id === b.dataset.del);
      openModal({
        title: '删除域名',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">将删除 <b class="mono">${esc(sub ? sub.fqdn : '该域名')}</b> 并移除全部线上解析记录，不可恢复。</p>
               <div class="field"><label class="field-label">当前管理员密码</label>
                 <input class="input" id="ad-del-pass" type="password" autocomplete="current-password" placeholder="危险操作需输入密码确认" /></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-danger" id="ad-del-ok">确认删除</button>`,
        onMount(el, close) {
          el.querySelector('#ad-del-ok').addEventListener('click', async (ev) => {
            const pw = el.querySelector('#ad-del-pass').value;
            if (!pw) { toast('请输入管理员密码', 'err'); return; }
            ev.currentTarget.disabled = true;
            try {
              await api(`/admin/subdomains/${b.dataset.del}`, { method: 'DELETE', body: { password: pw } });
              close();
              toast('已删除');
              renderRoute();
            } catch (err) {
              toast(err.message, 'err');
              ev.currentTarget.disabled = false;
            }
          });
        },
      });
    });
  });
}

async function adminUsersHTML(token) {
  const [data, preq] = await Promise.all([api('/admin/users'), api('/admin/password-requests')]);
  if (token !== routeToken) return '';
  const openReqs = (preq.items || []).filter((r) => r.status === 'open');
  return `
  <div class="page-head"><div><h1>用户</h1><p>共 ${data.items.length} 个账号 · 默认额度 ${data.defaultQuota ?? 10}</p></div></div>
  ${openReqs.length ? `
  <div class="card" style="margin-bottom:14px">
    <div class="card-head"><h3>${ic('lock', 15)} 重置密码申请</h3><span class="badge badge-pending">${openReqs.length} 条待处理</span></div>
    <div class="table-wrap"><table>
      <thead><tr><th>用户</th><th>备注</th><th>提交时间</th><th class="t-actions">操作</th></tr></thead>
      <tbody>
        ${openReqs.map((r) => `
        <tr>
          <td><div style="font-size:13px">${esc(r.userName || r.email)}</div><div class="cell-sub">${esc(r.email)}</div></td>
          <td><span style="font-size:12px;color:var(--text-2)">${esc(r.note || '—')}</span></td>
          <td><span style="color:var(--muted);font-size:12px">${fmtDate(r.createdAt)}</span></td>
          <td class="t-actions"><div class="row-actions">
            <button class="btn btn-sm btn-primary" data-pw-resolve="${r.id}" data-email="${esc(r.email)}">生成临时密码</button>
            <button class="btn btn-sm" data-pw-ignore="${r.id}">忽略</button>
          </div></td>
        </tr>`).join('')}
      </tbody>
    </table></div>
  </div>` : ''}
  <div class="card"><div class="table-wrap"><table>
    <thead><tr><th>用户</th><th>角色</th><th>子域 / 额度</th><th>状态</th><th>注册时间</th><th class="t-actions">操作</th></tr></thead>
    <tbody>
      ${data.items.map((u) => `
      <tr>
        <td><div style="display:flex;align-items:center;gap:10px">
          <span class="avatar">${initials(u.username || u.email, u.name)}</span>
          <div><div style="font-size:13px">${esc(u.name)}</div><div class="cell-sub">${esc(u.username || u.email)}</div></div>
        </div></td>
        <td>${u.role === 'admin' ? '<span class="badge badge-accent">管理员</span>' : '<span class="badge badge-muted">用户</span>'}</td>
        <td><span class="mono">${u.subCount}</span>${u.quota ? `<span class="badge badge-muted" style="margin-left:6px">${u.quota}</span>` : ''}</td>
        <td>${u.status === 'active' ? '<span class="badge badge-active"><span class="dot"></span>正常</span>' : '<span class="badge badge-rejected"><span class="dot"></span>停用</span>'}${u.mustChangePassword ? ' <span class="badge badge-pending" title="下次登录必须修改密码">需改密</span>' : ''}</td>
        <td><span style="color:var(--muted);font-size:12px">${fmtDate(u.createdAt)}</span></td>
        <td class="t-actions"><div class="row-actions">
          <button class="btn btn-sm" data-toggle="${u.id}" data-status="${u.status}" ${u.id === state.user.id ? 'disabled' : ''}>${u.status === 'active' ? '停用' : '启用'}</button>
          <button class="btn btn-sm" data-role="${u.id}" data-cur="${u.role}" ${u.id === state.user.id ? 'disabled' : ''}>${u.role === 'admin' ? '降为用户' : '设为管理员'}</button>
          <button class="btn btn-sm" data-quota="${u.id}" data-q="${u.quota || ''}">额度</button>
          <button class="btn btn-sm" data-reset="${u.id}" data-email="${esc(u.email)}">重置密码</button>
        </div></td>
      </tr>`).join('')}
    </tbody>
  </table></div></div>`;
}

function bindAdminUsers() {
  view.querySelectorAll('[data-pw-ignore]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api(`/admin/password-requests/${b.dataset.pwIgnore}/ignore`, { method: 'POST', body: {} });
        toast('已忽略该申请');
        renderRoute();
      } catch (err) { toast(err.message, 'err'); b.disabled = false; }
    });
  });
  view.querySelectorAll('[data-pw-resolve]').forEach((b) => {
    b.addEventListener('click', () => {
      openModal({
        title: '处理重置密码申请',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">将为 <b>${esc(b.dataset.email)}</b> 生成新的随机临时密码并退出其全部会话；对方首次登录后必须先修改密码。</p>
               <div id="pwr-out" style="margin-top:12px"></div>`,
        footer: `<button class="btn" data-close>关闭</button><button class="btn btn-primary" id="pwr-ok">生成并重置</button>`,
        onMount(el, close) {
          el.querySelector('#pwr-ok').addEventListener('click', async (ev) => {
            ev.currentTarget.disabled = true;
            try {
              const r = await api(`/admin/password-requests/${b.dataset.pwResolve}/resolve`, { method: 'POST', body: {} });
              el.querySelector('#pwr-out').innerHTML = `<div class="alert alert-warn" style="margin:0">${ic('alert', 15)}<span>临时密码：<b class="mono" style="user-select:all">${esc(r.password)}</b><br>请复制后通过安全渠道告知用户；对方首次登录时必须立即修改密码</span></div>`;
              ev.currentTarget.hidden = true;
              renderRoute();
            } catch (err) {
              toast(err.message, 'err');
              ev.currentTarget.disabled = false;
            }
          });
        },
      });
    });
  });
  view.querySelectorAll('[data-toggle]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api(`/admin/users/${b.dataset.toggle}`, {
          method: 'PATCH',
          body: { status: b.dataset.status === 'active' ? 'disabled' : 'active' },
        });
        toast('已更新');
        renderRoute();
      } catch (err) { toast(err.message, 'err'); }
    });
  });
  view.querySelectorAll('[data-role]').forEach((b) => {
    b.addEventListener('click', async () => {
      try {
        await api(`/admin/users/${b.dataset.role}`, {
          method: 'PATCH',
          body: { role: b.dataset.cur === 'admin' ? 'user' : 'admin' },
        });
        toast('已更新');
        renderRoute();
      } catch (err) { toast(err.message, 'err'); }
    });
  });
  view.querySelectorAll('[data-quota]').forEach((b) => {
    b.addEventListener('click', () => {
      openModal({
        title: '单独调整额度',
        body: `<div class="field"><label class="field-label">该用户最多可持有子域数（留空 = 跟随站点默认）</label>
               <input class="input" id="q-val" type="number" min="1" max="1000" value="${esc(b.dataset.q)}" /></div>`,
        footer: `<button class="btn" data-close>取消</button><button class="btn btn-primary" id="q-ok">保存</button>`,
        onMount(el, close) {
          el.querySelector('#q-ok').addEventListener('click', async () => {
            const raw = el.querySelector('#q-val').value.trim();
            try {
              await api(`/admin/users/${b.dataset.quota}`, {
                method: 'PATCH',
                body: { quota: raw === '' ? null : Number(raw) },
              });
              close();
              toast('额度已更新');
              renderRoute();
            } catch (err) { toast(err.message, 'err'); }
          });
        },
      });
    });
  });
  view.querySelectorAll('[data-reset]').forEach((b) => {
    b.addEventListener('click', () => {
      openModal({
        title: '重置用户密码',
        body: `<p style="font-size:12.5px;color:var(--text-2);line-height:1.7">将为 <b>${esc(b.dataset.email)}</b> 生成新的随机密码，退出其所有已登录设备；该用户下次登录后必须先修改密码才能继续使用。</p>
               <div id="rp-out" style="margin-top:12px"></div>`,
        footer: `<button class="btn" data-close>关闭</button><button class="btn btn-primary" id="rp-ok">生成并重置</button>`,
        onMount(el, close) {
          el.querySelector('#rp-ok').addEventListener('click', async () => {
            const btn = el.querySelector('#rp-ok');
            btn.disabled = true;
            try {
              const r = await api(`/admin/users/${b.dataset.reset}/reset-password`, { method: 'POST', body: {} });
              el.querySelector('#rp-out').innerHTML = `<div class="alert alert-warn" style="margin:0">${ic('alert', 15)}<span>临时密码：<b class="mono" style="user-select:all">${esc(r.password)}</b><br>请复制后通过安全渠道告知用户；对方首次登录时必须立即修改密码</span></div>`;
              btn.hidden = true;
            } catch (err) {
              toast(err.message, 'err');
              btn.disabled = false;
            }
          });
        },
      });
    });
  });
}

async function adminSettingsHTML(token) {
  const data = await api('/admin/settings');
  if (token !== routeToken) return '';
  const s = data.settings;
  const sp = data.spaceship || {};
  const dnsInfo = data.dns || sp;
  state.dnsMeta = dnsInfo.providers || [];
  state.settingsDraft = s;
  return `
  <div class="page-head"><div><h1>站点设置</h1><p>分发规则、根域名与保留词</p></div>
    <div class="spacer"></div>
    <button class="btn btn-primary" id="s-save">保存设置</button>
  </div>

  ${s.mockMode ? `<div class="warn-strip" style="margin-bottom:16px">${ic('alert', 16)}
    <span>当前为模拟模式（未配置 API 凭证或 MOCK_DNS=true），所有写操作只落在本地，不会影响真实 DNS。</span></div>` : ''}

  <div class="card" style="margin-bottom:14px">
    <div class="card-head">
      <h3>根域名</h3>
      <span class="card-sub">用户可申请这些域名下的子域</span>
      <span class="spacer"></span>
      <button class="btn btn-sm" id="s-fetch">${ic('external', 13)} 从服务商同步</button>
    </div>
    <div class="card-pad">
      <div class="zone-head"><span>域名</span><span>默认指向（A 记录预填）</span><span>启用</span><span></span></div>
      <div class="stack" id="zone-list" style="gap:10px">
        ${s.zones.map((z) => zoneRowHTML(z)).join('') || '<div class="hint-inline">还没有根域名，点击下方按钮添加</div>'}
      </div>
      <div style="margin-top:14px;display:flex;align-items:center;gap:14px;flex-wrap:wrap">
        <button class="btn" id="s-add-zone">${ic('plus', 14)} 添加根域名</button>
        <div id="s-fetch-out" class="hint-inline"></div>
      </div>
      <div class="field" style="margin-top:14px;max-width:320px">
        <label class="field-label">管理员密码（增加 / 删除根域名时必填）</label>
        <input class="input" id="s-zones-password" type="password" placeholder="仅修改根域名列表时需要" autocomplete="off" />
      </div>
      <label class="switch" style="margin-top:12px"><input type="checkbox" id="s-prune" ${s.pruneUnknown ? 'checked' : ''} />
        <span class="switch-track"></span>
        <span style="font-size:12.5px;color:var(--text-2)">对账时自动删除线上多出来的非平台记录（默认关闭，谨慎开启）</span></label>
    </div>
  </div>

  <div class="grid-2">
    <div class="stack">
      <div class="card">
        <div class="card-head"><h3>站点信息</h3></div>
        <div class="card-pad form-grid">
          <div class="field"><label class="field-label">站点名称</label>
            <input class="input" id="s-name" value="${esc(s.siteName)}" maxlength="40" /></div>
          <div class="field"><label class="field-label">标语</label>
            <input class="input" id="s-tagline" value="${esc(s.tagline)}" maxlength="80" /></div>
          <label class="switch"><input type="checkbox" id="s-register" ${s.allowRegister ? 'checked' : ''} />
            <span class="switch-track"></span><span style="font-size:12.5px;color:var(--text-2)">开放注册</span></label>
          <label class="switch"><input type="checkbox" id="s-paused" ${s.paused ? 'checked' : ''} />
            <span class="switch-track"></span><span style="font-size:12.5px;color:var(--text-2)">紧急暂停（停止新申请与解析写入，用于滥用应急处置）</span></label>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>分发规则</h3></div>
        <div class="card-pad form-grid">
          <label class="switch"><input type="checkbox" id="s-auto" ${s.autoApprove ? 'checked' : ''} />
            <span class="switch-track"></span>
            <span style="font-size:12.5px;color:var(--text-2)">自动通过申请（关闭则需人工审核）</span></label>
          <label class="switch"><input type="checkbox" id="s-first-review" ${s.reviewFirstSubdomain ? 'checked' : ''} />
            <span class="switch-track"></span>
            <span style="font-size:12.5px;color:var(--text-2)">新账号首个子域需人工审核（防止批量注册自动生效）</span></label>
          <div class="field"><label class="field-label">单用户可持有上限</label>
            <input class="input" id="s-max" type="number" min="1" max="100" value="${s.maxPerUser}" style="max-width:140px" /></div>
          <div class="field"><label class="field-label">风险提示（显示在申请弹窗中）</label>
            <input class="input" id="s-note" value="${esc(s.requireApprovalNote)}" maxlength="200" /></div>
        </div>
      </div>
    </div>

    <div class="stack">
      <div class="card">
        <div class="card-head"><h3>保留前缀</h3><span class="spacer"></span><span class="card-sub">逗号或换行分隔</span></div>
        <div class="card-pad">
          <textarea class="textarea" id="s-reserved" style="min-height:150px">${esc(s.reserved.join(', '))}</textarea>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>DNS 平台</h3><span class="spacer"></span><span class="card-sub">当前：${esc(dnsInfo.providerName || 'Spaceship')}</span></div>
        <div class="card-pad">
          <div class="kv"><span class="k">运行模式</span><span class="v">${
            dnsInfo.mode === 'live' ? '真实写入' : dnsInfo.mode === 'mock' ? '模拟模式' : '未配置凭证'
          }</span></div>
          <div class="kv"><span class="k">凭证来源</span><span class="v">${
            dnsInfo.source === 'encrypted'
              ? 'AES-256-GCM 加密文件'
              : dnsInfo.source === 'env'
                ? '<span style="color:var(--amber)">环境变量明文</span>'
                : '未配置'
          }</span></div>
          ${dnsInfo.error ? `<div class="conn-warn" style="margin-top:8px">${ic('alert', 12)}<span>${esc(dnsInfo.error)}</span></div>` : ''}
          <div class="field" style="margin-top:12px">
            <label class="field-label">切换平台</label>
            <select class="input" id="s-dns-provider">
              ${(dnsInfo.providers || []).map((p) => `<option value="${esc(p.id)}" ${p.id === dnsInfo.provider ? 'selected' : ''}>${esc(p.name)}${dnsInfo.configured && dnsInfo.configured[p.id] ? '（已配置）' : ''}</option>`).join('')}
            </select>
            <div class="hint-inline" id="s-dns-hint" style="margin-top:6px"></div>
          </div>
          <div id="s-dns-fields"></div>
          <p class="hint-inline" style="margin-top:8px">凭证留空表示只切换平台、不改动已保存的凭证（目标平台需已配置过）。</p>
          <div class="field" style="margin-top:12px">
            <label class="field-label">当前管理员密码（保存 / 切换平台时必填）</label>
            <input class="input" id="s-dns-password" type="password" placeholder="请输入登录密码确认" autocomplete="off" />
          </div>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button class="btn btn-primary" id="s-dns-save" style="flex:1">保存并切换</button>
            <button class="btn" id="s-test">测试连接</button>
          </div>
          <div id="s-test-out" class="hint-inline conn-out" style="margin-top:10px;min-height:18px"></div>
          <div class="kv" style="margin-top:10px"><span class="k">根域名数</span><span class="v">${s.zones.length}</span></div>
        </div>
      </div>

    </div>
  </div>`;
}

function zoneRowHTML(z) {
  return `<div class="zone-row" data-zone-row>
    <input class="input mono" data-z-domain value="${esc(z.domain)}" placeholder="example.com" />
    <input class="input mono" data-z-target value="${esc(z.defaultTarget || '')}" placeholder="默认 A 记录 IP" />
    <label class="switch" title="启用">
      <input type="checkbox" data-z-enabled ${z.enabled !== false ? 'checked' : ''} />
      <span class="switch-track"></span>
    </label>
    <button class="btn btn-ghost btn-icon" data-z-del title="移除">${ic('trash', 14)}</button>
  </div>`;
}

function bindAdminSettings() {
  const el = view;

  el.querySelector('#s-add-zone')?.addEventListener('click', () => {
    const list = el.querySelector('#zone-list');
    if (list.querySelector('.hint-inline')) list.innerHTML = '';
    const div = document.createElement('div');
    div.innerHTML = zoneRowHTML({ domain: '', defaultTarget: '', enabled: true });
    list.appendChild(div.firstElementChild);
    bindZoneRow(list.lastElementChild);
    list.lastElementChild.querySelector('[data-z-domain]').focus();
  });

  function bindZoneRow(row) {
    row.querySelector('[data-z-del]')?.addEventListener('click', () => {
      row.remove();
      if (!el.querySelectorAll('[data-zone-row]').length) {
        el.querySelector('#zone-list').innerHTML = '<div class="hint-inline">还没有根域名，点击下方按钮添加</div>';
      }
    });
  }
  el.querySelectorAll('[data-zone-row]').forEach(bindZoneRow);

  el.querySelector('#s-fetch')?.addEventListener('click', async (e) => {
    const out = el.querySelector('#s-fetch-out');
    const btn = e.currentTarget;
    btn.disabled = true;
    out.textContent = '正在拉取…';
    try {
      const r = await api('/admin/spaceship/domains');
      out.innerHTML = r.items.length
        ? r.items.map((d) => `<div style="display:flex;align-items:center;gap:8px;padding:4px 0">
            <span class="mono" style="color:var(--text)">${esc(d.domain)}</span>
            ${d.added ? '<span class="badge badge-muted">已添加</span>' : `<button class="btn btn-sm" data-import="${esc(d.ascii || d.domain)}">添加</button>`}
          </div>`).join('')
        : '账号下没有可用域名';
      out.querySelectorAll('[data-import]').forEach((b) => {
        b.addEventListener('click', () => {
          const list = el.querySelector('#zone-list');
          if (list.querySelector('.hint-inline')) list.innerHTML = '';
          const div = document.createElement('div');
          div.innerHTML = zoneRowHTML({ domain: b.dataset.import, defaultTarget: '', enabled: true });
          list.appendChild(div.firstElementChild);
          bindZoneRow(list.lastElementChild);
          b.outerHTML = '<span class="badge badge-muted">已添加</span>';
        });
      });
    } catch (err) {
      out.innerHTML = `<span style="color:var(--rose)">${esc(err.message)}</span>`;
    }
    btn.disabled = false;
  });

  // DNS 平台：切换下拉 → 渲染对应凭证字段
  {
    const dnsMeta = state.dnsMeta || [];
    const sel = el.querySelector('#s-dns-provider');
    const hintEl = el.querySelector('#s-dns-hint');
    const fieldsEl = el.querySelector('#s-dns-fields');
    const renderDnsFields = () => {
      if (!sel) return;
      const meta = dnsMeta.find((p) => p.id === sel.value) || dnsMeta[0];
      if (!meta) return;
      hintEl.innerHTML = `${esc(meta.hint || '')}${meta.console ? ` · <a href="${esc(meta.console)}" target="_blank" rel="noopener" style="color:var(--accent-2);text-decoration:underline">打开控制台</a>` : ''}`;
      fieldsEl.innerHTML = meta.fields.map((f) => `
        <div class="field" style="margin-top:12px">
          <label class="field-label">${esc(f.label)}</label>
          <input class="input" id="s-dns-${esc(f.key)}" placeholder="${esc(f.placeholder || '')}" autocomplete="off" spellcheck="false" />
        </div>`).join('');
    };
    if (sel) {
      sel.addEventListener('change', renderDnsFields);
      renderDnsFields();
    }
    el.querySelector('#s-dns-save')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const pid = sel.value;
      const meta = dnsMeta.find((p) => p.id === pid) || { fields: [] };
      const body = { provider: pid, key: '', secret: '', password: (el.querySelector('#s-dns-password')?.value || '').trim() };
      for (const f of meta.fields) {
        const inp = el.querySelector(`#s-dns-${f.key}`);
        const v = inp ? inp.value.trim() : '';
        if (f.key === 'key') body.key = v;
        else body.secret = v;
      }
      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = '保存中…';
      try {
        await api('/admin/dns/provider', { method: 'POST', body });
        toast('DNS 平台已保存');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false;
        btn.textContent = old;
      }
    });
  }

  el.querySelector('#s-test')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const out = el.querySelector('#s-test-out');
    btn.disabled = true;
    out.textContent = '连接中…';
    try {
      const r = await api('/admin/spaceship/test', { method: 'POST' });
      if (r.mock) {
        out.innerHTML = `<span style="color:var(--mint)">连接正常（模拟模式，未调用真实接口）</span>`;
      } else {
        const bits = [];
        if (r.total !== null && r.total !== undefined) bits.push(`${r.total} 个域名`);
        if (r.dns?.ok) bits.push(`${esc(r.dns.zone)} 可读 ${r.dns.count} 条解析`);
        const head = r.dns && r.dns.ok === false
          ? `<div style="color:var(--rose)">凭证有效，但 DNS 读取失败：${esc(r.dns.message)}</div>`
          : `<div style="color:var(--mint)">凭证有效${bits.length ? `，${bits.join('，')}` : ''}</div>`;
        const warns = (r.warnings || []).map((w) => `<div class="conn-warn">${ic('alert', 12)}<span>${esc(w)}</span></div>`).join('');
        out.innerHTML = head + warns;
      }
    } catch (err) {
      out.innerHTML = `<span style="color:var(--rose)">${esc(err.message)}</span>`;
    }
    btn.disabled = false;
  });

  el.querySelector('#s-save')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const zones = [...el.querySelectorAll('[data-zone-row]')].map((row) => ({
      domain: row.querySelector('[data-z-domain]').value.trim(),
      defaultTarget: row.querySelector('[data-z-target]').value.trim(),
      enabled: row.querySelector('[data-z-enabled]').checked,
    })).filter((z) => z.domain);

    const reserved = el.querySelector('#s-reserved').value
      .split(/[\s,，\n]+/).map((x) => x.trim()).filter(Boolean);

    btn.disabled = true;
    btn.textContent = '保存中…';
    try {
      await api('/admin/settings', {
        method: 'PUT',
        body: {
          siteName: el.querySelector('#s-name').value.trim(),
          tagline: el.querySelector('#s-tagline').value.trim(),
          allowRegister: el.querySelector('#s-register').checked,
          autoApprove: el.querySelector('#s-auto').checked,
          reviewFirstSubdomain: el.querySelector('#s-first-review').checked,
          paused: el.querySelector('#s-paused').checked,
          pruneUnknown: el.querySelector('#s-prune').checked,
          maxPerUser: Number(el.querySelector('#s-max').value),
          requireApprovalNote: el.querySelector('#s-note').value.trim(),
          reserved,
          password: (el.querySelector('#s-zones-password')?.value || '').trim(),
          zones,
        },
      });
      state.config = await api('/config');
      toast('设置已保存');
      renderRoute();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
      btn.textContent = '保存设置';
    }
  });
}

async function adminLogsHTML(token) {
  const page = Math.max(1, Number(state.logPage || 1));
  const size = [100, 200, 500].includes(Number(state.logPageSize)) ? Number(state.logPageSize) : 100;
  const data = await api(`/admin/logs?page=${page}&pageSize=${size}`);
  if (token !== routeToken) return '';
  const logs = data.items || [];
  const total = data.total ?? logs.length;
  const totalPages = data.totalPages ?? 1;
  const fromIdx = total ? (data.page - 1) * data.pageSize + 1 : 0;
  const toIdx = total ? fromIdx + logs.length - 1 : 0;
  return `
  <div class="page-head">
    <div><h1>操作日志</h1><p>第 ${fromIdx}–${toIdx} 条 / 共 ${total} 条（每页 ${data.pageSize} 条）</p></div>
    <div class="spacer"></div>
    <select class="input" id="log-size" style="width:auto;height:34px;padding:0 10px" aria-label="每页条数">
      ${[100, 200, 500].map((n) => `<option value="${n}" ${n === data.pageSize ? 'selected' : ''}>每页 ${n} 条</option>`).join('')}
    </select>
  </div>
  <div class="card">
    <div class="log-list" style="max-height:none">
      ${logs.length ? logs.map(logItemHTML).join('') : '<div class="empty">暂无日志</div>'}
    </div>
    <div class="card-pad" style="display:flex;align-items:center;justify-content:space-between;gap:10px;border-top:1px solid var(--line)">
      <button class="btn btn-sm" id="log-prev" ${data.page <= 1 ? 'disabled' : ''}>上一页</button>
      <span class="card-sub">第 ${data.page} / ${totalPages} 页</span>
      <button class="btn btn-sm" id="log-next" ${data.hasMore ? '' : 'disabled'}>下一页</button>
    </div>
  </div>`;
}

function bindAdminLogs() {
  view.querySelector('#log-prev')?.addEventListener('click', () => {
    state.logPage = Math.max(1, (state.logPage || 1) - 1);
    renderRoute();
  });
  view.querySelector('#log-next')?.addEventListener('click', () => {
    state.logPage = (state.logPage || 1) + 1;
    renderRoute();
  });
  view.querySelector('#log-size')?.addEventListener('change', (e) => {
    state.logPageSize = Number(e.target.value) || 100;
    state.logPage = 1;
    renderRoute();
  });
}

async function adminReportsHTML(token) {
  const data = await api('/admin/reports');
  if (token !== routeToken) return '';
  state.reportCount = data.stats?.open || 0;
  const items = data.items || [];
  const open = items.filter((r) => r.status === 'open');
  const done = items.filter((r) => r.status !== 'open');

  const card = (r) => `
    <div class="report-item ${r.status === 'open' ? '' : 'is-done'}">
      <div class="report-main">
        <div class="report-top">
          <span class="mono report-fqdn">${esc(r.fqdn)}</span>
          <span class="badge badge-pending">${esc(r.reason)}</span>
          ${r.inZone ? '<span class="badge badge-muted">本站域名</span>' : '<span class="badge badge-muted">站外</span>'}
          ${r.status === 'handled' ? '<span class="badge badge-active">已处理</span>' : ''}
          ${r.status === 'ignored' ? '<span class="badge badge-muted">已忽略</span>' : ''}
        </div>
        ${r.detail ? `<p class="report-detail">${esc(r.detail)}</p>` : ''}
        <div class="report-meta">
          <span>${fmtDate(r.createdAt)}</span>
          ${r.contact ? `<span>联系：${esc(r.contact)}</span>` : '<span>匿名提交</span>'}
          ${r.handledBy ? `<span>处理人：${esc(r.handledBy)}</span>` : ''}
        </div>
      </div>
      <div class="report-actions">
        ${r.status === 'open' && r.inZone ? `<button class="btn btn-sm" data-rep-fqdn="${esc(r.fqdn)}">忽略该域名全部待处理</button>` : ''}
        ${r.status !== 'handled' ? `<button class="btn btn-sm btn-primary" data-rep="${r.id}" data-to="handled">标记已处理</button>` : ''}
        ${r.status !== 'ignored' ? `<button class="btn btn-sm" data-rep="${r.id}" data-to="ignored">忽略</button>` : ''}
        ${r.status !== 'open' ? `<button class="btn btn-sm btn-ghost" data-rep="${r.id}" data-to="open">重新打开</button>` : ''}
      </div>
    </div>`;

  return `
  <div class="page-head"><div><h1>举报处理</h1><p>${data.stats.open} 条待处理 · 共 ${data.stats.total} 条</p></div></div>
  <div class="stack">
    <div class="card">
      <div class="card-head"><h3>待处理</h3><span class="spacer"></span><span class="card-sub">${open.length} 条</span></div>
      <div class="card-pad" style="padding-top:6px">
        ${open.length ? open.map(card).join('') : `<div class="empty" style="padding:34px">${ic('check', 30)}<h4>没有待处理的举报</h4><p>收到举报后会出现在这里</p></div>`}
      </div>
    </div>
    ${done.length ? `<div class="card">
      <div class="card-head"><h3>历史记录</h3><span class="spacer"></span><span class="card-sub">${done.length} 条</span></div>
      <div class="card-pad" style="padding-top:6px">${done.map(card).join('')}</div>
    </div>` : ''}
  </div>`;
}

function bindAdminReports() {
  view.querySelectorAll('[data-rep-fqdn]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const r = await api('/admin/reports/ignore-fqdn', { method: 'POST', body: { fqdn: b.dataset.repFqdn } });
        toast(r.ignored ? `已忽略该域名 ${r.ignored} 条待处理举报` : '没有待处理举报', 'ok');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    });
  });
  view.querySelectorAll('[data-rep]').forEach((b) => {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        await api(`/admin/reports/${b.dataset.rep}`, { method: 'PATCH', body: { status: b.dataset.to } });
        toast('已更新');
        renderRoute();
      } catch (err) {
        toast(err.message, 'err');
        b.disabled = false;
      }
    });
  });
}

/* ------------------------------ 使用条款 ------------------------------ */
function renderTerms() {
  const cfg = state.config || {};
  const quota = cfg.maxPerUser || 10;
  const zone = cfg.zones?.[0]?.domain || '';
  view.innerHTML = `
  <div class="wrap">
    <div class="legal">
      <a class="legal-back" href="#/">${ic('arrow', 14)} 返回首页</a>
      <h1>使用条款</h1>
      <p class="legal-sub">最后更新：${new Date().toISOString().slice(0, 10)}</p>

      <h2>一、服务内容</h2>
      <p>本站向注册用户提供 ${esc(zone)} 下的二级域名解析服务。每个账号默认拥有 ${quota} 个免费额度，先到先得，不提供域名所有权。</p>

      <h2>二、禁止用途</h2>
      <p>不得将本站域名用于以下用途：钓鱼、欺诈、仿冒他人网站；传播木马、病毒、恶意脚本；赌博、色情或其他违法违规内容；侵犯他人商标、著作权等合法权益；发送垃圾邮件或进行其他滥用行为。</p>

      <h2>三、处理方式</h2>
      <p>收到举报后我们会在 24 小时内核查。确认违规的域名将被立即停止解析并删除，账号可能被停用，且不退还额度。情节严重的，我们会保留相关记录并配合有关部门调查。</p>

      <h2>四、额度与回收</h2>
      <p>额度按账号计算，删除域名后立即释放。长期闲置（超过 180 天无解析变更且无法访问）或被举报的域名可能被回收。本站不会因额度调整而删除已生效的域名。</p>

      <h2>五、免责声明</h2>
      <p>域名解析依赖第三方 DNS 与网络环境，本站不保证解析在任何时间、任何地区均可用。因用户自身配置错误、目标服务器故障或不可抗力造成的损失，本站不承担责任。</p>

      <h2>六、举报渠道</h2>
      <p>发现违规使用，请通过页面底部的「举报滥用」提交，或发送邮件至管理员邮箱。请尽量附上具体页面、时间与截图。</p>

      <div class="legal-foot">
        <button class="btn" data-report>${ic('flag', 14)} 举报滥用</button>
      </div>
    </div>
  </div>`;
}

/* ------------------------------ 启动 ------------------------------ */
document.addEventListener('click', async (e) => {
  const rep = e.target.closest('[data-report]');
  if (rep) {
    e.preventDefault();
    openReportDialog();
    return;
  }
  const out = e.target.closest('[data-side-logout]');
  if (out) {
    out.disabled = true;
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    toast('已退出登录');
    go('/');
  }
});

async function boot() {
  try {
    state.config = await api('/config');
    state.user = state.config.user;
    updateMockBanner();
  } catch (err) {
    // 脚本已经在跑，只是接口不通：交给页面自己提示，别让外层兜底覆盖掉
    window.__subhubBooted?.();
    view.innerHTML = `<div class="wrap" style="padding-top:70px"><div class="card card-pad">
      <h2 style="font-size:16px">无法连接服务端</h2>
      <p style="color:var(--muted);font-size:13px;margin-top:6px">${esc(err.message)}</p>
      <button class="btn" style="margin-top:14px" id="reload-page">重新载入</button></div></div>`;
    view.querySelector('#reload-page')?.addEventListener('click', () => location.reload());
    return;
  }
  await renderRoute();
  window.__subhubBooted?.();
}

window.addEventListener('hashchange', renderRoute);
boot();
