/* 网页安装向导 */
const $ = (id) => document.getElementById(id);
const TOTAL = 5;
const ZONE_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const IPV4_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

let step = 1;
let reached = 1;
let submitting = false;
let providersMeta = [];
let providerId = 'spaceship';
let tokenRequired = false;
let allowPrivateIps = false;
const providerDrafts = {};

/* ---------- 工具 ---------- */
function fieldWrap(name) {
  return document.querySelector(`.iz-field[data-field="${name}"]`);
}

function setErr(name, msg) {
  const wrap = fieldWrap(name);
  if (!wrap) return;
  wrap.classList.add('is-invalid');
  const el = wrap.querySelector('.iz-err');
  if (el) el.textContent = msg;
}

function clearErr(name) {
  const wrap = fieldWrap(name);
  if (!wrap) return;
  wrap.classList.remove('is-invalid');
  const el = wrap.querySelector('.iz-err');
  if (el) el.textContent = '';
}

function clearAllErr() {
  document.querySelectorAll('.iz-field.is-invalid').forEach((w) => {
    w.classList.remove('is-invalid');
    const el = w.querySelector('.iz-err');
    if (el) el.textContent = '';
  });
  const box = $('submitErr');
  box.hidden = true;
  box.textContent = '';
}

function validIpv4(ip) {
  if (!IPV4_RE.test(ip)) return false;
  return ip.split('.').every((n) => Number(n) >= 0 && Number(n) <= 255);
}

// 与后端 server/net-guard.js 的 isPublicIp 保持一致（v4 部分）：拦截私网 / 回环 / 保留地址
function isPublicIpv4(ip) {
  if (!validIpv4(ip)) return false;
  const [a, b, c] = ip.split('.').map(Number);
  if (a === 0) return false;
  if (a === 10) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 192 && b === 168) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return a < 224;
}

const val = (id) => ($(id)?.value ?? '').trim();

/* ---------- DNS 平台 ---------- */
function metaOf(id) {
  return providersMeta.find((p) => p.id === id) || providersMeta[0] || { id: 'spaceship', name: 'Spaceship', fields: [], hint: '' };
}

function escapeAttr(s) {
  return escapeHtml(s);
}

function providerValues() {
  const out = {};
  document.querySelectorAll('#providerFields input[data-key]').forEach((inp) => { out[inp.dataset.key] = inp.value.trim(); });
  return out;
}

function providerReadyLocal() {
  const meta = metaOf(providerId);
  if (!meta.fields.length) return false;
  const vals = providerValues();
  const any = meta.fields.some((f) => (vals[f.key] || '').length > 0);
  return any && meta.fields.every((f) => (vals[f.key] || '').length > 0);
}

function renderProviderFields(pid) {
  if (providerId) providerDrafts[providerId] = providerValues();
  providerId = pid;
  const meta = metaOf(pid);
  const draft = providerDrafts[pid] || {};
  const host = $('providerFields');
  host.innerHTML = meta.fields.map((f, idx) => `
    <label class="iz-field" data-field="provider-${f.key}">
      <span class="iz-label">${escapeHtml(f.label)} ${idx === 0 ? '<i class="iz-opt">可留空</i>' : ''}</span>
      <input id="provider-${f.key}" data-key="${escapeAttr(f.key)}" value="${escapeAttr(draft[f.key] || '')}" placeholder="${escapeAttr(f.placeholder || '')}" spellcheck="false" autocapitalize="off" autocomplete="off" />
      <em>${idx === 0 ? '全部留空则以模拟模式运行，之后可在后台「设置」中补录' : '与上一项配对填写'}</em>
      <small class="iz-err"></small>
    </label>`).join('');
  host.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => {
    const wrap = inp.closest('.iz-field');
    if (wrap) clearErr(wrap.dataset.field);
  }));
  $('providerHint').textContent = meta.hint || '';
  if (meta.console) {
    $('providerConsole').innerHTML = `还没有凭证？到 <a href="${escapeAttr(meta.console)}" target="_blank" rel="noopener">${escapeHtml(meta.name)} 控制台</a> 创建后粘贴到上面。`;
  } else {
    $('providerConsole').innerHTML = '';
  }
}

/* ---------- 校验 ---------- */
function validateStep(n) {
  clearAllErr();
  let ok = true;
  const fail = (name, msg) => {
    if (ok) setErr(name, msg);
    ok = false;
  };

  if (n === 1) {
    const zone = val('baseZone').toLowerCase();
    if (!zone) fail('baseZone', '请填写根域名，例如 example.com');
    else if (!ZONE_RE.test(zone)) fail('baseZone', '格式不正确，例如 example.com');

    const ip = val('defaultTarget');
    if (ip && !validIpv4(ip)) fail('defaultTarget', '不是合法的 IPv4 地址，例如 1.2.3.4');
    else if (ip && !allowPrivateIps && !isPublicIpv4(ip)) fail('defaultTarget', '需为公网 IPv4：内网/回环地址（如 127.0.0.1、192.168.x）申请子域时会被安全策略拒绝，可填服务器公网 IP 或留空');

    const host = val('panelHost').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (host && !ZONE_RE.test(host)) fail('panelHost', '格式不正确，例如 domain.example.com');
  }

  if (n === 2) {
    const email = val('adminEmail').toLowerCase();
    if (!email) fail('adminEmail', '请填写管理员邮箱');
    else if (!EMAIL_RE.test(email)) fail('adminEmail', '邮箱格式不正确');
    if (val('adminPassword').length < 8) fail('adminPassword', '密码至少 8 位');
  }

  if (n === 3) {
    const n2 = Number(val('maxPerUser'));
    if (!Number.isInteger(n2) || n2 < 1 || n2 > 1000) fail('maxPerUser', '请填 1-1000 的整数');
  }

  if (n === 4) {
    const meta = metaOf(providerId);
    const vals = providerValues();
    const filledAny = meta.fields.some((f) => (vals[f.key] || '').length > 0);
    if (filledAny) {
      for (const f of meta.fields) {
        if (!vals[f.key]) fail(`provider-${f.key}`, `请填写 ${f.label}，或全部留空`);
      }
    }
  }

  if (ok) {
    const bad = document.querySelector('.iz-field.is-invalid input');
    if (bad) bad.focus();
  }
  return ok;
}

/* ---------- 界面切换 ---------- */
function render() {
  document.querySelectorAll('.iz-pane').forEach((p) => {
    p.classList.toggle('is-on', Number(p.dataset.pane) === step);
  });
  document.querySelectorAll('.iz-step').forEach((b) => {
    const n = Number(b.dataset.go);
    b.classList.toggle('is-active', n === step);
    b.classList.toggle('is-done', n < step);
  });
  $('stepCount').textContent = `第 ${step} / ${TOTAL} 步`;
  $('bar').style.width = `${(step / TOTAL) * 100}%`;
  $('prevBtn').hidden = step === 1;
  $('nextBtn').hidden = step === TOTAL;
  $('submitBtn').hidden = step !== TOTAL;
  if (step === TOTAL) buildSummary();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function go(n) {
  if (n === step) return;
  if (n > step) {
    for (let i = step; i < n; i++) {
      if (!validateStep(i)) { render(); return; }
    }
  }
  step = n;
  if (n > reached) reached = n;
  clearAllErr();
  render();
}

/* ---------- 摘要 ---------- */
function buildSummary() {
  const zone = val('baseZone').toLowerCase().replace(/\.$/, '');
  const host = val('panelHost').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const ip = val('defaultTarget');
  const rows = [
    ['站点名称', val('siteName') || 'SubHub', false],
    ['根域名', zone, true],
    ['默认指向 IP', ip || '（不设置）', true],
    ['面板地址', host ? `https://${host}` : `${location.protocol}//${location.host}`, true],
    ['管理员邮箱', val('adminEmail').toLowerCase(), false],
    ['管理员密码', val('adminPassword'), true],
    ['每用户额度', `${val('maxPerUser')} 个子域`, false],
    ['新申请审核', $('autoApprove').checked ? '自动通过' : '需管理员审核', false],
    ['开放注册', $('allowRegister').checked ? '开启' : '关闭（仅管理员）', false],
    ['DNS 平台', `${metaOf(providerId).name} · ${providerReadyLocal() ? '凭证已填写，将加密保存' : '未配置（模拟模式）'}`, false],
  ];
  $('summary').innerHTML = rows
    .map(([k, v, mono]) => `<div><dt>${k}</dt><dd class="${mono ? 'mono' : ''}">${escapeHtml(v)}</dd></div>`)
    .join('');
  $('warnNoCred').hidden = providerReadyLocal();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- 提交 ---------- */
async function submit() {
  if (submitting) return;
  for (let i = 1; i < TOTAL; i++) {
    if (!validateStep(i)) { step = i; render(); return; }
  }
  clearAllErr();
  if (tokenRequired && !val('setupToken')) {
    step = TOTAL;
    render();
    setErr('setupToken', '请填写安装令牌（见服务器终端输出或 /opt/subhub/data/setup.token）');
    $('setupToken')?.focus();
    return;
  }
  submitting = true;
  clearAllErr();
  const btn = $('submitBtn');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '正在安装…';

  try {
    const res = await fetch('/api/setup/complete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        setupToken: val('setupToken'),
        siteName: val('siteName'),
        baseZone: val('baseZone'),
        defaultTarget: val('defaultTarget'),
        panelHost: val('panelHost'),
        adminEmail: val('adminEmail'),
        adminPassword: $('adminPassword').value,
        maxPerUser: Number(val('maxPerUser')),
        autoApprove: $('autoApprove').checked,
        allowRegister: $('allowRegister').checked,
        dnsProvider: providerId,
        providerKey: providerValues().key || '',
        providerSecret: metaOf(providerId).fields.some((f) => f.key === 'secret') ? (providerValues().secret || '') : '',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error || `安装失败（HTTP ${res.status}）`), { field: data.field });

    // 成功
    document.querySelectorAll('.iz-pane').forEach((p) => (p.style.display = 'none'));
    document.querySelector('.iz-foot').style.display = 'none';
    $('form').style.display = 'none';
    document.querySelector('.iz-progress span').style.width = '100%';
    $('stepCount').textContent = '安装完成';
    document.querySelectorAll('.iz-step').forEach((b) => b.classList.add('is-done'));
    $('done').hidden = false;
    $('doneSub').textContent = `「${data.siteName}」已经可以访问，当前浏览器已自动登录管理员账号。`;
    $('doneTip').innerHTML = `管理员邮箱：<b>${escapeHtml(data.adminEmail)}</b> · 登录后可在「设置」里修改站点配置${
      data.mode === 'mock' ? `；${escapeHtml(data.providerName || 'DNS')} 凭证未填，当前为模拟模式` : `；DNS 平台：${escapeHtml(data.providerName || '')}`
    }`;
    return;
  } catch (err) {
    $('submitErr').hidden = false;
    $('submitErr').textContent = err.message || '安装失败，请稍后重试';
    if (err.field && fieldWrap(err.field)) {
      const pane = fieldWrap(err.field).closest('.iz-pane');
      const n = Number(pane?.dataset.pane || 1);
      step = n;
      render();
      setErr(err.field, err.message);
    }
  } finally {
    submitting = false;
    btn.disabled = false;
    btn.textContent = old;
  }
}

/* ---------- 事件 ---------- */
$('nextBtn').addEventListener('click', () => {
  if (validateStep(step)) go(step + 1);
});
$('prevBtn').addEventListener('click', () => go(step - 1));
$('submitBtn').addEventListener('click', submit);

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (step === TOTAL) submit();
  else if (validateStep(step)) go(step + 1);
});

// 输入时清除该字段错误
document.querySelectorAll('.iz-field input').forEach((inp) => {
  inp.addEventListener('input', () => {
    const wrap = inp.closest('.iz-field');
    if (wrap) clearErr(wrap.dataset.field);
    if (inp.id === 'baseZone') {
      const pos = inp.selectionStart;
      const lower = inp.value.toLowerCase().replace(/\s+/g, '');
      if (lower !== inp.value) {
        inp.value = lower;
        try { inp.setSelectionRange(pos, pos); } catch { /* 忽略 */ }
      }
      const email = $('adminEmail');
      const zone = lower.replace(/\.$/, '');
      if (zone && !email.dataset.touched) {
        if (!email.value || /^admin@/i.test(email.value)) email.value = `admin@${zone}`;
      }
      email.placeholder = zone ? `admin@${zone}` : 'admin@example.com';
    }
  });
});

// 用户手动改过邮箱后，不再跟着根域名自动改写
$('adminEmail').addEventListener('input', () => { $('adminEmail').dataset.touched = '1'; });

// 步骤导航：可以自由回看已到达的步骤；向前必须逐级校验
$('stepNav').addEventListener('click', (e) => {
  const btn = e.target.closest('.iz-step');
  if (!btn) return;
  const n = Number(btn.dataset.go);
  if (n <= step) { step = n; clearAllErr(); render(); return; }
  if (n > reached) return;
  go(n);
});

// 随机密码
$('genPass').addEventListener('click', () => {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[buf[i] % alphabet.length];
  $('adminPassword').value = out;
  clearErr('adminPassword');
  $('adminPassword').focus();
  $('adminPassword').select();
});

/* ---------- 启动 ---------- */
async function boot() {
  try {
    const res = await fetch('/api/setup/status', { credentials: 'same-origin' });
    const data = await res.json();
    if (!data.needsSetup) {
      location.replace('/');
      return;
    }
    tokenRequired = Boolean(data.defaults?.tokenRequired);
    allowPrivateIps = Boolean(data.defaults?.allowPrivateIps);
    const tokenField = $('tokenField');
    if (tokenField) tokenField.hidden = !tokenRequired;
    const ip = data.defaults?.detectedIp || '';
    if (ip && !$('defaultTarget').value) $('defaultTarget').value = ip;
    document.title = `安装向导 · ${data.defaults?.productName || 'SubHub'}`;

    providersMeta = Array.isArray(data.defaults?.providers) ? data.defaults.providers : [];
    if (providersMeta.length) {
      providerId = providersMeta.some((p) => p.id === 'spaceship') ? 'spaceship' : providersMeta[0].id;
      const sel = $('dnsProvider');
      sel.innerHTML = providersMeta.map((p) => `<option value="${escapeAttr(p.id)}">${escapeHtml(p.name)}</option>`).join('');
      sel.value = providerId;
      sel.addEventListener('change', () => {
        clearErr('dnsProvider');
        renderProviderFields(sel.value);
      });
      renderProviderFields(providerId);
    }
  } catch {
    const box = $('submitErr');
    box.hidden = false;
    box.textContent = '无法连接服务，请确认服务已启动后刷新页面。';
  }
  render();
}

boot();
