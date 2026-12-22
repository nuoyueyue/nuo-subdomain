<a id="zh"></a>

# SubHub

**简体中文** | [English](#english)

基于 **多家 DNS API（Spaceship / Cloudflare / 阿里云 DNS / 腾讯云 DNSPod）** 的二级域名分发平台。用户自助申请 `xxx.你的域名`，管理员审核或自动放行，记录由服务端直接写入对应平台的 DNS 区域，无需再登录域名商后台。

零第三方依赖，只用 Node.js 内置模块（`node:http` + `node:sqlite` 存储），一条命令启动。

![首页](docs/home.png)

| 域名详情：SSL 证书 / 剩余天数 / 解析模式 / 记录 | 添加解析记录：类型 / 主机名后缀 / 记录值 / TTL |
| --- | --- |
| ![详情页](docs/detail.png) | ![添加记录](docs/modal.png) |

```
浏览器（原生 JS SPA）  ──►  Node 服务端  ──►  Spaceship / Cloudflare / 阿里云 / 腾讯云 DNS API
                                  │
                            data/subhub.sqlite（用户 / 子域 / 日志，SQLite WAL）
```

---

## 1. 安装

### 1.1 三步完成部署（网页安装向导）

**第 1 步** 把仓库放到服务器（`git clone` 或上传 zip 解压），进入项目目录执行：

```bash
sudo bash install.sh                    # 默认仅监听本机 127.0.0.1:3000（供 Nginx 反代）
# 想换端口：sudo PORT=8080 bash install.sh
# 不用反代、直接公网 IP:端口 访问：sudo BIND_HOST=0.0.0.0 bash install.sh
```

脚本**不会再在终端里问任何问题**，只做环境准备：

| 步骤 | 做什么 |
|---|---|
| 1 | 检查 Node.js（>= 22），没有就自动装 Node 22 到 `/opt/node` |
| 2 | 备份旧 `data/`、`.env`，把程序释放到 `/opt/subhub` |
| 3 | 创建系统用户 `subhub` 并写 systemd 服务，开机自启并启动 |
| 4 | 轮询 `/api/setup/status` 直到服务就绪 |
| 5 | 打印浏览器安装向导地址与一次性安装令牌 |

结束时打印：

```text
  ──────────────────────────────────────────
  [OK] 环境已就绪，最后一步在浏览器里完成
  ──────────────────────────────────────────
  请用浏览器打开下面这个地址，按向导填写站点信息：

      http://127.0.0.1:3000/install
  （服务默认只监听本机 127.0.0.1:3000，不会直接暴露到公网）

  安装令牌（向导最后一步需要填写）：
      xxxxxxxxxxxxxxxx
  ──────────────────────────────────────────
```

**第 2 步** 默认监听 `127.0.0.1:3000`，安装向导有两种打开方式：用 Nginx 把面板域名反代到 `http://127.0.0.1:3000` 后访问 `https://你的域名/install`；或者安装时用 `sudo BIND_HOST=0.0.0.0 bash install.sh` 允许公网 IP 直连后打开 `http://服务器IP:3000/install`。打开后会看到五步安装向导：

![安装向导](docs/install.png)

| 步骤 | 要填的内容 | 说明 |
|---|---|---|
| ① 站点信息 | 站点名称、**根域名**、默认指向 IP、面板访问域名 | 根域名必填，例如 `example.com`；默认 IP 会自动探测公网 IP，只接受**公网 IPv4**（`127.0.0.1`、`10.x`、`192.168.x` 等内网/回环地址会在向导里直接拦截——它们申请子域时会被安全策略拒绝，可留空或不填，之后在后台「设置」里再配）；面板访问域名可留空 |
| ② 管理员账号 | 登录邮箱、密码 | 密码至少 8 位，可点「随机生成」 |
| ③ 分发规则 | 每个用户可注册数量、自动通过、开放注册 | 默认 10 个、自动通过、开放注册 |
| ④ DNS 平台 | 选择平台（Spaceship / Cloudflare / 阿里云 DNS / 腾讯云 DNSPod）并填对应凭证 | **可留空**，留空则以模拟模式运行，之后在后台「设置」补录；支持随时切换平台 |
| ⑤ 确认安装 | 核对摘要、**安装令牌** | 令牌由首次启动自动生成并打印在终端（或 `cat /opt/subhub/data/setup.token`），防止公网端口在安装窗口被他人抢注管理员；安装完成后自动失效 |

**第 3 步** 点「完成安装」，系统自动完成：

- 生成 `.env`（随机 `SESSION_SECRET`、`APP_MASTER_KEY`，权限 600）
- 把所选 DNS 平台的凭证用 **AES-256-GCM** 加密写入 `data/secrets.enc`，不落明文
- 写入根域名、分发规则，创建管理员账号，写入 `data/install.json`
- 直接签发登录会话，点「进入管理面板」就是已登录的管理员

> 向导只在**首次启动**时出现：`data/install.json` 不存在且库里还没有管理员时，访问任何页面都会跳到 `/install`，其它接口返回 503。
> 升级已有部署（库里已有管理员）不会弹出向导。
> 半途关掉浏览器不要紧：配置还没提交前状态不变，重新打开 `/install` 继续填即可。

### 1.2 手动运行（开发 / 本地预览）

```bash
node server/index.js      # Node >= 22
```

打开 <http://localhost:3000>，同样会进入网页安装向导，填完即可用。

如果想跳过向导直接用 `.env` 配置，可先 `cp .env.example .env` 再启动：此时会按 `.env` 里的 `ADMIN_EMAIL` / `ADMIN_PASSWORD` 自动创建管理员，并跳过安装向导。

> 未填写 API 凭证时，服务端自动进入**模拟模式**：所有操作只写本地 JSON，不碰真实 DNS，方便先跑通流程和改界面。页面顶部会显示全局红色警示条「当前为模拟模式，所作操作不会写入真实 DNS」，后台设置页也有同样的提示。

### 1.3 部署到自己的服务器（从 GitHub 拉取）

```bash
ssh root@你的服务器IP
git clone https://github.com/nuoyueyue/nuo-subdomain.git
cd nuo-subdomain
sudo bash install.sh
```

- 国内服务器访问 GitHub 较慢时，可以先把仓库 zip 下载到本地，用宝塔面板或 `scp` 上传到服务器，解压后进入目录执行 `sudo bash install.sh`。
- 脚本最后会打印安装地址：默认只监听本机 `http://127.0.0.1:3000/install`（不会暴露公网）——推荐用 Nginx 反代到面板域名后访问；想直接公网 IP:端口 访问则执行 `sudo BIND_HOST=0.0.0.0 bash install.sh`，再打开 `http://服务器IP:3000/install`。
- 用 Nginx 反代只需放行 80/443；直接 IP 直连才需要放行 `3000` 端口（并建议限制来源 IP）。

**如何确认部署成功**

```bash
systemctl status subhub                          # 显示 active (running)
curl http://127.0.0.1:3000/api/setup/status      # 返回 JSON：needsSetup 为 true / false
```

### 1.4 在已有旧版上升级（保留数据）

- 在旧部署（默认 `/opt/subhub`）上再次执行 `sudo bash install.sh`：脚本检测到已有 `.env` / `data/` 会先备份到 `/root/subhub-data-时间.tar.gz`，再覆盖程序文件；**不会弹安装向导**，原管理员账号、域名与解析数据都保留。
- 升级后按 `Ctrl+F5` 强制刷新页面，让浏览器加载新的前端资源。
- 统一认证功能已彻底移除：旧 `.env` 里残留的 `SSO_*` 配置会被忽略（可直接删除），登录一律使用本站邮箱 + 密码账号系统。
- 升级时旧版 `data/db.json` 会在首次启动自动迁移为 SQLite（`data/subhub.sqlite`），原文件改名为 `db.json.migrated` 作为备份。

### 1.5 不动线上旧版，另开端口试新版

```bash
sudo APP_DIR=/opt/subhub-test NO_SYSTEMD=1 PORT=3001 bash install.sh
cd /opt/subhub-test && sudo -u subhub PORT=3001 /opt/node/bin/node server/index.js
```

浏览器打开 `http://服务器IP:3001/install`（安全组放行 3001 端口）。测试完按 `Ctrl+C` 停掉并删除 `/opt/subhub-test` 即可，不影响 `/opt/subhub` 的线上服务。

### 1.6 运行单元测试

```bash
node --test          # 需要 Node >= 22，零额外依赖
```

共 63 个用例，覆盖：前缀 / 记录值 / CNAME / TTL 校验，内网地址拦截，配额与去重，首域审核，用户单独额度，记录增删改与对账（含反向差集清理），删除失败孤儿队列与重试，举报待复核标记与解除，临时密码强制改密、暂停不占配额、默认本机监听与日志批量落盘，凭证 AES-256-GCM 加解密与旧格式兼容，SQLite 存储与旧 `db.json` 迁移，密码策略、哈希与登录限流，限流器容量淘汰，管理员写限流，TOTP 两步验证 / 恢复码、注册人机验证开关、设置变更日志旧值比对、健康检查与改密申请持久化、管理端日志分页（可翻到第 501 条 / 游标 / 时间范围），客户端 IP 解析，DNS 平台元数据、默认指向 IP 公网校验等。

### 1.7 数据存储与多实例

- 数据存储在 `data/subhub.sqlite`（Node 22 内置 `node:sqlite`，WAL 模式），写操作按行 upsert 并立即提交，不再全量重写 JSON 文件。
- 旧版 `data/db.json` 会在首次启动时自动迁移；迁移后删除 `data/subhub.sqlite` 即可重置（会重建管理员）。
- 多实例：多个进程 / 容器指向同一个 `data/` 目录（同一台机器共享磁盘）即可；每个请求进来时会根据 SQLite `PRAGMA data_version` 自动刷新内存视图，实例之间能看到彼此写入的数据。

---

### 1.8 安全与防滥用（内置，无需额外配置）

- **安装令牌**：未安装时服务自动生成一次性 `data/setup.token`（权限 600）并打印到启动日志，提交安装向导必须携带；完成安装后立即删除。未配置令牌时只允许本机回环地址完成安装。
- **私有地址拦截**：`A / AAAA` 记录禁止指向内网、回环、链路本地与保留地址（`10.x`、`127.x`、`192.168.x`、`169.254.x` 等，避免 SSRF / 内网探测）；TLS 证书检测也只对公网地址握手。
- **注册风控**：单 IP 每小时最多注册 `REGISTER_PER_IP_HOUR`（默认 5）个，全站每日上限 `REGISTER_DAILY_LIMIT`（默认 50）；可设置 `REGISTER_INVITE_CODE` 开启邀请码；**可选人机验证**：配置 `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`（Cloudflare Turnstile）后注册必须通过校验，留空则不启用；新账号首个子域默认强制人工审核（后台可关）。
- **写操作限流**：普通用户 DNS 写操作 12 次/分钟、300 次/天（可配），超限返回 429；**管理员同样受限**，默认 36 次/分钟、900 次/天（`ADMIN_WRITE_PER_MINUTE` / `ADMIN_WRITE_PER_DAY`，普通用户 3 倍），避免管理员会话被劫持后无限下发 DNS 记录；公共查重与举报各自独立限流；限流数据带过期清理与容量上限。
- **两步验证（2FA）**：账户页可开启 TOTP（Google Authenticator / 1Password 等，RFC 6238，零第三方依赖）；开启时展示 8 个一次性恢复码（哈希入库、用后失效）；登录先校验密码，再要求 6 位动态码或恢复码，验证码连续失败 5 次锁定 10 分钟。管理员账号建议开启。
- **登录保护**：统一 `getClientIp()`，仅在连接来自本机回环代理时采信 `X-Forwarded-For`（`TRUST_PROXY` 可调）；IP + 邮箱 10 分钟 8 次，账号维度宽阈值 50 次，避免被恶意锁死管理员。
- **删除失败不丢账**：删除子域时若线上删除失败（非鉴权错误），子域进入「待清理」队列，管理端概览可查看并重试，不再假装成功。
- **双向对账**：除补写缺失记录外，还会列出线上多出来、非平台创建的记录；开启「自动删除非平台记录」后对账时清理（默认关闭）。
- **举报待复核（不中断解析）**：24 小时内同一本站域名被 ≥3 个**不同来源 IP** 举报，或出现 ≥3 种**不同举报类型**时，自动标记「待复核」并在用户端显示黄条，解析暂不中断（`REPORT_AUTO_SUSPEND` 可调 / 0 关闭）。管理端「域名审核 → 待复核」可一键 **核实无问题**（解除标记并批量忽略该域名待处理举报）或 **暂停解析**。计数口径：同一来源 IP + 同一域名 + 同一类型 24 小时内只计一次（来源以匿名哈希记录，不存明文 IP）；不同 IP 分别计数，不同类型分别计数，因此上限为「来源数 × 类型数」。
- **紧急暂停**：后台「站点设置」可一键暂停全部新申请与解析写入，用于滥用应急处置。
- **会话与密码**：停用账号 / 重置密码自动踢掉该用户全部会话；支持「退出所有设备」；改密后只保留当前会话；拒绝常见弱密码；管理员重置用户密码无需邮件服务（生成随机临时密码）。**强制改密**：被重置密码的账号（`mustChangePassword`）下次登录后会停在改密页，服务端同时拒绝改密前的所有业务接口（如申请子域），改密成功后才恢复。**忘记密码申请**：登录页可提交重置申请（不泄露邮箱是否注册），管理端「用户」页看到待处理队列，一键生成临时密码并强制改密。
- **配额口径**：已暂停（`suspended`，管理员处置中）与已驳回的子域**不占用**用户额度，用户可继续申请新子域。
- **危险操作二次确认**：切换 DNS 平台、增加或删除根域名，以及管理员**暂停解析**、**删除用户域名**，都需要输入当前管理员密码。
- **响应头与静态文件**：内置 CSP、HSTS（仅在 HTTPS 上下文下发：直连 TLS、反代传 `X-Forwarded-Proto: https` 或 `PUBLIC_URL` 为 https；按 RFC 6797，HTTP 响应中的 HSTS 会被浏览器忽略）、`Permissions-Policy`、`X-Content-Type-Options`；静态服务显式拒绝点文件与越界路径；写请求校验 `Origin` / `Sec-Fetch-Site`。
- **可观测与备份**：日志保留 **20000 条 / 180 天**（`LOG_LIMIT` / `LOG_RETENTION_DAYS` 可配）；`log()` 写入内存后按 1 秒合并批量落盘（`scheduleLogFlush`，只提交 logs 表，退出 / 关闭库 / 跨实例同步前自动 flush），不再每条日志都 diff 全库；后台支持一键导出全部数据 JSON 与域名 CSV；`APP_MASTER_KEY` 支持写成 `file:/run/secrets/xxx` 与密文分开存放。**健康与指标**：`/healthz` 返回进程与 SQLite 状态（DB 异常时 503）；`/metrics` 输出 Prometheus 文本指标（子域状态分布、用户数、日志行数、孤儿队列、密码申请、限流拒绝次数、DNS 写失败次数等），需管理员会话、`METRICS_TOKEN` 或本机回环访问。**自动备份**：`scripts/backup.sh` 用 SQLite `VACUUM INTO` 取一致性快照并打包 `secrets.enc`（未配置凭证时归档不含该文件，并在输出中明确提示「本包不含 DNS 凭证（当前未配置）」），`install.sh` 会注册每日 03:00 的 systemd timer，默认保留 7 份到 `/var/backups/subhub`（定时器仅 Linux/systemd，Windows 用法见常见问题）。

---

## 2. 配置 DNS 平台

### 2.1 支持的平台

| 平台 | 需要填的凭证 | 权限 / 前提 | 说明 |
| --- | --- | --- | --- |
| **Spaceship** | API Key + API Secret | 至少 `dnsrecords:read`、`dnsrecords:write`（建议加 `domains:read`） | 到 Spaceship → API Manager 创建 |
| **Cloudflare** | API Token（一个字段） | `Zone → DNS → Edit` 与 `Zone → Zone → Read` | 域名 NS 需托管在 Cloudflare |
| **阿里云 DNS** | AccessKey ID + AccessKey Secret | 建议 RAM 用户授予 `AliyunDNSFullAccess` | 走云解析 DNS `2015-01-09` 接口；免费版 TTL 最小 600（会自动兜到 600） |
| **腾讯云 DNSPod** | SecretId + SecretKey | 建议 CAM 子账号授予 `QcloudDNSPodFullAccess` | 走 DNSPod `2021-03-23` 接口；免费版 TTL 最小 600 |

共同前提：**根域名的 NS 必须指向对应平台的 DNS**，否则写入的记录不会生效。切换平台不会改动已有数据，但不同平台之间需要各自配置根域名。

### 2.2 在后台切换平台与录入凭证（推荐）

用管理员登录 → 左侧 **站点设置 → DNS 平台**：

![DNS 平台设置](docs/dns-provider.png)

1. 在「切换平台」下拉里选平台（已配置过的会显示「已配置」）；
2. 填入该平台的凭证字段（Cloudflare 只有一个 API Token 输入框）；
3. 点 **保存并切换**，凭证会以 **AES-256-GCM** 加密写入 `data/secrets.enc`，`.env` 只记录 `DNS_PROVIDER`；
4. 点 **测试连接**：会分别校验凭证是否有效、能否读取域名列表、能否读取已配置根域名的解析记录。

> 凭证字段留空直接点保存 = 只切换平台，不改动已保存的凭证；目标平台还没配置过时会提示先填凭证。
> 切换后立即生效，不需要重启服务（写入的 `.env` 与 `secrets.enc` 会在重启后继续生效）。

### 2.3 命令行录入（无浏览器时）

```bash
cd /opt/subhub
node server/secrets-cli.js set --provider cloudflare --key <API Token>
node server/secrets-cli.js set --provider aliyun --key <AccessKeyId> --secret <AccessKeySecret>
node server/secrets-cli.js set --provider tencent --key <SecretId> --secret <SecretKey>
node server/secrets-cli.js set            # 交互式：先选平台再输入凭证（不回显）
node server/secrets-cli.js show           # 查看当前平台与各平台掩码
```

同样会把凭证加密写入 `data/secrets.enc` 并把 `DNS_PROVIDER` 写进 `.env`（重启服务生效）。

也可以在 `.env` 里用环境变量明文回退（不推荐，建议尽快用向导或后台改为加密）：`SPACESHIP_API_KEY/SECRET`、`CLOUDFLARE_API_TOKEN`、`ALIYUN_ACCESS_KEY_ID/SECRET`、`TENCENT_SECRET_ID/KEY`。

### 2.4 凭证加密存储

```
data/secrets.enc      密文：salt / iv / tag / ciphertext，每份独立随机，内含各平台凭证
.env APP_MASTER_KEY   主密钥，只用于解密，本身不落进密文（权限 600）
.env DNS_PROVIDER     当前启用的平台：spaceship | cloudflare | aliyun | tencent
```

**边界要说清**：主密钥与密文放在同一台机器上，防的是「`.env` 被误提交、被截图、被备份带走、被 `cat` 到日志里」这类泄露，防不了拿到整机 root 的人——那种场景只能上 KMS 或系统钥匙串。**主密钥丢了凭证就解不开**，换机部署要把 `.env` 里那一行和 `data/secrets.enc` 一起带走；密文与主密钥都不进 Git。

> 凭证只在服务端内存里解密使用，永远不会下发到浏览器；`public/` 目录里没有任何密钥。会话令牌在 `subhub.sqlite` 里也只存 `sha256`，拿到库文件无法直接冒用登录态。

### 2.5 根域名

后台「站点设置 → 根域名」添加你要分发的域名，例如 `example.com`。点「从服务商同步」会按当前平台拉取账号下的域名并一键添加。

---

## 3. 功能

### 账号与登录（内置账号系统）

本项目只使用**平台自带的账号体系**：登录页用邮箱 + 密码注册 / 登录（`scrypt` 加盐哈希，HttpOnly 会话 Cookie，7 天有效），管理员可在「用户」里停用账号、调整角色。

统一认证（SSO）功能已彻底移除，不需要任何外部认证服务，也不存在 `SSO_*` 配置项。

### 用户端

- 注册 / 登录（scrypt 加盐哈希，HttpOnly 会话 Cookie，7 天；支持 TOTP 两步验证；可选 Turnstile 人机验证；登录页「忘记密码」可提交重置申请）
- 首页实时查询前缀是否可用（先查平台数据，再做一次真实 DNS 探测，避免抢注冲突）
- 申请子域：选根域名 → 填前缀 → 选 `A / AAAA / CNAME / TXT` → 填指向 → 选 TTL
- 域名列表：状态、一键复制、改指向（自动先删旧记录再写新记录）、删除（同步回收线上记录，失败自动进入待清理队列）
- 详情页：SSL 证书、根域名到期、解析模式、DNS 记录增删改；证书 10 分钟 / 解析 60 秒缓存，「刷新检测」会绕过缓存实时重查
- 配额与「生效中 / 待审核 / 已暂停」统计；账户页支持退出所有设备、开启 / 关闭 TOTP 两步验证

### 管理端

- 概览：用户数、已分发、生效中、待审核、失败数、状态分布、最近日志
- 域名审核：按状态筛选，通过 / 驳回（可填理由）/ 重试失败记录 / 删除
- 用户：停用启用（同步踢掉会话）、升降管理员、**单独调整额度**、**重置密码**（生成随机临时密码，并标记「需改密」；对方下次登录强制改密后才能继续操作）
- 站点设置：站点名、标语、开放注册、自动通过、新账号首域审核、紧急暂停、单用户上限、风险提示、保留前缀、根域名列表、自动清理非平台记录、**DNS 平台切换与凭证管理**（需管理员密码确认）
- **对账 DNS**：补写缺失记录、纠正状态、列出线上非平台记录（可自动清理）、重试待清理的删除失败记录
- **举报处理**：多次举报自动标记待复核（不自动中断解析）；管理端可核实无问题解除标记并批量忽略该域名的待处理举报，或暂停解析；也可按单条举报处理 / 忽略 / 重新打开
- **用户重置密码申请**：登录页「忘记密码」提交的申请在「用户」页顶部展示，可一键生成临时密码（强制改密）或忽略
- **数据导出**：全部数据 JSON（`/api/admin/export/all.json`）与域名列表 CSV（`/api/admin/export/subdomains.csv`）
- 操作日志（默认保留 20000 条 / 180 天，可按 `LOG_LIMIT` / `LOG_RETENTION_DAYS` 调整；按 1 秒合并批量落盘；页面支持分页翻看全部日志，接口支持 `?page` / `?pageSize`、`?before` 游标与 `?from` / `?to` 时间范围；站点设置变更会记录「旧值 → 新值」）

### 内置校验

| 项 | 规则 |
| --- | --- |
| 前缀 | 2–40 位，`a-z0-9-`，不能以 `-` 开头结尾，禁止 `xn--` |
| 保留词 | `www` `mail` `ns*` `api` `admin` 等，可在后台维护 |
| 唯一性 | 同一 FQDN 只能有一个未驳回记录 |
| A / AAAA | 必须是合法 IPv4 / IPv6，且不能是内网 / 回环 / 保留地址（管理端可放行） |
| CNAME / MX | 必须是合法域名，且不能指向本根域名下；可配置禁止后缀 |
| TTL | 申请与记录编辑统一夹到 60–86400 秒（各平台免费版再自动兜底到 600） |
| 配额 | 站点默认上限（默认 10），可按用户单独调整 |
| 写操作 | 每用户 12 次/分钟、300 次/天（可配）；管理员 36 次/分钟、900 次/天（可配，不再豁免） |
| 注册 | 单 IP 5 次/小时、全站 50 次/天（可配），可选邀请码、Turnstile 人机验证，新账号首域人工审核 |
| 登录 | IP + 邮箱 10 分钟 8 次，账号维度 50 次；2FA 验证码 5 次/10 分钟 |

---

## 4. 目录结构

```
subhub/
├── install.sh         环境安装脚本（装 Node → 部署到 /opt/subhub → 启动，无交互）
├── server/
│   ├── index.js       HTTP 入口、静态资源、优雅退出
│   ├── http.js        极简路由器 / 中间件 / 静态文件（零依赖）
│   ├── api.js         路由挂载与中间件入口
│   ├── routes/        接口路由：public / auth / user / admin（+ shared 工具与写限流）
│   ├── setup.js       网页安装向导：状态判定、写入 .env 与加密凭证、建管理员
│   ├── provider-config.js  切换 DNS 平台 / 保存平台凭证（写 secrets.enc 与 .env）
│   ├── auth.js        scrypt 密码、会话、权限中间件
│   ├── domains.js     业务校验、记录构建、增删改、对账
│   ├── inspect.js     实时检测 SSL 证书（剩余天数）与 DNS 解析模式
│   ├── dns/           DNS 服务商适配层
│   │   ├── facade.js  门面：按 DNS_PROVIDER 分发，统一 status/testConnection
│   │   ├── meta.js    平台元数据（字段、权限提示）
│   │   ├── spaceship.js / cloudflare.js / aliyun.js / tencent.js
│   │   ├── mock.js    模拟模式（未配置凭证时）
│   │   └── common.js  记录形状转换、串行队列、错误类型
│   ├── store.js       SQLite 存储（WAL、行级 upsert、多实例同步、旧库迁移）
│   ├── limits.js      限流器 / TTL 缓存（带过期清理与容量上限）
│   ├── net-guard.js   客户端 IP 解析 + 内网地址判定
│   ├── totp.js        TOTP 两步验证（RFC 6238）与恢复码
│   ├── turnstile.js   可选的 Cloudflare Turnstile 人机验证
│   ├── metrics.js     运行指标计数（/metrics）
│   ├── password-policy.js  弱密码校验
│   └── config.js      .env 解析
├── scripts/backup.sh  数据备份脚本（VACUUM INTO + secrets.enc，保留最近 N 份）
├── public/
│   ├── index.html
│   ├── install.html   网页安装向导页面
│   └── assets/{style.css, app.js, boot.js, install.css, install.js}
├── tests/             单元测试（node:test，63 个用例：validation / store / secrets / auth-dns / domain-flow / hardening）
├── docs/              README 截图
├── data/subhub.sqlite 运行时生成（SQLite），删掉即重置
├── data/install.json  安装完成标记（删掉它 + subhub.sqlite 可重新走安装向导）
└── .env               由安装向导生成（也可手动维护）
```

---

## 5. 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/setup/status` | 安装向导：是否需要安装 + 默认值 |
| POST | `/api/setup/complete` | 安装向导：提交配置，生成 .env / 凭证 / 管理员 |
| GET | `/api/config` | 站点配置 + 当前用户 + 统计 |
| POST | `/api/public/check` | 前缀可用性检查 |
| POST | `/api/auth/register` `/login` `/logout` | 认证 |
| GET | `/api/me/subdomains` | 我的子域 |
| POST | `/api/me/subdomains` | 申请 |
| PATCH/DELETE | `/api/me/subdomains/:id` | 改指向 / 删除 |
| GET | `/api/admin/overview` | 概览 |
| GET | `/api/admin/subdomains` | 全部记录（可 `?status=`） |
| POST | `/api/admin/subdomains/:id/approve` `/reject` | 审核 |
| GET/PATCH | `/api/admin/users(/:id)` | 用户管理 |
| GET/PUT | `/api/admin/settings` | 站点设置 |
| POST | `/api/admin/dns/provider` | 切换 DNS 平台 / 保存平台凭证 |
| POST | `/api/admin/spaceship/test` | 测试当前平台连接 |
| GET | `/api/admin/spaceship/domains` | 按当前平台拉取域名列表 |
| POST | `/api/admin/sync` | 对账（缺失补写 + 非平台记录差集 + 孤儿重试） |
| GET | `/api/admin/orphans` | 待清理的删除失败记录（`POST /:id/retry` 重试） |
| POST | `/api/admin/users/:id/reset-password` | 管理员重置用户密码 |
| POST | `/api/auth/logout-all` | 退出当前账号的所有设备 |
| GET | `/api/admin/export/all.json` · `/subdomains.csv` | 导出全部数据 / 域名列表 |
| GET | `/api/admin/logs` | 日志（分页：`?page` / `?pageSize`，或 `?before` 游标、`?from` / `?to` 时间范围） |

Spaceship 侧用到的三个接口：

- `GET /v1/dns/records/{domain}?take=500&skip=0`
- `PUT /v1/dns/records/{domain}` ，body `{ force: false, items: [...] }`
- `DELETE /v1/dns/records/{domain}` ，body 为记录数组（若返回 400/422 会自动改用 `{ items: [...] }` 重试）

写操作全部走串行队列（间隔 260ms），遇到 `429` 会按 `Retry-After` 自动重试。

---

## 6. 手动部署（不使用 install.sh 时）

### 6.1 systemd

```ini
[Unit]
Description=SubHub
After=network.target

[Service]
User=subhub
WorkingDirectory=/opt/subhub
ExecStart=/usr/bin/node server/index.js
Restart=always
Environment=NODE_ENV=production
Environment=PORT=3000
EnvironmentFile=-/opt/subhub/.env

[Install]
WantedBy=multi-user.target
```

> 服务默认只监听 `127.0.0.1:3000`（`HOST` 默认 `127.0.0.1`），由 Nginx 反代对外提供访问；如果不用反代、要直接公网 `IP:3000` 访问，请在 `.env` 或 unit 里显式设置 `HOST=0.0.0.0`，并自行承担端口暴露风险。

### 6.2 Nginx 反代

```nginx
server {
    listen 443 ssl http2;
    server_name sub.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> `EnvironmentFile` 前的 `-` 表示 `.env` 不存在也不报错：首次启动用 `PORT` 进入安装向导，向导提交后会生成 `.env`。

上线检查清单：

- [ ] 首次启动后先打开 `/install` 完成网页安装向导（或手动配置 `.env`，并设置 `DNS_PROVIDER`）
- [ ] `SESSION_SECRET` 由向导随机生成；若手写 `.env`，请用 `openssl rand -hex 32`
- [ ] `PUBLIC_URL=https://...`，Cookie 才会带 `Secure`
- [ ] `NODE_ENV=production`
- [ ] `data/` 目录定期备份（所有用户与子域数据都在这里）
- [ ] `data/secrets.enc` 与 `.env` 里的 `APP_MASTER_KEY` **成对备份**，缺一个就解不开凭证
- [ ] `.env`、`data/secrets.enc` 权限 600，属主为运行服务的用户：`chown app:app .env data/secrets.enc && chmod 600 .env data/secrets.enc`
- [ ] 确认 `git status` 里没有 `.env` / `data/`
- [ ] 若前面有 CDN / 反代，确认 `X-Forwarded-For` 已透传，否则登录限流会误判

---

## 7. 常见问题

**Q：状态卡在「写入失败」？**
先看后台概览里的失败数，点「测试连接」确认凭证。常见原因：Key/Secret 只有一个、权限没勾 `dnsrecords:write`、记录与现有同名记录冲突（`force: false` 会拒绝覆盖）、域名 NS 不在 Spaceship。

**Q：改了指向但访问还是旧的？**
DNS 缓存。把 TTL 调到 60–300 秒再改，等旧 TTL 过期。

**Q：CNAME 写入报错？**
Spaceship 不同版本对 CNAME 字段名有差异，默认用 `cname`；若接口报字段错误，在 `.env` 设 `CNAME_FIELD=target` 后重启。

**Q：提示「解密失败：APP_MASTER_KEY 与 secrets.enc 不匹配」？**
换过主密钥，或只拷了 `secrets.enc` 没拷 `.env`。重新跑一次 `node server/secrets-cli.js set` 录入即可（旧密文会被覆盖）。同理，`.env` 里的 `APP_MASTER_KEY` 缺失时服务会安全降级为模拟模式，不会崩。

**Q：想清空数据重来？**
停服务 → 删掉 `data/install.json` 与 `data/subhub.sqlite`（以及 `-wal` / `-shm` 文件）→ 启动，会重新进入网页安装向导，可以从头填写站点信息。
只删 `data/subhub.sqlite` 而保留 `install.json` 的话，会按 `.env` 里现有配置重建管理员（未写 `ADMIN_PASSWORD` 时默认密码为 `admin88888`，登录后请立刻修改）。

**Q：登录用的是统一认证吗？**
不是。统一认证（SSO）已从项目中彻底删除，只用本站自带的邮箱 + 密码账号系统，`.env` 里残留的 `SSO_*` 配置会被忽略。

**Q：能跑多个实例 / 容器吗？**
可以。只要它们共用同一个 `data/` 目录（SQLite 文件），每次请求会按 `PRAGMA data_version` 自动刷新数据；写操作按行提交，不会互相覆盖整库。

**Q：阿里云 / 腾讯云 / Cloudflare 的凭证填了但测试失败？**
先看报错：`401/403` 一般是凭证不配对或权限不足（阿里云要 `AliyunDNSFullAccess`，腾讯云要 `QcloudDNSPodFullAccess`，Cloudflare Token 要 `Zone:DNS:Edit` + `Zone:Zone:Read`）；`404` 是当前令牌看不到该域名；另外确认根域名的 NS 确实托管在该平台（后台「从服务商同步」能拉到域名说明平台选对了）。免费版 TTL 最小 600，选 60 会被自动调整为 600。

**Q：打开首页却一直跳 `/install`？**
说明安装向导还没提交完成（或 `data/install.json` 没写成，检查 `data/` 目录权限，属主应为 `subhub`）。完成向导后访问 `/install` 会自动跳回首页。

**Q：安装向导最后一步的「安装令牌」在哪看？**
终端启动日志里的「安装令牌」一行，或服务器上执行 `cat /opt/subhub/data/setup.token`（`install.sh` 结束时也会打印）。令牌一次性使用，安装完成后文件会自动删除。

**Q：忘记密码怎么办？**
不依赖邮件服务：普通用户在登录页点「忘记密码？」提交申请（系统不会泄露邮箱是否注册），管理员在「后台 → 用户」顶部看到「重置密码申请」，一键生成随机临时密码（只显示一次）；用户用临时密码登录后会被强制进入改密页，改密前无法进行任何业务操作。管理员也可以直接在用户列表点「重置密码」。管理员自己忘记密码时，建议提前保留第二个管理员账号或妥善保管恢复码。

**Q：如何开启两步验证 / 管理员 2FA？**
登录后在「账户」页找到「两步验证（2FA）」，点击开启，用验证器 App 扫描/手动输入密钥并填写 6 位动态码；成功后页面会展示 8 个一次性恢复码，请离线保存。之后登录需要先输密码再输动态码或恢复码。关闭时需输入当前密码与验证码。

**Q：为什么上传的 A 记录填 `127.0.0.1` 被拒绝？**
内置防内网探测：`A / AAAA` 不允许指向内网、回环、链路本地与保留地址。如确有内部测试需求，可在数据库设置项 `allowPrivateIps` 自行承担风险开启。

**Q：用户操作提示「操作过于频繁」？**
内置按用户限流（普通用户 12 次/分钟、300 次/天；管理员同样受限，默认 36 次/分钟、900 次/天，防止会话被劫持后无限下发 DNS 记录）和注册限流（单 IP 5 次/小时、全站 50 次/天）；可在 `.env` 调整 `DNS_WRITE_PER_MINUTE`、`DNS_WRITE_PER_DAY`、`ADMIN_WRITE_PER_MINUTE`、`ADMIN_WRITE_PER_DAY`、`REGISTER_PER_IP_HOUR`、`REGISTER_DAILY_LIMIT` 后重启。

**Q：怎么开启邀请码注册？**
在 `.env` 设置 `REGISTER_INVITE_CODE=你的邀请码` 后重启，注册表单会要求填写邀请码。

**Q：日志和备份怎么管理？**
日志默认保留最近 20000 条、180 天（`LOG_LIMIT` / `LOG_RETENTION_DAYS`），写入时内存缓冲 1 秒合并批量落库；后台「操作日志」支持分页（每页 100 / 200 / 500 条，可翻到任意历史记录；接口为 `GET /api/admin/logs?page=2&pageSize=200`，也支持 `?before=<ISO 时间>` 游标和 `?from=` / `?to=` 时间范围）；后台概览可一键导出全部数据 JSON，域名审核页可导出 CSV。自动备份：`install.sh` 会注册每日 03:00 的 `subhub-backup.timer`，调用 `scripts/backup.sh`（SQLite `VACUUM INTO` 一致性快照 + `secrets.enc`，默认保留 7 份到 `/var/backups/subhub`，可用 `BACKUP_DIR` / `BACKUP_KEEP` 调整）；也可手动执行 `sudo bash /opt/subhub/scripts/backup.sh`。归档内含加密凭证，请与 `.env` 里的 `APP_MASTER_KEY` **分开保管**、成对恢复；若站点尚未配置 DNS 凭证（无 `data/secrets.enc`），脚本会输出「本包不含 DNS 凭证（当前未配置）」。
**定时备份仅 Linux/systemd**（由 `install.sh` 注册）。Windows / Git Bash 下可手动运行 `APP_DIR=/c/subhub BACKUP_DIR=/c/backups/subhub bash scripts/backup.sh`（脚本本身可在 Git Bash 跑通）；需要每日自动执行时，在「任务计划程序」新建任务，操作填：程序 `C:\Program Files\Git\bin\bash.exe`，参数 `-lc "APP_DIR=/c/subhub BACKUP_DIR=/c/backups/subhub bash /c/subhub/scripts/backup.sh"`。

**Q：如何监控存活与指标？**
`GET /healthz` 返回 JSON（`ok`、`db`、`uptime`、`setupRequired`），SQLite 不可读时返回 503；`GET /metrics` 输出 Prometheus 文本指标（子域状态、用户数、日志行数、孤儿队列、待处理改密申请、限流拒绝、DNS 写失败等），需管理员会话、`METRICS_TOKEN` 请求头/查询参数，或本机回环直连（经反代时请配置 `METRICS_TOKEN`）。

---

## 8. 滥用防护建议

作为公开的子域分发站，建议再补几层：

1. 后台把「自动通过」关掉，改为人工审核；
2. 保留词里加上品牌名、常见钓鱼词（`paypal` `apple` `verify` 等）；
3. 前置 Nginx / CDN 限速；注册表单可配置内置的 Cloudflare Turnstile（`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`）；
4. 启用内置每日自动备份（`scripts/backup.sh` + `subhub-backup.timer`），发现违规子域直接删除（同时会清掉线上记录）。

本项目对违法违规用途不承担任何责任，请自行做好审核。

---

## 9. 开源协议

[MIT](LICENSE) © SubHub contributors

---

<a id="english"></a>

# SubHub

A self-hosted subdomain distribution platform powered by **multiple DNS APIs (Spaceship / Cloudflare / Alibaba Cloud DNS / Tencent Cloud DNSPod)**. Users request `xxx.yourdomain` themselves, admins approve or auto-approve, and records are written straight into your DNS zone by the server — no need to log in to the registrar console again.

Zero third-party dependencies: it uses only Node.js built-in modules (`node:http` + JSON storage), and starts with a single command.

[简体中文](#zh) | **English**

![Home](docs/home.png)

| Domain details: SSL certificate / days left / resolution mode / records | Add DNS record: type / hostname suffix / value / TTL |
| --- | --- |
| ![Details](docs/detail.png) | ![Add record](docs/modal.png) |

```
Browser (vanilla JS SPA)  ──►  Node server  ──►  Spaceship / Cloudflare / Alibaba Cloud / Tencent Cloud DNS API
                                   │
                             data/subhub.sqlite (users / subdomains / logs, SQLite WAL)
```

---

## 1. Installation

### 1.1 Three-step deployment (web setup wizard)

**Step 1** Put the repository on your server (`git clone` or upload the zip and extract it), then enter the project directory and run:

```bash
sudo bash install.sh                    # binds 127.0.0.1:3000 by default (for Nginx reverse proxy)
# custom port: sudo PORT=8080 bash install.sh
# direct public IP:port access without a proxy: sudo BIND_HOST=0.0.0.0 bash install.sh
```

The script **asks no questions in the terminal**. It only prepares the environment:

| Step | What it does |
|---|---|
| 1 | Checks for Node.js (>= 22); if missing or older, installs Node 22 to `/opt/node` |
| 2 | Backs up old `data/` and `.env`, then deploys the app to `/opt/subhub` |
| 3 | Creates the `subhub` system user and a systemd service, enables it at boot and starts it |
| 4 | Polls `/api/setup/status` until the service is ready |
| 5 | Prints the setup wizard URL and a one-time setup token |

When finished it prints:

```text
  ──────────────────────────────────────────
  [OK] 环境已就绪，最后一步在浏览器里完成
  ──────────────────────────────────────────
  请用浏览器打开下面这个地址，按向导填写站点信息：

      http://127.0.0.1:3000/install
  （服务默认只监听本机 127.0.0.1:3000，不会直接暴露到公网）

  安装令牌（向导最后一步需要填写）：
      xxxxxxxxxxxxxxxx
  ──────────────────────────────────────────
```

**Step 2** The server binds `127.0.0.1:3000` by default, so open the wizard either through Nginx (reverse-proxy your panel domain to `http://127.0.0.1:3000` and visit `https://your-domain/install`) or install with `sudo BIND_HOST=0.0.0.0 bash install.sh` to allow direct `http://SERVER_IP:3000/install` access. You will see a five-step setup wizard:

![Setup wizard](docs/install.png)

| Step | What to fill in | Notes |
|---|---|---|
| ① Site info | Site name, **root domain**, default target IP, panel domain | Root domain is required, e.g. `example.com`; the default IP is auto-detected from your public IP and must be a **public IPv4** (`127.0.0.1`, `10.x`, `192.168.x` and other private/loopback addresses are rejected right in the wizard because subdomain requests would refuse them later; leave it empty to configure in Admin → Settings); panel domain can be left empty |
| ② Admin account | Login email, password | Password must be at least 8 characters; a "random" button is provided |
| ③ Distribution rules | Max subdomains per user, auto-approve, open registration | Defaults: 10, auto-approve, open registration |
| ④ DNS provider | Pick a provider (Spaceship / Cloudflare / Alibaba Cloud DNS / Tencent Cloud DNSPod) and enter its credentials | **Optional** — leave empty to run in mock mode and add credentials later in Admin → Settings; you can switch providers at any time |
| ⑤ Confirm | Review the summary and enter the **setup token** | The token is generated on first start and printed in the terminal (or `cat /opt/subhub/data/setup.token`); it prevents anyone on the public port from claiming the admin account during the install window, and is deleted after installation |

**Step 3** Click "Complete installation". The system automatically:

- Generates `.env` (random `SESSION_SECRET`, `APP_MASTER_KEY`, mode 600)
- Encrypts the selected DNS provider credentials with **AES-256-GCM** and writes them to `data/secrets.enc` — never plaintext
- Writes the root domain and distribution rules, creates the admin account, and writes `data/install.json`
- Issues a login session immediately, so "Go to admin panel" opens an already authenticated session

> The wizard appears on **first launch only**: when `data/install.json` is missing and no admin exists, every page redirects to `/install` and other APIs return 503.
> Upgrading an existing deployment (admin already exists) does not trigger the wizard.
> Closing the browser halfway is fine: nothing changes until you submit, and reopening `/install` lets you continue.

### 1.2 Manual run (development / local preview)

```bash
node server/index.js      # Node >= 22
```

Open <http://localhost:3000>; the same web setup wizard appears.

To skip the wizard and configure via `.env`, run `cp .env.example .env` before starting: an admin is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` and the wizard is skipped.

> Without API credentials, the server automatically runs in **mock mode**: operations only touch local JSON and never call real DNS, which is handy for testing the flow and UI first. A global red banner at the top of every page warns "Mock mode — changes will not be written to real DNS", and Admin → Settings shows the same notice.

### 1.3 Deploy to your own server (from GitHub)

```bash
ssh root@YOUR_SERVER_IP
git clone https://github.com/nuoyueyue/nuo-subdomain.git
cd nuo-subdomain
sudo bash install.sh
```

- If GitHub is slow from your server, download the repository zip locally, upload it with Baota (BT panel) or `scp`, extract it, then run `sudo bash install.sh` inside the directory.
- The script prints the setup URL: by default it only listens on loopback `http://127.0.0.1:3000/install` (not exposed publicly) — put Nginx in front for the panel domain, or run `sudo BIND_HOST=0.0.0.0 bash install.sh` if you really want direct `http://SERVER_IP:3000/install` access.
- With Nginx you only need ports 80/443 open; direct access needs port `3000` in your cloud security group / firewall (restrict source IPs if possible).

**Verify the deployment**

```bash
systemctl status subhub                          # should show active (running)
curl http://127.0.0.1:3000/api/setup/status      # returns JSON; needsSetup is true / false
```

### 1.4 Upgrading an existing deployment (data preserved)

- Run `sudo bash install.sh` again in the old deployment (default `/opt/subhub`): when `.env` / `data/` already exist, the script backs them up to `/root/subhub-data-<timestamp>.tar.gz` and only replaces program files. **The wizard will not appear**, and the admin account, domains, and DNS records are kept.
- Press `Ctrl+F5` after upgrading to force-reload front-end assets.
- Single sign-on has been removed completely: leftover `SSO_*` lines in an old `.env` are ignored (you can delete them), and login always uses the built-in email + password account system.
- On upgrade, the legacy `data/db.json` is migrated to SQLite (`data/subhub.sqlite`) automatically on first start, and the old file is renamed to `db.json.migrated` as a backup.

### 1.5 Try the new version on another port without touching production

```bash
sudo APP_DIR=/opt/subhub-test NO_SYSTEMD=1 PORT=3001 bash install.sh
cd /opt/subhub-test && sudo -u subhub PORT=3001 /opt/node/bin/node server/index.js
```

Open `http://SERVER_IP:3001/install` in a browser (open port 3001 in the security group). Press `Ctrl+C` and delete `/opt/subhub-test` when done; the production `/opt/subhub` service is untouched.

### 1.6 Run the unit tests

```bash
node --test          # requires Node >= 22, no extra dependencies
```

63 test cases covering prefix / record value / CNAME / TTL validation, private-address blocking, quota and duplicate checks, first-subdomain review, per-user quota overrides, record CRUD and reconciliation (including unknown-record pruning), delete-failure orphan queue and retry, report flagging/unflagging and threat counting, forced password change, quota accounting for suspended domains, loopback-by-default binding and batched log flushing, AES-256-GCM credential encryption and legacy format compatibility, SQLite storage and legacy `db.json` migration, password policy, hashing and login rate limiting, limiter eviction, admin write throttling, TOTP two-factor auth / recovery codes, optional Turnstile registration check, settings-change audit diffs, health check and password-reset request persistence, admin log pagination (501st entry / cursor / time range), client IP resolution, DNS provider metadata, and public-IPv4 validation for the default target IP.

### 1.7 Storage and multi-instance

- Data lives in `data/subhub.sqlite` (Node 22 built-in `node:sqlite`, WAL mode). Writes are row-level upserts committed immediately; the whole JSON file is no longer rewritten.
- A legacy `data/db.json` is migrated automatically on first start; delete `data/subhub.sqlite` to reset (the admin is recreated).
- Multi-instance: point multiple processes / containers at the same `data/` directory (shared disk on one host). Each request checks SQLite `PRAGMA data_version` and refreshes the in-memory view, so instances see each other's writes.

---

### 1.8 Security & anti-abuse (built in, no extra setup)

- **Setup token**: while uninstalled, the server generates a one-time `data/setup.token` (mode 600) and prints it on startup; submitting the wizard requires it, and it is deleted right after installation. Without a token, installation is only allowed from loopback.
- **Private address blocking**: `A / AAAA` records cannot point to private, loopback, link-local or reserved ranges (`10.x`, `127.x`, `192.168.x`, `169.254.x`, etc.), preventing SSRF / internal probing. TLS certificate checks only connect to public addresses.
- **Registration controls**: `REGISTER_PER_IP_HOUR` (default 5) registrations per IP per hour and `REGISTER_DAILY_LIMIT` (default 50) per day; optional `REGISTER_INVITE_CODE`; **optional human verification**: configure `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` (Cloudflare Turnstile) to require a challenge on registration (unset = disabled); a new user's first subdomain always requires manual approval by default (can be turned off in Admin).
- **Write throttling**: per-user DNS writes are limited to 12/min and 300/day (configurable), returning 429 when exceeded; **admins are throttled too** — 36/min and 900/day by default (`ADMIN_WRITE_PER_MINUTE` / `ADMIN_WRITE_PER_DAY`, 3× the regular limits) so a hijacked admin session cannot push DNS records without bound; public prefix checks and abuse reports have separate buckets; limiter maps are swept and size-capped.
- **Two-factor authentication (TOTP)**: enable from the Account page (Google Authenticator / 1Password, RFC 6238, zero third-party deps). Enabling shows 8 one-time recovery codes (stored hashed, invalidated on use). Login asks for password first, then a 6-digit code or recovery code; 5 failed attempts lock verification for 10 minutes. Recommended for admins.
- **Login protection**: unified `getClientIp()` only trusts `X-Forwarded-For` when the connection comes from a local loopback proxy (`TRUST_PROXY` configurable); 8 attempts per IP + email per 10 minutes plus a looser 50 per account, so an attacker cannot lock out the admin by email alone.
- **No silent delete failures**: if deleting live DNS records fails (non-auth error), the subdomain is queued as an orphan in Admin → Overview for retry instead of pretending success.
- **Bidirectional reconciliation**: besides backfilling missing records, reconciliation lists extra records on the provider that were not created by the platform; optional "auto-prune unknown records" (off by default) removes them during reconciliation.
- **Abuse flagging (non-disruptive)**: when a hosted domain gets reports from ≥3 distinct source IPs, or ≥3 distinct report reasons, within 24 hours it is automatically flagged for review (yellow notice on the user side) while DNS stays online (`REPORT_AUTO_SUSPEND` tunable / 0 to disable). In Admin → Domain review → Flagged, one click on **No issue found** clears the flag and bulk-ignores all pending reports for that domain, or use **Suspend DNS**. Counting: one source IP + one domain + one reason counts once per 24 hours (sources are stored as anonymous hashes, never plaintext IPs); different IPs and different reasons count separately, so the cap is sources × reasons.
- **Emergency pause**: Admin → Settings has a one-click switch to stop all new requests and DNS writes.
- **Sessions & passwords**: disabling a user or resetting a password revokes all their sessions; "Sign out all devices" is available; password change keeps only the current session; common weak passwords are rejected; admins can reset user passwords without email (random temporary password). **Forced password change**: accounts reset by an admin (`mustChangePassword`) are held on the change-password page after login, and the server rejects every business API (e.g. requesting a subdomain) until the password is changed. **Forgot-password requests**: the login page can submit a reset request without revealing whether an email is registered; admins see the queue at the top of Admin → Users and generate a temporary password with one click (forced change on first login).
- **Quota accounting**: suspended domains (under admin action) and rejected ones do **not** count toward the user's quota, so the user can request new subdomains.
- **Dangerous-action confirmation**: switching DNS provider, adding/removing root domains, and an admin **suspending DNS** or **deleting a user's domain** all require the current admin password.
- **Headers & static files**: CSP, `Permissions-Policy` and `X-Content-Type-Options` are always sent; HSTS is added only over HTTPS (direct TLS, reverse proxy sending `X-Forwarded-Proto: https`, or an https `PUBLIC_URL`; per RFC 6797 browsers ignore HSTS on plain HTTP); static serving rejects dotfiles and out-of-root paths; state-changing requests validate `Origin` / `Sec-Fetch-Site`.
- **Observability & backup**: logs keep **20000 entries / 180 days** by default (`LOG_LIMIT` / `LOG_RETENTION_DAYS`); `log()` buffers in memory and flushes in batches about once per second (`scheduleLogFlush`, logs table only; also flushed on shutdown, close and cross-instance sync) instead of diffing the whole database per entry; Admin can export all data as JSON and subdomains as CSV; `APP_MASTER_KEY` supports `file:/run/secrets/xxx` references to separate the key from the ciphertext. **Health & metrics**: `/healthz` reports process + SQLite status (503 if the DB is unreadable); `/metrics` exposes Prometheus text metrics (subdomains by status, users, log rows, orphan queue, open password requests, rate-limit rejections, DNS write failures). It requires an admin session, `METRICS_TOKEN`, or loopback access. **Automatic backups**: `scripts/backup.sh` takes a consistent SQLite `VACUUM INTO` snapshot plus `secrets.enc` (if no credentials are configured the archive omits it and the script explicitly prints "本包不含 DNS 凭证（当前未配置）"); `install.sh` registers a daily 03:00 systemd timer keeping 7 copies in `/var/backups/subhub` (the timer is Linux/systemd only; see FAQ for Windows).

---

## 2. DNS provider configuration

### 2.1 Supported providers

| Provider | Credentials | Permissions / prerequisites | Notes |
| --- | --- | --- | --- |
| **Spaceship** | API Key + API Secret | At least `dnsrecords:read`, `dnsrecords:write` (`domains:read` recommended) | Create in Spaceship → API Manager |
| **Cloudflare** | API Token (single field) | `Zone → DNS → Edit` and `Zone → Zone → Read` | Domain nameservers must be hosted on Cloudflare |
| **Alibaba Cloud DNS** | AccessKey ID + AccessKey Secret | Grant `AliyunDNSFullAccess` to a RAM user (recommended) | Uses DNS API `2015-01-09`; free tier minimum TTL is 600 (automatically clamped to 600) |
| **Tencent Cloud DNSPod** | SecretId + SecretKey | Grant `QcloudDNSPodFullAccess` to a CAM sub-account (recommended) | Uses DNSPod API `2021-03-23`; free tier minimum TTL is 600 |

Common prerequisite: the **root domain's NS must point to that provider's DNS**, otherwise written records will not take effect. Switching providers does not modify existing data, but each provider needs the root domain configured on its side.

### 2.2 Switch providers and enter credentials in Admin (recommended)

Log in as admin → **Site Settings → DNS provider** in the sidebar:

![DNS provider settings](docs/dns-provider.png)

1. Choose a provider from the "Switch provider" dropdown (configured providers are marked "Configured");
2. Fill in that provider's credential fields (Cloudflare has only one API Token field);
3. Click **Save and switch**: credentials are encrypted with **AES-256-GCM** into `data/secrets.enc`, and `.env` only records `DNS_PROVIDER`;
4. Click **Test connection**: verifies credential validity, whether the domain list is readable, and whether records for the configured root domain are readable.

> Leaving credential fields empty and saving = switch provider only, keeping saved credentials; if the target provider has never been configured, you are asked to enter credentials first.
> Switching takes effect immediately without a restart (the written `.env` and `secrets.enc` persist across restarts).

### 2.3 CLI entry (headless servers)

```bash
cd /opt/subhub
node server/secrets-cli.js set --provider cloudflare --key <API Token>
node server/secrets-cli.js set --provider aliyun --key <AccessKeyId> --secret <AccessKeySecret>
node server/secrets-cli.js set --provider tencent --key <SecretId> --secret <SecretKey>
node server/secrets-cli.js set            # interactive: choose a provider, then enter credentials (hidden input)
node server/secrets-cli.js show           # show current provider and masked credentials for each provider
```

This also encrypts credentials into `data/secrets.enc` and writes `DNS_PROVIDER` to `.env` (takes effect after restarting the service).

Plaintext environment variable fallbacks are also supported in `.env` (not recommended; migrate to the wizard or Admin encryption as soon as possible): `SPACESHIP_API_KEY/SECRET`, `CLOUDFLARE_API_TOKEN`, `ALIYUN_ACCESS_KEY_ID/SECRET`, `TENCENT_SECRET_ID/KEY`.

### 2.4 Credential encryption at rest

```
data/secrets.enc      ciphertext: salt / iv / tag / ciphertext, random per file, holds all providers' credentials
.env APP_MASTER_KEY   master key, used only for decryption, never stored in the ciphertext (mode 600)
.env DNS_PROVIDER     active provider: spaceship | cloudflare | aliyun | tencent
```

**Boundary, stated plainly**: the master key and ciphertext live on the same machine. This protects against `.env` being committed by mistake, screenshotted, carried off in a backup, or `cat`-ed into logs — it cannot protect against someone with root on the box; that scenario requires KMS or an OS keychain. **If the master key is lost, credentials cannot be decrypted**; when migrating machines, move both that `.env` line and `data/secrets.enc`. Neither the ciphertext nor the master key goes into Git.

> Credentials are decrypted only in server memory and are never sent to the browser; there are no keys anywhere in `public/`. Session tokens are stored as `sha256` in `subhub.sqlite`, so possessing the database file does not let anyone impersonate a login.

### 2.5 Root domains

Under Admin → Site Settings → Root domains, add the domains you want to distribute, e.g. `example.com`. "Sync from provider" fetches the domains under the current provider account and adds them in one click.

---

## 3. Features

### Accounts and login (built-in account system)

This project uses **only its own account system**: the login page lets users register / sign in with email + password (`scrypt` salted hash, HttpOnly session cookie, 7 days). Optional TOTP two-factor auth, optional Cloudflare Turnstile human verification on registration, and a "Forgot password?" reset request flow are built in. Admins can disable accounts and change roles under "Users".

Single sign-on (SSO) has been removed entirely — no external auth service is required and there are no `SSO_*` settings.

### User side

- Register / login (scrypt salted hash, HttpOnly session cookie, 7 days)
- Real-time prefix availability check on the home page (checks provider data first, then a real DNS lookup to avoid squatting conflicts)
- Request a subdomain: choose root domain → enter prefix → choose `A / AAAA / CNAME / TXT` → enter target → choose TTL
- Domain list: status, one-click copy, change target (automatically deletes old record before writing the new one), delete (also removes the live record; failures are queued for cleanup)
- Detail page: SSL certificate, root-domain expiry, resolution mode, DNS record CRUD; certificate cache 10 min, DNS lookup cache 60 s, and "Refresh check" bypasses both
- Quota and "Active / Pending review / Suspended" statistics; account page supports "Sign out all devices" and enabling / disabling TOTP two-factor authentication

### Admin side

- Overview: users, distributed, active, pending review, failed, status distribution, recent logs
- Domain review: filter by status (incl. **flagged for review**), approve / reject (with reason) / retry failed records / clear flag ("No issue found") / suspend / delete
- Users: disable/enable (revokes sessions), promote/demote admin, **per-user quota override**, **reset password** (random temporary password, marks the account "must change password"; the user must change it on next login before doing anything else)
- Site settings: site name, tagline, open registration, auto-approve, first-subdomain review, emergency pause, per-user limit, risk notice, reserved prefixes, root domains, auto-prune unknown records, **DNS provider switching and credential management** (admin password required)
- **Reconcile DNS**: backfill missing records, correct status, list unknown records on the provider (optionally prune), and retry orphaned deletions
- **Reports**: repeated reports flag the domain for review without interrupting DNS; admins can clear the flag and bulk-ignore that domain's pending reports, suspend records, or handle / ignore / reopen individual reports
- **Password reset requests**: requests submitted from the login page's "Forgot password?" appear at the top of Admin → Users, with one-click temporary password (forced change) or ignore
- **Export**: full data JSON (`/api/admin/export/all.json`) and subdomains CSV (`/api/admin/export/subdomains.csv`)
- Activity logs (20000 entries / 180 days by default; tune with `LOG_LIMIT` / `LOG_RETENTION_DAYS`; flushed in ~1 s batches; paged in the UI so all entries remain reachable — API supports `?page` / `?pageSize`, `?before` cursor, and `?from` / `?to` time ranges; site-setting changes record old → new values)

### Built-in validation

| Item | Rule |
| --- | --- |
| Prefix | 2–40 chars, `a-z0-9-`, cannot start or end with `-`, `xn--` forbidden |
| Reserved words | `www` `mail` `ns*` `api` `admin`, etc.; editable in Admin |
| Uniqueness | Only one non-rejected record per FQDN |
| A / AAAA | Must be a valid IPv4 / IPv6 and cannot be private, loopback or reserved (admins can opt in) |
| CNAME / MX | Must be a valid domain and cannot point under the root domain; optional blocked suffixes |
| TTL | Unified 60–86400 seconds for both requests and record edits (free tiers are still clamped to 600) |
| Quota | Site default (10) with per-user overrides |
| Writes | 12/min and 300/day per user (configurable); 36/min and 900/day for admins (configurable, no longer exempt) |
| Registration | 5/hour per IP, 50/day site-wide (configurable), optional invite code / Turnstile challenge, first-subdomain review |
| Login | 8 attempts per IP + email per 10 minutes, 50 per account; 5 TOTP attempts per 10 minutes |

---

## 4. Project structure

```
subhub/
├── install.sh         Environment installer (Node → deploy to /opt/subhub → start, non-interactive)
├── server/
│   ├── index.js       HTTP entry, static files, graceful shutdown
│   ├── http.js        Minimal router / middleware / static files (zero deps)
│   ├── api.js         Router mount and middleware entry
│   ├── routes/        Route modules: public / auth / user / admin (+ shared helpers & write limiters)
│   ├── setup.js       Web setup wizard: state detection, writes .env and encrypted credentials, creates admin
│   ├── provider-config.js  Switch DNS provider / save credentials (writes secrets.enc and .env)
│   ├── auth.js        scrypt passwords, sessions, permission middleware
│   ├── domains.js     Business validation, record building, CRUD, reconciliation
│   ├── inspect.js     Live SSL certificate check (days left) and DNS resolution mode
│   ├── dns/           DNS provider adapter layer
│   │   ├── facade.js  Facade: dispatch by DNS_PROVIDER, unified status/testConnection
│   │   ├── meta.js    Provider metadata (fields, permission hints)
│   │   ├── spaceship.js / cloudflare.js / aliyun.js / tencent.js
│   │   ├── mock.js    Mock mode (when no credentials are configured)
│   │   └── common.js  Record shaping, serial queue, error types
│   ├── store.js       SQLite storage (WAL, row-level upsert, multi-instance sync, legacy migration)
│   ├── limits.js      Rate limiters / TTL caches (swept and size-capped)
│   ├── net-guard.js   Client IP resolution + private-address checks
│   ├── totp.js        TOTP two-factor auth (RFC 6238) and recovery codes
│   ├── turnstile.js   Optional Cloudflare Turnstile human verification
│   ├── metrics.js     Runtime counters for /metrics
│   ├── password-policy.js  Weak password checks
│   └── config.js      .env parser
├── scripts/backup.sh  Backup script (VACUUM INTO + secrets.enc, keeps recent N copies)
├── public/
│   ├── index.html
│   ├── install.html   Web setup wizard page
│   └── assets/{style.css, app.js, boot.js, install.css, install.js}
├── tests/             Unit tests (node:test, 63 cases: validation / store / secrets / auth-dns / domain-flow / hardening)
├── docs/              README screenshots
├── data/subhub.sqlite Generated at runtime (SQLite); delete to reset
├── data/install.json  Installation marker (delete it + subhub.sqlite to run the wizard again)
└── .env               Generated by the setup wizard (can also be maintained manually)
```

---

## 5. API overview

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/setup/status` | Setup wizard: whether setup is needed + defaults |
| POST | `/api/setup/complete` | Setup wizard: submit config, generate .env / credentials / admin |
| GET | `/api/config` | Site config + current user + stats |
| POST | `/api/public/check` | Prefix availability check |
| POST | `/api/auth/register` `/login` `/logout` | Authentication |
| GET | `/api/me/subdomains` | My subdomains |
| POST | `/api/me/subdomains` | Request a subdomain |
| PATCH/DELETE | `/api/me/subdomains/:id` | Change target / delete |
| GET | `/api/admin/overview` | Overview |
| GET | `/api/admin/subdomains` | All records (filter with `?status=`) |
| POST | `/api/admin/subdomains/:id/approve` `/reject` | Review |
| GET/PATCH | `/api/admin/users(/:id)` | User management |
| GET/PUT | `/api/admin/settings` | Site settings |
| POST | `/api/admin/dns/provider` | Switch DNS provider / save provider credentials |
| POST | `/api/admin/spaceship/test` | Test the current provider connection |
| GET | `/api/admin/spaceship/domains` | Fetch domain list from the current provider |
| POST | `/api/admin/sync` | Reconcile (backfill + unknown-record diff + orphan retry) |
| GET | `/api/admin/orphans` | Records queued after failed deletions (`POST /:id/retry`) |
| POST | `/api/admin/users/:id/reset-password` | Admin resets a user's password |
| POST | `/api/auth/logout-all` | Sign out all devices for the current account |
| GET | `/api/admin/export/all.json` · `/subdomains.csv` | Export all data / subdomains list |
| GET | `/api/admin/logs` | Logs (paged: `?page` / `?pageSize`, or `?before` cursor, `?from` / `?to` range) |

The three Spaceship endpoints used:

- `GET /v1/dns/records/{domain}?take=500&skip=0`
- `PUT /v1/dns/records/{domain}`, body `{ force: false, items: [...] }`
- `DELETE /v1/dns/records/{domain}`, body is an array of records (if 400/422, automatically retried with `{ items: [...] }`)

All write operations go through a serial queue (260 ms interval), and `429` responses are retried automatically respecting `Retry-After`.

---

## 6. Manual deployment (without install.sh)

### 6.1 systemd

```ini
[Unit]
Description=SubHub
After=network.target

[Service]
User=subhub
WorkingDirectory=/opt/subhub
ExecStart=/usr/bin/node server/index.js
Restart=always
Environment=NODE_ENV=production
Environment=PORT=3000
EnvironmentFile=-/opt/subhub/.env

[Install]
WantedBy=multi-user.target
```

> The service listens on `127.0.0.1:3000` by default (`HOST` defaults to `127.0.0.1`) for Nginx to reverse-proxy. To expose `IP:3000` directly without a proxy, set `HOST=0.0.0.0` in `.env` or the unit and accept the exposure risk.

### 6.2 Nginx reverse proxy

```nginx
server {
    listen 443 ssl http2;
    server_name sub.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

> The `-` before `EnvironmentFile` means a missing `.env` is not an error: the first start serves the wizard using `PORT`, and the wizard generates `.env` on submit.

Go-live checklist:

- [ ] After first start, open `/install` to finish the web setup wizard (or maintain `.env` manually and set `DNS_PROVIDER`)
- [ ] `SESSION_SECRET` is generated randomly by the wizard; if writing `.env` by hand, use `openssl rand -hex 32`
- [ ] Set `PUBLIC_URL=https://...` so cookies carry `Secure`
- [ ] `NODE_ENV=production`
- [ ] Back up `data/` regularly (all users and subdomain data live here)
- [ ] Back up `data/secrets.enc` and the `APP_MASTER_KEY` in `.env` **as a pair** — losing either makes credentials undecryptable
- [ ] `.env` and `data/secrets.enc` mode 600, owned by the service user: `chown app:app .env data/secrets.enc && chmod 600 .env data/secrets.enc`
- [ ] Confirm `.env` / `data/` are not in `git status`
- [ ] If behind a CDN / proxy, ensure `X-Forwarded-For` is passed through, otherwise login rate limiting misjudges clients

---

## 7. FAQ

**Q: Status is stuck at "Write failed"?**
Check the failure count in Admin → Overview and click "Test connection" to verify credentials. Common causes: key/secret missing one half, `dnsrecords:write` not granted, conflict with an existing record of the same name (`force: false` refuses to overwrite), or the domain's NS not on Spaceship.

**Q: Changed the target but the old value still resolves?**
DNS caching. Lower TTL to 60–300 seconds before changing, then wait for the old TTL to expire.

**Q: CNAME write fails?**
Spaceship versions differ in the CNAME field name; it defaults to `cname`. If the API reports a field error, set `CNAME_FIELD=target` in `.env` and restart.

**Q: "Decryption failed: APP_MASTER_KEY does not match secrets.enc"?**
The master key changed, or `secrets.enc` was copied without `.env`. Re-enter credentials with `node server/secrets-cli.js set` (old ciphertext is overwritten). Likewise, if `APP_MASTER_KEY` is missing from `.env`, the service safely degrades to mock mode instead of crashing.

**Q: Want to wipe data and start over?**
Stop the service → delete `data/install.json` and `data/subhub.sqlite` (plus the `-wal` / `-shm` files) → start again; the web setup wizard appears and you can fill in everything from scratch.
If you delete only `data/subhub.sqlite` and keep `install.json`, the admin is recreated from current `.env` config (default password `admin88888` when `ADMIN_PASSWORD` is unset — change it immediately after login).

**Q: Does it use SSO for login?**
No. Single sign-on has been removed from the project; only the built-in email + password account system is used, and leftover `SSO_*` lines in `.env` are ignored.

**Q: Can I run multiple instances / containers?**
Yes. Point them at the same `data/` directory (SQLite file); every request checks `PRAGMA data_version` to refresh data, and writes are committed per row instead of rewriting a whole database file.

**Q: Alibaba Cloud / Tencent Cloud / Cloudflare credentials entered but the test fails?**
Read the error first: `401/403` usually means mismatched credentials or insufficient permissions (Alibaba Cloud needs `AliyunDNSFullAccess`, Tencent Cloud needs `QcloudDNSPodFullAccess`, Cloudflare Token needs `Zone:DNS:Edit` + `Zone:Zone:Read`); `404` means the current token cannot see that domain; also confirm the root domain's NS is actually hosted on that provider ("Sync from provider" returning the domain means the provider is correct). Free tiers have a minimum TTL of 600; choosing 60 is automatically adjusted to 600.

**Q: Opening the home page keeps redirecting to `/install`?**
The setup wizard has not been submitted yet (or `data/install.json` failed to write — check `data/` permissions, owner should be `subhub`). After completing the wizard, visiting `/install` redirects back to the home page.

**Q: Where do I find the setup token?**
See the "安装令牌" line in the startup log, or run `cat /opt/subhub/data/setup.token` on the server (`install.sh` also prints it). It is single-use and deleted after installation.

**Q: Forgot the password?**
No email service is required: users click "Forgot password?" on the login page (the response never reveals whether an email is registered); admins see the request at the top of Admin → Users and generate a random temporary password (shown once), which forces a password change on first login. Admins can also click "Reset password" directly in the user list. If the only admin forgets the password, keep a second admin account or your recovery codes in advance.

**Q: How do I enable two-factor authentication (admin 2FA)?**
Open Account → Two-factor authentication (2FA), click enable, add the secret to your authenticator app and enter the 6-digit code. The page then shows 8 one-time recovery codes — store them offline. Login asks for the password first, then a TOTP code or recovery code. Disabling requires the current password plus a code.

**Q: Why was an A record pointing to `127.0.0.1` rejected?**
Built-in SSRF protection blocks private, loopback, link-local and reserved addresses. For internal testing you can opt in at your own risk via the `allowPrivateIps` setting.

**Q: Users see "Too many requests"?**
Per-user write throttling (12/min, 300/day for regular users; admins are throttled too at 36/min, 900/day by default so a hijacked admin session cannot push DNS records without bound) and registration throttling (5/hour per IP, 50/day site-wide) are enabled; adjust `DNS_WRITE_PER_MINUTE`, `DNS_WRITE_PER_DAY`, `ADMIN_WRITE_PER_MINUTE`, `ADMIN_WRITE_PER_DAY`, `REGISTER_PER_IP_HOUR`, `REGISTER_DAILY_LIMIT` in `.env` and restart.

**Q: How do I enable invite-only registration?**
Set `REGISTER_INVITE_CODE=your-code` in `.env` and restart; the registration form will require the code.

**Q: How are logs and backups handled?**
Logs keep the latest 20000 entries for 180 days (`LOG_LIMIT` / `LOG_RETENTION_DAYS`), buffered in memory and flushed in ~1 s batches. Admin → Activity logs is paginated (100 / 200 / 500 per page, reaching any older entry; API: `GET /api/admin/logs?page=2&pageSize=200`, or cursor `?before=<ISO time>` and range `?from=` / `?to=`). Export all data as JSON from the admin overview or subdomains as CSV from the review page. Automatic backups: `install.sh` registers a daily 03:00 `subhub-backup.timer` that runs `scripts/backup.sh` (a consistent SQLite `VACUUM INTO` snapshot plus `secrets.enc`, keeping 7 copies in `/var/backups/subhub`; tune with `BACKUP_DIR` / `BACKUP_KEEP`). You can also run `sudo bash /opt/subhub/scripts/backup.sh` manually. Archives contain encrypted credentials — keep them separate from `APP_MASTER_KEY` and restore them as a pair; when no DNS credentials are configured (`data/secrets.enc` absent), the script prints "本包不含 DNS 凭证（当前未配置）".
**Scheduled backups are Linux/systemd only** (registered by `install.sh`). On Windows / Git Bash run `APP_DIR=/c/subhub BACKUP_DIR=/c/backups/subhub bash scripts/backup.sh` manually (the script itself works under Git Bash); for a daily schedule, create a Task Scheduler task with program `C:\Program Files\Git\bin\bash.exe` and arguments `-lc "APP_DIR=/c/subhub BACKUP_DIR=/c/backups/subhub bash /c/subhub/scripts/backup.sh"`.

**Q: How do I monitor health and metrics?**
`GET /healthz` returns JSON (`ok`, `db`, `uptime`, `setupRequired`) and answers 503 if SQLite is unreadable; `GET /metrics` exposes Prometheus text metrics (subdomains by status, users, log rows, orphan queue, open password requests, rate-limit rejections, DNS write failures). It requires an admin session, a `METRICS_TOKEN` header/query parameter, or loopback access (set `METRICS_TOKEN` when behind a reverse proxy).

---

## 8. Abuse prevention recommendations

As a public subdomain distribution site, consider adding a few more layers:

1. Turn off "Auto-approve" in Admin and switch to manual review;
2. Add brand names and common phishing terms (`paypal` `apple` `verify`, etc.) to reserved words;
3. Add rate limiting at Nginx / CDN; the registration form can use the built-in Cloudflare Turnstile integration (`TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY`);
4. Keep the built-in daily backup running (`scripts/backup.sh` + `subhub-backup.timer`) and delete abusive subdomains directly (their live records are removed too).

This project assumes no responsibility for illegal or abusive use; please moderate responsibly.

---

## 9. License

[MIT](LICENSE) © SubHub contributors
