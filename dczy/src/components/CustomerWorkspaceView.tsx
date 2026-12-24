import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Play,
  Plus,
  Pause,
  Square,
  Trash2,
  AlertTriangle,
  Users,
  Link2,
  X,
  Activity,
  KeyRound,
  Copy,
  RotateCcw,
  Sparkles,
  ExternalLink,
  Layers,
  Clock,
  Crown,
  Send,
  CalendarClock,
  Waves,
  BookOpen,
} from 'lucide-react';
import {
  AccountItem,
  EngineSettings,
  ExecutionLogEntry,
  MultiTaskJob,
  SoloTaskMode,
  TaskConfig,
  calculateJobSubtaskProgress,
  calculateMultiTaskProgress,
  computeAutoConcurrencyAllocation,
  extractUrlId,
  getAccountPoolCapacity,
  normalizeTaskModes,
  parseCommentLines,
  parseUniversalAccountImport,
} from '../engine/eastmoneyEngine';
import {
  TENANT_COMMENT_PRESETS,
  TenantAccount,
  TenantCommentPresetKey,
  buildTelegramJobReportHtml,
  buildTenantBatchReportText,
  buildTenantJobReportText,
  computeNaturalPacingPlan,
  extractAllCleanArticleUrls,
  extractCleanArticleUrl,
  formatScheduledStartLabel,
  getTenantEffectiveStatus,
  isEnterpriseVipTenant,
  isScheduledJobDue,
  parseScheduledStartMs,
  pickTenantPresetComments,
  predictTenantJobOutcome,
} from '../engine/tenantEngine';
import { MultiJobControlAction } from '../App';
import { PerformanceBucket } from '../engine/telemetryEngine';
import { RealtimePerfDashboard } from './RealtimePerfDashboard';
import {
  AccountPoolHealthReport,
  AccountRepairSummary,
  disableUnhealthyAccounts,
  repairProblemAccounts,
  runAccountPoolHealthReport,
} from '../engine/accountHealthEngine';
import { AccountHealthPanel } from './AccountHealthPanel';
import { EastMoneyLogo } from './EastMoneyLogo';

interface CustomerWorkspaceViewProps {
  tenant: TenantAccount;
  task: TaskConfig;
  setTask: React.Dispatch<React.SetStateAction<TaskConfig>>;
  settings: EngineSettings;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
  accounts: AccountItem[];
  setAccounts: React.Dispatch<React.SetStateAction<AccountItem[]>>;
  multiJobs: MultiTaskJob[];
  selectedModes: SoloTaskMode[];
  setSelectedModes: React.Dispatch<React.SetStateAction<SoloTaskMode[]>>;
  onLaunchMultiTask: (overrideModes?: SoloTaskMode[], autoStart?: boolean) => void;
  onLaunchBatchUrls?: (
    urls: string[],
    overrideModes?: SoloTaskMode[],
    autoStart?: boolean
  ) => { started: number; queued: number; blockedReason?: string };
  onControlMultiJob: (jobId: string, action: MultiJobControlAction) => void;
  onChangeTenantPassword?: (
    tenantId: string,
    oldPassword: string,
    newPassword: string
  ) => { ok: boolean; message: string };
  onUpdateTenantConfig?: (tenantId: string, patch: Partial<TenantAccount>) => void;
  logs: ExecutionLogEntry[];
  perfBuckets: PerformanceBucket[];
  shareAdminAccountPool?: boolean;
  onOpenVipGuide?: () => void;
  onExitPreview: () => void;
}

type ModePresetKey = 'click_only' | 'click_like' | 'all_three' | 'comment_only';

function toLocalDatetimeInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export const CustomerWorkspaceView: React.FC<CustomerWorkspaceViewProps> = ({
  tenant,
  task,
  setTask,
  settings,
  accounts,
  setAccounts,
  multiJobs,
  selectedModes,
  setSelectedModes,
  onLaunchMultiTask,
  onLaunchBatchUrls,
  onControlMultiJob,
  onChangeTenantPassword,
  onUpdateTenantConfig,
  logs,
  perfBuckets,
  shareAdminAccountPool = false,
  onOpenVipGuide,
  onExitPreview,
}) => {
  const [toast, setToast] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);
  const [showAccountsDrawer, setShowAccountsDrawer] = useState<boolean>(false);
  const [showLogsDrawer, setShowLogsDrawer] = useState<boolean>(false);
  const [quickAccountsText, setQuickAccountsText] = useState<string>('');
  const [batchUrlMode, setBatchUrlMode] = useState<boolean>(false);
  const [urlDraft, setUrlDraft] = useState<string>(task.url);
  const [commentsDraft, setCommentsDraft] = useState<string>(task.comments.join('\n'));
  const [commentAutoSynced, setCommentAutoSynced] = useState<boolean>(false);
  const [activeCommentPack, setActiveCommentPack] = useState<TenantCommentPresetKey>('market_review');
  const [presetOffsetSeed, setPresetOffsetSeed] = useState<number>(0);
  const [healthReport, setHealthReport] = useState<AccountPoolHealthReport | null>(null);
  const [lastRepairSummary, setLastRepairSummary] = useState<AccountRepairSummary | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState<boolean>(false);

  // Self-service password modal state
  const [showPwdModal, setShowPwdModal] = useState<boolean>(false);
  const [oldPwdInput, setOldPwdInput] = useState<string>('');
  const [newPwdInput, setNewPwdInput] = useState<string>('');
  const [confirmPwdInput, setConfirmPwdInput] = useState<string>('');
  const [pwdError, setPwdError] = useState<string>('');

  // Telegram Bot notification modal state
  const [showTgModal, setShowTgModal] = useState<boolean>(false);
  const [tgEnabled, setTgEnabled] = useState<boolean>(Boolean(tenant.telegramEnabled));
  const [tgBotToken, setTgBotToken] = useState<string>(tenant.telegramBotToken || '');
  const [tgChatId, setTgChatId] = useState<string>(tenant.telegramChatId || '');
  const [tgApiBase, setTgApiBase] = useState<string>(
    tenant.telegramApiBase || 'https://api.telegram.org'
  );
  const [tgProxyUrl, setTgProxyUrl] = useState<string>(tenant.telegramProxyUrl || '');
  const [tgTestSentMsg, setTgTestSentMsg] = useState<string>('');

  // Report preview drawer/modal for immediate copy feedback
  const [reportModalText, setReportModalText] = useState<string | null>(null);

  useEffect(() => {
    setTgEnabled(Boolean(tenant.telegramEnabled));
    setTgBotToken(tenant.telegramBotToken || '');
    setTgChatId(tenant.telegramChatId || '');
    setTgApiBase(tenant.telegramApiBase || 'https://api.telegram.org');
    setTgProxyUrl(tenant.telegramProxyUrl || '');
    setTgTestSentMsg('');
  }, [
    tenant.id,
    tenant.telegramEnabled,
    tenant.telegramBotToken,
    tenant.telegramChatId,
    tenant.telegramApiBase,
    tenant.telegramProxyUrl,
  ]);

  useEffect(() => {
    if (!batchUrlMode && task.url !== urlDraft) {
      setUrlDraft(task.url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.url]);

  useEffect(() => {
    const joined = task.comments.join('\n');
    const draftNormalized = parseCommentLines(commentsDraft).join('\n');
    if (joined !== draftNormalized) {
      setCommentsDraft(joined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.comments]);

  const pushToast = (text: string, type: 'ok' | 'warn' = 'ok') => {
    setToast({ type, text });
    setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 3200);
  };

  const copyTextSafe = (text: string, okMsg: string) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => pushToast(okMsg))
        .catch(() => {
          setReportModalText(text);
          pushToast('已生成战报文本，可直接全选复制');
        });
    } else {
      setReportModalText(text);
      pushToast(okMsg);
    }
  };

  const recognizedUrls = useMemo(() => extractAllCleanArticleUrls(urlDraft), [urlDraft]);
  const importPreview = useMemo(
    () => (quickAccountsText.trim() ? parseUniversalAccountImport(quickAccountsText, accounts) : null),
    [quickAccountsText, accounts]
  );

  const tenantStatus = getTenantEffectiveStatus(tenant);
  const poolCap = getAccountPoolCapacity(accounts, settings.daily_comment_limit);
  const runningCount = multiJobs.filter((j) => j.status === 'running').length;
  const queuedCount = multiJobs.filter((j) => j.status === 'queued').length;
  const completedCount = multiJobs.filter((j) => j.status === 'completed').length;
  const hasComposerUrl = recognizedUrls.length > 0 || Boolean(extractUrlId(task.url));
  const estimatedConcurrentPosts = Math.max(
    1,
    Math.min(
      tenant.maxActiveTasks,
      runningCount + queuedCount + (hasComposerUrl && queuedCount === 0 ? Math.max(1, recognizedUrls.length) : 0)
    )
  );
  const autoAlloc = computeAutoConcurrencyAllocation({
    proxyApiUrl: settings.proxy_api_url,
    proxyQpsLimit: settings.proxy_qps_limit ?? 6,
    readEngine: settings.read_engine || 'browser',
    activePostCount: estimatedConcurrentPosts,
    tenantMaxConcurrency: tenant.maxConcurrency,
    autoConcurrency: true,
    modes: selectedModes,
    targetClicks: task.target_clicks,
    hostCpuCores: settings.host_cpu_cores ?? 16,
    hostRamGb: settings.host_ram_gb ?? 32,
    hostBandwidthMbps: settings.host_bandwidth_mbps ?? 100,
  });

  const isVipTenant = isEnterpriseVipTenant(tenant);
  const vipDisplayTitle = (tenant.vipBrandTitle || '').trim() || tenant.displayName;
  const vipBadgeText = (tenant.vipBadgeLabel || '').trim() || tenant.planName;
  const hideExpiryBannerMeta = Boolean(tenant.hideExpiryCountdown && tenantStatus.code === 'active');
  const tgConfigured = Boolean(tenant.telegramEnabled && (tenant.telegramChatId || '').trim());

  const pacingMode = task.pacing_mode || 'fast';
  const pacingDuration = Math.max(5, Number(task.pacing_duration_minutes) || 60);
  const pacingPlan = computeNaturalPacingPlan(
    task.target_clicks,
    pacingDuration,
    autoAlloc.perPostConcurrency,
    pacingMode
  );
  const effectiveDisplayConcurrency =
    pacingMode === 'smooth' ? pacingPlan.recommendedConcurrency : autoAlloc.perPostConcurrency;
  const hasScheduleInput = Boolean((task.scheduled_start_at || '').trim() || (task.scheduled_start_ts && task.scheduled_start_ts > 0));
  const hasFutureSchedule = Boolean(
    hasScheduleInput && !isScheduledJobDue(task.scheduled_start_at, Date.now(), task.scheduled_start_ts)
  );
  const hasExpiredSchedule = Boolean(hasScheduleInput && !hasFutureSchedule);
  const scheduledStartPreview = hasFutureSchedule
    ? formatScheduledStartLabel(task.scheduled_start_at, Date.now(), task.scheduled_start_ts)
    : '';

  const prediction = predictTenantJobOutcome({
    url: urlDraft || task.url,
    batchUrlCount: recognizedUrls.length,
    modes: selectedModes,
    targetClicks: task.target_clicks,
    targetLikes: task.target_likes,
    targetComments: task.target_comments,
    concurrency: effectiveDisplayConcurrency,
    hasProxyApi: true,
    platformManagedProxy: true,
    readyAccountsCount: poolCap.availableAccounts,
    availableLikeH: poolCap.availableLikeH,
    dailyCommentLimit: settings.daily_comment_limit,
    tenant,
    runningJobsCount: runningCount,
    autoConcurrency: true,
    proxyQpsLimit: autoAlloc.proxyQpsLimit,
    activePostCount: autoAlloc.activePostCount,
    globalThrottled: autoAlloc.globalThrottled,
  });

  const currentPresetKey: ModePresetKey =
    selectedModes.length === 1 && selectedModes[0] === 'click'
      ? 'click_only'
      : selectedModes.length === 1 && selectedModes[0] === 'comment'
      ? 'comment_only'
      : selectedModes.includes('click') &&
        selectedModes.includes('like') &&
        selectedModes.includes('comment')
      ? 'all_three'
      : 'click_like';

  const applyPreset = (key: ModePresetKey) => {
    const nextModes: SoloTaskMode[] =
      key === 'click_only'
        ? ['click']
        : key === 'click_like'
        ? ['click', 'like']
        : key === 'comment_only'
        ? ['comment']
        : ['click', 'like', 'comment'];
    setSelectedModes(normalizeTaskModes(nextModes));
  };

  const handleUrlInput = (rawVal: string) => {
    const extracted = extractAllCleanArticleUrls(rawVal);
    if (extracted.length > 1) {
      setBatchUrlMode(true);
      setUrlDraft(rawVal);
      const firstId = extractUrlId(extracted[0]);
      setTask((prev) => ({
        ...prev,
        url: extracted[0],
        resolved_url_id: firstId || prev.resolved_url_id,
        resolved_postid: firstId ? '' : prev.resolved_postid,
      }));
      return;
    }

    if (batchUrlMode) {
      setUrlDraft(rawVal);
      const firstUrl = extracted[0] || extractCleanArticleUrl(rawVal);
      const id = extractUrlId(firstUrl);
      setTask((prev) => ({
        ...prev,
        url: firstUrl,
        resolved_url_id: id || '',
        resolved_postid: '',
      }));
      return;
    }

    const cleaned = extractCleanArticleUrl(rawVal);
    setUrlDraft(cleaned);
    const id = extractUrlId(cleaned);
    setTask((prev) => ({
      ...prev,
      url: cleaned,
      resolved_url_id: id || prev.resolved_url_id,
      resolved_postid: id ? '' : prev.resolved_postid,
    }));
  };

  const handleCommentsChange = (rawVal: string, fromPaste = false) => {
    setCommentsDraft(rawVal);
    const lines = parseCommentLines(rawVal);
    setTask((prev) => ({
      ...prev,
      comments: lines,
      target_comments: lines.length > 0 ? lines.length : prev.target_comments,
    }));
    if (lines.length > 0) {
      setCommentAutoSynced(true);
      if (fromPaste) {
        pushToast(`已识别 ${lines.length} 条评论，自动设为目标 ${lines.length} 条`);
      }
    } else {
      setCommentAutoSynced(false);
    }
  };

  const handleFillPresetComments = (packKey: TenantCommentPresetKey, rotateNext = false) => {
    const nextSeed = rotateNext ? presetOffsetSeed + 3 : 0;
    setActiveCommentPack(packKey);
    setPresetOffsetSeed(nextSeed);
    const desiredCount = Math.max(5, Math.min(8, task.target_comments || 6));
    const lines = pickTenantPresetComments(packKey, desiredCount, nextSeed);
    const joined = lines.join('\n');
    setCommentsDraft(joined);
    setCommentAutoSynced(true);
    setTask((prev) => ({
      ...prev,
      comments: lines,
      target_comments: lines.length,
    }));
    const packObj = TENANT_COMMENT_PRESETS.find((p) => p.key === packKey);
    pushToast(
      `已填入「${packObj?.label || '精选语录'}」${lines.length} 条自然股评${
        rotateNext ? '（已随机换一批）' : ''
      }`
    );
  };

  const handleQueuePost = () => {
    if (!prediction.canQueue) {
      pushToast(prediction.headline, 'warn');
      return;
    }
    const urlsToSubmit =
      recognizedUrls.length > 0
        ? recognizedUrls
        : extractCleanArticleUrl(task.url)
        ? [extractCleanArticleUrl(task.url)]
        : [];
    if (urlsToSubmit.length === 0) {
      pushToast('请先粘贴包含 /news/数字 的财富号文章链接', 'warn');
      return;
    }
    if (onLaunchBatchUrls) {
      onLaunchBatchUrls(urlsToSubmit, selectedModes, false);
    } else {
      onLaunchMultiTask(selectedModes, false);
    }
    setUrlDraft('');
    setTask((prev) => ({ ...prev, url: '', resolved_url_id: '', resolved_postid: '' }));
    pushToast(
      urlsToSubmit.length > 1
        ? `已批量加入 ${urlsToSubmit.length} 篇文章至待跑队列`
        : `已加入待跑列表（…${(extractUrlId(urlsToSubmit[0]) || '').slice(-6)}），可继续粘贴下一篇`
    );
  };

  const handleRunNow = () => {
    if (hasExpiredSchedule) {
      pushToast('⚠️ 预约时间早于或过于接近当前时间，请重选未来时间或点「立即」后再开跑', 'warn');
      return;
    }
    const canSubmitScheduled = hasFutureSchedule && prediction.canQueue;
    if (!canSubmitScheduled && !prediction.canStartNow && !(runningCount >= tenant.maxActiveTasks && prediction.canQueue)) {
      pushToast(prediction.headline, 'warn');
      return;
    }
    const urlsToSubmit =
      recognizedUrls.length > 0
        ? recognizedUrls
        : extractCleanArticleUrl(task.url)
        ? [extractCleanArticleUrl(task.url)]
        : [];
    if (urlsToSubmit.length === 0) {
      pushToast('请先粘贴包含 /news/数字 的财富号文章链接', 'warn');
      return;
    }
    if (onLaunchBatchUrls) {
      const res = onLaunchBatchUrls(urlsToSubmit, selectedModes, true);
      if (res.blockedReason) {
        pushToast(res.blockedReason, 'warn');
        return;
      }
      setUrlDraft('');
      setTask((prev) => ({ ...prev, url: '', resolved_url_id: '', resolved_postid: '' }));
      if (hasFutureSchedule) {
        pushToast(
          `⏰ 已预约 ${urlsToSubmit.length} 篇文章：${scheduledStartPreview}${
            pacingMode === 'smooth' ? ` · 匀速 ${pacingDuration} 分钟` : ''
          }`
        );
      } else if (urlsToSubmit.length > 1) {
        pushToast(
          res.queued > 0
            ? `已批量提交 ${urlsToSubmit.length} 篇：立即开跑 ${res.started} 篇，${res.queued} 篇满槽自动排队接力`
            : `已批量启动全部 ${res.started} 篇文章并发执行`
        );
      } else if (res.started === 0 && res.queued > 0) {
        pushToast('当前运行槽位已满，已自动排入接力队列，空出槽位后自动开跑');
      } else {
        pushToast(
          pacingMode === 'smooth'
            ? `🌊 匀速投放任务已启动（${pacingDuration} 分钟自然曲线），完结后自动推送战报`
            : '任务已启动，可在下方实时查看进度与复制结单战报'
        );
      }
      return;
    }
    onLaunchMultiTask(selectedModes, true);
    pushToast('任务已启动，可在下方实时查看进度');
  };

  const handleSaveTelegramConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBase = (tgApiBase || 'https://api.telegram.org').trim().replace(/\/+$/, '');
    const cleanChat = tgChatId.trim();
    const cleanToken = tgBotToken.trim();
    if (tgEnabled && !cleanChat) {
      pushToast('启用 Telegram 推送前请先填写您的 Chat ID', 'warn');
      return;
    }
    onUpdateTenantConfig?.(tenant.id, {
      telegramEnabled: tgEnabled,
      telegramBotToken: cleanToken,
      telegramChatId: cleanChat,
      telegramApiBase: cleanBase || 'https://api.telegram.org',
      telegramProxyUrl: tgProxyUrl.trim(),
    });
    setShowTgModal(false);
    pushToast(
      tgEnabled
        ? `✅ Telegram 战报自动推送已启用（Chat ID: ${cleanChat}）`
        : '已保存 Telegram 推送配置（当前暂停推送）'
    );
  };

  const handleSimulateTelegramTest = () => {
    const cleanChat = tgChatId.trim();
    const cleanBase = (tgApiBase || 'https://api.telegram.org').trim().replace(/\/+$/, '');
    if (!cleanChat) {
      pushToast('请先填写 Telegram Chat ID 再测试推送', 'warn');
      return;
    }
    onUpdateTenantConfig?.(tenant.id, {
      telegramEnabled: true,
      telegramBotToken: tgBotToken.trim(),
      telegramChatId: cleanChat,
      telegramApiBase: cleanBase || 'https://api.telegram.org',
      telegramProxyUrl: tgProxyUrl.trim(),
    });
    setTgEnabled(true);
    setTgTestSentMsg(
      `已按 ${cleanBase}/bot***/sendMessage 格式生成测试战报（目标 Chat: ${cleanChat}）；部署到阿里云 ECS 后将真实直推至您的 Telegram。`
    );
    pushToast(`✈️ 已发送 Telegram 测试战报预览（Chat ID: ${cleanChat}）`);
  };

  const applyScheduleQuickPreset = (preset: 'now' | 'plus30' | 'plus60' | 'tomorrow0915') => {
    if (preset === 'now') {
      setTask((prev) => ({ ...prev, scheduled_start_at: '', scheduled_start_ts: undefined }));
      return;
    }
    const d = new Date();
    if (preset === 'plus30') {
      d.setMinutes(d.getMinutes() + 30);
    } else if (preset === 'plus60') {
      d.setMinutes(d.getMinutes() + 60);
    } else {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 15, 0, 0);
    }
    setTask((prev) => ({
      ...prev,
      scheduled_start_at: toLocalDatetimeInputValue(d),
      scheduled_start_ts: Math.round(d.getTime() / 1000),
    }));
  };

  const handleCloneJobToComposer = (job: MultiTaskJob) => {
    setSelectedModes(normalizeTaskModes(job.modes));
    const joinedComments = (job.comments || []).join('\n');
    setCommentsDraft(joinedComments);
    setTask((prev) => ({
      ...prev,
      target_clicks: job.target_clicks,
      target_likes: job.target_likes,
      target_comments: job.target_comments,
      like_interval_max: job.like_interval_max ?? 0,
      like_interval_unit: job.like_interval_unit || 'seconds',
      comment_interval_max: job.comment_interval_max,
      comment_interval_unit: job.comment_interval_unit,
      comments: [...job.comments],
      enable_spintax_dedup: job.enable_spintax_dedup,
      pacing_mode: job.pacing_mode || 'fast',
      pacing_duration_minutes: job.pacing_duration_minutes || 60,
    }));
    const inp = document.getElementById('cust-url-input') as HTMLInputElement | HTMLTextAreaElement | null;
    if (inp) {
      inp.focus();
    }
    pushToast(`已复用「${job.title}」的套餐、投放节奏、点赞间隔与评论参数，粘贴新链接即可一键开跑`);
  };

  const handleStartAll = () => {
    if (queuedCount === 0) return;
    const nowMs = Date.now();
    const dueQueuedCount = multiJobs.filter(
      (j) => j.status === 'queued' && isScheduledJobDue(j.scheduled_start_at, nowMs, j.scheduled_start_ts)
    ).length;
    const futureSchedCount = queuedCount - dueQueuedCount;
    if (dueQueuedCount === 0 && futureSchedCount > 0) {
      pushToast(
        `⏰ 当前 ${futureSchedCount} 篇待跑任务均为未到点的定时预约任务，已保护跳过（如需提前启动请点单篇右侧「开始」）`,
        'warn'
      );
      return;
    }
    const freeSlots = Math.max(0, tenant.maxActiveTasks - runningCount);
    if (freeSlots <= 0) {
      pushToast(`当前 ${runningCount}/${tenant.maxActiveTasks} 槽位满载运行中，待跑文章将在前序完结后自动接力`, 'warn');
      return;
    }
    onControlMultiJob('', 'start_all_pending');
    const startedNow = Math.min(dueQueuedCount, freeSlots);
    const leftInRelay = Math.max(0, dueQueuedCount - startedNow);
    const schedNote = futureSchedCount > 0 ? `（保留 ${futureSchedCount} 篇未到点定时任务）` : '';
    pushToast(
      leftInRelay > 0
        ? `已启动 ${startedNow} 篇，剩余 ${leftInRelay} 篇将在空出槽位后自动接力${schedNote}`
        : `已启动 ${startedNow} 篇待跑文章${schedNote}`
    );
  };

  const handleImportQuickAccounts = () => {
    if (!quickAccountsText.trim()) {
      pushToast('请先粘贴账号（支持 账号----密码 / 冒号 / Tab / 带 Cookie 直通）', 'warn');
      return;
    }
    const parsed = parseUniversalAccountImport(quickAccountsText, accounts);
    if (parsed.accountsToAdd.length === 0 && parsed.updates.length === 0) {
      pushToast(
        parsed.summary.duplicateSkipped > 0
          ? `未发现新账号（已自动跳过 ${parsed.summary.duplicateSkipped} 个重复账号）`
          : '格式未识别，请按「手机号----密码」或带 Cookie 格式每行一条粘贴',
        'warn'
      );
      return;
    }
    const updateMap = new Map(parsed.updates.map((u) => [u.username, u]));
    setAccounts((prev) => {
      const updatedExisting = prev.map((acc) => {
        const patch = updateMap.get(acc.username);
        return patch ? { ...acc, ...patch } : acc;
      });
      return [...parsed.accountsToAdd, ...updatedExisting];
    });
    setQuickAccountsText('');
    const parts: string[] = [];
    if (parsed.summary.newCount > 0) parts.push(`新增 ${parsed.summary.newCount} 个`);
    if (parsed.summary.updateCount > 0) parts.push(`更新 ${parsed.summary.updateCount} 个`);
    if (parsed.summary.cookieDirectCount > 0) {
      parts.push(`其中 ${parsed.summary.cookieDirectCount} 个带 Cookie 免抓包直通就绪`);
    }
    pushToast(`导入成功：${parts.join('，')}（已自动生成独立防关联设备指纹）`);
  };

  const handleSubmitPasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    if (!oldPwdInput || !newPwdInput) {
      setPwdError('请填写当前密码与新密码');
      return;
    }
    if (newPwdInput.trim().length < 4) {
      setPwdError('新密码长度至少 4 位');
      return;
    }
    if (newPwdInput.trim() !== confirmPwdInput.trim()) {
      setPwdError('两次输入的新密码不一致');
      return;
    }
    if (!onChangeTenantPassword) {
      setShowPwdModal(false);
      pushToast('密码修改已保存');
      return;
    }
    const res = onChangeTenantPassword(tenant.id, oldPwdInput, newPwdInput.trim());
    if (!res.ok) {
      setPwdError(res.message);
      return;
    }
    setOldPwdInput('');
    setNewPwdInput('');
    setConfirmPwdInput('');
    setShowPwdModal(false);
    pushToast('✅ 登录密码修改成功，下次登录请使用新密码');
  };

  const handleRunHealthCheck = () => {
    setIsCheckingHealth(true);
    window.setTimeout(() => {
      const report = runAccountPoolHealthReport(accounts, settings.daily_comment_limit);
      setHealthReport(report);
      setIsCheckingHealth(false);
      pushToast(
        `体检完成：健康 ${report.healthyCount} · 警告 ${report.warningCount} · 过期/缺凭证 ${
          report.expiredCount + report.missingCount
        }`,
        report.expiredCount + report.missingCount > 0 ? 'warn' : 'ok'
      );
    }, 100);
  };

  const handleDisableExpired = () => {
    if (!healthReport) return;
    const { updatedAccounts, disabledCount } = disableUnhealthyAccounts(accounts, healthReport);
    setAccounts(updatedAccounts);
    setHealthReport(runAccountPoolHealthReport(updatedAccounts, settings.daily_comment_limit));
    pushToast(
      disabledCount > 0 ? `已一键停用 ${disabledCount} 个失效账号` : '没有需要停用的失效账号'
    );
  };

  const handleOneClickRepair = () => {
    const result = repairProblemAccounts(accounts, healthReport || undefined, settings.daily_comment_limit);
    setAccounts(result.updatedAccounts);
    setHealthReport(result.afterReport);
    setLastRepairSummary(result.summary);
    const s = result.summary;
    pushToast(
      `一键修复完成：健康度 ${s.scoreBefore} → ${s.scoreAfter} 分（清冗余 ${s.cleanedCookieAccounts} · 补指纹 ${s.filledDeviceIdCount + s.filledLikeDeviceIdCount} · 去重h ${s.clearedDuplicateHCount}）`
    );
  };

  const needClick = selectedModes.includes('click');
  const needLike = selectedModes.includes('like');
  const needComment = selectedModes.includes('comment');
  const recognizedUrlId = recognizedUrls[0] ? extractUrlId(recognizedUrls[0]) : extractUrlId(task.url);

  return (
    <div className="max-w-[1040px] mx-auto space-y-5 pb-8">
      {/* Floating Action Feedback Toast */}
      {toast && (
        <div
          id="cust-toast"
          role="status"
          className={`fixed top-16 right-6 z-50 px-4 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md text-xs font-medium flex items-center gap-2 transition-all duration-150 ${
            toast.type === 'ok'
              ? 'bg-[#0B1E17]/95 border-emerald-500/35 text-emerald-200'
              : 'bg-[#21170A]/95 border-amber-500/35 text-amber-200'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Self-Service Password Change Modal */}
      {showPwdModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cust-pwd-modal-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSubmitPasswordChange}
            className="w-full max-w-md bg-[#120D0F] border border-orange-500/25 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#FF6A1A]" />
                <h2 id="cust-pwd-modal-title" className="text-sm font-bold text-white">
                  修改工作台登录密码
                </h2>
              </div>
              <button
                type="button"
                aria-label="关闭修改密码弹窗"
                onClick={() => {
                  setShowPwdModal(false);
                  setPwdError('');
                }}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400">
              当前登录账号：<span className="font-mono text-orange-200">{tenant.username}</span>。修改后立即写入加密租户库，保护您的专属配额与账号池。
            </p>
            {pwdError && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">
                {pwdError}
              </div>
            )}
            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="cust-old-pwd" className="block text-zinc-300 mb-1">
                  当前密码
                </label>
                <input
                  id="cust-old-pwd"
                  type="password"
                  value={oldPwdInput}
                  onChange={(e) => setOldPwdInput(e.target.value)}
                  placeholder="输入原登录密码"
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="cust-new-pwd" className="block text-zinc-300 mb-1">
                  设置新密码（至少 4 位）
                </label>
                <input
                  id="cust-new-pwd"
                  type="password"
                  value={newPwdInput}
                  onChange={(e) => setNewPwdInput(e.target.value)}
                  placeholder="输入新密码"
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="cust-confirm-pwd" className="block text-zinc-300 mb-1">
                  确认新密码
                </label>
                <input
                  id="cust-confirm-pwd"
                  type="password"
                  value={confirmPwdInput}
                  onChange={(e) => setConfirmPwdInput(e.target.value)}
                  placeholder="再次输入新密码"
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowPwdModal(false);
                  setPwdError('');
                }}
                className="px-3.5 py-2 rounded-xl text-xs text-zinc-400 hover:text-white bg-[#1A1113] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] cursor-pointer"
              >
                确认修改密码
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Text Fallback Modal */}
      {reportModalText && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="任务战报预览"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-[#120D0F] border border-orange-500/25 rounded-2xl p-5 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">结单战报（可直接复制发给客户或留档）</h3>
              <button
                type="button"
                aria-label="关闭战报弹窗"
                onClick={() => setReportModalText(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              readOnly
              rows={8}
              value={reportModalText}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full p-3 bg-[#0A0708] border border-orange-500/15 rounded-xl text-xs text-zinc-100 font-mono leading-relaxed"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setReportModalText(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] cursor-pointer"
              >
                完成
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Telegram Auto-Report Settings Modal */}
      {showTgModal && (
        <div
          id="cust-tg-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cust-tg-modal-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveTelegramConfig}
            className="w-full max-w-lg bg-[#120D0F] border border-[#F5C77E]/30 rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Send className="w-4 h-4 text-[#F5C77E]" />
                <h2 id="cust-tg-modal-title" className="text-sm font-bold text-white">
                  Telegram 战报自动推送
                </h2>
              </div>
              <button
                type="button"
                aria-label="关闭 Telegram 配置弹窗"
                onClick={() => setShowTgModal(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              每篇文章达标完结后，云端自动向您的 Telegram 机器人私聊或群组推送结单战报（含公开阅读净增量，零账号隐私泄露）。
            </p>
            <label className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0A0708] border border-orange-500/15 text-xs cursor-pointer">
              <span className="text-zinc-200 font-medium">任务完结自动推送至 Telegram</span>
              <input
                id="cust-tg-enabled-chk"
                type="checkbox"
                checked={tgEnabled}
                onChange={(e) => setTgEnabled(e.target.checked)}
                className="accent-[#FF6A1A] w-4 h-4"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="cust-tg-token" className="block text-zinc-300 mb-1">
                  Bot Token（@BotFather 获取）
                </label>
                <input
                  id="cust-tg-token"
                  type="password"
                  value={tgBotToken}
                  onChange={(e) => setTgBotToken(e.target.value)}
                  placeholder="123456789:AAH..."
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#F5C77E] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="cust-tg-chatid" className="block text-zinc-300 mb-1">
                  Chat ID（个人或群组 ID）
                </label>
                <input
                  id="cust-tg-chatid"
                  type="text"
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="如 618888888 或 -100..."
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#F5C77E] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="cust-tg-apibase" className="block text-zinc-300 mb-1">
                  API 地址（国内 ECS 可填反代域名）
                </label>
                <input
                  id="cust-tg-apibase"
                  type="text"
                  value={tgApiBase}
                  onChange={(e) => setTgApiBase(e.target.value)}
                  placeholder="https://api.telegram.org"
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#F5C77E] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
              <div>
                <label htmlFor="cust-tg-proxy" className="block text-zinc-300 mb-1">
                  HTTP 代理（选填，国内直连不通时用）
                </label>
                <input
                  id="cust-tg-proxy"
                  type="text"
                  value={tgProxyUrl}
                  onChange={(e) => setTgProxyUrl(e.target.value)}
                  placeholder="http://127.0.0.1:7890"
                  className="w-full px-3 py-2 bg-[#0A0708] border border-orange-500/15 focus:border-[#F5C77E] focus:outline-none rounded-xl text-white font-mono"
                />
              </div>
            </div>
            <div className="rounded-xl bg-[#0A0708] border border-[#F5C77E]/15 p-3 space-y-1.5">
              <div className="text-[11px] font-medium text-[#F5C77E]">战报推送样式预览</div>
              <pre className="text-[11px] text-zinc-300 font-mono whitespace-pre-wrap leading-relaxed">
                {buildTelegramJobReportHtml(
                  {
                    id: 'preview',
                    title: '核心主线算力板块复盘与资金承接观察',
                    url: 'https://caifuhao.eastmoney.com/news/20261113152222640331720',
                    resolved_url_id: '20261113152222640331720',
                    modes: selectedModes,
                    status: 'completed',
                    target_clicks: task.target_clicks,
                    completed_clicks: task.target_clicks,
                    target_likes: task.target_likes,
                    completed_likes: task.target_likes,
                    target_comments: task.target_comments,
                    completed_comments: task.target_comments,
                    observed_read_start: 1280,
                    observed_read_current: 1280 + task.target_clicks,
                    pacing_mode: pacingMode,
                    pacing_duration_minutes: pacingDuration,
                  },
                  vipDisplayTitle
                ).replace(/<\/?b>/g, '')}
              </pre>
            </div>
            {tgTestSentMsg && (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200 leading-relaxed">
                {tgTestSentMsg}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                id="cust-tg-test-btn"
                onClick={handleSimulateTelegramTest}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#1C1612] hover:bg-[#271F18] text-[#F5C77E] border border-[#F5C77E]/35 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                发送测试战报
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowTgModal(false)}
                  className="px-3.5 py-2 rounded-xl text-xs text-zinc-400 hover:text-white bg-[#1A1113] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  id="cust-tg-save-btn"
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] cursor-pointer"
                >
                  保存推送设置
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Clean Brand Header — Quiet-Luxury Black-Gold Obsidian for Enterprise VIP */}
      <header
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1 pb-3.5 border-b ${
          isVipTenant ? 'border-[#F5C77E]/25' : 'border-orange-500/15'
        }`}
      >
        <div className="flex items-center gap-3.5">
          <EastMoneyLogo size={48} className="shrink-0" />
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1
                id="cust-header-brand-title"
                className="text-2xl font-bold tracking-tight text-white font-display"
              >
                {vipDisplayTitle}
              </h1>
              {isVipTenant ? (
                <span
                  id="cust-vip-badge"
                  className="px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-wide border border-[#F5C77E]/35 bg-[#F5C77E]/10 text-[#F5C77E] inline-flex items-center gap-1"
                >
                  <Crown className="w-3 h-3 text-[#F5C77E]" />
                  {vipBadgeText}
                </span>
              ) : (
                <span className="text-[11px] font-mono font-semibold tracking-[0.16em] text-[#FF6A1A]">
                  东财天枢 · PIVOT
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400 tabular-nums">
              {hideExpiryBannerMeta ? (
                <>
                  <span className="text-[#F5C77E]/90 font-medium">专线保障中</span>
                  <span aria-hidden="true" className="text-zinc-700">·</span>
                  <span>
                    独享算力 {tenant.maxConcurrency} 线程 × {tenant.maxActiveTasks} 篇动态调度
                  </span>
                </>
              ) : (
                <>
                  <span className="text-orange-100/90 font-medium">{tenant.planName}</span>
                  <span aria-hidden="true" className="text-zinc-700">·</span>
                  <span
                    className={
                      tenantStatus.code === 'active'
                        ? 'text-emerald-400'
                        : tenantStatus.code === 'expiring_soon'
                        ? 'text-amber-300 font-medium'
                        : 'text-rose-400 font-medium'
                    }
                  >
                    {tenantStatus.label}（至 {tenant.expiresAt}）
                  </span>
                  <span aria-hidden="true" className="text-zinc-700">·</span>
                  <span>
                    配额 {tenant.maxConcurrency} 线程 × {tenant.maxActiveTasks} 篇并发
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-zinc-700">·</span>
              <span>
                在跑 <strong className="text-white font-mono">{runningCount}/{tenant.maxActiveTasks}</strong>
              </span>
              <span aria-hidden="true" className="text-zinc-700">·</span>
              <span>
                可用号 <strong className="text-white font-mono">{poolCap.availableAccounts}</strong>
                {shareAdminAccountPool && (
                  <span className="ml-1 text-emerald-400">(含平台共享)</span>
                )}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            id="cust-toggle-setup"
            onClick={() => setShowAccountsDrawer((v) => !v)}
            className="px-3.5 py-2 rounded-xl text-xs font-medium bg-[#181012] hover:bg-[#221518] text-orange-100/90 border border-orange-500/20 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3.5 h-3.5 text-[#FF6A1A]" />
            我的账号池
            {showAccountsDrawer ? (
              <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
            )}
          </button>
          <button
            type="button"
            id="cust-tg-btn"
            onClick={() => {
              setTgTestSentMsg('');
              setShowTgModal(true);
            }}
            className={`px-3 py-2 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              tgConfigured
                ? 'bg-[#1A1510] hover:bg-[#251E15] text-[#F5C77E] border-[#F5C77E]/35'
                : 'bg-[#181012] hover:bg-[#221518] text-zinc-300 hover:text-orange-100 border-orange-500/15'
            }`}
          >
            <Send className={`w-3.5 h-3.5 ${tgConfigured ? 'text-[#F5C77E]' : 'text-orange-400/80'}`} />
            Telegram 战报
            {tgConfigured && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-label="已启用推送" />
            )}
          </button>
          {onOpenVipGuide && (
            <button
              type="button"
              id="cust-guide-btn"
              onClick={onOpenVipGuide}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-[#1A1510] hover:bg-[#251E15] text-[#F5C77E] border border-[#F5C77E]/30 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#F5C77E]" />
              使用手册
            </button>
          )}
          <button
            type="button"
            id="cust-change-pwd-btn"
            onClick={() => {
              setPwdError('');
              setShowPwdModal(true);
            }}
            className="px-3 py-2 rounded-xl text-xs font-medium bg-[#181012] hover:bg-[#221518] text-zinc-300 hover:text-orange-100 border border-orange-500/15 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 text-orange-400/80" />
            修改密码
          </button>
          <button
            type="button"
            onClick={onExitPreview}
            className="px-3 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-orange-100 border border-transparent hover:border-orange-500/20 transition-colors whitespace-nowrap cursor-pointer"
          >
            返回管理员
          </button>
        </div>
      </header>

      {/* Gentle Expiry / Renewal Notice Strip (only when expiring within 3 days or expired/disabled) */}
      {(tenantStatus.code === 'expiring_soon' || !tenantStatus.canLogin) && (
        <div
          id="cust-expiry-banner"
          className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
            !tenantStatus.canLogin
              ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
              : 'bg-amber-950/30 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              {!tenantStatus.canLogin
                ? `当前套餐（${tenant.planName}）${tenantStatus.label}，新任务提交已暂停；联系管理员续期后，原有独立号池与历史配置将完整保留并立即恢复。`
                : `温馨提示：您的「${tenant.planName}」将于 ${tenant.expiresAt} 到期（${tenantStatus.label}），如需不间断托管排单可提前联系管理员续期。`}
            </span>
          </div>
          <span className="font-mono text-[11px] opacity-80">账号：{tenant.username}</span>
        </div>
      )}

      {/* Collapsible Accounts-Only Drawer (Universal Multi-Format + Anti-Correlation DeviceID) */}
      {showAccountsDrawer && (
        <section className="bg-[#120D0F] border border-orange-500/[0.15] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">我的东财账号池（物理隔离保存）</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {shareAdminAccountPool
                  ? '管理员已开启账号池共享，点赞与评论可直接调用平台共享号池，也可继续导入自有号（支持带 Cookie 直通免抓包）。'
                  : '仅点赞与评论需要账号；纯阅读模式无需导入，直接提交即可。支持 ---- / 冒号 / Tab / 带 Cookie 直通。'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAccountsDrawer(false)}
              aria-label="收起账号池"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {shareAdminAccountPool && (
            <div
              id="cust-shared-pool-banner"
              className="px-3.5 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2"
            >
              <span>
                已自动接入管理员共享账号池（当前可用 <strong className="font-mono text-white">{poolCap.availableAccounts}</strong> 号 · 独立 h <strong className="font-mono text-white">{poolCap.availableLikeH}</strong> 个）
              </span>
              <span className="text-[11px] font-mono text-emerald-400 shrink-0">免导入直跑</span>
            </div>
          )}
          <textarea
            id="cust-acc-input"
            rows={3}
            value={quickAccountsText}
            onChange={(e) => setQuickAccountsText(e.target.value)}
            placeholder={
              '支持任意常见分隔符或带 Cookie 免抓包直通，例如：\n13800138001----Pass123456\n13800138002----Pass888----ct=xxx; ut=yyy----32位独立h(选填)'
            }
            className="w-full px-3.5 py-2.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A]/80 focus:outline-none rounded-xl text-xs text-zinc-100 placeholder:text-zinc-600 font-mono"
          />
          {importPreview && (
            <div className="px-3 py-2 rounded-xl bg-[#0A0708] border border-orange-500/15 text-[11px] font-mono text-zinc-300 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>识别 {importPreview.summary.totalLines} 行：</span>
              <span className="text-emerald-400">新增 {importPreview.summary.newCount}</span>
              <span className="text-orange-300">更新 {importPreview.summary.updateCount}</span>
              <span className="text-emerald-300">Cookie直通 {importPreview.summary.cookieDirectCount}</span>
              {importPreview.summary.duplicateSkipped > 0 && (
                <span className="text-zinc-400">去重跳过 {importPreview.summary.duplicateSkipped}</span>
              )}
              {importPreview.summary.invalidLines > 0 && (
                <span className="text-amber-300">格式异常 {importPreview.summary.invalidLines}</span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-zinc-400 font-mono tabular-nums">
              当前就绪 {poolCap.availableAccounts} 个账号（共 {accounts.length} 个 · 自动分配独立防关联指纹）
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                id="cust-health-check-btn"
                disabled={isCheckingHealth}
                onClick={handleRunHealthCheck}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" />
                {isCheckingHealth ? '检测中...' : '一键健康体检'}
              </button>
              <button
                type="button"
                onClick={handleImportQuickAccounts}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-white transition-all whitespace-nowrap cursor-pointer"
              >
                导入到我的号池
              </button>
            </div>
          </div>

          {healthReport && (
            <AccountHealthPanel
              report={healthReport}
              isChecking={isCheckingHealth}
              onRecheck={handleRunHealthCheck}
              onDisableExpired={handleDisableExpired}
              onOneClickRepair={handleOneClickRepair}
              lastRepairSummary={lastRepairSummary}
              compact
            />
          )}
        </section>
      )}

      {/* Real-Time 10-Minute Performance Dashboard */}
      <RealtimePerfDashboard
        buckets={perfBuckets}
        isRunning={runningCount > 0}
        variant="tenant"
      />

      {/* Primary Composer — Volcanic Basalt Single Surface */}
      <section className="bg-[#120D0F] border border-orange-500/[0.15] rounded-2xl overflow-hidden shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85)]">
        <div className="divide-y divide-orange-500/[0.09]">
          {/* Step 1: Link Command Bar (Single or Batch Multi-URL) */}
          <div className="p-5 sm:p-6 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <label htmlFor="cust-url-input" className="text-xs font-medium text-orange-100/90">
                  文章链接
                </label>
                <button
                  type="button"
                  id="cust-batch-mode-toggle"
                  onClick={() => setBatchUrlMode((v) => !v)}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    batchUrlMode
                      ? 'bg-[#2B120E] text-[#FF8A3D] border-[#FF6A1A]/50'
                      : 'bg-[#0A0708] text-zinc-400 hover:text-orange-100 border-orange-500/15'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  {batchUrlMode ? '多篇批量模式' : '批量多篇粘贴'}
                </button>
              </div>
              {recognizedUrls.length > 1 ? (
                <span className="text-xs font-mono text-emerald-400 tabular-nums">
                  已识别 {recognizedUrls.length} 篇文章 · 超出并发上限自动排队接力
                </span>
              ) : recognizedUrlId ? (
                <span className="text-xs font-mono text-[#FF7A18] tabular-nums">
                  已识别编号 · {recognizedUrlId.slice(-8)}
                </span>
              ) : (
                <span className="text-xs text-zinc-500">
                  支持直接粘贴微信/App分享文案，也可一次粘贴多篇链接自动排队
                </span>
              )}
            </div>

            {batchUrlMode ? (
              <div className="relative">
                <textarea
                  id="cust-url-input"
                  rows={3}
                  value={urlDraft}
                  onChange={(e) => handleUrlInput(e.target.value)}
                  placeholder={
                    '每行粘贴一篇东方财富财富号文章链接（或整段分享文案），系统自动提取全部文章并按套餐槽位并发+自动接力：\nhttps://caifuhao.eastmoney.com/news/20261113152222640331720\nhttps://caifuhao.eastmoney.com/news/20261110211425301094660'
                  }
                  className="w-full px-3.5 py-2.5 pr-16 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A]/85 focus:ring-2 focus:ring-[#FF5A1A]/20 focus:outline-none rounded-xl text-xs text-white placeholder:text-zinc-600 font-mono leading-relaxed transition-all"
                />
                {urlDraft && (
                  <button
                    type="button"
                    onClick={() => handleUrlInput('')}
                    className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
            ) : (
              <div className="relative flex items-center">
                <Link2 className="w-4 h-4 text-orange-400/60 absolute left-3.5 pointer-events-none" />
                <input
                  id="cust-url-input"
                  type="text"
                  value={urlDraft}
                  onChange={(e) => handleUrlInput(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text') || '';
                    if (extractAllCleanArticleUrls(pasted).length > 1) {
                      e.preventDefault();
                      handleUrlInput(pasted);
                      pushToast(`已自动切换为批量模式：识别到 ${extractAllCleanArticleUrls(pasted).length} 篇文章`);
                    }
                  }}
                  placeholder="粘贴东方财富财富号文章链接（一次粘多条自动开启批量排队）..."
                  className="w-full h-12 pl-10 pr-16 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A]/85 focus:ring-2 focus:ring-[#FF5A1A]/20 focus:outline-none rounded-xl text-sm text-white placeholder:text-zinc-600 font-mono transition-all"
                />
                {urlDraft && (
                  <button
                    type="button"
                    onClick={() => handleUrlInput('')}
                    className="absolute right-2.5 px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    清空
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Step 2: Clean Segmented Mode Selection */}
          <div className="p-5 sm:p-6 space-y-3">
            <div className="text-xs font-medium text-orange-100/90">选择任务类型</div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 bg-[#0A0708] rounded-xl border border-orange-500/[0.12]">
              {[
                { key: 'click_only' as ModePresetKey, title: '只刷阅读', sub: '免耗账号' },
                { key: 'click_like' as ModePresetKey, title: '阅读 + 点赞', sub: '提升热度' },
                { key: 'all_three' as ModePresetKey, title: '全套组合', sub: '阅 + 赞 + 评' },
                { key: 'comment_only' as ModePresetKey, title: '仅发评论', sub: '评论区氛围' },
              ].map((item) => {
                const active = currentPresetKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => applyPreset(item.key)}
                    className={`px-3.5 py-2.5 rounded-lg text-left transition-all duration-150 cursor-pointer ${
                      active
                        ? 'bg-gradient-to-br from-[#2B120E] to-[#1E0C0C] text-white ring-1 ring-[#FF5A1A]/65 shadow-[0_6px_18px_-8px_rgba(255,90,26,0.55)]'
                        : 'text-zinc-400 hover:text-orange-100 hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{item.title}</div>
                    <div className={`text-[11px] mt-0.5 ${active ? 'text-[#FF8A3D]' : 'text-zinc-500'}`}>
                      {item.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 3: Parameters & Built-In Financial Comment Presets */}
          <div className="p-5 sm:p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {needClick && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">目标阅读</span>
                    <input
                      type="number"
                      aria-label="自定义阅读目标"
                      min={1}
                      value={task.target_clicks}
                      onChange={(e) =>
                        setTask((p) => ({
                          ...p,
                          target_clicks: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-20 px-2.5 py-1 text-right bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[100, 500, 1000, 2000].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, target_clicks: v }))}
                        className={`py-2 rounded-lg text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                          task.target_clicks === v
                            ? 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] text-white'
                            : 'bg-[#0A0708] text-zinc-400 hover:text-orange-100 border border-white/[0.07]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {needLike && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">目标点赞</span>
                    <input
                      type="number"
                      aria-label="自定义点赞目标"
                      min={1}
                      value={task.target_likes}
                      onChange={(e) =>
                        setTask((p) => ({
                          ...p,
                          target_likes: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-20 px-2.5 py-1 text-right bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[10, 20, 50, 100].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setTask((p) => ({ ...p, target_likes: v }))}
                        className={`py-2 rounded-lg text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                          task.target_likes === v
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#0A0708] text-zinc-400 hover:text-zinc-100 border border-white/[0.07]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <div
                    id="cust-like-interval-row"
                    className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0A0708] border border-emerald-500/20 text-[11px]"
                  >
                    <span className="text-zinc-400">
                      点赞随机间隔 ≤
                      {(task.like_interval_max ?? 0) === 0 && (
                        <span className="ml-1 text-zinc-500">(0=极速不间隔)</span>
                      )}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="cust-like-interval-input"
                        type="number"
                        aria-label="点赞随机间隔上限"
                        min={0}
                        max={1440}
                        value={task.like_interval_max ?? 0}
                        onChange={(e) =>
                          setTask((p) => ({
                            ...p,
                            like_interval_max: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-14 px-2 py-0.5 text-right bg-[#140E10] border border-emerald-500/25 focus:border-emerald-400 focus:outline-none rounded-md text-white font-mono tabular-nums text-xs"
                      />
                      <div className="inline-flex bg-[#140E10] p-0.5 rounded-md border border-white/[0.08]">
                        <button
                          type="button"
                          id="cust-like-unit-sec"
                          onClick={() => setTask((p) => ({ ...p, like_interval_unit: 'seconds' }))}
                          className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                            (task.like_interval_unit || 'seconds') === 'seconds'
                              ? 'bg-emerald-600 text-white font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          秒
                        </button>
                        <button
                          type="button"
                          id="cust-like-unit-min"
                          onClick={() => setTask((p) => ({ ...p, like_interval_unit: 'minutes' }))}
                          className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                            task.like_interval_unit === 'minutes'
                              ? 'bg-emerald-600 text-white font-semibold'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          分
                        </button>
                      </div>
                      {[
                        { val: 0, unit: 'seconds' as const, label: '无' },
                        { val: 30, unit: 'seconds' as const, label: '30秒' },
                        { val: 2, unit: 'minutes' as const, label: '2分' },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() =>
                            setTask((p) => ({
                              ...p,
                              like_interval_max: opt.val,
                              like_interval_unit: opt.unit,
                            }))
                          }
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer border ${
                            (task.like_interval_max ?? 0) === opt.val &&
                            (opt.val === 0 || (task.like_interval_unit || 'seconds') === opt.unit)
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                              : 'bg-[#140E10] text-zinc-400 hover:text-white border-white/[0.06]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {needComment && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-300 font-medium">
                      目标评论
                      {commentAutoSynced && (
                        <span className="ml-2 text-[11px] text-emerald-400 font-normal">
                          已按语录条数自动同步
                        </span>
                      )}
                    </span>
                    <input
                      id="cust-target-comments-input"
                      type="number"
                      aria-label="自定义评论目标"
                      min={1}
                      value={task.target_comments}
                      onChange={(e) => {
                        setCommentAutoSynced(false);
                        setTask((p) => ({
                          ...p,
                          target_comments: Math.max(1, Number(e.target.value) || 1),
                        }));
                      }}
                      className="w-20 px-2.5 py-1 text-right bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono tabular-nums text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[5, 10, 20, 30].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setCommentAutoSynced(false);
                          setTask((p) => ({ ...p, target_comments: v }));
                        }}
                        className={`py-2 rounded-lg text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                          task.target_comments === v
                            ? 'bg-amber-600 text-white'
                            : 'bg-[#0A0708] text-zinc-400 hover:text-zinc-100 border border-white/[0.07]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Automatic Proxy-Pool + Post-Count Concurrency Allocation */}
              <div id="cust-auto-conc-card" className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-300 font-medium">智能并发与 IP 调度</span>
                  <span
                    id="cust-auto-conc-value"
                    className="font-mono tabular-nums font-semibold text-[#FF7A18]"
                  >
                    已自动分配 {effectiveDisplayConcurrency} 线程/篇
                  </span>
                </div>
                <div className="px-3.5 py-2.5 rounded-lg bg-[#0A0708] border border-orange-500/[0.12] space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-200">
                    <span>
                      {pacingMode === 'smooth'
                        ? `匀速缩容 ${pacingPlan.recommendedConcurrency} 线程/篇 · 约 ${pacingPlan.clicksPerMinute} 次/分`
                        : autoAlloc.formulaLabel}
                    </span>
                    <span className="text-[11px] text-emerald-400 font-sans">动态按需提 IP</span>
                  </div>
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    {pacingMode === 'smooth'
                      ? `${pacingPlan.summaryText}，后台同步下调短效 IP 批量提取量避免闲置过期。`
                      : isVipTenant
                      ? autoAlloc.reasonText.replace('月卡套餐上限', '独享席位配额')
                      : autoAlloc.reasonText}
                  </p>
                </div>
              </div>
            </div>

            {/* Step 3.5: Smooth Natural Pacing & Scheduled Launch */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 pt-2 border-t border-orange-500/[0.08]">
              {/* Smooth Natural Pacing */}
              <div className="rounded-xl bg-[#0A0708] border border-orange-500/[0.12] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-orange-100/90 inline-flex items-center gap-1.5">
                    <Waves className="w-3.5 h-3.5 text-[#F5C77E]" />
                    投放节奏曲线
                  </span>
                  <div className="inline-flex p-0.5 rounded-lg bg-[#140E10] border border-white/[0.07] text-[11px]">
                    <button
                      type="button"
                      id="cust-pacing-fast"
                      onClick={() => setTask((p) => ({ ...p, pacing_mode: 'fast' }))}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                        pacingMode === 'fast'
                          ? 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] text-white'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      极速直达
                    </button>
                    <button
                      type="button"
                      id="cust-pacing-smooth"
                      onClick={() =>
                        setTask((p) => ({
                          ...p,
                          pacing_mode: 'smooth',
                          pacing_duration_minutes: p.pacing_duration_minutes || 60,
                        }))
                      }
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                        pacingMode === 'smooth'
                          ? 'bg-[#2B1F12] text-[#F5C77E] ring-1 ring-[#F5C77E]/45'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      匀速自然投放
                    </button>
                  </div>
                </div>
                {pacingMode === 'smooth' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[
                        { mins: 30, label: '30分钟' },
                        { mins: 60, label: '1小时' },
                        { mins: 120, label: '2小时' },
                        { mins: 240, label: '4小时' },
                      ].map((opt) => (
                        <button
                          key={opt.mins}
                          type="button"
                          onClick={() =>
                            setTask((p) => ({
                              ...p,
                              pacing_mode: 'smooth',
                              pacing_duration_minutes: opt.mins,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono cursor-pointer transition-colors ${
                            pacingDuration === opt.mins
                              ? 'bg-[#2B1F12] text-[#F5C77E] border border-[#F5C77E]/45'
                              : 'bg-[#140E10] text-zinc-400 hover:text-zinc-100 border border-white/[0.06]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <div className="inline-flex items-center gap-1 ml-auto text-[11px] text-zinc-400">
                        <input
                          id="cust-pacing-minutes-input"
                          type="number"
                          aria-label="自定义匀速分钟数"
                          min={5}
                          max={1440}
                          value={pacingDuration}
                          onChange={(e) =>
                            setTask((p) => ({
                              ...p,
                              pacing_mode: 'smooth',
                              pacing_duration_minutes: Math.max(5, Math.min(1440, Number(e.target.value) || 60)),
                            }))
                          }
                          className="w-16 px-2 py-1 text-right bg-[#140E10] border border-orange-500/20 rounded-lg text-white font-mono"
                        />
                        <span>分</span>
                      </div>
                    </div>
                    <div className="text-[11px] text-[#F5C77E]/90 font-mono">
                      {pacingPlan.summaryText}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500 leading-relaxed">
                    当前为极速直达模式，按当前并发槽位满速完成；切换「匀速自然投放」可将阅读平滑分散至 30 分钟 ~ 4 小时自然释放。
                  </p>
                )}
              </div>

              {/* Scheduled Start */}
              <div className="rounded-xl bg-[#0A0708] border border-orange-500/[0.12] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-orange-100/90 inline-flex items-center gap-1.5">
                    <CalendarClock className="w-3.5 h-3.5 text-[#FF8A3D]" />
                    定时预约开跑
                  </span>
                  {hasFutureSchedule ? (
                    <span className="text-[11px] font-mono text-[#F5C77E]">
                      ⏰ {scheduledStartPreview}
                    </span>
                  ) : hasExpiredSchedule ? (
                    <span className="text-[11px] font-mono text-amber-300">
                      ⚠️ 时间早于当前，请重选
                    </span>
                  ) : (
                    <span className="text-[11px] text-zinc-500">默认立即执行</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyScheduleQuickPreset('now')}
                    className={`px-2 py-1 rounded-lg text-[11px] cursor-pointer transition-colors ${
                      !task.scheduled_start_at
                        ? 'bg-[#2B120E] text-orange-200 border border-[#FF6A1A]/45'
                        : 'bg-[#140E10] text-zinc-400 hover:text-white border border-white/[0.06]'
                    }`}
                  >
                    立即
                  </button>
                  <button
                    type="button"
                    id="cust-sched-plus30"
                    onClick={() => applyScheduleQuickPreset('plus30')}
                    className="px-2 py-1 rounded-lg text-[11px] bg-[#140E10] text-zinc-300 hover:text-orange-100 border border-white/[0.06] cursor-pointer"
                  >
                    +30分钟
                  </button>
                  <button
                    type="button"
                    id="cust-sched-plus60"
                    onClick={() => applyScheduleQuickPreset('plus60')}
                    className="px-2 py-1 rounded-lg text-[11px] bg-[#140E10] text-zinc-300 hover:text-orange-100 border border-white/[0.06] cursor-pointer"
                  >
                    +1小时
                  </button>
                  <button
                    type="button"
                    onClick={() => applyScheduleQuickPreset('tomorrow0915')}
                    className="px-2 py-1 rounded-lg text-[11px] bg-[#140E10] text-zinc-300 hover:text-orange-100 border border-white/[0.06] cursor-pointer"
                  >
                    明早 09:15
                  </button>
                  <input
                    id="cust-schedule-input"
                    type="datetime-local"
                    aria-label="预约开跑时间"
                    value={task.scheduled_start_at || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const ms = parseScheduledStartMs(val);
                      setTask((p) => ({
                        ...p,
                        scheduled_start_at: val,
                        scheduled_start_ts: ms !== null ? Math.round(ms / 1000) : undefined,
                      }));
                    }}
                    className="ml-auto px-2 py-1 bg-[#140E10] border border-orange-500/20 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-[11px] text-white font-mono"
                  />
                </div>
              </div>
            </div>

            {needComment && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label htmlFor="cust-comments-input" className="text-zinc-300 font-medium">
                    评论内容
                    <span className="ml-2 text-zinc-500 font-normal">
                      每行一条 · 粘贴或点选下方题材库自动同步数量（当前 {task.comments.length} 条）
                    </span>
                  </label>
                  <div className="flex items-center gap-3">
                    <label
                      htmlFor="cust-spintax-chk"
                      className="inline-flex items-center gap-1.5 text-emerald-300 cursor-pointer select-none"
                      title="开启后系统在发送评论时自动做自然标点/语气词防重微调，降低多篇雷同风控"
                    >
                      <input
                        id="cust-spintax-chk"
                        type="checkbox"
                        checked={Boolean(task.enable_spintax_dedup)}
                        onChange={(e) =>
                          setTask((prev) => ({
                            ...prev,
                            enable_spintax_dedup: e.target.checked,
                          }))
                        }
                        className="accent-[#FF6A1A]"
                      />
                      <span>防重微调</span>
                    </label>
                    {commentsDraft && (
                      <button
                        type="button"
                        onClick={() => handleCommentsChange('', false)}
                        className="text-zinc-500 hover:text-zinc-200 transition-colors cursor-pointer"
                      >
                        清空
                      </button>
                    )}
                  </div>
                </div>

                {/* Built-In Financial Hot Comment Preset Bar */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-zinc-500 inline-flex items-center gap-1 mr-1">
                    <Sparkles className="w-3 h-3 text-[#FF7A18]" />
                    题材速填:
                  </span>
                  {TENANT_COMMENT_PRESETS.map((pack) => {
                    const isPackActive = activeCommentPack === pack.key;
                    return (
                      <button
                        key={pack.key}
                        type="button"
                        onClick={() => handleFillPresetComments(pack.key, false)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                          isPackActive
                            ? 'bg-[#2B120E] text-orange-200 border-[#FF6A1A]/50'
                            : 'bg-[#0A0708] text-zinc-400 hover:text-orange-100 border-orange-500/15'
                        }`}
                      >
                        {pack.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => handleFillPresetComments(activeCommentPack, true)}
                    className="px-2.5 py-1 rounded-lg text-[11px] text-[#FF8A3D] hover:text-orange-200 bg-[#181012] border border-orange-500/20 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    换一批
                  </button>
                </div>

                <textarea
                  id="cust-comments-input"
                  rows={3}
                  value={commentsDraft}
                  onChange={(e) => handleCommentsChange(e.target.value, false)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text');
                    if (pasted !== undefined) {
                      setTimeout(() => {
                        const el = document.getElementById('cust-comments-input') as HTMLTextAreaElement | null;
                        if (el) handleCommentsChange(el.value, true);
                      }, 0);
                    }
                  }}
                  placeholder="粘贴或输入评论内容，也可点击上方「盘面复盘 / 科技赛道 / 价值长线 / 互动暖场」一键填入..."
                  className="w-full px-3.5 py-2.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A]/85 focus:outline-none rounded-xl text-xs text-zinc-100 placeholder:text-zinc-600 leading-relaxed"
                />
              </div>
            )}
          </div>

          {/* Step 4: Calm Action & Pre-Flight Prediction Footer */}
          <div
            id="cust-predict-banner"
            className="px-5 py-4 sm:px-6 bg-[#0E090B] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-0.5 min-w-0">
              <div
                className={`text-xs font-semibold ${
                  prediction.status === 'ready'
                    ? 'text-emerald-400'
                    : prediction.status === 'blocked'
                    ? 'text-rose-400'
                    : 'text-amber-300'
                }`}
              >
                {prediction.headline}
              </div>
              <div className="text-xs text-zinc-400 font-mono tabular-nums truncate">
                {prediction.detail}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                id="cust-queue-btn"
                onClick={handleQueuePost}
                disabled={!prediction.canQueue}
                className="px-4 py-2.5 rounded-xl text-xs font-medium bg-[#1A1113] hover:bg-[#26171A] disabled:opacity-35 disabled:cursor-not-allowed text-orange-100 border border-orange-500/20 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {recognizedUrls.length > 1 ? `全部加入待跑 (${recognizedUrls.length})` : '加入待跑'}
              </button>
              <button
                type="button"
                id="cust-run-now-btn"
                onClick={handleRunNow}
                disabled={
                  hasFutureSchedule || runningCount >= tenant.maxActiveTasks
                    ? !prediction.canQueue
                    : !prediction.canStartNow
                }
                className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] disabled:opacity-35 disabled:cursor-not-allowed text-white inline-flex items-center gap-1.5 transition-all shadow-[0_10px_28px_-8px_rgba(234,56,21,0.85)] whitespace-nowrap cursor-pointer"
              >
                {hasFutureSchedule ? (
                  <CalendarClock className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {hasFutureSchedule
                  ? recognizedUrls.length > 1
                    ? `确认定时预约 (${recognizedUrls.length}篇)`
                    : '确认定时预约'
                  : runningCount >= tenant.maxActiveTasks
                  ? '排队自动接力'
                  : recognizedUrls.length > 1
                  ? `立即开始 (${recognizedUrls.length}篇)`
                  : '立即开始'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Clean Task Queue Surface */}
      <section className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 sm:px-6 border-b border-orange-500/[0.09] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3 flex-wrap">
            <h2 className="text-sm font-semibold text-white">我的任务</h2>
            <span className="text-xs font-mono tabular-nums text-zinc-400">
              待跑 {queuedCount} · 运行中 {runningCount}/{tenant.maxActiveTasks} · 已完结 {completedCount} · 共 {multiJobs.length} 篇
            </span>
            {queuedCount > 0 && runningCount > 0 && (
              <span className="text-[11px] text-emerald-400 font-mono">
                ⚡ 已开启完结自动接力
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {queuedCount > 0 && runningCount < tenant.maxActiveTasks && (
              <button
                type="button"
                id="cust-start-all-btn"
                onClick={handleStartAll}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3 h-3" />
                启动全部待跑 ({queuedCount})
              </button>
            )}
            {multiJobs.length > 0 && (
              <button
                type="button"
                id="cust-copy-batch-report-btn"
                onClick={() => {
                  const targetList =
                    completedCount > 0
                      ? multiJobs.filter((j) => j.status === 'completed')
                      : multiJobs;
                  const reportTxt = buildTenantBatchReportText(targetList);
                  copyTextSafe(
                    reportTxt,
                    `已复制 ${targetList.length} 篇文章的结单汇总战报`
                  );
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1A1113] hover:bg-[#26171A] text-orange-200 border border-orange-500/20 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Copy className="w-3 h-3 text-[#FF7A18]" />
                复制汇总战报
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onControlMultiJob('', 'clear_completed');
                pushToast('已清理已结束的任务');
              }}
              className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
            >
              清理已完成
            </button>
            <button
              type="button"
              onClick={() => {
                onControlMultiJob('', 'stop_all');
                pushToast('已停止所有运行中的任务', 'warn');
              }}
              className="px-3 py-1.5 rounded-lg text-xs text-rose-300/90 hover:text-rose-200 hover:bg-rose-500/10 transition-colors whitespace-nowrap cursor-pointer"
            >
              全部停止
            </button>
          </div>
        </div>

        {multiJobs.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            在上方粘贴财富号文章链接（支持单篇或多篇批量粘贴），即可一键启动并自动排队接力
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {multiJobs.map((job) => {
              const prog = calculateMultiTaskProgress(job);
              const sub = calculateJobSubtaskProgress(job);
              const readDiff = job.observed_read_current - job.observed_read_start;
              const statusMap: Record<MultiTaskJob['status'], { text: string; color: string }> = {
                queued: { text: '待启动', color: 'text-amber-300' },
                running: { text: '运行中', color: 'text-emerald-400' },
                paused: { text: '已暂停', color: 'text-amber-300' },
                completed: { text: '已完成', color: 'text-[#FF8A3D]' },
                stopped: { text: '已停止', color: 'text-zinc-500' },
              };
              const stInfo = statusMap[job.status];
              const cleanArticleHref = job.resolved_url_id
                ? `https://caifuhao.eastmoney.com/news/${job.resolved_url_id}`
                : job.url;

              return (
                <div
                  key={job.id}
                  className="px-5 py-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.015] transition-colors"
                >
                  <div className="space-y-2 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className={`text-xs font-semibold ${stInfo.color}`}>{stInfo.text}</span>
                      <span aria-hidden="true" className="text-zinc-700">·</span>
                      <span className="text-sm font-medium text-white truncate">{job.title}</span>
                      <a
                        href={cleanArticleHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`打开原文 ${job.title}`}
                        className="text-[11px] text-zinc-400 hover:text-orange-200 inline-flex items-center gap-0.5 transition-colors"
                      >
                        <span>原文</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <span className="text-xs font-mono tabular-nums text-zinc-400">
                        总进度 {prog.percent}% · 公开阅读 {job.observed_read_start}→{job.observed_read_current} (+{readDiff})
                      </span>
                      {job.pacing_mode === 'smooth' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-[#F5C77E]/30 bg-[#F5C77E]/10 text-[#F5C77E]">
                          匀速 {job.pacing_duration_minutes || 60}分
                        </span>
                      )}
                      {job.modes.includes('like') && (job.like_interval_max ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                          赞间隔≤{job.like_interval_max}{job.like_interval_unit === 'minutes' ? '分' : '秒'}
                        </span>
                      )}
                      {job.status === 'queued' &&
                        (job.scheduled_start_at || job.scheduled_start_ts) &&
                        !isScheduledJobDue(job.scheduled_start_at, Date.now(), job.scheduled_start_ts) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono border border-orange-400/35 bg-orange-500/15 text-orange-200">
                            ⏰ {formatScheduledStartLabel(job.scheduled_start_at, Date.now(), job.scheduled_start_ts)}
                          </span>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-5 gap-y-1.5">
                      {sub.items.map((it) => (
                        <div key={it.mode} className="flex items-center gap-2.5 text-xs font-mono tabular-nums">
                          <span className="text-zinc-500 w-7 shrink-0">{it.label}</span>
                          <div className="flex-1 h-1.5 bg-white/[0.07] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                it.mode === 'click'
                                  ? 'bg-gradient-to-r from-[#FF6A1A] to-[#EA3815]'
                                  : it.mode === 'like'
                                  ? 'bg-emerald-500'
                                  : 'bg-amber-400'
                              }`}
                              style={{ width: `${it.percent}%` }}
                            />
                          </div>
                          <span className="text-zinc-300 w-16 text-right shrink-0">
                            {it.completed}/{it.target}
                          </span>
                        </div>
                      ))}
                    </div>

                    {job.last_update_note && (
                      <div className="text-[11px] text-zinc-500 font-mono truncate">
                        {job.last_update_note}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {job.status === 'queued' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (runningCount >= tenant.maxActiveTasks) {
                            pushToast(`当前已满 ${tenant.maxActiveTasks} 篇运行上限，前序文章完结后将自动启动本篇`, 'warn');
                            return;
                          }
                          onControlMultiJob(job.id, 'start_pending');
                          pushToast(`已启动 ${job.title}`);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        开始
                      </button>
                    )}
                    {job.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => {
                          onControlMultiJob(job.id, 'pause');
                          pushToast(`已暂停 ${job.title}`);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.06] hover:bg-white/[0.1] text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pause className="w-3 h-3" />
                        暂停
                      </button>
                    )}
                    {job.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          onControlMultiJob(job.id, 'resume');
                          pushToast(`已继续 ${job.title}`);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        继续
                      </button>
                    )}
                    {(job.status === 'running' || job.status === 'paused') && (
                      <button
                        type="button"
                        onClick={() => {
                          onControlMultiJob(job.id, 'stop');
                          pushToast(`已停止 ${job.title}`, 'warn');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/[0.05] hover:bg-rose-500/15 text-rose-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-3 h-3" />
                        停止
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const report = buildTenantJobReportText(job);
                        copyTextSafe(report, `已复制「${job.title}」结单战报`);
                      }}
                      title="复制对外交付战报（不含账号与代理隐私）"
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#1A1113] hover:bg-[#26171A] text-orange-200 border border-orange-500/20 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3 h-3 text-[#FF7A18]" />
                      战报
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCloneJobToComposer(job)}
                      title="复用该任务的阅读/点赞/评论参数再来一单"
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white/[0.04] hover:bg-white/[0.09] text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      再来一单
                    </button>
                    {job.status !== 'running' && (
                      <button
                        type="button"
                        onClick={() => {
                          onControlMultiJob(job.id, 'remove');
                          pushToast('已从列表移除');
                        }}
                        aria-label={`移除任务 ${job.title}`}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quiet Collapsible Activity Feed */}
      <div className="border-t border-white/[0.06] pt-3">
        <button
          type="button"
          onClick={() => setShowLogsDrawer((v) => !v)}
          className="w-full flex items-center justify-between text-xs text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer py-1"
        >
          <span>最近执行记录（{Math.min(10, logs.length)} 条）</span>
          {showLogsDrawer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        {showLogsDrawer && (
          <div className="mt-2.5 max-h-48 overflow-y-auto divide-y divide-orange-500/[0.07] bg-[#120D0F] border border-orange-500/[0.12] rounded-xl font-mono text-[11px]">
            {logs.slice(0, 10).map((lg) => (
              <div key={lg.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                <span className="text-zinc-300 truncate">{lg.detail}</span>
                <span className="text-zinc-500 shrink-0 tabular-nums">{lg.timestamp}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
