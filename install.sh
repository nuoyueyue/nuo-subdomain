#!/usr/bin/env bash
# ============================================================
#  SubHub · 环境安装脚本（非交互）
#
#  用法：
#    sudo bash install.sh                    # 默认监听 127.0.0.1:3000（供 Nginx 反代）
#    sudo PORT=8080 bash install.sh          # 自定义端口
#    sudo BIND_HOST=0.0.0.0 bash install.sh  # 直接公网 IP:端口 访问（不经过反代）
#
#  它只负责「把服务跑起来」：
#    - 没有 Node 22+ 时自动装 Node 22 到 /opt/node（SQLite 存储依赖 node:sqlite）
#    - 复制程序到 /opt/subhub，写入 systemd 服务并启动
#    - 已有安装则只覆盖程序文件，不动 .env 与 data/
#
#  真正的配置向导在浏览器里：
#    启动后打开  http://<服务器IP>:3000/install
#    填站点名 / 根域名 / 默认 IP / 管理员账号 / DNS 平台凭证 / 安装令牌，
#    提交后自动生成 .env、加密写入 data/secrets.enc 并建好管理员。
#    安装令牌由服务首次启动时生成（data/setup.token），脚本会打印出来，
#    防止公网端口在安装窗口被他人抢注管理员。
# ============================================================
set -uo pipefail

APP_DIR="${APP_DIR:-/opt/subhub}"
SVC="subhub"
PORT="${PORT:-3000}"
# 默认只绑定回环地址；公网直连需显式 BIND_HOST=0.0.0.0（不要用 HOST，部分 shell 会把它设成主机名）
BIND_HOST="${BIND_HOST:-127.0.0.1}"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

R=$'\033[31m'; G=$'\033[32m'; Y=$'\033[33m'; C=$'\033[36m'; B=$'\033[1m'; D=$'\033[2m'; N=$'\033[0m'
say()  { printf '  %s\n' "$*"; }
ok()   { printf '  %s[OK]%s %s\n' "$G" "$N" "$*"; }
warn() { printf '  %s[!!]%s %s\n' "$Y" "$N" "$*"; }
die()  { printf '  %s[XX]%s %s\n' "$R" "$N" "$*" >&2; exit 1; }
hr()   { printf '  %s──────────────────────────────────────────%s\n' "$D" "$N"; }

[ "$(id -u)" = "0" ] || die "需要 root 权限，请执行：sudo bash $0"
[ -f "$SRC_DIR/server/index.js" ] || die "请在项目根目录执行本脚本（找不到 server/index.js）"
[[ "$PORT" =~ ^[0-9]{2,5}$ ]] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "PORT 应为 1-65535 的数字"
[[ "$BIND_HOST" =~ ^[0-9a-fA-F:.]+$ ]] || die "BIND_HOST 应为 IPv4 / IPv6 地址，例如 127.0.0.1 或 0.0.0.0"

printf '\n'
hr
printf '  %sSubHub · 安装%s\n' "$B" "$N"
hr
printf '\n'

# ---------- 1. Node ----------
say "${C}1/5 检查 Node.js${N}"
install_node() {
  local arch narch nver url
  arch="$(uname -m)"
  case "$arch" in
    x86_64|amd64) narch=x64 ;;
    aarch64|arm64) narch=arm64 ;;
    *) die "不支持的 CPU 架构：$arch" ;;
  esac
  nver=v22.22.3
  url="https://npmmirror.com/mirrors/node/${nver}/node-${nver}-linux-${narch}.tar.xz"
  curl -fSL -m 300 "$url" -o /tmp/node.tar.xz || die "Node 下载失败：$url"
  mkdir -p /opt
  tar -xJf /tmp/node.tar.xz -C /opt || die "Node 解压失败"
  # 旧版本可能把 /opt/node 留成普通目录；先清掉再建软链，避免新版本被塞进旧目录
  if [ -d /opt/node ] && [ ! -L /opt/node ]; then rm -rf /opt/node; fi
  ln -sfn "/opt/node-${nver}-linux-${narch}" /opt/node
  NODE_BIN=/opt/node/bin/node
}

NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ] && [ -x /opt/node/bin/node ]; then NODE_BIN=/opt/node/bin/node; fi
if [ -z "$NODE_BIN" ]; then
  say "未检测到 Node.js，自动安装 Node 22 到 /opt/node ..."
  install_node
  ok "Node 已安装：$("$NODE_BIN" -v)"
fi
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$NODE_MAJOR" -lt 22 ]; then
  say "检测到 Node $("$NODE_BIN" -v 2>/dev/null)，需要 Node 22+，自动安装 Node 22 到 /opt/node ..."
  install_node
  ok "Node 已安装：$("$NODE_BIN" -v)"
fi
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$NODE_MAJOR" -ge 22 ] || die "需要 Node >= 22，当前 $("$NODE_BIN" -v 2>/dev/null)"

id "$SVC" >/dev/null 2>&1 || useradd --system --home-dir "$APP_DIR" --shell /usr/sbin/nologin "$SVC" 2>/dev/null || true

# 服务用户必须能执行 node（装在 /root/.nvm 这类 700 目录下的 node 不可用）
if ! su -s /bin/bash "$SVC" -c "$NODE_BIN -v" >/dev/null 2>&1; then
  say "当前 Node 位于服务用户无法访问的路径（$NODE_BIN），改装到 /opt/node ..."
  install_node
fi
ok "Node $("$NODE_BIN" -v)  ${D}${NODE_BIN}${N}"

# ---------- 2. 释放程序 ----------
say "${C}2/5 复制程序到 ${APP_DIR}${N}"
EXISTING=0
if [ -f "$APP_DIR/.env" ] || [ -f "$APP_DIR/data/install.json" ] || [ -f "$APP_DIR/data/db.json" ]; then
  EXISTING=1
  BAK="/root/subhub-data-$(date +%Y%m%d%H%M%S).tar.gz"
  tar czf "$BAK" -C "$APP_DIR" data .env 2>/dev/null || true
  ok "检测到已有安装，数据已备份到 $BAK"
fi
mkdir -p "$APP_DIR"
( cd "$SRC_DIR" && tar cf - --exclude=.git --exclude=docs --exclude=data --exclude=.env --exclude=install.sh . ) | tar xf - -C "$APP_DIR" || die "复制程序文件失败"
mkdir -p "$APP_DIR/data" && chmod 700 "$APP_DIR/data"
chown -R "$SVC:$SVC" "$APP_DIR"
if [ -f "$APP_DIR/.env" ]; then chmod 600 "$APP_DIR/.env"; fi
ok "程序文件就绪（$(find "$APP_DIR/server" -name '*.js' | wc -l) 个后端模块）"

# ---------- 3. systemd ----------
say "${C}3/5 写入 systemd 服务${N}"
SYSTEMD=1
if [ "${NO_SYSTEMD:-0}" = "1" ] || [ ! -d /run/systemd/system ] || ! command -v systemctl >/dev/null 2>&1; then
  SYSTEMD=0
fi
if [ "$SYSTEMD" = "0" ]; then
  warn "未检测到 systemd（或 NO_SYSTEMD=1），跳过服务注册"
  say "手动启动：${B}cd ${APP_DIR} && HOST=${BIND_HOST} PORT=${PORT} ${NODE_BIN} server/index.js${N}"
else
  cat > "/etc/systemd/system/${SVC}.service" <<UNITEOF
[Unit]
Description=SubHub Subdomain Panel
After=network.target

[Service]
Type=simple
User=${SVC}
Group=${SVC}
WorkingDirectory=${APP_DIR}
Environment=PATH=/opt/node/bin:/usr/local/bin:/usr/bin:/bin
Environment=PORT=${PORT}
Environment=HOST=${BIND_HOST}
ExecStart=${NODE_BIN} server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNITEOF
  # 每日 03:00 自动备份（scripts/backup.sh 用 VACUUM INTO 取一致性快照，保留 7 份）
  if [ -f "${APP_DIR}/scripts/backup.sh" ]; then
    chmod +x "${APP_DIR}/scripts/backup.sh" || true
    cat > "/etc/systemd/system/${SVC}-backup.service" <<BKEOF
[Unit]
Description=SubHub daily data backup
After=network.target

[Service]
Type=oneshot
Environment=APP_DIR=${APP_DIR}
Environment=BACKUP_DIR=${BACKUP_DIR:-/var/backups/subhub}
Environment=BACKUP_KEEP=${BACKUP_KEEP:-7}
ExecStart=/bin/bash ${APP_DIR}/scripts/backup.sh
BKEOF
    cat > "/etc/systemd/system/${SVC}-backup.timer" <<BKEOF
[Unit]
Description=Run SubHub backup daily at 03:00

[Timer]
OnCalendar=*-*-* 03:00:00
Persistent=true

[Install]
WantedBy=timers.target
BKEOF
  fi
  systemctl daemon-reload
  systemctl enable "$SVC" >/dev/null 2>&1 || true
  systemctl enable --now "${SVC}-backup.timer" >/dev/null 2>&1 || warn "备份定时器注册失败，可手动执行 bash ${APP_DIR}/scripts/backup.sh"
  systemctl restart "$SVC" || {
    warn "启动失败，日志："
    journalctl -u "$SVC" -n 30 --no-pager 2>/dev/null | sed 's/^/       /' || true
    die "systemctl restart ${SVC} 失败"
  }
fi

# ---------- 4. 健康检查 ----------
if [ "$SYSTEMD" = "1" ]; then
  say "${C}4/5 等待服务就绪${N}"
  # 全新安装：/api/setup/status 应返回 200；已有安装升级：首页 / 应返回 200
  CHECK_PATH="/api/setup/status"
  if [ "$EXISTING" = "1" ]; then CHECK_PATH="/"; fi
  CODE=""
  for i in $(seq 1 30); do
    CODE="$(curl -s -o /dev/null -m 2 -w '%{http_code}' "http://127.0.0.1:${PORT}${CHECK_PATH}" || true)"
    [ "$CODE" = "200" ] && break
    sleep 1
  done
  if [ "$CODE" != "200" ]; then
    warn "服务未在 30 秒内就绪，日志："
    journalctl -u "$SVC" -n 25 --no-pager 2>/dev/null | sed 's/^/       /' || true
    die "启动失败（端口 ${PORT} 是否被占用？）"
  fi
  ok "服务已监听 ${BIND_HOST}:${PORT}"
else
  say "${C}4/5 等待服务就绪${N} ${D}（已跳过：未使用 systemd，请手动启动后访问 /install）${N}"
fi

# ---------- 5. 访问地址 ----------
say "${C}5/5 获取访问地址${N}"
PUB_IP="$(curl -fsS -m 4 https://api.ipify.org 2>/dev/null || true)"
if ! [[ "$PUB_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  PUB_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
fi
[ -n "$PUB_IP" ] || PUB_IP="<服务器IP>"
if [ "$BIND_HOST" = "0.0.0.0" ] || [ "$BIND_HOST" = "::" ]; then
  ACCESS_BASE="http://${PUB_IP}:${PORT}"
  LOOPBACK_ONLY=0
else
  ACCESS_BASE="http://${BIND_HOST}:${PORT}"
  LOOPBACK_ONLY=1
fi

if [ "$EXISTING" = "1" ]; then
  printf '\n'
  hr
  ok "更新完成（配置与数据未动）"
  hr
  say "访问地址      ${B}${ACCESS_BASE}${N}"
  if [ "$LOOPBACK_ONLY" = "1" ]; then
    say "${D}（默认只监听本机回环：请用 Nginx 反代到 ${ACCESS_BASE}，或以 sudo BIND_HOST=0.0.0.0 bash install.sh 允许公网 IP 直连）${N}"
  fi
  say "自动备份      每日 03:00 → ${BACKUP_DIR:-/var/backups/subhub}（保留 ${BACKUP_KEEP:-7} 份，systemctl list-timers ${SVC}-backup.timer）"
  say "服务管理      systemctl status ${SVC} ｜ journalctl -u ${SVC} -f"
  hr
  printf '\n'
  exit 0
fi

SETUP_TOKEN="$(cat "$APP_DIR/data/setup.token" 2>/dev/null | tr -d '\r\n' || true)"

printf '\n'
hr
ok "环境已就绪，最后一步在浏览器里完成"
hr
say "请用浏览器打开下面这个地址，按向导填写站点信息："
printf '\n'
say "    ${B}${C}${ACCESS_BASE}/install${N}"
if [ "$LOOPBACK_ONLY" = "1" ]; then
  say "${D}（服务默认只监听本机 ${BIND_HOST}:${PORT}，不会直接暴露到公网）${N}"
fi
printf '\n'
if [ -n "$SETUP_TOKEN" ]; then
  say "安装令牌（向导最后一步需要填写）："
  say "    ${B}${C}${SETUP_TOKEN}${N}"
else
  say "安装令牌：${B}cat ${APP_DIR}/data/setup.token${N}（服务启动后生成）"
fi
printf '\n'
if [ "$LOOPBACK_ONLY" = "1" ]; then
  say "两种访问方式任选："
  say "  1) 用 Nginx / Caddy 把面板域名反代到 ${B}${ACCESS_BASE}${N}，再打开 ${B}https://你的面板域名/install${N}"
  say "  2) 或重新执行 ${B}sudo BIND_HOST=0.0.0.0 bash install.sh${N}，再打开 ${B}http://${PUB_IP}:${PORT}/install${N}（注意暴露公网端口的安全风险）"
else
  say "Nginx 反代目标请指向 ${B}http://127.0.0.1:${PORT}${N}；也可直接访问 ${B}${ACCESS_BASE}/install${N}"
fi
printf '\n'
say "${D}向导里会填：站点名称、根域名、默认指向 IP、管理员账号、DNS 平台凭证（可跳过）、安装令牌。${N}"
say "${D}提交后自动生成 .env、加密写入凭证并建好管理员，无需再敲任何命令。${N}"
hr
printf '\n'
