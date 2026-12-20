/** 密码强度校验：长度 + 常见弱密码 + 明显重复/连续模式 */

const WEAK_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '11111111', '00000000', '88888888', '66666666',
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd', 'iloveyou', 'sunshine',
  'princess', 'football', 'baseball', 'welcome', 'welcome1', 'abc12345', 'abcd1234',
  'qwertyui', 'qwerty123', 'qwertyuiop', 'asdfghjk', 'zxcvbnm1', '1q2w3e4r', '1qaz2wsx',
  'admin123', 'admin1234', 'admin888', 'admin8888', 'admin88888', 'admin@123', 'root1234',
  'letmein1', 'monkey123', 'dragon12', 'trustno1', 'changeme', 'password!', 'a1234567',
  'aa123456', 'woaini1314', 'woaini520', '5201314520', 'qq123456', '123123123', '11223344',
]);

export function passwordProblem(password, { email = '', minLength = 8 } = {}) {
  const pwd = String(password ?? '');
  if (pwd.length < minLength) return `密码至少 ${minLength} 位`;
  if (pwd.length > 128) return '密码不能超过 128 位';
  const lower = pwd.toLowerCase();
  if (WEAK_PASSWORDS.has(lower)) return '密码过于常见，请更换更复杂的密码';
  if (/^(.)\1+$/.test(pwd)) return '密码不能是重复字符';
  if (/^(0123456789|1234567890|abcdefghij)/.test(lower)) return '密码不能是连续字符';
  if (email && lower === String(email).toLowerCase()) return '密码不能与邮箱相同';
  if (email) {
    const local = String(email).toLowerCase().split('@')[0];
    if (local.length >= 4 && lower === local) return '密码不能与邮箱前缀相同';
  }
  return '';
}
