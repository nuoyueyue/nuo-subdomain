#!/usr/bin/env bash
# SubHub 数据备份：用 SQLite VACUUM INTO 取一致性快照，连同加密凭证一起打包，保留最近 N 份。
# 用法：sudo bash scripts/backup.sh
# 环境变量：APP_DIR（默认 /opt/subhub）、BACKUP_DIR（默认 /var/backups/subhub）、BACKUP_KEEP（默认 7）
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/subhub}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/subhub}"
BACKUP_KEEP="${BACKUP_KEEP:-7}"
DATA_DIR="${DATA_DIR:-${APP_DIR}/data}"
DB_FILE="${DATA_DIR}/subhub.sqlite"

NODE_BIN="${NODE_BIN:-$(command -v node || true)}"
if [ -z "$NODE_BIN" ] && [ -x /opt/node/bin/node ]; then NODE_BIN=/opt/node/bin/node; fi
[ -x "$NODE_BIN" ] || { echo "[backup] 找不到 node（可设置 NODE_BIN=/opt/node/bin/node）" >&2; exit 1; }
[ -f "$DB_FILE" ] || { echo "[backup] 数据库不存在：$DB_FILE（站点是否已安装？）" >&2; exit 1; }

umask 077
mkdir -p "$BACKUP_DIR"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1) 一致性快照（含 WAL 中尚未 checkpoint 的数据）
"$NODE_BIN" --input-type=module - "$DB_FILE" "$TMP/subhub.sqlite" <<'NODE'
import { DatabaseSync } from 'node:sqlite';
const [src, dst] = process.argv.slice(2);
const db = new DatabaseSync(src);
try {
  db.exec('PRAGMA busy_timeout = 5000');
  const escaped = dst.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
} finally {
  db.close();
}
NODE

# 2) 加密凭证与安装信息（主密钥在 .env，请单独妥善保管，二者需配对才能恢复）
HAS_SECRETS=0
if [ -f "${DATA_DIR}/secrets.enc" ]; then
  cp -p "${DATA_DIR}/secrets.enc" "$TMP/secrets.enc"
  HAS_SECRETS=1
fi
if [ -f "${DATA_DIR}/install.json" ]; then
  cp -p "${DATA_DIR}/install.json" "$TMP/install.json"
fi

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="${BACKUP_DIR}/subhub-${STAMP}.tar.gz"
tar czf "$OUT" -C "$TMP" .
chmod 600 "$OUT" 2>/dev/null || true
echo "[backup] 已生成 ${OUT}（$(du -h "$OUT" | awk '{print $1}')）"
if [ "$HAS_SECRETS" = "1" ]; then
  echo "[backup] 提醒：归档内含 secrets.enc，需与 APP_MASTER_KEY 分开保管；恢复时解压覆盖 data/ 即可"
else
  echo "[backup] 本包不含 DNS 凭证（当前未配置）"
  echo "[backup] 提醒：恢复后需重新在后台录入 DNS 凭证；解压覆盖 data/ 可恢复账号与子域数据"
fi

# 3) 只保留最近 N 份
if [ "$BACKUP_KEEP" -gt 0 ] 2>/dev/null; then
  ls -1t "${BACKUP_DIR}"/subhub-*.tar.gz 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | while read -r old; do
    rm -f -- "$old"
  done
fi
