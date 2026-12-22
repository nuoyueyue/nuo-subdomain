/**
 * Cloudflare Turnstile 人机验证（可选，零第三方依赖）。
 * 未配置 TURNSTILE_SECRET_KEY 时自动跳过，不改变既有注册流程。
 */
import { config } from './config.js';

export function turnstileEnabled() {
  return Boolean(config.turnstileSecretKey && config.turnstileSiteKey);
}

export async function verifyTurnstile(token, remoteIp = '') {
  if (!turnstileEnabled()) return { ok: true, skipped: true };
  const response = String(token || '').trim();
  if (!response) return { ok: false, error: '请完成人机验证' };
  try {
    const body = new URLSearchParams({
      secret: config.turnstileSecretKey,
      response,
      ...(remoteIp ? { remoteip: remoteIp } : {}),
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    let data = {};
    try {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body,
        signal: ctrl.signal,
      });
      data = await res.json().catch(() => ({}));
    } finally {
      clearTimeout(timer);
    }
    if (data && data.success) return { ok: true };
    return { ok: false, error: '人机验证未通过，请重试' };
  } catch {
    return { ok: false, error: '人机验证服务暂时不可用，请稍后再试' };
  }
}
