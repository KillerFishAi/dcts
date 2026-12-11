# 东财天枢 · PIVOT（EastMoney Automation Workbench & Multi-Tenant SaaS）

> **致新接手的 AI / 研发工程师**：本项目由 **Web 配置与代码生成工作台（React + TypeScript + Vite）** 与 **导出运行的 Python 桌面/云端多租户客户端（aiohttp + Playwright）** 组成。开始修改任何代码前，请务必先阅读 [`docs/AI_HANDOVER.md`](./docs/AI_HANDOVER.md)（完整技术架构、已验证接口契约、6 条工程红线与测试命令）；业务与日常运维请看 [`docs/交接文档.md`](./docs/交接文档.md)。

---

## 一、核心能力一览

1. **视觉与品牌**：**东财天枢 · PIVOT**（炽焰熔岩黑红曜石主题 `#090708 / #120D0F / #FF6A1A / #DC2626` + 透明抠图恶魔翼东财徽标 `public/assets/aistudio/fierce_logo_cutout.png`，已内嵌 6.4 KB 透明 WebP 至导出的 `gui_app.py` 登录页与控制台）。
2. **核心运营引擎（Python 端 `8686` 端口）**：
   - **真浏览器省流阅读**：单次真实阅读约 150KB（拦截重资源、放行东财核心埋点像素）、单篇单 IP 限用 1 次、公开阅读数 `GetArticleReadCount` 核验。
   - **独立 `h` 签名点赞 & 随机间隔评论**：严格区分 URL 编号（点赞/查阅读）与 `postid`（评论/查赞状态），`rc:2` 自动换号接力。
   - **代理与流量熔断**：支持短效微批提取池（天启/青果）与青果隧道直连、每小时 IP 提取硬熔断（防超提烧费）、实时带宽/IP 账本。
   - **高效率账号入池与自动改名**：万能格式导入（粘贴/`txt`/`csv`/`xlsx`/Cookie 直通）、唯一 `deviceid`/`like_deviceid` 分配、2 槽单核 Chromium 复用 Context 直连抓号、本地 `ddddocr` 子进程崩溃隔离（防 Windows `0xC0000005` 闪退）、支持云码/超级鹰旋转汉字点选 API、登录成功直调官方 `UpdateBasicInfo` 接口自动将默认 `股友XXX` 改名提交审核。
   - **账号池体检与多人合并**：6 类账号健康诊断与一键修复闭环；支持通过 `📂 导入 config.json` 将多人分工抓取的账号池（如 200 + 300）无损去重合并。
   - **云端多租户月卡 SaaS**：管理员（`admin`）发号收租、租户到期自动锁停、客户物理隔离目录 `tenants/<username>/`、可选管理员账号池安全共享。

---

## 二、仓库关键目录

```text
├── README.md                          # 本文件（项目入口导览）
├── docs/
│   ├── AI_HANDOVER.md                 # 【AI 必读】最新全量技术交接文档（架构/接口/红线/排坑史）
│   ├── 交接文档.md                     # 业务与运维交接手册（部署/抓号/改名/多人合并/排障）
│   └── AI技术对接研发文档.md           # 历史 v6.0 基准研发文档（含早期实测数据参考）
├── public/assets/aistudio/
│   └── fierce_logo_cutout.png         # 512x512 透明抠图品牌徽标
├── src/
│   ├── App.tsx                        # 主应用外壳、全局状态、顶部 KPI 与负载评估
│   ├── components/
│   │   ├── TaskConsoleView.tsx        # 任务控制台（多任务填报、队列、实时日志）
│   │   ├── CustomerWorkspaceView.tsx  # 付费月卡客户工作台（用户端视角预览）
│   │   ├── TenantSaasView.tsx         # 云端多租户月卡 SaaS 管理中心
│   │   ├── AccountPoolView.tsx        # 账号与代理池管理
│   │   ├── AccountHealthPanel.tsx     # 账号池 6 类体检与一键修复面板
│   │   ├── CommentRiskView.tsx        # 评论语录库与风控设置
│   │   ├── CodeRepairHubView.tsx      # 源码导出与 5 处修复说明中心
│   │   ├── RealtimePerfDashboard.tsx  # 近 10 分钟实时效率折线图
│   │   └── EastMoneyLogo.tsx          # 品牌徽标组件（带降级 SVG）
│   └── engine/
│       ├── pythonExporter.ts          # ★ 核心：生成完整 Python 客户端 + SaaS + 无损补丁 ZIP
│       ├── eastmoneyEngine.ts         # 纯业务逻辑（双 ID 解析、并发分配、负载评估、导入解析）
│       ├── eastmoneyEngine.test.ts    # 40 项单元测试（含 Python 导出不变量与内联 JS 校验）
│       ├── accountHealthEngine.ts     # 账号健康审计引擎（15 项过期 Cookie 清洗、重复 h 检出）
│       ├── tenantEngine.ts            # 多租户月卡到期状态、配额与容量评估
│       ├── telemetryEngine.ts         # 10 分钟滑动窗口效率遥测
│       ├── brandLogoAsset.ts          # 内嵌 160x160 透明 WebP Base64（供 gui_app.py 输出）
│       └── seedData.ts                # 默认演示种子数据
└── dczy/                              # 与根目录保持同步的镜像目录（修改 src/ 后请同步镜像）
```

---

## 三、开发、构建与测试命令

```bash
# 安装依赖
npm install

# 运行全部 40 项核心单测（强烈建议每次修改后执行）
npx --yes tsx --test src/engine/eastmoneyEngine.test.ts

# TypeScript 类型检查 & 生产构建
npm run lint
npm run build

# 启动本地开发服务（端口 3000）
npm run dev
```

---

## 四、给新接手 AI 的三条铁律

1. **绝不破坏资产保护机制**：`buildUpgradePatchZip` 必须始终排除 `config.json`、`config.backup.json`、`saas_tenants.json`、`jobs_state.db`、`账号密码批量导入表_accounts.csv` 和 `tenants/`；一切写盘必须经由 `atomic_save_config`。
2. **改完 `src/engine/pythonExporter.ts` 必跑真实 Python 编译与导入校验**：不要只跑 `py_compile`，必须将生成的全部 9 个 `.py` 文件导出并用 Python 实际 `__import__` 检查（避免缺少 `typing` 导入导致启动 `NameError`），且对 `gui_app.py` 内的 `<script>` 跑语法检查。
3. **保持 `dczy/` 镜像同步**：修改 `src/`、`docs/` 或 `public/assets/aistudio/` 后，顺手同步到 `dczy/` 对应路径。
