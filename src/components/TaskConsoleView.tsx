import React, { useState } from 'react';
import {
  Play,
  Pause,
  Square,
  StepForward,
  RotateCcw,
  RefreshCw,
  Copy,
  Check,
  CheckCircle2,
  Sparkles,
  Download,
  Trash2,
  Plus,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  AccountItem,
  CommentIntervalUnit,
  EngineSettings,
  ExecutionLogEntry,
  MultiTaskJob,
  SoloTaskMode,
  TaskConfig,
  calculateJobAccountConsumption,
  calculateJobSubtaskProgress,
  calculateMultiTaskProgress,
  computeAutoConcurrencyAllocation,
  extractUrlId,
  extractPostIdFromHtml,
  formatDurationChinese,
  getAccountPoolCapacity,
  isTunnelProxyAddress,
  parseTunnelProxySummary,
  thresholdToSeconds,
  parseUniversalAccountImport,
  harvestAccountCredentialsStep,
  sanitizeHttpUrlInput,
  generateRandomStockNickname,
  isDefaultEastMoneyNickname,
} from '../engine/eastmoneyEngine';
import { PerformanceBucket } from '../engine/telemetryEngine';
import { RealtimePerfDashboard } from './RealtimePerfDashboard';
import { EastMoneyLogo } from './EastMoneyLogo';

type MultiJobControlAction =
  | 'pause'
  | 'resume'
  | 'start_pending'
  | 'start_all_pending'
  | 'stop'
  | 'remove'
  | 'clear_completed'
  | 'stop_all'
  | 'resume_all';

interface TaskConsoleViewProps {
  task: TaskConfig;
  setTask: React.Dispatch<React.SetStateAction<TaskConfig>>;
  settings: EngineSettings;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
  accounts: AccountItem[];
  setAccounts?: React.Dispatch<React.SetStateAction<AccountItem[]>>;
  logs: ExecutionLogEntry[];
  isRunning: boolean;
  activeSoloMode: SoloTaskMode;
  onSelectSoloMode: (mode: SoloTaskMode) => void;
  onRunSoloMode: (mode: SoloTaskMode, autoStart?: boolean) => void;
  multiJobs: MultiTaskJob[];
  selectedModes: SoloTaskMode[];
  onToggleModeSelection: (mode: SoloTaskMode) => void;
  onLaunchMultiTask: (overrideModes?: SoloTaskMode[], autoStart?: boolean) => void;
  onControlMultiJob: (jobId: string, action: MultiJobControlAction) => void;
  activeAccountId: string | null;
  onToggleRun: () => void;
  onStepOnce: () => void;
  onResetStats: () => void;
  stats: {
    clicks: number;
    likes: number;
    comments: number;
    captchaSkips: number;
    failures: number;
  };
  perfBuckets: PerformanceBucket[];
  onNavigateTab: (tab: 'console' | 'accounts' | 'comments' | 'code') => void;
  onExportZip?: () => void;
  onExportPatchZip?: () => void;
}

export const TaskConsoleView: React.FC<TaskConsoleViewProps> = ({
  task,
  setTask,
  settings,
  setSettings,
  accounts,
  setAccounts,
  logs,
  isRunning,
  activeSoloMode,
  onSelectSoloMode,
  onRunSoloMode,
  multiJobs,
  selectedModes,
  onToggleModeSelection,
  onLaunchMultiTask,
  onControlMultiJob,
  onToggleRun,
  onStepOnce,
  onResetStats,
  stats,
  perfBuckets,
  onNavigateTab,
  onExportZip,
  onExportPatchZip,
}) => {
  const [logFilter, setLogFilter] = useState<'all' | 'success' | 'captcha_required'>('all');
  const [statusBanner, setStatusBanner] = useState<string>('');
  const [copiedIdKey, setCopiedIdKey] = useState<'url_id' | 'postid' | null>(null);
  const [commentsDraft, setCommentsDraft] = useState<string>(() => task.comments.join('\n'));
  const [newAccountsBatchText, setNewAccountsBatchText] = useState<string>('');
  const [setupExpanded, setSetupExpanded] = useState<boolean>(false);
  const [isDraggingAccountFile, setIsDraggingAccountFile] = useState<boolean>(false);
  const [importBatchSlots, setImportBatchSlots] = useState<number>(2);
  const [importUseOcr, setImportUseOcr] = useState<boolean>(true);
  const accountFileInputRef = React.useRef<HTMLInputElement | null>(null);

  const intervalMax = task.comment_interval_max ?? 3;
  const intervalUnit: CommentIntervalUnit = task.comment_interval_unit || 'minutes';
  const maxSec = thresholdToSeconds(intervalMax, intervalUnit);
  const minFloorSec = Math.min(maxSec, Math.max(1, Number((maxSec * 0.15).toFixed(1))));
  const soloModeLabel =
    activeSoloMode === 'comment' ? '发表评论' : activeSoloMode === 'like' ? '文章点赞' : '阅读点击';

  const uniqueHCount = accounts.filter((a) => Boolean((a.h || '').trim())).length;
  const validCookieCount = accounts.filter(
    (a) => a.cookie.includes('ct=') && a.cookie.includes('ut=')
  ).length;
  const pendingNewCount = Math.max(0, accounts.length - validCookieCount);
  const poolCapacity = getAccountPoolCapacity(accounts, settings.daily_comment_limit);
  const isTunnelProxy = isTunnelProxyAddress(settings.proxy_api_url);
  const tunnelSummary = isTunnelProxy ? parseTunnelProxySummary(settings.proxy_api_url) : null;
  const hasTunnelCreds = Boolean(
    tunnelSummary?.hasEmbeddedCreds ||
      ((settings.proxy_user || '').trim() && (settings.proxy_pass || '').trim())
  );
  const activePostCountForAlloc = Math.max(
    1,
    multiJobs.filter((j) => j.status === 'running' || j.status === 'queued').length
  );
  const autoAlloc = computeAutoConcurrencyAllocation({
    proxyApiUrl: settings.proxy_api_url,
    proxyQpsLimit: settings.proxy_qps_limit ?? 6,
    readEngine: settings.read_engine || 'browser',
    activePostCount: activePostCountForAlloc,
    autoConcurrency: settings.auto_concurrency !== false,
    manualConcurrency: settings.max_concurrency,
    modes: selectedModes,
    targetClicks: task.target_clicks,
    hostCpuCores: settings.host_cpu_cores ?? 16,
    hostRamGb: settings.host_ram_gb ?? 32,
    hostBandwidthMbps: settings.host_bandwidth_mbps ?? 100,
  });

  const importPreview = React.useMemo(
    () =>
      newAccountsBatchText.trim()
        ? parseUniversalAccountImport(newAccountsBatchText, accounts)
        : null,
    [newAccountsBatchText, accounts]
  );

  const handleLoadAccountTextFile = (file: File | undefined | null) => {
    if (!file) return;
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      setStatusBanner(
        `已识别 Excel 文件 ${file.name}：请在本机客户端「全能导号」框拖入，服务端将零依赖原生解析 .xlsx；网页端预览支持直接拖入 .txt / .csv`
      );
      return;
    }
    file
      .text()
      .then((content) => {
        setNewAccountsBatchText(content);
        setStatusBanner(`已读入文件 ${file.name}，请核对下方去重预解析结果后点击导入`);
      })
      .catch(() => {
        setStatusBanner(`读取文件 ${file.name} 失败，请检查编码后重试`);
      });
  };

  const handleAppendNewAccounts = (autoHarvestInPreview: boolean) => {
    if (!newAccountsBatchText.trim()) {
      setStatusBanner('请先粘贴账号或拖入 .txt / .csv 文件（支持 ---- / : / | / , / Tab 与带 Cookie 直通）');
      return;
    }
    const result = parseUniversalAccountImport(newAccountsBatchText, accounts);
    const { summary } = result;
    if (summary.newCount === 0 && summary.updateCount === 0) {
      setStatusBanner(
        `未检测到可导入的新账号或更新项（重复跳过 ${summary.duplicateSkipped} · 异常行 ${summary.invalidLines}）`
      );
      return;
    }
    if (setAccounts) {
      const updateMap = new Map(result.updates.map((u) => [u.username, u]));
      const autoRenameOn = settings.auto_rename_default_nickname !== false;
      setAccounts((prev) => {
        const usedNames = new Set<string>(
          prev.map((a) => (a.nickname || '').trim()).filter(Boolean)
        );
        const maybeAssignNickname = (acc: AccountItem): AccountItem => {
          if (!autoRenameOn) return acc;
          if (!acc.nickname || isDefaultEastMoneyNickname(acc.nickname)) {
            return { ...acc, nickname: generateRandomStockNickname(usedNames) };
          }
          return acc;
        };
        const merged = prev.map((existing) => {
          const upd = updateMap.get(existing.username);
          if (!upd) return existing;
          const nextCookie = upd.cookie ?? existing.cookie;
          const hasCk = nextCookie.includes('ct=') && nextCookie.includes('ut=');
          const updatedAcc: AccountItem = {
            ...existing,
            password: upd.password || existing.password,
            cookie: nextCookie,
            h: upd.h ?? existing.h,
            deviceid: upd.deviceid || existing.deviceid,
            like_deviceid: upd.like_deviceid || existing.like_deviceid,
            enabled: hasCk ? true : existing.enabled,
          };
          const activated = autoHarvestInPreview && !hasCk ? harvestAccountCredentialsStep(updatedAcc) : updatedAcc;
          return autoHarvestInPreview ? maybeAssignNickname(activated) : activated;
        });
        const appended = result.accountsToAdd.map((item) => {
          const hasCk = item.cookie.includes('ct=') && item.cookie.includes('ut=');
          const activated = autoHarvestInPreview && !hasCk ? harvestAccountCredentialsStep(item) : item;
          return autoHarvestInPreview ? maybeAssignNickname(activated) : activated;
        });
        return [...merged, ...appended];
      });
      setNewAccountsBatchText('');
      const parts = [
        `新增 ${summary.newCount}`,
        summary.updateCount > 0 ? `更新 ${summary.updateCount}` : '',
        summary.cookieDirectCount > 0 ? `带Cookie直通 ${summary.cookieDirectCount}` : '',
        summary.duplicateSkipped > 0 ? `重复跳过 ${summary.duplicateSkipped}` : '',
        summary.invalidLines > 0 ? `异常 ${summary.invalidLines}` : '',
      ].filter(Boolean);
      const capProvLabel =
        settings.captcha_api_provider === 'jfbym'
          ? '云码高精度点选'
          : settings.captcha_api_provider === 'chaojiying'
            ? '超级鹰点选'
            : importUseOcr
              ? '本地OCR识码'
              : '手动兜底';
      setStatusBanner(
        autoHarvestInPreview
          ? `✅ ${parts.join(' · ')}（已按 ${importBatchSlots} 槽·${capProvLabel}${autoRenameOn ? '·自动改股友昵称' : ''}完成激活）`
          : `✅ ${parts.join(' · ')}（已分配全池唯一 deviceid，本机客户端可一键极速激活待登录号）`
      );
    }
  };

  const handleResolveArticleUrl = () => {
    const urlId = extractUrlId(task.url);
    if (!urlId) {
      setStatusBanner('链接格式提示：请输入包含 /news/数字编号 的东方财富财富号文章链接');
      return;
    }
    const postid = extractPostIdFromHtml('', urlId) || '1796309635';
    setTask((prev) => ({
      ...prev,
      resolved_url_id: urlId,
      resolved_postid: postid,
    }));
    setStatusBanner(`已自动识别文章：点赞编号 ${urlId} · 评论 postid ${postid}`);
  };

  const handleTestProxyQuick = () => {
    const clean = sanitizeHttpUrlInput(settings.proxy_api_url || '');
    if (!clean) {
      setStatusBanner(
        '请先粘贴代理 API 提取链接（如 http://api.tianqiip.com/...）或青果隧道地址（如 tun-szbhry.qg.net:25889）'
      );
      return;
    }
    setSettings((prev) => ({ ...prev, proxy_api_url: clean }));
    if (isTunnelProxyAddress(clean)) {
      const summary = parseTunnelProxySummary(clean);
      const credsReady = Boolean(
        summary?.hasEmbeddedCreds ||
          ((settings.proxy_user || '').trim() && (settings.proxy_pass || '').trim())
      );
      setStatusBanner(
        `已识别为青果隧道代理 (${summary?.displayAddress || clean} · ${
          credsReady ? '账密认证已就绪' : '当前仅填地址，请确认下方 Authkey/Authpwd 或白名单已加'
        })：纯 HTTP 阅读每请求自动换 IP，浏览器/点赞/评论自动注入 -S-通道-T-时长 保活`
      );
      return;
    }
    const ttl = settings.proxy_ttl_seconds ?? 110;
    setStatusBanner(
      `代理 API 格式校验通过（兼容天启 & 青果 JSON/TXT · ${ttl}秒自动续期 + 坏节点秒级剔除已开启）`
    );
  };

  const handleCommentsTextChange = (rawText: string) => {
    setCommentsDraft(rawText);
    const lines = rawText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    setTask((prev) => ({
      ...prev,
      comments: lines,
      target_comments: lines.length > 0 ? lines.length : prev.target_comments,
    }));
  };

  const handleAddPostToQueue = (overrideModes?: SoloTaskMode[], autoStart: boolean = false) => {
    const cleanUrl = (task.url || '').trim();
    if (!cleanUrl || !extractUrlId(cleanUrl)) {
      setStatusBanner('请先输入包含 /news/数字编号 的东方财富财富号文章链接后再添加任务');
      return;
    }
    const modesToUse = overrideModes && overrideModes.length > 0 ? overrideModes : selectedModes;
    if (modesToUse.length === 1 && !autoStart && overrideModes) {
      onRunSoloMode(modesToUse[0], false);
    } else {
      onLaunchMultiTask(modesToUse, autoStart);
    }
    if (!autoStart) {
      setTask((prev) => ({
        ...prev,
        url: '',
        resolved_url_id: '',
        resolved_postid: '',
      }));
      setStatusBanner('✅ 已加入下方待启动列表（暂未运行），请继续填写下一篇；全部填完后点列表上方「▶ 开始全部待启动任务」');
    } else {
      setStatusBanner('🚀 已将该篇帖子加入进度列表并立即启动执行');
    }
  };

  const handleCopyId = (key: 'url_id' | 'postid', val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedIdKey(key);
    setTimeout(() => setCopiedIdKey(null), 1800);
  };

  const filteredLogs = logs.filter((entry) => {
    if (logFilter === 'all') return true;
    return entry.status === logFilter;
  });

  return (
    <div className="space-y-6">
      {/* Real-Time 10-Minute Performance Dashboard */}
      <RealtimePerfDashboard
        buckets={perfBuckets}
        isRunning={isRunning}
        variant="admin"
      />

      {/* Compact Client Launcher Bar */}
      <section className="bg-[#120D0F] border border-orange-500/[0.15] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-orange-500/[0.1]">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="text-[#FF7A18] font-medium">炽焰曜石多任务中枢</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                就绪 {validCookieCount} 号 / 独立 h {uniqueHCount} 个
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <EastMoneyLogo size={32} className="shrink-0" />
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                东财天枢 · 任务控制台
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onStepOnce}
              disabled={isRunning}
              className="px-3 py-2 text-xs font-medium text-zinc-200 bg-[#1B1214] hover:bg-[#26181B] border border-orange-500/20 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <StepForward className="w-3.5 h-3.5 text-[#FF7A18]" />
              单步测试 ({soloModeLabel})
            </button>
            <button
              type="button"
              onClick={onResetStats}
              className="px-3 py-2 text-xs font-medium text-zinc-300 bg-[#160F11] hover:bg-[#211518] border border-white/10 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置计数
            </button>
            <button
              type="button"
              onClick={onToggleRun}
              className={`px-3.5 py-2 text-xs font-semibold text-white rounded-xl transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                isRunning
                  ? 'bg-rose-700 hover:bg-rose-600'
                  : 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] shadow-[0_8px_22px_-8px_rgba(234,56,21,0.75)]'
              }`}
            >
              {isRunning ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  停止全部
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  启动多任务
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => (onExportPatchZip ? onExportPatchZip() : onNavigateTab('code'))}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              无损补丁 (.zip · 保留 config.json)
            </button>
          </div>
        </div>
      </section>

      {/* STEP 1: Collapsible Global Proxy & Account Pool Setup */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-white whitespace-nowrap shrink-0">
              系统与代理账号池设置
            </h2>
            <span className="text-xs font-mono tabular-nums text-zinc-400">
              {isTunnelProxy ? '隧道代理' : `微批提取池`} · {autoAlloc.perPostConcurrency}线程/篇 · 硬熔断 {settings.max_hourly_proxy_ips ?? 6000} IP/h · 就绪号 {validCookieCount}/{accounts.length}
            </span>
          </div>
          <button
            type="button"
            aria-expanded={setupExpanded}
            onClick={() => setSetupExpanded((v) => !v)}
            className="px-3 py-1.5 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
            {setupExpanded ? '收起配置' : '展开配置'}
            {setupExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {setupExpanded && (
        <div className="space-y-3.5 pt-1 border-t border-white/10">

        <div className="grid grid-cols-1 gap-3">
          {/* Proxy API URL or Tunnel Gateway Input */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="proxy-api-quick-input" className="block text-xs font-medium text-zinc-300">
                代理配置 (提取 API 链接 或 青果隧道网关 · 平台统一提供给所有租户)
              </label>
              <span className="text-[11px] font-mono text-emerald-400">
                {isTunnelProxy
                  ? '隧道直连模式（绝不改写 URL · 云端每次请求/通道自动换 IP）'
                  : `按量提取池（兼容 num/qty/count/size/getnum · 自动推荐 num=${autoAlloc.recommendedProxyNum}，上限 80）`}
              </span>
            </div>
            <div className="flex gap-2">
              <input
                id="proxy-api-quick-input"
                type="text"
                value={settings.proxy_api_url || ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    proxy_api_url: sanitizeHttpUrlInput(e.target.value),
                  }))
                }
                placeholder="支持提取 API 链接 或 青果隧道地址 (如 tun-szbhry.qg.net:25889)"
                className="flex-1 px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={handleTestProxyQuick}
                className="px-3 py-2 text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                检测代理
              </button>
            </div>
            {isTunnelProxy && (
              <div className="text-[11px] font-mono text-blue-300 bg-blue-500/10 border border-blue-500/25 rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                <span>
                  隧道网关: {tunnelSummary?.displayAddress} ·{' '}
                  {hasTunnelCreds ? '账密认证已配置' : '待填下方 Authkey/Authpwd（或确认已加白名单）'}
                </span>
                <span className="text-zinc-400">
                  纯HTTP每次换IP · 浏览器/赞/评自动带 -S-通道-T-时长 保活
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Optional Proxy Auth + TTL Renewal Selector */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label htmlFor="proxy-user-quick-input" className="block text-xs font-medium text-emerald-300">
              代理用户名 (选填)
            </label>
            <input
              id="proxy-user-quick-input"
              type="text"
              value={settings.proxy_user || ''}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  proxy_user: e.target.value.trim(),
                }))
              }
              placeholder="业务账号"
              className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="proxy-pass-quick-input" className="block text-xs font-medium text-emerald-300">
              代理密码 (选填)
            </label>
            <input
              id="proxy-pass-quick-input"
              type="password"
              value={settings.proxy_pass || ''}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  proxy_pass: e.target.value.trim(),
                }))
              }
              placeholder="业务密码"
              className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="proxy-ttl-select" className="block text-xs font-medium text-blue-300">
              IP 续期周期
            </label>
            <select
              id="proxy-ttl-select"
              value={String(settings.proxy_ttl_seconds ?? 110)}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  proxy_ttl_seconds: Number(e.target.value) || 110,
                }))
              }
              className="w-full px-3 py-2 text-xs font-medium bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 focus:outline-none focus:border-blue-500"
            >
              <option value="145">145秒 (3分钟深度榨干·最省IP)</option>
              <option value="110">110秒 (3分钟稳妥档)</option>
              <option value="75">75秒 (2分钟套餐)</option>
              <option value="35">35秒 (1分钟套餐)</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="whitelist-api-quick-input" className="block text-xs font-medium text-zinc-300">
              白名单 API (选填)
            </label>
            <input
              id="whitelist-api-quick-input"
              type="text"
              value={settings.whitelist_api_url || ''}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  whitelist_api_url: sanitizeHttpUrlInput(e.target.value),
                }))
              }
              placeholder="白名单 URL"
              className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Traffic-Saving Package Advisor & Hourly IP Extraction Circuit Breaker */}
        <div className="pt-2.5 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 text-xs">
          <div className="text-zinc-300 leading-relaxed">
            <span className="font-semibold text-emerald-300">套餐省流黄金组合</span>
            <span className="mx-1.5 text-zinc-500">·</span>
            <span>流量套餐请选「直连池(1倍扣流) · 固定1~3分钟(0最低流量低消)」，引擎已开启非埋点 PNG/SVG 大图全拦截，单次真阅读仅约 150KB</span>
            <span className="mx-1.5 text-zinc-500">·</span>
            <span className="text-zinc-400">按次套餐优选「直连池 · 固定1~2分钟(提取不扣费/使用才扣费)」</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <label htmlFor="max-hourly-ip-input" className="text-zinc-300 whitespace-nowrap shrink-0">
              每小时提取硬熔断
            </label>
            <input
              id="max-hourly-ip-input"
              type="number"
              min={0}
              max={50000}
              value={settings.max_hourly_proxy_ips ?? 6000}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const val = raw === '' ? 6000 : Math.max(0, Math.min(50000, Math.trunc(Number(raw) || 0)));
                setSettings((prev) => ({ ...prev, max_hourly_proxy_ips: val }));
              }}
              className="w-20 px-2.5 py-1.5 text-right text-xs font-mono tabular-nums bg-zinc-950 border border-white/15 rounded-lg text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <span className="text-[11px] font-mono tabular-nums text-zinc-400 whitespace-nowrap shrink-0">IP/h</span>
            <div className="flex items-center gap-1 shrink-0">
              {[1800, 6000, 10000].map((capVal) => (
                <button
                  key={capVal}
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, max_hourly_proxy_ips: capVal }))}
                  className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    (settings.max_hourly_proxy_ips ?? 6000) === capVal
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-900 text-zinc-400 hover:text-white border border-white/10'
                  }`}
                >
                  {capVal}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Proxy Pool QPS Limit, Host Hardware Baseline & Auto Concurrency Allocation Row */}
        <div className="p-3 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2.5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
              <label htmlFor="proxy-qps-limit-input" className="text-xs font-medium text-blue-300 whitespace-nowrap">
                代理池每秒请求数 (QPS)
              </label>
              <input
                id="proxy-qps-limit-input"
                type="number"
                min={1}
                max={200}
                value={settings.proxy_qps_limit ?? 6}
                onChange={(e) => {
                  const qps = Math.max(1, Math.min(200, Math.trunc(Number(e.target.value) || 6)));
                  setSettings((prev) => ({ ...prev, proxy_qps_limit: qps }));
                }}
                className="w-16 px-2.5 py-1.5 text-right text-xs font-mono font-bold bg-zinc-900 border border-white/15 rounded-lg text-white focus:outline-none focus:border-blue-500"
              />
              <div className="flex items-center gap-1">
                {[5, 6, 10, 15, 20].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setSettings((prev) => ({ ...prev, proxy_qps_limit: q }))}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md transition-colors cursor-pointer ${
                      (settings.proxy_qps_limit ?? 6) === q
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200 border border-white/10'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 text-emerald-300 font-medium cursor-pointer select-none">
                <input
                  id="auto-concurrency-chk"
                  type="checkbox"
                  checked={settings.auto_concurrency !== false}
                  onChange={(e) =>
                    setSettings((prev) => ({ ...prev, auto_concurrency: e.target.checked }))
                  }
                  className="rounded border-white/25 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
                />
                按硬件基线 + 代理类型 + 篇数与复杂度自动调速（推荐）
              </label>
              <span id="admin-auto-conc-formula" className="text-[11px] font-mono text-zinc-400">
                {autoAlloc.formulaLabel}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-zinc-300 font-sans font-medium">宿主机基线：</span>
              <label className="inline-flex items-center gap-1">
                <span>vCPU</span>
                <input
                  id="host-cpu-cores-input"
                  type="number"
                  min={2}
                  max={128}
                  value={settings.host_cpu_cores ?? 16}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      host_cpu_cores: Math.max(2, Math.min(128, Math.trunc(Number(e.target.value) || 16))),
                    }))
                  }
                  className="w-12 px-1.5 py-0.5 text-right bg-zinc-900 border border-white/15 rounded text-white"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                <span>内存(GB)</span>
                <input
                  id="host-ram-gb-input"
                  type="number"
                  min={4}
                  max={512}
                  value={settings.host_ram_gb ?? 32}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      host_ram_gb: Math.max(4, Math.min(512, Math.trunc(Number(e.target.value) || 32))),
                    }))
                  }
                  className="w-12 px-1.5 py-0.5 text-right bg-zinc-900 border border-white/15 rounded text-white"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                <span>带宽(Mbps)</span>
                <input
                  id="host-bw-mbps-input"
                  type="number"
                  min={5}
                  max={2000}
                  value={settings.host_bandwidth_mbps ?? 100}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      host_bandwidth_mbps: Math.max(5, Math.min(2000, Math.trunc(Number(e.target.value) || 100))),
                    }))
                  }
                  className="w-14 px-1.5 py-0.5 text-right bg-zinc-900 border border-white/15 rounded text-white"
                />
              </label>
            </div>
            <span className="text-zinc-400">
              {autoAlloc.complexityLabel} · 安全总槽 {autoAlloc.totalSafeSlots}（硬件上限 {autoAlloc.hostHardwareCap}）
            </span>
          </div>
        </div>

        {/* Universal Batch Account Import & Rapid Activation */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingAccountFile(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDraggingAccountFile(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingAccountFile(false);
            handleLoadAccountTextFile(e.dataTransfer.files?.[0]);
          }}
          className={`pt-3 p-3 rounded-xl border border-dashed transition-colors grid grid-cols-1 lg:grid-cols-12 gap-3 items-end ${
            isDraggingAccountFile
              ? 'border-emerald-400 bg-emerald-500/10'
              : 'border-blue-500/30 bg-zinc-950/50'
          }`}
        >
          <div className="lg:col-span-8 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="batch-append-accounts-input" className="block text-xs font-semibold text-blue-300">
                全能导号（粘贴或拖入 .txt/.csv · 支持 ---- / : / | / , / Tab 与带 Cookie 直通）
              </label>
              <div className="flex items-center gap-2">
                <input
                  ref={accountFileInputRef}
                  type="file"
                  accept=".txt,.csv,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    handleLoadAccountTextFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => accountFileInputRef.current?.click()}
                  className="px-2 py-0.5 text-[11px] font-medium text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 rounded-md inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  选文件
                </button>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  总 {accounts.length} · 就绪 {validCookieCount} · 待抓 {pendingNewCount}
                </span>
              </div>
            </div>
            <textarea
              id="batch-append-accounts-input"
              rows={3}
              value={newAccountsBatchText}
              onChange={(e) => setNewAccountsBatchText(e.target.value)}
              placeholder={'13800138001----Pass123\n13800138002:Pass456\n13800138003----Pass789----ct=xxx; ut=yyy  (带Cookie免登直通)'}
              className="w-full px-3 py-2 text-xs font-mono bg-zinc-950 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500 resize-y"
            />
            {importPreview && (
              <div
                id="universal-import-preview"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5 rounded-lg bg-zinc-900/90 border border-white/10 text-[11px] font-mono tabular-nums"
              >
                <span className="text-zinc-300">
                  新增 <strong className="text-white">{importPreview.summary.newCount}</strong>
                </span>
                <span className="text-blue-300">
                  更新 <strong>{importPreview.summary.updateCount}</strong>
                </span>
                <span className="text-emerald-400">
                  带Cookie直通 <strong>{importPreview.summary.cookieDirectCount}</strong>
                </span>
                <span className="text-amber-300">
                  重复跳过 <strong>{importPreview.summary.duplicateSkipped}</strong>
                </span>
                {importPreview.summary.invalidLines > 0 && (
                  <span className="text-rose-400">
                    异常 <strong>{importPreview.summary.invalidLines}</strong>
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="lg:col-span-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/80 border border-white/10 text-[11px]">
              <label className="inline-flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={importUseOcr}
                  onChange={(e) => setImportUseOcr(e.target.checked)}
                  className="accent-emerald-500"
                />
                自动识码
              </label>
              <label
                className="inline-flex items-center gap-1.5 text-emerald-300 cursor-pointer"
                title="登录后自动检测默认「股友XXX」昵称并随机改为自然中文股民昵称，已自定义昵称不覆盖"
              >
                <input
                  id="auto-rename-nickname-chk"
                  type="checkbox"
                  checked={settings.auto_rename_default_nickname !== false}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      auto_rename_default_nickname: e.target.checked,
                    }))
                  }
                  className="accent-emerald-500"
                />
                自动改股友昵称
              </label>
              <label className="inline-flex items-center gap-1 text-zinc-400 font-mono">
                并发
                <select
                  value={importBatchSlots}
                  onChange={(e) => setImportBatchSlots(Math.max(1, Math.min(4, Number(e.target.value) || 2)))}
                  className="bg-zinc-950 border border-white/15 rounded px-1.5 py-0.5 text-zinc-100 text-[11px]"
                >
                  <option value={1}>1 槽</option>
                  <option value={2}>2 槽(推)</option>
                  <option value={3}>3 槽</option>
                  <option value={4}>4 槽</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-12 gap-1.5 items-center">
              <select
                id="captcha-api-provider-select"
                aria-label="点选验证码打码引擎"
                value={settings.captcha_api_provider || 'local_ocr'}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    captcha_api_provider: e.target.value as 'local_ocr' | 'jfbym' | 'chaojiying',
                  }))
                }
                className="col-span-5 bg-zinc-950 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] text-zinc-100 focus:outline-none focus:border-blue-500"
              >
                <option value="local_ocr">点选: 本地免费OCR</option>
                <option value="jfbym">点选: 云码API(95%)</option>
                <option value="chaojiying">点选: 超级鹰API</option>
              </select>
              <input
                id="captcha-api-token-input"
                type="password"
                autoComplete="off"
                aria-label="点选验证码打码Token"
                value={settings.captcha_api_token || ''}
                onChange={(e) =>
                  setSettings((prev) => ({
                    ...prev,
                    captcha_api_token: e.target.value,
                  }))
                }
                placeholder="选填打码Token（留空用免费OCR）"
                className="col-span-7 bg-zinc-950 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleAppendNewAccounts(true)}
                className="px-3 py-2.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition-colors flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                导入并自动激活
              </button>
              <button
                type="button"
                onClick={() => handleAppendNewAccounts(false)}
                className="px-3 py-2.5 text-xs font-semibold text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-white/15 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                📥 仅导入保存
              </button>
            </div>
          </div>
        </div>

        {statusBanner && (
          <div className="text-xs text-emerald-400 font-mono bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3.5 py-2">
            {statusBanner}
          </div>
        )}
        </div>
        )}
      </section>

      {/* STEP 2: Sequential Post Builder */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-white">
            第二步：逐篇填报（链接 → 阅读 → 点赞 → 评论 → 语录 → 入列）
          </h2>
          <span className="text-xs font-mono text-blue-400">
            组合：{selectedModes.map((m) => (m === 'click' ? '阅读' : m === 'like' ? '点赞' : '评论')).join(' + ')}
          </span>
        </div>

        {/* 2.1 Article URL Input */}
        <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="article-url-input" className="block text-xs font-semibold text-blue-300">
              ① 文章链接
            </label>
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-400">
              <span className="inline-flex items-center gap-1">
                ID: <strong className="text-zinc-200">{task.resolved_url_id || '-'}</strong>
                <button
                  type="button"
                  onClick={() => handleCopyId('url_id', task.resolved_url_id)}
                  className="text-zinc-400 hover:text-white ml-1 cursor-pointer"
                  aria-label="复制 URL 编号"
                >
                  {copiedIdKey === 'url_id' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                评论 postid: <strong className="text-blue-400">{task.resolved_postid || '-'}</strong>
                <button
                  type="button"
                  onClick={() => handleCopyId('postid', task.resolved_postid)}
                  className="text-zinc-400 hover:text-white ml-1 cursor-pointer"
                  aria-label="复制文章 postid"
                >
                  {copiedIdKey === 'postid' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              </span>
            </div>
          </div>
          <div className="flex gap-2">
            <input
              id="article-url-input"
              type="url"
              value={task.url}
              onChange={(e) => {
                const nextUrl = e.target.value;
                const extracted = extractUrlId(nextUrl);
                setTask((prev) => ({
                  ...prev,
                  url: nextUrl,
                  resolved_url_id: extracted || '',
                  resolved_postid: extracted
                    ? extractPostIdFromHtml('', extracted) || ''
                    : '',
                }));
              }}
              placeholder="https://caifuhao.eastmoney.com/news/20261115180907278481340"
              className="flex-1 px-3.5 py-2.5 text-xs font-mono bg-zinc-900 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={handleResolveArticleUrl}
              className="px-3.5 py-2.5 text-xs font-semibold text-white bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              识别文章
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* Card 1: Read Task */}
          <div
            className={`border rounded-2xl p-4 transition-all flex flex-col justify-between gap-3 ${
              selectedModes.includes('click')
                ? 'border-blue-500/70 bg-blue-500/10'
                : 'border-white/10 bg-zinc-950/60 hover:border-white/20'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectSoloMode('click')}
                className="text-sm font-bold text-white text-left cursor-pointer"
              >
                ② 阅读
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={selectedModes.includes('click')}
                  onChange={() => onToggleModeSelection('click')}
                  className="rounded border-white/25 bg-zinc-900 text-blue-600 focus:ring-blue-500"
                />
                组合
              </label>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="text-[11px] font-mono text-emerald-300">
                真浏览器省流引擎 · 单次阅读约 150KB
              </div>

              <div className="space-y-1">
                <label className="flex items-center gap-1.5 text-xs text-emerald-300 cursor-pointer select-none">
                  <input
                    id="require-proxy-read-chk"
                    type="checkbox"
                    checked={settings.require_proxy_for_read ?? true}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, require_proxy_for_read: e.target.checked }))
                    }
                    className="rounded border-white/25 bg-zinc-900 text-emerald-500 focus:ring-emerald-500"
                  />
                  强制代理测活
                </label>

                <label className="flex items-center gap-1.5 text-xs text-blue-300 cursor-pointer select-none">
                  <input
                    id="stop-on-public-read-chk"
                    type="checkbox"
                    checked={settings.stop_on_public_read_target ?? false}
                    onChange={(e) =>
                      setSettings((p) => ({ ...p, stop_on_public_read_target: e.target.checked }))
                    }
                    className="rounded border-white/25 bg-zinc-900 text-blue-500 focus:ring-blue-500"
                  />
                  按公开阅读达标停机
                </label>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label htmlFor="target-clicks-num" className="text-zinc-300 font-medium">
                  目标阅读
                </label>
                <input
                  id="target-clicks-num"
                  type="number"
                  aria-label="目标阅读点击量"
                  min={1}
                  value={task.target_clicks}
                  onChange={(e) =>
                    setTask((p) => ({ ...p, target_clicks: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="w-24 px-2.5 py-1 text-right font-mono font-bold tabular-nums text-white bg-zinc-900 border border-white/15 rounded-lg focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>

          {/* Card 2: Like Task */}
          <div
            className={`border rounded-2xl p-4 transition-all flex flex-col justify-between gap-3 ${
              selectedModes.includes('like')
                ? 'border-emerald-500/70 bg-emerald-500/10'
                : 'border-white/10 bg-zinc-950/60 hover:border-white/20'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectSoloMode('like')}
                  className="text-sm font-bold text-white text-left cursor-pointer"
                >
                  ③ 点赞
                </button>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedModes.includes('like')}
                    onChange={() => onToggleModeSelection('like')}
                    className="rounded border-white/25 bg-zinc-900 text-emerald-600 focus:ring-emerald-500"
                  />
                  组合
                </label>
              </div>
              <p className="text-[11px] text-zinc-400">可用独立 h 号：{uniqueHCount} 个</p>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="target-likes-num" className="text-zinc-300 font-medium">
                  目标点赞
                </label>
                <input
                  id="target-likes-num"
                  type="number"
                  aria-label="目标点赞数"
                  min={1}
                  value={task.target_likes}
                  onChange={(e) =>
                    setTask((p) => ({ ...p, target_likes: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="w-24 px-2.5 py-1 text-right font-mono font-bold tabular-nums text-white bg-zinc-900 border border-white/15 rounded-lg focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="p-2 rounded-xl bg-zinc-900/90 border border-white/10 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="like-threshold-input" className="text-xs text-zinc-300 whitespace-nowrap">
                    随机间隔 ≤
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="like-threshold-input"
                      type="number"
                      min={0}
                      max={1440}
                      step="1"
                      value={task.like_interval_max ?? 0}
                      onChange={(e) => {
                        const next = Math.max(0, Math.min(1440, Number(e.target.value) || 0));
                        setTask((p) => ({ ...p, like_interval_max: next }));
                      }}
                      className="w-14 px-2 py-0.5 text-right text-xs font-mono font-bold tabular-nums bg-zinc-950 border border-white/15 rounded-lg text-white focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex bg-zinc-950 p-0.5 rounded-lg border border-white/10">
                      <button
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, like_interval_unit: 'seconds' }))}
                        className={`px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                          (task.like_interval_unit || 'seconds') === 'seconds'
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        秒
                      </button>
                      <button
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, like_interval_unit: 'minutes' }))}
                        className={`px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                          task.like_interval_unit === 'minutes'
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        分
                      </button>
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-zinc-500 font-mono">
                  {(task.like_interval_max ?? 0) === 0
                    ? '0 = 极速并发不间隔（与阅读/评论同步运行）'
                    : `每次点赞纯随机 ≤ ${task.like_interval_max}${task.like_interval_unit === 'minutes' ? '分' : '秒'}（与阅读/评论并发）`}
                </p>
              </div>
            </div>
          </div>

          {/* Card 3: Comment Task */}
          <div
            className={`border rounded-2xl p-4 transition-all flex flex-col justify-between gap-3 ${
              selectedModes.includes('comment')
                ? 'border-indigo-500/70 bg-indigo-500/10'
                : 'border-white/10 bg-zinc-950/60 hover:border-white/20'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectSoloMode('comment')}
                className="text-sm font-bold text-white text-left cursor-pointer"
              >
                ④ 评论
              </button>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={selectedModes.includes('comment')}
                  onChange={() => onToggleModeSelection('comment')}
                  className="rounded border-white/25 bg-zinc-900 text-indigo-600 focus:ring-indigo-500"
                />
                组合
              </label>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="target-comments-num" className="text-zinc-300 font-medium">
                  目标评论
                </label>
                <input
                  id="target-comments-num"
                  type="number"
                  aria-label="目标评论数"
                  min={1}
                  value={task.target_comments}
                  onChange={(e) =>
                    setTask((p) => ({ ...p, target_comments: Math.max(1, Number(e.target.value) || 1) }))
                  }
                  className="w-24 px-2.5 py-1 text-right font-mono font-bold tabular-nums text-white bg-zinc-900 border border-white/15 rounded-lg focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="p-2 rounded-xl bg-zinc-900/90 border border-white/10 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="comment-threshold-input" className="text-xs text-zinc-300 whitespace-nowrap">
                    随机间隔 ≤
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="comment-threshold-input"
                      type="number"
                      min={1}
                      max={1440}
                      step="1"
                      value={intervalMax}
                      onChange={(e) => {
                        const next = Math.max(1, Number(e.target.value) || 1);
                        setTask((p) => ({ ...p, comment_interval_max: next }));
                      }}
                      className="w-14 px-2 py-0.5 text-right text-xs font-mono font-bold tabular-nums bg-zinc-950 border border-white/15 rounded-lg text-white focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex bg-zinc-950 p-0.5 rounded-lg border border-white/10">
                      <button
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, comment_interval_unit: 'minutes' }))}
                        className={`px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                          intervalUnit === 'minutes'
                            ? 'bg-indigo-600 text-white font-semibold'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        分
                      </button>
                      <button
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, comment_interval_unit: 'seconds' }))}
                        className={`px-2 py-0.5 text-[11px] rounded-md cursor-pointer ${
                          intervalUnit === 'seconds'
                            ? 'bg-indigo-600 text-white font-semibold'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        秒
                      </button>
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-zinc-500 font-mono">
                  {formatDurationChinese(minFloorSec)} ~ {formatDurationChinese(maxSec)}
                </div>
              </div>

            </div>
          </div>
        </div>

        {/* 2.3 Inline Comment Content */}
        <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="post-comments-editor" className="text-xs font-semibold text-indigo-300">
              ⑤ 评论内容（每行一条 · 共 {task.comments.length} 条 · 粘贴自动填充评论数）
            </label>
            <div className="flex items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={task.enable_spintax_dedup}
                  onChange={(e) =>
                    setTask((p) => ({ ...p, enable_spintax_dedup: e.target.checked }))
                  }
                  className="rounded border-white/20 bg-zinc-900 text-blue-600 focus:ring-blue-500"
                />
                <span>防重微调</span>
              </label>
              <button
                type="button"
                onClick={() => handleCommentsTextChange('')}
                className="px-2 py-1 text-[11px] text-zinc-300 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-lg cursor-pointer"
              >
                清空
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('comments')}
                className="text-xs text-blue-400 hover:text-blue-300 cursor-pointer whitespace-nowrap"
              >
                语录库 →
              </button>
            </div>
          </div>

          <textarea
            id="post-comments-editor"
            aria-label="本篇帖子评论语录编辑框"
            rows={4}
            value={commentsDraft}
            onChange={(e) => handleCommentsTextChange(e.target.value)}
            placeholder="每行输入一条评论..."
            className="w-full p-2.5 text-xs font-mono leading-relaxed bg-zinc-900 border border-white/15 rounded-xl text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500 resize-y"
          />
        </div>

        {/* 2.4 Primary Add-to-Pending-Queue Action Bar */}
        <div className="p-3.5 rounded-xl bg-blue-950/35 border border-blue-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm font-semibold text-white">
            ⑥ 加入待启动队列（
            <span className="text-blue-300 font-mono">
              {selectedModes
                .map((m) => (m === 'click' ? '阅读' : m === 'like' ? '点赞' : '评论'))
                .join('+')}
            </span>
            ）
            <span className="text-xs font-normal text-zinc-400 ml-2">
              加入后暂不运行，填完统一点开始
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleAddPostToQueue(selectedModes, false)}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-xl transition-all flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              添加到待启动列表
            </button>
            <button
              type="button"
              onClick={() => handleAddPostToQueue(selectedModes, true)}
              className="px-3.5 py-2 text-xs font-medium text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-white/15 rounded-xl transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" />
              立即运行
            </button>
          </div>
        </div>
      </section>

      {/* LIVE RUNNING & QUEUED MULTI-TASK PROGRESS LIST */}
      <section
        aria-label="任务队列与执行进度列表"
        className="bg-zinc-900/75 border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-sm sm:text-base font-bold text-white">
              任务队列与进度
            </h2>
            <span className="text-xs font-mono tabular-nums text-blue-400">
              待启动 {multiJobs.filter((j) => j.status === 'queued').length} · 运行中{' '}
              {multiJobs.filter((j) => j.status === 'running').length} · 暂停{' '}
              {multiJobs.filter((j) => j.status === 'paused').length} · 共 {multiJobs.length} 篇
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onControlMultiJob('', 'start_all_pending')}
              disabled={!multiJobs.some((j) => j.status === 'queued')}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              开始全部待启动
            </button>
            <button
              type="button"
              onClick={() => onControlMultiJob('', 'resume_all')}
              disabled={!multiJobs.some((j) => j.status === 'paused')}
              className="px-2.5 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              全部继续
            </button>
            <button
              type="button"
              onClick={() => onControlMultiJob('', 'clear_completed')}
              disabled={!multiJobs.some((j) => j.status === 'completed' || j.status === 'stopped')}
              className="px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-zinc-800 hover:bg-zinc-700 border border-white/10 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              清理完成
            </button>
            <button
              type="button"
              onClick={() => onControlMultiJob('', 'stop_all')}
              disabled={!multiJobs.some((j) => j.status === 'running' || j.status === 'paused')}
              className="px-2.5 py-1.5 text-xs font-semibold text-rose-200 bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/40 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              全部停止
            </button>
          </div>
        </div>

        {multiJobs.length === 0 ? (
          <div className="p-6 rounded-xl bg-zinc-950/70 border border-white/10 text-center space-y-2.5">
            <div className="text-sm font-medium text-zinc-300">暂无任务</div>
            <button
              type="button"
              onClick={() => handleAddPostToQueue(selectedModes, false)}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              添加到待启动列表
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-white/10 bg-zinc-950/70">
            <table className="w-full text-left border-collapse">
              <thead className="bg-zinc-950 border-b border-white/10 text-[11px] font-medium text-zinc-400">
                <tr>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">文章 / 编号</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap min-w-[230px]">阅读 / 点赞 / 评论进度</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">剩余号耗</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">公开阅读</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap min-w-[110px]">总进度</th>
                  <th className="py-2.5 px-2.5 whitespace-nowrap">状态</th>
                  <th className="py-2.5 px-2.5 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {multiJobs.map((job) => {
                  const prog = calculateMultiTaskProgress(job);
                  const subtaskProg = calculateJobSubtaskProgress(job);
                  const consumption = calculateJobAccountConsumption(job, poolCapacity);
                  const readDelta = Math.max(0, job.observed_read_current - job.observed_read_start);

                  return (
                    <tr key={job.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="py-2.5 px-2.5">
                        <div className="font-semibold text-white truncate max-w-[180px]" title={job.title}>
                          {job.title}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-zinc-400 mt-0.5">
                          {job.resolved_url_id.slice(-10)} · {job.created_at}
                        </div>
                      </td>

                      {/* Per-subtask visual progress bars (Read / Like / Comment %) */}
                      <td className="py-2.5 px-2.5">
                        <div className="space-y-1.5 min-w-[220px]">
                          {subtaskProg.items.map((item) => {
                            const barColor =
                              item.mode === 'click'
                                ? 'bg-blue-500'
                                : item.mode === 'like'
                                ? 'bg-emerald-500'
                                : 'bg-indigo-400';
                            const labelColor =
                              item.mode === 'click'
                                ? 'text-blue-300'
                                : item.mode === 'like'
                                ? 'text-emerald-300'
                                : 'text-indigo-300';
                            return (
                              <div key={item.mode} className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                                <span className={`w-7 shrink-0 font-semibold ${labelColor}`}>
                                  {item.label}
                                </span>
                                <div
                                  role="progressbar"
                                  aria-label={`${job.title} ${item.label}进度`}
                                  aria-valuenow={item.percent}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  className="flex-1 h-1.5 bg-zinc-800 rounded-full overflow-hidden min-w-[64px]"
                                >
                                  <div
                                    className={`h-full transition-all duration-300 ${barColor}`}
                                    style={{ width: `${item.percent}%` }}
                                  />
                                </div>
                                <span className="w-8 text-right text-white font-semibold shrink-0">
                                  {item.percent}%
                                </span>
                                <span className="text-zinc-500 w-14 text-right shrink-0">
                                  {item.completed}/{item.target}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </td>

                      {/* Remaining account consumption for this job */}
                      <td className="py-2.5 px-2.5 font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={`font-semibold ${
                            consumption.isTight
                              ? 'text-amber-300'
                              : consumption.remainingAccountActions === 0
                              ? 'text-zinc-400'
                              : 'text-zinc-200'
                          }`}
                        >
                          {consumption.shortLabel}
                          {consumption.isTight && (
                            <span className="ml-1.5 px-1.5 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                              号池紧
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          池余 h:{consumption.availableLikeH} · 评:{consumption.availableCommentQuota}
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 font-mono tabular-nums whitespace-nowrap">
                        {job.modes.includes('click') ? (
                          <div className="text-zinc-300">
                            {job.observed_read_start.toLocaleString()}→
                            <span className="text-white font-semibold">
                              {job.observed_read_current.toLocaleString()}
                            </span>{' '}
                            <span className="text-emerald-400 font-semibold">
                              (+{readDelta.toLocaleString()})
                            </span>
                          </div>
                        ) : (
                          <span className="text-zinc-500">-</span>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5">
                        <div className="flex items-center gap-1.5">
                          <div
                            role="progressbar"
                            aria-label={`${job.title} 总进度`}
                            aria-valuenow={prog.percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden min-w-[56px]"
                          >
                            <div
                              className={`h-full transition-all duration-300 ${
                                job.status === 'completed'
                                  ? 'bg-emerald-500'
                                  : job.status === 'stopped'
                                  ? 'bg-zinc-500'
                                  : job.status === 'paused'
                                  ? 'bg-amber-400'
                                  : 'bg-blue-500'
                              }`}
                              style={{ width: `${prog.percent}%` }}
                            />
                          </div>
                          <span className="font-mono font-bold tabular-nums text-white w-9 text-right">
                            {prog.percent}%
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-2.5 whitespace-nowrap font-medium">
                        {job.status === 'queued' && (
                          <span className="text-amber-300">待启动</span>
                        )}
                        {job.status === 'running' && (
                          <span className="text-blue-400">执行中</span>
                        )}
                        {job.status === 'paused' && (
                          <span className="text-amber-400">已暂停</span>
                        )}
                        {job.status === 'completed' && (
                          <span className="text-emerald-400">已完成</span>
                        )}
                        {job.status === 'stopped' && (
                          <span className="text-zinc-400">已停止</span>
                        )}
                      </td>

                      <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {job.status === 'queued' && (
                            <button
                              type="button"
                              aria-label={`开始任务 ${job.title}`}
                              onClick={() => onControlMultiJob(job.id, 'start_pending')}
                              className="px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              开始
                            </button>
                          )}
                          {job.status === 'running' && (
                            <button
                              type="button"
                              aria-label={`暂停任务 ${job.title}`}
                              onClick={() => onControlMultiJob(job.id, 'pause')}
                              className="px-2 py-1 text-[11px] font-medium text-amber-200 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Pause className="w-3 h-3" />
                              暂停
                            </button>
                          )}
                          {(job.status === 'paused' || job.status === 'stopped') && !prog.isComplete && (
                            <button
                              type="button"
                              aria-label={`继续任务 ${job.title}`}
                              onClick={() => onControlMultiJob(job.id, 'resume')}
                              className="px-2 py-1 text-[11px] font-medium text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              继续
                            </button>
                          )}
                          {(job.status === 'running' || job.status === 'paused') && (
                            <button
                              type="button"
                              aria-label={`停止任务 ${job.title}`}
                              onClick={() => onControlMultiJob(job.id, 'stop')}
                              className="px-2 py-1 text-[11px] font-medium text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Square className="w-3 h-3" />
                              停止
                            </button>
                          )}
                          {job.status !== 'running' && (
                            <button
                              type="button"
                              aria-label={`移除任务 ${job.title}`}
                              onClick={() => onControlMultiJob(job.id, 'remove')}
                              className="px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 bg-zinc-800/80 hover:bg-zinc-700 border border-white/10 rounded-lg transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              移除
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* STEP 3: Real-Time Progress Counters & Live Execution Stream */}
      <section className="bg-zinc-900/75 border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col justify-between space-y-3.5">
        <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm sm:text-base font-bold text-white">实时统计与日志</h2>
              <div className="flex items-center gap-1 p-1 bg-zinc-950 border border-white/10 rounded-xl text-xs">
                <button
                  type="button"
                  onClick={() => setLogFilter('all')}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    logFilter === 'all'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  全部 ({logs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('success')}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    logFilter === 'success'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  成功 (rc:1)
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('captcha_required')}
                  className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    logFilter === 'captcha_required'
                      ? 'bg-blue-600 text-white font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  rc:2 换号
                </button>
              </div>
            </div>

            {/* 4 Clean KPI Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-white/10">
                <div className="text-xs text-zinc-400">累计阅读点击</div>
                <div className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
                  {stats.clicks}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono tabular-nums mt-1">
                  目标 {task.target_clicks}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-white/10">
                <div className="text-xs text-zinc-400">成功点赞 (rc:1)</div>
                <div className="text-2xl font-bold text-emerald-400 font-mono tabular-nums mt-1">
                  {stats.likes}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono tabular-nums mt-1">
                  目标 {task.target_likes}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-white/10">
                <div className="text-xs text-zinc-400">成功评论 (rc:1)</div>
                <div className="text-2xl font-bold text-blue-400 font-mono tabular-nums mt-1">
                  {stats.comments}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono tabular-nums mt-1">
                  目标 {task.target_comments}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-white/10">
                <div className="text-xs text-zinc-400">rc:2 自动换号</div>
                <div className="text-2xl font-bold text-amber-400 font-mono tabular-nums mt-1">
                  {stats.captchaSkips}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  零阻塞秒级接力
                </div>
              </div>
            </div>

            {/* Compact, Easy-to-Read Execution Log Table */}
            <div className="overflow-x-auto rounded-xl border border-white/10 bg-zinc-950/70 max-h-[260px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-zinc-950 border-b border-white/10 text-[11px] font-medium text-zinc-400">
                  <tr>
                    <th className="py-2.5 px-3">时间</th>
                    <th className="py-2.5 px-3">账号</th>
                    <th className="py-2.5 px-3">动作</th>
                    <th className="py-2.5 px-3">状态</th>
                    <th className="py-2.5 px-3">执行详情与随机间隔</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-xs">
                  {filteredLogs.slice(0, 12).map((entry) => (
                    <tr key={entry.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-white whitespace-nowrap">
                        [{entry.username}]
                      </td>
                      <td className="py-2.5 px-3 text-zinc-300 whitespace-nowrap">
                        {entry.action === 'resolve_id' && '任务调度'}
                        {entry.action === 'click' && '文章阅读'}
                        {entry.action === 'like' && '文章点赞'}
                        {entry.action === 'comment' && '发表评论'}
                        {entry.action === 'captcha_skip' && 'rc:2 换号'}
                        {entry.action === 'captcha_solve' && '验证通过'}
                      </td>
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        {entry.status === 'success' && (
                          <span className="text-emerald-400 font-medium">{entry.rcCode}</span>
                        )}
                        {entry.status === 'captcha_required' && (
                          <span className="text-amber-400 font-medium">{entry.rcCode}</span>
                        )}
                        {entry.status === 'failed' && (
                          <span className="text-rose-400 font-medium">{entry.rcCode}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-300 font-mono max-w-md truncate" title={entry.detail}>
                        {entry.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>
    );
};
