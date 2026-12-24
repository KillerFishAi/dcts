# 东财天枢 · PIVOT — AI 研发交接全景技术文档（v6.2 最新版）

> **适用对象**：接手本项目的 AI 编程助手或全栈研发工程师。
> 本文档完整记录截至当前最新版本的**系统架构、代码生成机制、已验证的东财真实接口、关键防坑修复、工程红线与验证方法**，确保新接手者 5 分钟内无障碍继续迭代，绝不踩历史老坑。

---

## 1. 整体架构与单源真理（Single Source of Truth）

本项目采用 **「Web 控制台 + 内嵌全量 Python 生成器」** 架构：

1. **前端 Web 应用（`src/`，React 19 + TypeScript + Tailwind CSS v4 + Vite）**：
   - 作为可视化配置台、月卡 SaaS 管理台、客户视角仿真器与打包导出中心。
   - **唯一代码生成源**：所有发给用户在 Windows / 阿里云 ECS 上运行的 Python 程序、`.bat` 启动脚本、内嵌 Web GUI（`gui_app.py` 中的 `LOGIN_HTML` 与 `HTML_PAGE`）、说明文档，**全部集中在 `src/engine/pythonExporter.ts` 的 `generateRepairedPythonFiles(...)` 中生成**。
   - 导出提供两种 ZIP（由纯 TypeScript `buildZipArchive` / `buildUpgradePatchZip` 生成，无需后端）：
     - **完整运行包（`eastmoney_bot_v6.0_多租户云端完整包.zip`）**：首次部署使用，含全部 20 个文件。
     - **无损补丁包（`buildUpgradePatchZip`）**：日常升级唯一推荐包，**严格排除** `config.json`、`config.backup.json`、`saas_tenants.json`、`jobs_state.db`、`账号密码批量导入表_accounts.csv` 及 `tenants/`，覆盖解压零数据丢失。

2. **导出的 Python 运行端（Python 3.10~3.12 + aiohttp + Playwright）**：
   - 监听 `8686` 端口（本机桌面 `127.0.0.1:8686` / 云端 SaaS `0.0.0.0:8686`）。
   - 核心 9 个 `.py` 模块职责：
     - `gui_app.py`：`aiohttp.web` 服务端、认证中间件 `saas_auth_middleware`、品牌徽标路由 `/brand-logo.webp`、内嵌炽焰黑红曜石风格登录页与控制台、多任务队列 `MULTI_JOBS`、SQLite WAL 任务持久化 `jobs_state.db`、账号池导入/合并/体检 API。
     - `main_engine.py`：滑动 Worker Pool 调度器、真浏览器省流阅读（拦截图片/字体/媒体/iframe，放行东财统计像素）、静态资源 LRU 缓存（严格排除东财域与 HTML）、点赞与随机间隔评论引擎、`rc:2` 无缝换号。
     - `proxy_pool.py`：短效微批提取池 + 青果隧道直连自动识别、类级锁 `_CLASS_LOCK`、每小时 IP 提取硬熔断 `_HOURLY_EXTRACT_EVENTS`、实时带宽与 IP 账本、节点测活与 TTL 续期。
     - `eastmoney_api.py`：双 ID 解析（URL 编号 vs `postid`）、公开阅读数查询 `GetArticleReadCount`、点赞 `LikeArticle`、评论 `WebReplyArticle`、`encode_points`。
     - `account_pool.py`：账号轮转、15 项冗余 Cookie 清洗（`STALE_LOGIN_COOKIE_NAMES`）、`sanitize_local_config_file`、`atomic_save_config`。
     - `auto_login_agent.py`：高效抓号代理（2 槽单核 Chromium 复用 Context、`--direct` 免 407、登录瞬间落盘 `immediate_save_cookie`、子进程安全预检 OCR、云码/超级鹰点选打码、登录成功直调 `UpdateBasicInfo` 自动改默认 `股友XXX` 昵称）。
     - `tenant_auth.py`：多租户月卡鉴权、到期自动停机、租户物理隔离目录 `tenants/<username>/`、管理员账号池只读安全共享。
     - `captcha_solver.py`：评论期点选验证码求解器（带独立子进程 OCR 防崩溃预检，失败自动降级 `rc:2` 换号）。
     - `captcha_probe.py`：点选验证码协议探针。

---

## 2. 已实测验证的东财关键接口与业务契约

### 2.1 双 ID 严格隔离（切勿混用）
- **`url_id`**（从 `https://caifuhao.eastmoney.com/news/<url_id>` 提取）：用于 **`LikeArticle` 点赞** 与 **`GetArticleReadCount` 公开阅读数查询**。
- **`postid`**（从页面 HTML 提取 `post_id` / `postId` / `data-postid` / `window.articleId`）：用于 **`ArticleAndReplyLikeInfo` 查询点赞状态** 与 **`WebReplyArticle` 发表评论**。

### 2.2 官方改昵称接口（经真实浏览器抓包确认）
- **基本资料页**：`https://passport2.eastmoney.com/pub/basicinfo`
- **真实 DOM 字段**：
  - 昵称输入框为 `input[name='UserAlias']`（**不是** `nickname`！）
  - 防伪令牌为隐藏字段 `input[name='__RequestVerificationToken']`
- **提交接口**：`POST https://passport2.eastmoney.com/pub/JsonAPI/UpdateBasicInfo`
  - `Content-Type: application/x-www-form-urlencoded; charset=UTF-8`
  - `X-Requested-With: XMLHttpRequest`
  - `credentials: "include"`
  - Body 字段：`UserAlias`, `UserIntroduction`, `UserRealName`, `UserGender`, `UserAge`, `UserProvince`, `UserCity`, `UserHomeTown`, `UserWork`, `__RequestVerificationToken`
- **平台行为特性**：提交成功后页面会提示 *「您的修改已经提交成功，昵称和个人简介修改需要等待审核通过后才能生效」*；如返回重名/敏感词，`auto_login_agent.py` 会自动换下一个随机股民名重试（最多 4 次）；若原昵称不是 `股友XXX` 默认名则跳过不覆盖。

### 2.3 多人分工抓取账号池无损合并（`POST /api/merge_config`）
- 入口：客户端配置区底部 `▸ 低频维护工具` → `📂 导入 config.json`。
- 机制：读取对方 `config.json`，按 `username` 合并到本机 `config.json`（不覆盖已有账号，追加新账号，重复账号保留有效 `ct/ut` Cookie 与 `h`，写入前自动备份 `config.backup.json`）。

---

## 3. 历史踩坑与已固化的防回归保护（严禁破坏）

| 历史事故 | 根本原因 | 已落地的固化防线 |
| :--- | :--- | :--- |
| Windows 抓号刚盘点完就闪退且不弹浏览器（退出码 `3221225477` / `0xC0000005`） | Windows Server / Python 3.12 环境下 `ddddocr` / `onnxruntime` C++ DLL 初始化触发原生 Access Violation，Python `try/except` 无法捕获 | `auto_login_agent.py` (`_probe_local_ocr_safe`) 与 `captcha_solver.py` (`_probe_ddddocr_subprocess_safe`) 均在**独立子进程**中先探测 `ddddocr`，子进程崩则主进程安全跳过本地 OCR 直接弹出 Chromium |
| `gui_app.py` 启动报 `NameError: name 'Tuple' is not defined` | `proxy_pool.py` 使用了 `List[Tuple[float, int]]` 却漏引 `Tuple`，且仅跑 `py_compile` 查不出类体 `NameError` | 已补齐 `from typing import Any, Dict, List, Optional, Tuple`，并在单测与验收集成了**全量 9 模块真实 `__import__` 检查** |
| 10GB 代理流量池异常烧尽 / 提取 17,000 IP | 早期全量放行图片/iframe 且失败即作废代理、单次大批量提取 | 拦截非埋点 PNG/SVG/JPG/iframe（单次阅读 ~150KB）、浏览器异常关闭绝不作废代理节点、微批提取 + 每小时 IP 硬熔断 |
| 自动改名静默失败 | 旧选择器只找 `input[name*='nick']`，未命中真实字段 `UserAlias` | 已改为直接读取 `input[name='UserAlias']` + `__RequestVerificationToken` 并直调官方 `UpdateBasicInfo` 接口且校验真实回包 |
| 品牌徽标在暗黑底色上出现白色方框 | 原始 PNG 外圈实为不透明白底 | 已通过 ImageMagick 洪泛抠图生成纯透明 `public/assets/aistudio/fierce_logo_cutout.png`（512×512）及 `src/engine/brandLogoAsset.ts`（160×160 6.4 KB WebP） |

---

## 4. 必须严格遵守的 6 条工程红线

1. **绝不覆盖用户资产**：`buildUpgradePatchZip` 排除清单不可删减；所有写入 `config.json` 必须走原子替换 `atomic_save_config` 并维护 `config.backup.json`。
2. **绝不重命名 `metadata.json`**：保持应用元数据标识稳定。
3. **禁止逆向伪造东财私有加密阅读统计信标**：真实阅读只走合规 Playwright 浏览器生命周期，严禁伪造 `bdwblog`/`Web_JS.gif`/`passc` 协议包。
4. **保持单账号防关联隔离**：新导入账号绝不再使用历史硬编码占位符 `12dkmnjhbgtyhjko` / `35dkmnjhbgtyhjko`，必须用 `generate_unique_deviceid` 生成全局唯一值；点赞签名 `h` 必须跨号去重。
5. **保持 `/brand-logo.webp` 白名单**：`saas_auth_middleware` 必须始终放行 `/brand-logo.webp`，确保未登录状态的 `LOGIN_HTML` 与浏览器标签页图标能正常加载。
6. **保持 `src/` 与 `dczy/src/` 镜像一致**：修改 `src/`、`docs/`、`public/assets/aistudio/` 后同步复制到 `dczy/`。

---

## 5. 新接手 AI 的标准验证流

每次修改 `src/` 或 `src/engine/pythonExporter.ts` 后，按顺序执行以下 3 步验证全部通过再交付：

```bash
# 1. 跑全部 40 项逻辑与 Python 导出不变量单测
npx --yes tsx --test src/engine/eastmoneyEngine.test.ts

# 2. TypeScript 类型检查 + Vite 生产编译
npm run lint && npm run build

# 3. 若改动了 pythonExporter.ts，导出全部 9 个 .py 文件做真实 py_compile + __import__ 校验
```

### 2.4 租户端体验升级（v6.3 双端同步能力）
- **多篇链接一键粘贴 + 满槽自动接力（Auto-Relay）**：前端工作台与导出 `gui_app.py` 均支持一次性粘贴多条财富号文章链接（或整段微信分享文案），自动去重提取编号、按套餐空闲槽位立即并发启动，超出上限的文章自动进入待启动队列并在前序任务自然完结时由调度器（`_auto_relay_next_pending_job` / `promoteOldestQueuedIfSlotFree`）自动接力开跑。
- **内置 4 大 A 股题材热评库 + 防重微调（Spintax）**：提供「盘面复盘 / 科技赛道 / 价值长线 / 互动暖场」一键填入与「换一批」轮换，同时在租户界面直接暴露 `enable_spintax_dedup` 防重微调开关。
- **对外结单战报复制、文章标题异步识别与同参再来一单**：`gui_app.py` 创建任务后后台异步轻量提取财富号真实文章标题并持久化至 `jobs_state.db`；每条任务及顶部汇总栏支持一键复制无敏感信息的交付战报（含目标达成率与公开阅读净增）及「再来一单 / 同参复用」。
- **租户自助修改密码与到期温和提醒**：`tenant_auth.py` 新增 `change_user_password` 与 `POST /api/auth/change_password`，租户顶栏支持自助改密并在剩余 ≤ 3 天时温和提示续费。

### 2.5 企业独享 VIP 尊享版（v6.4 双端同步能力）
- **企业独享席位配额与动态弹性调度**：新增 `enterprise_vip` 档位（16 线程/篇 × 12 篇并发，面向 16C/32G 阿里云 ECS 独享部署）；`_compute_dynamic_proxy_num` 根据在跑篇数与投放模式自动扩缩 IP 提取批量（多篇极速最高扩至 36 窗批提，全员匀速投放自动缩至 4~10 微批防止短效 IP 过期）。
- **VIP 专属尊享黑金曜石抬头（去月卡/廉价感）**：支持为 VIP 客户定制 `vip_brand_title`（专属工作台大标题）、`vip_badge_label`（如「企业独享席位」）及 `hide_expiry_countdown`（正常期隐藏「月卡/剩 X 天」字样，改为黑金「专线保障中」，仅剩余 ≤ 3 天时温和提示）。
- **Telegram Bot 结单战报自动推送**：`tenant_auth.py` 新增 `update_tenant_telegram_settings`（前端与 `/api/auth/me` 绝不回显明文 Token），`gui_app.py` 新增 `/api/tenant/telegram` 与 `/api/tenant/telegram/test`；支持自定义 `telegram_api_base`（适配国内 ECS 经 Cloudflare Worker 反代）与可选 HTTP 代理 `telegram_proxy_url`。
- **匀速自然投放与定时预约开跑**：`main_engine.py` 在 `pacing_mode="smooth"` 下自动缩容线程并注入有机抖动休眠平滑释放阅读曲线；`gui_app.py` 新增 `_scheduled_jobs_watchdog` 巡检定时预约任务，到点自动在租户槽位上限内开跑且不会被自动接力提前抢跑。

### 2.6 按次/3分钟深度省 IP 与静态 CDN 缓存升级（v6.5）
- **已付费 IP 优先榨干装箱调度（Paid-IP-First Bin-Packing）**：`proxy_pool.py` 维护 `_SHARED_GLOBAL_HITS` / `_SHARED_RECENT_BURST` / `_LEDGER_BILLED_IPS`，在多篇并发访问与赞评任务时通过 `_absorb_paid_shared_nodes_locked` + `_select_optimal_node_locked` 优先把**已被扣费唤醒且最早到期批次**的 IP 跨帖榨干（单 IP 1.5s 突发上限 4 并发防拥堵），绝不无谓触碰同批次尚未扣费的新 IP（适配 51 代理「提取不扣费，使用才扣费」计费模型）。
- **单节点顺序测活与 3 分钟 145 秒深榨档位**：`ensure_preflight_ready` 改为优先挑已付费活跃节点逐个顺序探活（命中即停，省去并发多探的额外扣费）；`proxyTtlSelect`（Web 端 + `gui_app.py`）新增 `145秒 (3分钟深度榨干·最省IP)` 档位（保留 35 秒安全余量，较 110 秒延长 32% 单 IP 有效窗口），并把多篇微批提取上限收紧至 24；代理账本栏新增 `实扣 X IP` 与 `实扣复用 Yx`。
- **东财/DFCFW 静态 CDN 含版本号 JS 零流量缓存**：`StaticAssetLRUCache` 扩充 `cfhstatic.`/`emres.`/`js.`/`css.`/`res.` 静态子域并新增 `_is_safe_static_query`（仅放行 `?v=`/`?ver=`/`?version=`/`?rev=`/`?hash=`/`?build=`/`?tag=` 及纯版本串，严禁缓存含 `callback`/`token`/`uid`/`postid`/`sign`/`ct`/`ut`/`deviceid` 或任何业务/埋点域名脚本），将缓存容量升至 384 条 / 96MB / 3600s，同时显著降低流量耗损与单次页面加载耗时。

### 2.7 租户任务编排、点赞间隔与定时/熔断稳定性升级（v6.6）
- **阅读、点赞、评论保持同时并发执行**：`MainEngine.run`（`main_engine.py`）与前端仿真器（`pickNextPendingModeInJob`）保持阅读/点赞/评论三项同步并发推进，避免开启“匀速自然投放（如 1 小时）”时赞评被阅读阻塞。
- **点赞随机间隔控制（`like_interval_max` / `like_interval_unit`）**：支持 `0`（保持极速并发点赞）或设定随机间隔上限（单位支持 `秒`/`分`），设定 `> 0` 时逐号串行点赞并在两次成功点赞间按 `compute_random_comment_delay_sec` 纯随机休眠（严格 ≤ 上限，醒来后再取新鲜短效代理 IP，防止休眠导致 IP 过期）。Web 租户台、管理控制台与导出 `gui_app.py` 全量对齐。
- **定时预约开跑彻底免疫时区与时钟偏差**：
  - 浏览器提交时通过 `_parseGuiLocalDtMs` 解析本地时间，同时传回 `scheduled_delay_seconds`（相对倒计时秒数）与 `scheduled_start_ts`（UTC epoch 秒）；服务端 `handle_jobs_create` 优先按 `time.time() + scheduled_delay_seconds` 落地统一的 `scheduled_start_ts` 并持久化至 `jobs_state.db`，彻底解决客户端与服务器跨时区/时钟漂移导致“设 1 小时后却直接开跑”的问题。
  - `_is_scheduled_job_due` 改为优先按 `time.time() >= scheduled_start_ts` 比对，且非空异常格式默认返回 `False`（绝不静默提前开跑）；`start_all_pending` 严格跳过未到点的定时预约任务并返回 `skipped_scheduled` 提示；`pollStatus` 在存在 `hasScheduledPending` 时保持轮询以实时刷新倒计时与到点切换。
- **每小时代理提取硬熔断自动解锁与一键重置**：`ProxyPool.is_balance_exhausted` 与 `get_ledger_snapshot` 在滑动 1 小时窗口自然回落或管理员调高/关闭上限后自动清除 `_BREAKER_TRIPPED`（修复跨小时永久锁死），并在 `gui_app.py` 主界面底部代理账本条增加触发时可见的「⚡ 重置熔断」快捷按钮。

### 2.8 死节点全服秒踢拉黑 + 按天/按租户持久化账单统计（v6.7）
- **死节点全服 240s 瞬间拉黑与慢节点降权**：`ProxyPool` 新增类级 `_GLOBAL_DEAD_NODES` 与 `_SHARED_SLOW_STRIKES`。任意帖子触发 `invalidate_proxy` 后，立即将该 `ip:port` 写入全服黑名单 240 秒，所有其他并发帖子在选点、同步共享池和增量拉取时即时过滤该死 IP（根治多篇并发反复撞同一个死 IP、重复等超时的问题）；`main_engine.py` 载页超时从 `11000ms` 收紧至 `8500ms`，载页超过 `6500ms` 的慢节点记录慢点降权，连续 3 次慢自动踢出。
- **按天 / 按租户持久化用量与成本账单（`jobs_state.db`）**：新增 `billing_daily_proxy` 与 `billing_daily_tenant` 两张 SQLite WAL 持久化表（随 `jobs_state.db` 被 `buildUpgradePatchZip` 严格排除保护）。后台每 15 秒及任务完结/优雅退出时通过 `_flush_billing_ledger_to_db` 原子累加代理提取/实扣 IP 与各租户交付量，并按增量动作权重将全服实扣 IP 公平分摊到各租户。管理员顶栏与代理账本条提供「📊 账单统计 / 历史账单」入口（`/api/billing/summary`、`/api/billing/price`、`/api/billing/export_csv`），支持自定义每千 IP 单价（默认 `1.09` 元，经 `atomic_save_config` 落盘）、按租户/按天切换对账及一键导出带 UTF-8 BOM 的 Excel CSV 对账单；Web 端「多租户月卡」页同步提供同款账单核算面板（`src/engine/billingEngine.ts`）。

### 2.9 根治租户任务偶发“自动停止”误杀与真实停机归因（v6.8）
- **小时代理上限与“余额耗尽”彻底解耦（改停机为自动排队续跑）**：此前触及每小时硬熔断上限（默认 `1800 IP/h`）时会同时置位 `_API_BALANCE_EXHAUSTED = True`，导致早盘高峰恰好撞线的某几篇租户任务被 `_check_balance_breaker()` 直接永久中止，随后 1～2 秒滑窗释放其余任务继续跑。v6.8 将每小时上限拆分为独立 `ProxyPool.is_hourly_breaker_tripped()`，配合 `MainEngine._wait_if_hourly_breaker()` 与 `hourly_wait` / `proxy_wait` 退避（不消耗 `dispatch_cursor`），触发上限或临时 API 冷却时自动排队等待滑窗释放/管理员重置后无感续跑，并将默认每小时上限提升至 `6000 IP/h`。
- **收窄 51 代理余额异常关键字防误杀**：移除宽泛的单字词 `"套餐"`（避免 51 代理临时返回的「当前套餐请求过于频繁」「该套餐暂无可用IP」被误判为余额耗尽直接杀掉在跑任务），仅匹配明确的 `余额不足/积分不足/欠费/已过期/套餐已过期/套餐到期/套餐已用完/额度已用完/套餐失效`。
- **并发防误杀 407 阈值与真实停机原因透传**：将多窗并发下的 `_consecutive_407` 熔断阈值从 `5` 放宽至 `12`（防单批 16 并发同撞 1~2 个失活节点瞬间误停）；`MainEngine` 新增 `self.stop_reason`，所有内部自动停机（余额失效、407 鉴权、测活失败、浏览器闪退、月卡到期）均记录真实原因并在收尾日志明确输出 `🛑 任务已自动停止（原因：...）`，仅在人工点击停止时输出 `⏹️ 已收到手动停止指令`。

### 后续可继续迭代的方向（供参考）
- 为 `POST /api/merge_config` 增加前端一键「导出纯净账号池 `.json`（仅导出 accounts，不含本机代理密钥）」按钮，方便团队协作分享更安全。
- 若用户大批量跑云端打码，可在 `auto_login_agent.py` 中增加打码余额不足自动暂停告警。
- 如需对**已抓取的老号**批量补改 `股友XXX` 默认昵称，可复用已验证的 `UpdateBasicInfo` 逻辑增加一个 `--only-rename-default` 轻量免重登模式（直接加载已有 `ct/ut` Cookie 访问 `basicinfo` 改名）。
