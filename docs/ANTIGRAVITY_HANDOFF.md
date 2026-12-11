# 东财智运（EastMoney Bot v6.0）Antigravity 研发交接文档

> **交接日期**：2026-11-29  
> **适用对象**：在 Antigravity 本地工作区接手本 Git 仓库继续研发的 AI 助手与工程师  
> **核心定位**：React + TypeScript Web 控制与打包工作台 + 一键导出的 Python 多租户 SaaS 服务端/桌面端（`aiohttp` + `Playwright`）

---

## 一、快速上手与本地验证命令

进入项目根目录（确认包含 `package.json` 和 `src/`）后执行：

```bash
# 1. 安装依赖（首次拉取 Git 仓库必跑）
npm install

# 2. 启动前端工作台（默认 3000 端口）
npm run dev

# 3. 运行核心逻辑与导出器单元测试（当前基线：31/31 全通过）
npx --yes tsx --test src/engine/eastmoneyEngine.test.ts

# 4. TypeScript 类型检查 + 生产构建验证
npm run lint
npm run build
```

> **导出 Python 语法自检规则**：每次修改 `src/engine/pythonExporter.ts` 后，除了跑上面 31 项单测（单测内置了 `new vm.Script(...)` 检查 `gui_app.py` 里所有内嵌 `<script>` 语法），务必同时用 `python3 -m py_compile` 校验生成出的所有 `.py` 文件，防止出现 Python 缩进、转义或缺失导入错误。

---

## 二、仓库结构与核心模块职责

### 1. 前端工作台（`src/`）
| 路径 | 职责说明 |
| :--- | :--- |
| `src/App.tsx` | 主应用状态容器、顶部导航、负载评估联动、租户视角预览切换、ZIP 整包/无损补丁导出 |
| `src/components/TaskConsoleView.tsx` | 管理员主控台：代理配置（提取 API / 青果隧道）、代理池 QPS（5/6/10/15/20）、自动并发分配开关、多任务填报与进度看板 |
| `src/components/CustomerWorkspaceView.tsx` | 付费租户/客户极简工作台：**已移除手动「稳妥/均衡/极速」调速按钮**，改为只读的「智能并发分配」卡片，屏蔽管理员代理密钥 |
| `src/components/TenantSaasView.tsx` | 月卡 SaaS 租户管理、ECS 槽位承载评估、到期续费、交付卡复制、全局「管理员账号池分享」开关 |
| `src/components/AccountPoolView.tsx` & `AccountHealthPanel.tsx` | 账号池管理、批量导入、一键联网体检（检测 `ct/ut`、`h` 重复、失效号停用） |
| `src/components/CommentRiskView.tsx` | 评论语录库与防重微调、单号日评风控设置 |
| `src/components/CaptchaWorkbenchView.tsx` | 点选验证码接口探测与坐标编码调试 |
| `src/components/RealtimePerfDashboard.tsx` | 近 10 分钟阅读增量、点赞/评论成功率实时折线图 |
| `src/components/CodeRepairHubView.tsx` | 导出 20 个生产文件预览与下载入口 |

### 2. 纯逻辑引擎与导出器（`src/engine/`）
| 路径 | 核心逻辑 |
| :--- | :--- |
| `src/engine/eastmoneyEngine.ts` | URL/postid 双 ID 提取、隧道地址识别、`computeAutoConcurrencyAllocation`（QPS + 帖子数自动分配并发算法）、`evaluateSystemLoad`、代理 URL `num=` 自动重写 |
| `src/engine/tenantEngine.ts` | 月卡租户状态校验、套餐并发/篇数限额、共享号池合并 `resolveTenantEffectiveAccounts`、`predictTenantJobOutcome`（下单前耗时与配额预判） |
| `src/engine/accountHealthEngine.ts` | Cookie 清洗、重复 `h` 检测、账号健康度审计与一键停用 |
| `src/engine/telemetryEngine.ts` | 近 10 分钟滚动效率统计引擎 |
| `src/engine/seedData.ts` | 默认演示数据与初始配置（默认 `proxy_qps_limit: 6`、`auto_concurrency: true`、`max_concurrency: 4`） |
| `src/engine/pythonExporter.ts` | **最核心文件（~8580 行）**：生成完整的 20 个生产文件与 `buildZipArchive` / `buildUpgradePatchZip` |
| `src/engine/eastmoneyEngine.test.ts` | 31 项自动化单元测试（覆盖引擎数学逻辑、租户隔离、代理适配、导出 JS 语法校验等） |

### 3. `pythonExporter.ts` 导出的核心 Python 运行文件（共 20 个）
- `gui_app.py`：`aiohttp` Web 控制台服务端（默认端口 `8686`）、多租户鉴权与配置脱敏、`_compute_platform_auto_allocation`、`MULTI_JOBS` 队列调度。
- `main_engine.py`：异步任务执行引擎（Playwright 真浏览器阅读 / 纯 HTTP 阅读 / 点赞 / 串行随机间隔评论）、进程级全局并发锁 `_GLOBAL_SLOT_SEMS`、公开阅读核验与达标自动停机。
- `eastmoney_api.py`：东财双 ID 解析、`GetArticleReadCount` 公开阅读数查询、`LikeArticle`、`WebReplyArticle`、在线健康检测。
- `proxy_pool.py`：兼容天启 / 51 代理 / 青果提取池（TXT/JSON、110s 续期、单飞共享池防重复扣费、随机游标防撞车）与 **青果隧道直连**（`-S-通道 -T-秒` 粘性会话、HTTPS CONNECT/SOCKS5 测活）。
- `account_pool.py` / `tenant_auth.py` / `auto_login_agent.py` / `captcha_solver.py` / `captcha_probe.py`。
- 5 个 Windows 一键启动 `.bat` 脚本 + `requirements.txt` + `config.json` + `saas_tenants.json` + 账号 CSV + 说明文档。

---

## 三、绝对不可破坏的 6 条生产红线

任何后续迭代修改，**必须严格遵守**以下 6 条实测验证过的底线：

1. **无损补丁严禁覆盖线上资产**
   - `buildUpgradePatchZip` 必须永远排除 **`config.json`**、**`saas_tenants.json`** 和 **`账号密码批量导入表_accounts.csv`**（用户生产服务器已积累 247+ 有效账号 Cookie/`h` 与付费租户数据）。
   - 所有 Python 端写入 `config.json` 必须走原子落盘（写 `.tmp` 后 `os.replace`，并同步维护 `config.backup.json`）。
2. **严格区分双 ID（不可混用）**
   - `url_id`（文章链接 `/news/(\d+)`，如 `20261113152222640331720`）：仅用于 **`LikeArticle` 点赞** 与 **`GetArticleReadCount` 查公开阅读**；
   - `postid`（HTML 页面内的 10 位内部 ID，如 `1796084880`）：仅用于 **发表评论 (`WebReplyArticle`)** 与 **查询点赞状态 (`ArticleAndReplyLikeInfo`)**。
3. **浏览器资源拦截绝不可误杀阅读埋点像素**
   - `main_engine.py -> _abort_heavy` 可拦截 `media`、`font` 及正文 `.jpg/.jpeg/.webp/.bmp` 大图以提速省流量，但 **100% 放行 `.gif` 及 `web_click`、`web_js`、`web_other`、`CommonRecommend`、`gbapi.eastmoney`、`bdwblog`、`bddtlog`、`huaxiang`、`anonflow`、`articleclick`、`webreport`、`tongji`、`beacon`**（它们在浏览器里归类为 `image`，误拦会导致刷 100 次只涨 1~2 阅读）。
4. **单篇文章单 IP 限用 1 次 + 独立点赞 `h`**
   - 实测东财按访客 IP 对单篇文章去重，`max_uses_per_ip = 1` 不可放宽；点赞签名 `h` 必须一账号一独立值，不可跨号复用。
5. **租户安全隔离（零密钥泄露）**
   - `gui_app.py -> handle_get_config` 对非 `admin` 租户必须强制置空 `proxy_api_url`、`whitelist_api_url`、`proxy_user`、`proxy_pass`，且绝不返回共享管理员号池的原始 Cookie/密码，仅返回非敏感容量统计与自动并发配额。
6. **不破坏导出模板的转义与 JS 语法**
   - `pythonExporter.ts` 使用 TypeScript 模板字符串拼接 Python 与 HTML/JS，正则反斜杠（`\\d`）和 `${...}` 极易误转义；改完后必跑 `npx --yes tsx --test src/engine/eastmoneyEngine.test.ts` 与 `python3 -m py_compile`。

---

## 四、当前已上线的功能与生产环境现状

1. **最新生产环境配置**：
   - 生产服务器具备 **100Mbps 公网出口带宽**，当前正在用 **51 代理按流量提取套餐（10GB，直连池 ×1 扣费，固定 3 分钟 0 最低扣费，TXT 格式，当日提取去重，每次提取 30 个 IP）** 支持 4 个客户同时测试。
   - 同时也完整支持 **青果隧道代理**（按每秒请求数 `X=5/6/10/15/20` 包月）。
2. **已完成的「自动并发分配」基线**：
   - 客户端已去掉手动调速按钮，统一由系统根据 `proxy_qps_limit` 与活跃/待跑帖子数自动均分并发：
     - 真浏览器安全总槽：`clamp(floor(QPS * 0.7), 1, 24)`
     - 纯 HTTP 安全总槽：`clamp(floor(QPS), 1, 24)`
   - Python 引擎内通过 `MainEngine._GLOBAL_SLOT_SEMS` 控制全服并发总槽不超安全线。

---

## 五、下一阶段优先开发清单（可直接按序执行）

### P0：100Mbps 极速真浏览器阅读引擎重构（当前最迫切需求）
用户当前有 100Mbps 带宽且在极速模式下不在乎代理流量，但目前代码存在 5 处人为/架构速度瓶颈：
1. **放宽全服并发与提取上限**：
   - 当前 `eastmoneyEngine.ts`、`main_engine.py`、`gui_app.py` 将自动并发 `safe_slots` 与 `max_cap` 硬上限锁在 **`24`**，且 `ProxyPool._try_load_dynamic_api` 动态 `auto_num` 锁在 **`45`**。
   - 目标：根据主机规格放宽 `safe_slots` 上限至 **`60`（可配置）**，动态 `auto_num` 上限放宽至 **`80`**，并兼容常见代理商数量参数（如 `num` / `count` / `size` / `getnum`）。
2. **消除 `asyncio.gather` 整轮卡尾木桶效应**：
   - `main_engine.py -> _run_standalone_clicks` 目前按轮次 `await asyncio.gather(...)`，只要批内出现 1 个慢代理触发重试，所有已结束的窗口都会干等整轮收尾。
   - 目标：改为 **常驻滑动 Worker Pool（`asyncio.Queue` / 固定数量 worker 协程循环拉取）**，任意窗口完成立刻接下一单。
3. **休眠移出信号量 + 埋点集齐 Early Exit 提前退出**：
   - 目前 `_click_worker_browser` 进入 `async with sem:` 后先空睡 `0.8~2.2s`，然后死等 `wait_for_load_state("load", 10s)` + 3 次 `smooth` 滚动 + 额外固定等待。
   - 目标：将轻微错峰移出 `sem`；`domcontentloaded` 完成后即刻非平滑分段滚动并与 `beacon_event` 竞争等待——一旦命中 `core_hits >= 1 && beacon_hits >= 2`（或 `core_hits >= 2`），短暂驻留 300~500ms 后 **立即 Early Exit 关闭 context**；慢节点 `goto` 超时从 22s 压到 10~12s 快退快切。
4. **静态公共资源本地共享缓存（兼顾提速与省流量）**：
   - 为 Playwright `route` 增加进程内只读 LRU 字节缓存：仅缓存第三方/静态公共 `.css` 与框架 `.js`，**严格排除主文章 HTML 与所有埋点/API 域名**，后续新 `BrowserContext` 直接 `route.fulfill(...)` 本地毫秒返回。
5. **分段耗时观测日志**：
   - 记录 `取代理 / 建上下文 / goto / 滚动等埋点` 耗时均值，便于上线后对比优化前后单窗耗时与公开阅读转化率（转化率必须稳定维持在 85%~98%+）。

### P1：任务队列 SQLite 持久化与断点续跑
- **痛点**：目前 `gui_app.py` 的 `MULTI_JOBS` 仅存在进程内存中，升级覆盖补丁重启服务会丢失在跑与待跑任务进度。
- **目标**：引入轻量 `sqlite3` 状态表，保存任务配置、进度计数与状态；服务启动自动恢复未完成任务为 `paused`/`pending`，支持平滑重启升级。

### P2：卡密自助开卡续费 + Windows 僵尸浏览器清理守护
- 基于 `tenant_auth.py` 增加卡密生成/批量导出与客户自助兑换激活/续期接口。
- 增加独立后台监控协程或守护脚本：定期清理残留孤儿无头 Chromium 进程，并在代理持续 407/429、账号余量不足或内存 >85% 时推送飞书/企微 Webhook 告警。

---

## 六、给 Antigravity 开新对话的首轮提示词（直接复制发送）

```text
请先完整阅读项目中的 docs/ANTIGRAVITY_HANDOFF.md，然后运行 `npx --yes tsx --test src/engine/eastmoneyEngine.test.ts` 确认当前 31 项单元测试全部通过。
确认你已理解其中的 6 条生产红线（尤其是无损补丁不覆盖 config.json/saas_tenants.json、双 ID 区分、以及浏览器埋点白名单不可误拦）后，向我汇报你对 P0「100Mbps 极速真浏览器阅读引擎重构」的改造方案，确认后再开始改代码。
```
