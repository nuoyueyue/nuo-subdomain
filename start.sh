#!/usr/bin/env bash
# 一键启动：检查环境 → 准备 .env → 启动服务
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '  %s\n' "$1"; }

echo ""
echo "  SubHub"
echo "  ─────────────────────────────────────────"

# 1. Node 版本
if ! command -v node >/dev/null 2>&1; then
  echo "  [x] 找不到 node，请先安装 Node.js 22 或更高版本"
  exit 1
fi
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "  [x] 当前 Node $(node -v)，需要 22+（内置 node:sqlite 存储）"
  exit 1
fi
say "Node       $(node -v)  （零第三方依赖，无需 npm install）"

# 2. .env（首次启动不创建：由网页安装向导 /install 生成）
if [ -f .env ]; then
  say ".env       已存在"
else
  say ".env      尚未生成 —— 首次启动请打开 http://localhost:${PORT:-3000}/install 完成安装向导"
fi

# 3. 凭证
HAS_ENC=0
[ -f data/secrets.enc ] && HAS_ENC=1
HAS_PLAIN=0
grep -qE '^SPACESHIP_API_KEY=.+' .env 2>/dev/null && HAS_PLAIN=1
if [ "$HAS_ENC" = "1" ]; then
  say "凭证       data/secrets.enc（AES-256-GCM 加密）"
elif [ "$HAS_PLAIN" = "1" ]; then
  say "凭证       .env 明文（建议执行 node server/secrets-cli.js migrate 迁移为密文）"
else
  say "凭证       未配置 —— 现在会以模拟模式启动"
  say "           录入：node server/secrets-cli.js set"
fi

# 4. 端口提示
PORT="$(grep -E '^PORT=' .env 2>/dev/null | tail -1 | cut -d= -f2 | tr -d ' \r' || true)"
say "监听       http://localhost:${PORT:-3000}"
echo "  ─────────────────────────────────────────"
echo ""

exec node server/index.js
