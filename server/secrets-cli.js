#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { ROOT, SECRETS_FILE, saveSecrets, loadSecrets, readRaw } from './secrets.js';
import { newMasterKey, mask, isWeakMasterKey, resolveMasterKey as readMasterKeyRef } from './crypto.js';
import { PROVIDER_IDS, providerMeta, credsComplete } from './dns/meta.js';

const ENV_FILE = path.join(ROOT, '.env');

/* ---------- .env 读写（保留注释与顺序） ---------- */
function readEnv() {
  if (!fs.existsSync(ENV_FILE)) return {};
  const out = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

function setEnv(key, value) {
  let text = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const re = new RegExp(`^${key}=.*$`, 'm');
  if (re.test(text)) {
    text = text.replace(re, `${key}=${value}`);
  } else {
    if (text && !text.endsWith('\n')) text += '\n';
    text += `${key}=${value}\n`;
  }
  fs.writeFileSync(ENV_FILE, text, { mode: 0o600 });
  try { fs.chmodSync(ENV_FILE, 0o600); } catch {}
}

/* ---------- 输入 ---------- */
function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      const rl = readline.createInterface({ input: stdin });
      rl.once('line', (line) => { rl.close(); resolve(line.trim()); });
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let val = '';
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\n' || c === '\r' || c === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(val.trim());
          return;
        }
        if (c === '\u0003') {
          stdin.setRawMode(false);
          process.stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') {
          if (val) { val = val.slice(0, -1); process.stdout.write('\b \b'); }
        } else {
          val += c;
          process.stdout.write('•');
        }
      }
    };
    stdin.on('data', onData);
  });
}

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a.trim()); }));
}


/** 非交互模式：一次性读完 stdin，避免两次 readline 抢同一缓冲 */
function readAllLines() {
  return new Promise((resolve) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { buf += d; });
    process.stdin.on('end', () => resolve(buf.split(/\r?\n/).map((l) => l.trim())));
    if (process.stdin.isTTY) process.stdin.resume();
  });
}

/* ---------- 命令 ---------- */
function resolveMasterKey({ createIfMissing = false } = {}) {
  const env = readEnv();
  let mk = process.env.APP_MASTER_KEY || env.APP_MASTER_KEY || '';
  if (String(mk).trim().startsWith('file:')) return readMasterKeyRef(mk);
  if (isWeakMasterKey(mk) && createIfMissing) {
    mk = newMasterKey();
    setEnv('APP_MASTER_KEY', mk);
    // 同时写进当前进程，后续步骤可直接用
    process.env.APP_MASTER_KEY = mk;
    console.log('已生成新的 APP_MASTER_KEY 并写入 .env（权限 600）');
  }
  return mk;
}

async function cmdSet(args) {
  let provider = String(args.provider || '').trim().toLowerCase();
  const meta = provider ? providerMeta(provider) : null;

  let queued = null;
  if (!process.stdin.isTTY) {
    queued = (await readAllLines()).filter((l) => l !== '');
  }
  const take = async (prompt) => {
    if (process.stdin.isTTY) return askHidden(prompt);
    return queued && queued.length ? queued.shift() : '';
  };

  if (!provider) {
    if (process.stdin.isTTY) {
      provider = (await ask(`DNS 平台 (${PROVIDER_IDS.join(' / ')}) [spaceship]: `)).trim().toLowerCase() || 'spaceship';
    } else if (queued && PROVIDER_IDS.includes(String(queued[0] || '').toLowerCase())) {
      provider = queued.shift().toLowerCase();
    } else {
      provider = 'spaceship';
    }
  }
  if (!PROVIDER_IDS.includes(provider)) {
    console.error(`不支持的平台：${provider}（可选：${PROVIDER_IDS.join(' / ')}）`);
    process.exit(1);
  }
  const m = providerMeta(provider);
  const values = {};
  for (const f of m.fields) {
    const flag = f.key === 'key' ? args.key : args.secret;
    values[f.key] = flag ? String(flag) : await take(`${f.label}（${provider}，输入不显示）: `);
  }
  const creds = { key: values.key || '', secret: provider === 'cloudflare' ? '' : (values.secret || '') };
  if (!credsComplete(provider, creds)) {
    console.error(`${m.name} 的 ${m.fields.map((f) => f.label).join(' 与 ')} 必须完整填写，已取消。`);
    process.exit(1);
  }

  const mk = resolveMasterKey({ createIfMissing: true });
  if (isWeakMasterKey(mk)) {
    console.error('APP_MASTER_KEY 不可用，已取消。');
    process.exit(1);
  }

  saveSecrets({ providers: { [provider]: creds } }, mk);
  setEnv('DNS_PROVIDER', provider);

  // 清掉 .env 里 Spaceship 的明文（如果有）
  const env = readEnv();
  if (env.SPACESHIP_API_KEY || env.SPACESHIP_API_SECRET) {
    setEnv('SPACESHIP_API_KEY', '');
    setEnv('SPACESHIP_API_SECRET', '');
    console.log('已清空 .env 中的明文 SPACESHIP_API_KEY / SPACESHIP_API_SECRET');
  }

  console.log(`\n已加密写入 ${path.relative(ROOT, SECRETS_FILE)}（AES-256-GCM，权限 600）`);
  console.log(`  平台   : ${m.name}（DNS_PROVIDER=${provider}）`);
  for (const f of m.fields) console.log(`  ${f.label.padEnd(7)}: ${mask(creds[f.key] || '', 4)}`);
  console.log('\n重启服务生效：systemctl restart subhub' + '（或 pkill -f "node server/index.js" 后重新启动）');
}

function cmdShow() {
  const mk = resolveMasterKey();
  const env = readEnv();
  const s = loadSecrets({
    masterKey: mk,
    ...(env.SPACESHIP_API_KEY ? { envKey: env.SPACESHIP_API_KEY, envSecret: env.SPACESHIP_API_SECRET } : {}),
  });
  const raw = readRaw();
  const active = (process.env.DNS_PROVIDER || env.DNS_PROVIDER || 'spaceship').toLowerCase();
  console.log('当前平台 :', `${providerMeta(active).name}（${active}）`);
  console.log('凭证来源 :', s.source === 'encrypted' ? '加密文件 secrets.enc' : s.source === 'env' ? '环境变量明文（建议尽快迁移）' : '未配置');
  if (s.error) console.log('提示     :', s.error);
  if (s.updatedAt) console.log('写入时间 :', s.updatedAt);
  if (raw && raw.cipher) console.log('算法     :', raw.cipher.alg, `v${raw.cipher.v}`);
  for (const id of PROVIDER_IDS) {
    const cred = (s.providers && s.providers[id]) || { key: '', secret: '' };
    if (id === 'spaceship') {
      console.log('Spaceship:', cred.key ? `Key ${mask(cred.key, 4)} / Secret ${mask(cred.secret, 4)}` : '—');
    } else if (id === 'cloudflare') {
      console.log('Cloudflare:', cred.key ? `Token ${mask(cred.key, 4)}` : '—');
    } else {
      console.log(`${providerMeta(id).name}:`, cred.key ? `${mask(cred.key, 4)} / ${mask(cred.secret, 4)}` : '—');
    }
  }
  const mkOk = !isWeakMasterKey(mk);
  console.log('主密钥   :', mkOk ? `${mask(mk, 4)}（来自 .env）` : '缺失或过短');
}

function cmdClear() {
  if (fs.existsSync(SECRETS_FILE)) {
    fs.unlinkSync(SECRETS_FILE);
    console.log('已删除 secrets.enc');
  } else {
    console.log('没有加密文件');
  }
}

async function cmdMigrate() {
  const env = readEnv();
  const key = process.env.SPACESHIP_API_KEY || env.SPACESHIP_API_KEY;
  const secret = process.env.SPACESHIP_API_SECRET || env.SPACESHIP_API_SECRET;
  if (!key || !secret) {
    console.error('没有可迁移的明文凭证（.env 里 SPACESHIP_API_KEY / SECRET 为空）');
    process.exit(1);
  }
  const mk = resolveMasterKey({ createIfMissing: true });
  saveSecrets({ providers: { spaceship: { key, secret } } }, mk);
  setEnv('DNS_PROVIDER', 'spaceship');
  setEnv('SPACESHIP_API_KEY', '');
  setEnv('SPACESHIP_API_SECRET', '');
  console.log('已把 .env 明文凭证加密到 secrets.enc，并清空明文。');
}


function usage() {
  console.log(`用法: node server/secrets-cli.js <命令>

  set       交互式选择 DNS 平台并录入凭证，加密写入 data/secrets.enc
  set --provider cloudflare --key <token>
            非交互指定平台与凭证（spaceship / cloudflare / aliyun / tencent）
  show      查看掩码、来源、算法、写入时间
  migrate   把 .env 里的明文凭证迁移为加密文件并清空明文
  clear     删除 secrets.enc
  keygen    生成新的 APP_MASTER_KEY 写入 .env

主密钥 APP_MASTER_KEY 只存在于 .env，不写进密文；换机器时需同时带走 .env 里的主密钥。`);
}

const argv = process.argv.slice(2);
const cmd = argv[0];
const getFlag = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i > -1 ? argv[i + 1] : '';
};

if (cmd === 'set') await cmdSet({ provider: getFlag('provider'), key: getFlag('key'), secret: getFlag('secret') });
else if (cmd === 'show') cmdShow();
else if (cmd === 'clear') cmdClear();
else if (cmd === 'migrate') await cmdMigrate();
else if (cmd === 'keygen') {
  const mk = newMasterKey();
  setEnv('APP_MASTER_KEY', mk);
  console.log(`已写入 APP_MASTER_KEY=${mask(mk, 4)} 到 .env`);
  console.log('注意：换主密钥后需要用新的主密钥重新 set 一次凭证。');
} else usage();
