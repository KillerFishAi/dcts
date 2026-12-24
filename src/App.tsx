/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Download } from 'lucide-react';
import { EastMoneyLogo } from './components/EastMoneyLogo';
import {
  AccountItem,
  EngineSettings,
  ExecutionLogEntry,
  MultiTaskJob,
  SoloTaskMode,
  TaskConfig,
  applyCommentVariation,
  applyProxyBatchNumToUrl,
  auditAccountCapabilities,
  buildProxyUrl,
  computeAutoConcurrencyAllocation,
  computeAutoProxyNum,
  createMultiTaskJob,
  evaluateSystemLoad,
  extractProxyBatchSize,
  formatDurationChinese,
  generateRandomCommentIntervalSec,
  getAccountPoolCapacity,
  isTunnelProxyAddress,
  normalizeTaskModes,
  parseTunnelProxySummary,
  pickNextPendingModeInJob,
  selectNextAccountForTask,
  stepMultiTaskJob,
} from './engine/eastmoneyEngine';
import {
  INITIAL_ACCOUNTS,
  INITIAL_ENGINE_SETTINGS,
  INITIAL_EXECUTION_LOGS,
  INITIAL_MULTI_TASK_JOBS,
  INITIAL_TASK_CONFIG,
} from './engine/seedData';
import {
  buildUpgradePatchZip,
  buildZipArchive,
  generateRepairedPythonFiles,
} from './engine/pythonExporter';
import {
  DEFAULT_SAAS_SETTINGS,
  SaasServerSettings,
  TenantAccount,
  createInitialTenants,
  enforceTenantLimits,
  formatScheduledStartLabel,
  getTenantEffectiveStatus,
  isScheduledJobDue,
  parseScheduledStartMs,
} from './engine/tenantEngine';
import { TaskConsoleView } from './components/TaskConsoleView';
import { AccountPoolView } from './components/AccountPoolView';
import { CommentRiskView } from './components/CommentRiskView';
import { CodeRepairHubView } from './components/CodeRepairHubView';
import { TenantSaasView } from './components/TenantSaasView';
import { CustomerWorkspaceView } from './components/CustomerWorkspaceView';
import { VipGuideView } from './components/VipGuideView';
import {
  PerformanceBucket,
  createInitialPerformanceBuckets,
  createZeroPerformanceBuckets,
  recordPerformanceEvent,
  rollPerformanceWindow,
} from './engine/telemetryEngine';

type ActiveTab = 'console' | 'tenants' | 'accounts' | 'comments' | 'code' | 'guide';

export type MultiJobControlAction =
  | 'pause'
  | 'resume'
  | 'start_pending'
  | 'start_all_pending'
  | 'stop'
  | 'remove'
  | 'clear_completed'
  | 'stop_all'
  | 'resume_all';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    if (typeof window !== 'undefined') {
      if (window.location.hash === '#guide' || new URLSearchParams(window.location.search).get('guide') === '1') {
        return 'guide';
      }
    }
    return 'console';
  });
  const [accounts, setAccounts] = useState<AccountItem[]>(INITIAL_ACCOUNTS);
  const [task, setTask] = useState<TaskConfig>(INITIAL_TASK_CONFIG);
  const [settings, setSettings] = useState<EngineSettings>(INITIAL_ENGINE_SETTINGS);
  const [logs, setLogs] = useState<ExecutionLogEntry[]>(INITIAL_EXECUTION_LOGS);
  const [multiJobs, setMultiJobs] = useState<MultiTaskJob[]>(INITIAL_MULTI_TASK_JOBS);
  const [selectedModes, setSelectedModes] = useState<SoloTaskMode[]>([
    'click',
    'like',
    'comment',
  ]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>('acc-1');
  const [stats, setStats] = useState({
    clicks: 258,
    likes: 114,
    comments: 47,
    captchaSkips: 2,
    failures: 0,
  });

  const [loadTaskOverride, setLoadTaskOverride] = useState<number | null>(null);
  const [tenants, setTenants] = useState<TenantAccount[]>(() => createInitialTenants());
  const [saasSettings, setSaasSettings] = useState<SaasServerSettings>(DEFAULT_SAAS_SETTINGS);
  const [previewTenantId, setPreviewTenantId] = useState<string | null>(null);
  const [perfBuckets, setPerfBuckets] = useState<PerformanceBucket[]>(() =>
    createInitialPerformanceBuckets()
  );

  // Keep the rolling 10-minute telemetry timeline synchronized with wall clock
  useEffect(() => {
    const id = setInterval(() => {
      setPerfBuckets((prev) => rollPerformanceWindow(prev));
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  const previewTenant = previewTenantId
    ? tenants.find((t) => t.id === previewTenantId) || null
    : null;

  const rotationIndexRef = useRef<number>(0);
  const stepSeqRef = useRef<number>(1);
  const jobSeqRef = useRef<number>(3);

  const runningJobsCount = multiJobs.filter((j) => j.status === 'running').length;
  const pausedJobsCount = multiJobs.filter((j) => j.status === 'paused').length;
  const completedJobsCount = multiJobs.filter((j) => j.status === 'completed').length;
  const isRunning = runningJobsCount > 0;

  const activeSoloMode: SoloTaskMode =
    task.solo_task_mode ||
    (task.enable_comment ? 'comment' : task.enable_like ? 'like' : 'click');

  const handleSelectSoloMode = (mode: SoloTaskMode) => {
    setTask((prev) => ({
      ...prev,
      solo_task_mode: mode,
      enable_click: mode === 'click',
      enable_like: mode === 'like',
      enable_comment: mode === 'comment',
    }));
  };

  const handleToggleModeSelection = (mode: SoloTaskMode) => {
    setSelectedModes((prev) => {
      const exists = prev.includes(mode);
      if (exists) {
        const remaining = prev.filter((m) => m !== mode);
        return remaining.length > 0 ? normalizeTaskModes(remaining) : prev;
      }
      return normalizeTaskModes([...prev, mode]);
    });
  };

  const promoteOldestQueuedIfSlotFree = (jobsList: MultiTaskJob[], nowMs: number = Date.now()): MultiTaskJob[] => {
    const maxSlots = previewTenant ? Math.max(1, previewTenant.maxActiveTasks) : 8;
    const runningNow = jobsList.filter((j) => j.status === 'running').length;
    if (runningNow >= maxSlots) return jobsList;
    if (previewTenant && !getTenantEffectiveStatus(previewTenant).canLogin) return jobsList;
    // Pick the oldest due queued job (towards the end of the array since new jobs prepend)
    for (let idx = jobsList.length - 1; idx >= 0; idx--) {
      const cand = jobsList[idx];
      if (cand.status === 'queued' && isScheduledJobDue(cand.scheduled_start_at, nowMs, cand.scheduled_start_ts)) {
        const next = [...jobsList];
        next[idx] = {
          ...cand,
          status: 'running',
          last_update_note: cand.scheduled_start_at || cand.scheduled_start_ts
            ? `⏰ 定时预约已到点 · 自动启动执行`
            : '前序任务完结空出槽位 · 已自动接力并发执行',
        };
        return next;
      }
    }
    return jobsList;
  };

  const handleLaunchBatchUrls = (
    urls: string[],
    overrideModes?: SoloTaskMode[],
    autoStart: boolean = true
  ): { started: number; queued: number; blockedReason?: string } => {
    const cleanList = urls.map((u) => u.trim()).filter(Boolean);
    if (cleanList.length === 0) {
      return { started: 0, queued: 0, blockedReason: '请先粘贴有效的财富号文章链接' };
    }
    if (previewTenant) {
      const eff = getTenantEffectiveStatus(previewTenant);
      if (!eff.canLogin) {
        const reason = !previewTenant.enabled ? '账号已停用，无法启动任务' : '月卡已到期，请联系续费后使用';
        const denyLog: ExecutionLogEntry = {
          id: `log-deny-${Date.now()}`,
          timestamp: new Date().toTimeString().split(' ')[0],
          username: previewTenant.username,
          city: '租户配额拦截',
          proxy: '-',
          action: 'captcha_skip',
          status: 'failed',
          rcCode: 'HTTP 403',
          latencyMs: 8,
          detail: `[SaaS 拦截] ${reason}`,
        };
        setLogs((prev) => [denyLog, ...prev.slice(0, 49)]);
        return { started: 0, queued: 0, blockedReason: reason };
      }
    }

    const modesToRun = normalizeTaskModes(
      overrideModes && overrideModes.length > 0 ? overrideModes : selectedModes
    );
    const scheduledAt = (task.scheduled_start_at || '').trim();
    const parsedSchedMs = parseScheduledStartMs(scheduledAt, task.scheduled_start_ts);
    const effectiveSchedTs = parsedSchedMs !== null ? Math.round(parsedSchedMs / 1000) : undefined;
    const isFutureScheduled = Boolean(
      (scheduledAt || effectiveSchedTs) && !isScheduledJobDue(scheduledAt, Date.now(), effectiveSchedTs)
    );
    const maxSlots = previewTenant ? Math.max(1, previewTenant.maxActiveTasks) : 99;
    let remainingFreeSlots = autoStart && !isFutureScheduled ? Math.max(0, maxSlots - runningJobsCount) : 0;
    let started = 0;
    let queued = 0;

    const createdJobs: MultiTaskJob[] = cleanList.map((singleUrl) => {
      const seq = jobSeqRef.current++;
      const baseReadCount = 1260 + ((seq * 137) % 680);
      const shouldStartThis = autoStart && !isFutureScheduled && remainingFreeSlots > 0;
      if (shouldStartThis) {
        remainingFreeSlots -= 1;
        started += 1;
      } else {
        queued += 1;
      }
      const perUrlTask: TaskConfig = {
        ...task,
        url: singleUrl,
        resolved_url_id: '',
        resolved_postid: '',
        scheduled_start_ts: effectiveSchedTs,
      };
      const job = createMultiTaskJob(perUrlTask, modesToRun, seq, baseReadCount, shouldStartThis);
      if (isFutureScheduled) {
        job.last_update_note = `⏰ 定时预约：${formatScheduledStartLabel(scheduledAt, Date.now(), effectiveSchedTs)}（到点自动开跑）`;
      } else if (!shouldStartThis && autoStart) {
        job.last_update_note = '满槽排队中 · 空出运行槽位后将自动接力启动';
      }
      return job;
    });

    setMultiJobs((prev) => [...createdJobs, ...prev]);

    const nowStr = new Date().toTimeString().split(' ')[0];
    const modeNames = modesToRun
      .map((m) => (m === 'click' ? '阅读' : m === 'like' ? '点赞' : '评论'))
      .join(' + ');
    const pacingNote =
      task.pacing_mode === 'smooth'
        ? ` · 匀速自然投放(${task.pacing_duration_minutes || 60}分钟)`
        : '';
    const launchLog: ExecutionLogEntry = {
      id: `log-batch-${Date.now()}-${Math.random()}`,
      timestamp: nowStr,
      username: previewTenant ? previewTenant.username : 'SCHEDULER',
      city: isFutureScheduled ? '定时预约队列' : started > 0 ? '多任务并发队列' : '自动接力队列',
      proxy: '每IP限用1次自动换新',
      action: 'resolve_id',
      status: 'success',
      rcCode: isFutureScheduled ? 'SCHEDULED' : started > 0 ? 'RUNNING' : 'QUEUED',
      latencyMs: 18,
      detail: isFutureScheduled
        ? `[定时预约 ${cleanList.length} 篇] (${modeNames}${pacingNote}) 已预约 ${formatScheduledStartLabel(scheduledAt)}`
        : cleanList.length > 1
        ? `[批量入列 ${cleanList.length} 篇] (${modeNames}${pacingNote}) 立即并发开跑 ${started} 篇 · 待跑自动接力 ${queued} 篇`
        : started > 0
        ? `[多任务启动] 已创建「${createdJobs[0].title}」(${modeNames}${pacingNote}) 并立即启动执行`
        : `[排队待启动] 已将「${createdJobs[0].title}」(${modeNames}${pacingNote}) 加入待跑队列（空出槽位自动接力）`,
    };
    setLogs((prev) => [launchLog, ...prev.slice(0, 49)]);

    return { started, queued };
  };

  const handleLaunchMultiTask = (overrideModes?: SoloTaskMode[], autoStart: boolean = true) => {
    if (previewTenant) {
      const tenantAlloc = computeAutoConcurrencyAllocation({
        proxyApiUrl: settings.proxy_api_url,
        proxyQpsLimit: settings.proxy_qps_limit ?? 6,
        readEngine: settings.read_engine || 'browser',
        activePostCount: Math.max(1, runningJobsCount + 1),
        tenantMaxConcurrency: previewTenant.maxConcurrency,
        autoConcurrency: true,
        modes: selectedModes,
        targetClicks: task.target_clicks,
        hostCpuCores: settings.host_cpu_cores ?? 16,
        hostRamGb: settings.host_ram_gb ?? 32,
        hostBandwidthMbps: settings.host_bandwidth_mbps ?? 100,
      });
      const check = enforceTenantLimits(
        previewTenant,
        tenantAlloc.perPostConcurrency,
        runningJobsCount
      );
      const eff = getTenantEffectiveStatus(previewTenant);
      if (!eff.canLogin) {
        const denyLog: ExecutionLogEntry = {
          id: `log-deny-${Date.now()}`,
          timestamp: new Date().toTimeString().split(' ')[0],
          username: previewTenant.username,
          city: '租户配额拦截',
          proxy: '-',
          action: 'captcha_skip',
          status: 'failed',
          rcCode: 'HTTP 403',
          latencyMs: 8,
          detail: `[SaaS 拦截] ${check.reason || '月卡已到期或停用'}`,
        };
        setLogs((prev) => [denyLog, ...prev.slice(0, 49)]);
        return;
      }
      if (autoStart && !check.allowed) {
        // Gracefully place into auto-relay queue when slots are full
        handleLaunchBatchUrls([task.url], overrideModes, true);
        return;
      }
    }
    const modesToRun = normalizeTaskModes(
      overrideModes && overrideModes.length > 0 ? overrideModes : selectedModes
    );
    const scheduledAt = (task.scheduled_start_at || '').trim();
    const parsedSchedMs = parseScheduledStartMs(scheduledAt, task.scheduled_start_ts);
    const effectiveSchedTs = parsedSchedMs !== null ? Math.round(parsedSchedMs / 1000) : undefined;
    const isFutureScheduled = Boolean(
      (scheduledAt || effectiveSchedTs) && !isScheduledJobDue(scheduledAt, Date.now(), effectiveSchedTs)
    );
    const shouldStartNow = autoStart && !isFutureScheduled;
    const seq = jobSeqRef.current++;
    const baseReadCount = 1260 + ((seq * 137) % 680);
    const createdJob = createMultiTaskJob(
      { ...task, scheduled_start_ts: effectiveSchedTs },
      modesToRun,
      seq,
      baseReadCount,
      shouldStartNow
    );
    if (isFutureScheduled) {
      createdJob.last_update_note = `⏰ 定时预约：${formatScheduledStartLabel(scheduledAt, Date.now(), effectiveSchedTs)}（到点自动开跑）`;
    }
    setMultiJobs((prev) => [createdJob, ...prev]);

    const nowStr = new Date().toTimeString().split(' ')[0];
    const modeNames = modesToRun
      .map((m) => (m === 'click' ? '阅读' : m === 'like' ? '点赞' : '评论'))
      .join(' + ');
    const launchLog: ExecutionLogEntry = {
      id: `log-launch-${Date.now()}-${Math.random()}`,
      timestamp: nowStr,
      username: 'SCHEDULER',
      city: isFutureScheduled ? '定时预约队列' : shouldStartNow ? '多任务并发队列' : '待启动队列',
      proxy: '每IP限用1次自动换新',
      action: 'resolve_id',
      status: 'success',
      rcCode: isFutureScheduled ? 'SCHEDULED' : shouldStartNow ? 'RUNNING' : 'QUEUED',
      latencyMs: 18,
      detail: isFutureScheduled
        ? `[定时预约] 「${createdJob.title}」(${modeNames}) 已预约 ${formatScheduledStartLabel(scheduledAt, Date.now(), effectiveSchedTs)}`
        : shouldStartNow
        ? `[多任务启动] 已创建「${createdJob.title}」(${modeNames}) 并立即启动执行，起始公开阅读 ${baseReadCount}`
        : `[加入待启动] 已将「${createdJob.title}」(${modeNames}) 加入待启动列表（暂未运行），可继续填写下一篇后统一点「开始」`,
    };
    setLogs((prev) => [launchLog, ...prev.slice(0, 49)]);
  };

  const handleUpdateTenantPassword = (
    tenantId: string,
    oldPassword: string,
    newPassword: string
  ): { ok: boolean; message: string } => {
    const target = tenants.find((t) => t.id === tenantId);
    if (!target) return { ok: false, message: '未找到当前租户账号' };
    if (target.password !== oldPassword) {
      return { ok: false, message: '原密码不正确，请核对后重试' };
    }
    const cleanNew = newPassword.trim();
    if (cleanNew.length < 4) {
      return { ok: false, message: '新密码长度至少 4 位' };
    }
    if (cleanNew === oldPassword) {
      return { ok: false, message: '新密码不能与原密码相同' };
    }
    setTenants((prev) =>
      prev.map((t) => (t.id === tenantId ? { ...t, password: cleanNew } : t))
    );
    return { ok: true, message: '登录密码已更新生效' };
  };

  const handleUpdateTenantConfig = (
    tenantId: string,
    patch: Partial<TenantAccount>
  ) => {
    setTenants((prev) =>
      prev.map((t) => (t.id === tenantId ? { ...t, ...patch } : t))
    );
  };

  const handleRunSoloMode = (mode: SoloTaskMode, autoStart: boolean = true) => {
    setTask((prev) => ({
      ...prev,
      solo_task_mode: mode,
      enable_click: mode === 'click',
      enable_like: mode === 'like',
      enable_comment: mode === 'comment',
    }));
    const existingSingleRunning = autoStart
      ? multiJobs.find(
          (j) =>
            j.status === 'running' &&
            j.modes.length === 1 &&
            j.modes[0] === mode &&
            j.resolved_url_id === task.resolved_url_id
        )
      : undefined;
    if (existingSingleRunning) {
      setMultiJobs((prev) =>
        prev.map((j) =>
          j.id === existingSingleRunning.id
            ? { ...j, status: 'stopped', last_update_note: '已手动停止该单项任务' }
            : j
        )
      );
    } else {
      handleLaunchMultiTask([mode], autoStart);
    }
  };

  const handleControlMultiJob = (jobId: string, action: MultiJobControlAction) => {
    if (action === 'start_all_pending') {
      const nowMs = Date.now();
      setMultiJobs((prev) => {
        const maxSlots = previewTenant ? Math.max(1, previewTenant.maxActiveTasks) : 999;
        let free = Math.max(0, maxSlots - prev.filter((j) => j.status === 'running').length);
        const next = [...prev];
        for (let idx = next.length - 1; idx >= 0; idx--) {
          if (
            next[idx].status === 'queued' &&
            free > 0 &&
            isScheduledJobDue(next[idx].scheduled_start_at, nowMs, next[idx].scheduled_start_ts)
          ) {
            next[idx] = {
              ...next[idx],
              status: 'running',
              last_update_note: '已统一批量启动并发执行',
            };
            free -= 1;
          }
        }
        return next;
      });
      return;
    }
    if (action === 'stop_all') {
      setMultiJobs((prev) =>
        prev.map((j) =>
          j.status === 'running' || j.status === 'paused'
            ? { ...j, status: 'stopped', last_update_note: '已手动停止执行' }
            : j
        )
      );
      return;
    }
    if (action === 'resume_all') {
      setMultiJobs((prev) =>
        prev.map((j) =>
          j.status === 'paused'
            ? { ...j, status: 'running', last_update_note: '已恢复多任务并发执行' }
            : j
        )
      );
      return;
    }
    if (action === 'clear_completed') {
      setMultiJobs((prev) =>
        prev.filter((j) => j.status !== 'completed' && j.status !== 'stopped')
      );
      return;
    }
    if (action === 'remove') {
      setMultiJobs((prev) => prev.filter((j) => j.id !== jobId));
      return;
    }

    setMultiJobs((prev) =>
      prev.map((j) => {
        if (j.id !== jobId) return j;
        if (action === 'start_pending' && j.status === 'queued') {
          return { ...j, status: 'running', last_update_note: '已启动并发调度执行' };
        }
        if (action === 'pause' && j.status === 'running') {
          return { ...j, status: 'paused', last_update_note: '已暂停，随时可点继续接力' };
        }
        if (action === 'resume' && (j.status === 'paused' || j.status === 'stopped')) {
          return { ...j, status: 'running', last_update_note: '已继续并发调度执行' };
        }
        if (action === 'stop' && (j.status === 'running' || j.status === 'paused')) {
          return { ...j, status: 'stopped', last_update_note: '已手动停止该任务' };
        }
        return j;
      })
    );
  };

  const executeSingleStep = (overrideMode?: SoloTaskMode, targetJob?: MultiTaskJob) => {
    const mode: SoloTaskMode = overrideMode || activeSoloMode;
    const selection = selectNextAccountForTask(
      accounts,
      rotationIndexRef.current,
      settings.daily_comment_limit,
      mode === 'comment',
      mode
    );
    rotationIndexRef.current = selection.nextIndex;

    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0];

    if (!selection.account) {
      const noAccLog: ExecutionLogEntry = {
        id: `log-${Date.now()}-${Math.random()}`,
        timestamp: timeStr,
        username: 'SYSTEM',
        city: '-',
        proxy: '-',
        action: 'captcha_skip',
        status: 'failed',
        rcCode: 'POOL_EXHAUSTED',
        latencyMs: 12,
        detail:
          mode === 'like'
            ? '当前无更多携带独立 h 校验值的启用账号，请检查账号池。'
            : mode === 'comment'
            ? '所有启用账号均已达到今日评论上限或处于验证码冷却状态，请前往「账号与代理池」重置配额。'
            : '当前无启用的可用账号。',
      };
      setLogs((prev) => [noAccLog, ...prev.slice(0, 49)]);
      if (targetJob) {
        setMultiJobs((prev) =>
          prev.map((j) =>
            j.id === targetJob.id
              ? { ...j, status: 'paused', last_update_note: '可用账号池配额耗尽，已自动暂停' }
              : j
          )
        );
      }
      return;
    }

    const chosen = selection.account;
    setActiveAccountId(chosen.id);
    const proxyUrl = buildProxyUrl(chosen) || '直连 (无代理)';
    const seq = stepSeqRef.current++;

    const triggersCaptcha = mode === 'comment' && seq % 6 === 5;

    if (triggersCaptcha && settings.captcha_mode === 'skip') {
      const skipLog: ExecutionLogEntry = {
        id: `log-${Date.now()}-${Math.random()}`,
        timestamp: timeStr,
        username: chosen.username,
        city: chosen.proxy_city,
        proxy: proxyUrl,
        action: 'captcha_skip',
        status: 'captcha_required',
        rcCode: 'rc:2 / 108',
        latencyMs: 175 + (seq % 40),
        detail: `[多任务评论容错] 触发点选验证码 (context_id=ctx_${Date.now().toString(36).slice(-6)})，立即换下一账号接力`,
      };
      setLogs((prev) => [skipLog, ...prev.slice(0, 49)]);
      setStats((prev) => ({
        ...prev,
        captchaSkips: prev.captchaSkips + 1,
      }));
      setPerfBuckets((prev) =>
        recordPerformanceEvent(prev, { type: 'comment', success: false })
      );
      setAccounts((prev) =>
        prev.map((a) =>
          a.id === chosen.id
            ? {
                ...a,
                status: 'cooldown_captcha',
                captcha_hits: a.captcha_hits + 1,
                last_action_at: timeStr,
              }
            : a
        )
      );
      return;
    }

    const effectiveUrlId = targetJob ? targetJob.resolved_url_id : task.resolved_url_id;
    const effectivePostId = targetJob ? targetJob.resolved_postid : task.resolved_postid;
    const intervalMax = targetJob ? targetJob.comment_interval_max : task.comment_interval_max ?? 3;
    const intervalUnit = targetJob
      ? targetJob.comment_interval_unit
      : task.comment_interval_unit || 'minutes';
    const unitCn = intervalUnit === 'minutes' ? '分钟' : '秒';
    const randomWaitSec = generateRandomCommentIntervalSec(intervalMax, intervalUnit);

    const commentPool = targetJob ? targetJob.comments : task.comments;
    const baseComment =
      commentPool.length > 0
        ? commentPool[seq % commentPool.length]
        : '非常有价值的分析，感谢分享！';
    const finalComment = applyCommentVariation(
      baseComment,
      seq,
      targetJob ? targetJob.enable_spintax_dedup : task.enable_spintax_dedup
    );

    const likeIntervalMax = targetJob ? targetJob.like_interval_max : task.like_interval_max ?? 0;
    const likeIntervalUnit = targetJob
      ? targetJob.like_interval_unit
      : task.like_interval_unit || 'seconds';
    const likeUnitCn = likeIntervalUnit === 'minutes' ? '分钟' : '秒';
    const likeRandomWaitSec =
      likeIntervalMax > 0 ? generateRandomCommentIntervalSec(likeIntervalMax, likeIntervalUnit) : 0;

    const jobTag = targetJob ? `[${targetJob.title}] ` : '';
    const detailByMode =
      mode === 'comment'
        ? `${jobTag}[随机间隔 ${formatDurationChinese(randomWaitSec)} ≤ ${intervalMax}${unitCn}] postid=${effectivePostId} 评论成功: "${finalComment}"`
        : mode === 'like'
        ? likeIntervalMax > 0
          ? `${jobTag}[点赞随机间隔 ${formatDurationChinese(likeRandomWaitSec)} ≤ ${likeIntervalMax}${likeUnitCn} · 独立h通过] LikeArticle(id=${effectiveUrlId}) 点赞成功`
          : `${jobTag}[独立h校验通过] LikeArticle(id=${effectiveUrlId}) 点赞成功`
        : `${jobTag}[鲜活IP限用2次+正文完整性校验通过] 访问文章 (${effectiveUrlId}) 有效阅读 +1`;

    const newLog: ExecutionLogEntry = {
      id: `log-${Date.now()}-${Math.random()}`,
      timestamp: timeStr,
      username: chosen.username,
      city: chosen.proxy_city,
      proxy: proxyUrl,
      action: mode,
      status: 'success',
      rcCode: mode === 'click' ? 'HTTP 200' : 'rc:1',
      latencyMs: 145 + ((seq * 29) % 90),
      detail: detailByMode,
    };

    setLogs((prev) => [newLog, ...prev.slice(0, 49)]);
    setStats((prev) => ({
      ...prev,
      clicks: mode === 'click' ? prev.clicks + 1 : prev.clicks,
      likes: mode === 'like' ? prev.likes + 1 : prev.likes,
      comments: mode === 'comment' ? prev.comments + 1 : prev.comments,
    }));
    setPerfBuckets((prev) =>
      recordPerformanceEvent(prev, {
        type: mode === 'click' ? 'read' : mode,
        success: true,
      })
    );
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === chosen.id
          ? {
              ...a,
              daily_comments_used:
                mode === 'comment' ? a.daily_comments_used + 1 : a.daily_comments_used,
              total_clicks: mode === 'click' ? a.total_clicks + 1 : a.total_clicks,
              total_likes: mode === 'like' ? a.total_likes + 1 : a.total_likes,
              total_comments: mode === 'comment' ? a.total_comments + 1 : a.total_comments,
              last_action_at: timeStr,
            }
          : a
      )
    );

    if (targetJob) {
      const publicReadDelta = mode === 'click' ? 1 : 0;
      const shortNote =
        mode === 'click'
          ? `最新有效阅读 +1 (${chosen.proxy_city} 独立IP)`
          : mode === 'like'
          ? `最新点赞成功 rc:1 ([${chosen.username}])`
          : `最新评论成功 rc:1 (下次随机等待 ${formatDurationChinese(randomWaitSec)})`;
      setMultiJobs((prev) => {
        let finishedJob: MultiTaskJob | null = null;
        const stepped = prev.map((j) => {
          if (j.id !== targetJob.id) return j;
          const nextJ = stepMultiTaskJob(j, mode, shortNote, publicReadDelta);
          if (j.status === 'running' && nextJ.status === 'completed') {
            finishedJob = nextJ;
            if (previewTenant?.telegramEnabled && previewTenant.telegramChatId) {
              return { ...nextJ, telegram_notified: true };
            }
          }
          return nextJ;
        });
        if (finishedJob && previewTenant?.telegramEnabled && previewTenant.telegramChatId) {
          const tgLog: ExecutionLogEntry = {
            id: `log-tg-${Date.now()}-${Math.random()}`,
            timestamp: timeStr,
            username: previewTenant.username,
            city: 'Telegram 战报推送',
            proxy: previewTenant.telegramApiBase || 'https://api.telegram.org',
            action: 'resolve_id',
            status: 'success',
            rcCode: 'TG PUSH',
            latencyMs: 92,
            detail: `📨 已自动推送「${(finishedJob as MultiTaskJob).title}」结单战报至 Telegram Chat ${previewTenant.telegramChatId}`,
          };
          setLogs((prevLogs) => [tgLog, ...prevLogs.slice(0, 49)]);
        }
        return finishedJob ? promoteOldestQueuedIfSlotFree(stepped) : stepped;
      });
    }
  };

  // Scheduled Start Watchdog: checks due scheduled queued jobs every 2 seconds and launches automatically
  useEffect(() => {
    const hasScheduledQueued = multiJobs.some(
      (j) => j.status === 'queued' && Boolean(j.scheduled_start_at || j.scheduled_start_ts)
    );
    if (!hasScheduledQueued) return;
    const timer = setInterval(() => {
      const nowMs = Date.now();
      setMultiJobs((prev) => {
        const hasDue = prev.some(
          (j) =>
            j.status === 'queued' &&
            Boolean(j.scheduled_start_at || j.scheduled_start_ts) &&
            isScheduledJobDue(j.scheduled_start_at, nowMs, j.scheduled_start_ts)
        );
        if (!hasDue) return prev;
        return promoteOldestQueuedIfSlotFree(prev, nowMs);
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [multiJobs, previewTenant]);

  // Multi-Task Concurrent Scheduler: steps active running jobs cleanly and auto-relays queued jobs
  useEffect(() => {
    const runningList = multiJobs.filter((j) => j.status === 'running');
    if (runningList.length === 0) return;

    const timer = setTimeout(() => {
      const currentTick = stepSeqRef.current;
      const jobToAdvance = runningList[currentTick % runningList.length];
      const nextMode = pickNextPendingModeInJob(jobToAdvance, currentTick);
      if (!nextMode) {
        setMultiJobs((prev) => {
          const completedList = prev.map((j) =>
            j.id === jobToAdvance.id
              ? { ...j, status: 'completed' as const, last_update_note: '该文章所选子任务已全部达标完成' }
              : j
          );
          return promoteOldestQueuedIfSlotFree(completedList);
        });
        return;
      }
      executeSingleStep(nextMode, jobToAdvance);
    }, 1050);

    return () => clearTimeout(timer);
  });

  const handleToggleTopRun = () => {
    if (runningJobsCount > 0) {
      handleControlMultiJob('', 'stop_all');
      return;
    }
    if (multiJobs.some((j) => j.status === 'queued')) {
      handleControlMultiJob('', 'start_all_pending');
      return;
    }
    const pausedTarget = multiJobs.find((j) => j.status === 'paused');
    if (pausedTarget) {
      handleControlMultiJob(pausedTarget.id, 'resume');
      return;
    }
    handleLaunchMultiTask(selectedModes, true);
  };

  const handleExportFullZip = () => {
    const files = generateRepairedPythonFiles(accounts, task, settings, tenants, saasSettings);
    const zipBytes = buildZipArchive(files, 'eastmoney_bot_v6.0');
    const blob = new Blob([zipBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eastmoney_bot_v6.0_多租户云端完整包.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportUpgradePatchZip = () => {
    const files = generateRepairedPythonFiles(accounts, task, settings, tenants, saasSettings);
    const zipBytes = buildUpgradePatchZip(files, '');
    const blob = new Blob([zipBytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eastmoney_bot_v6.0_多租户与提速补丁(不覆盖config和租户库).zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleResetStats = () => {
    handleControlMultiJob('', 'stop_all');
    setStats({
      clicks: 0,
      likes: 0,
      comments: 0,
      captchaSkips: 0,
      failures: 0,
    });
    setPerfBuckets(createZeroPerformanceBuckets());
  };

  // Top Bento Grid telemetry calculations
  const enabledCount = accounts.filter((a) => a.enabled).length;
  const readyOnlineCount = accounts.filter(
    (a) => a.enabled && a.status !== 'pending_harvest'
  ).length;
  const completeAuthCount = accounts.filter((a) => {
    const audit = auditAccountCapabilities(a, settings.daily_comment_limit);
    return audit.hasCt && audit.hasUt && Boolean(a.h);
  }).length;
  const credentialCompleteness =
    accounts.length > 0 ? Math.round((completeAuthCount / accounts.length) * 100) : 100;

  const queuedJobsCount = multiJobs.filter((j) => j.status === 'queued').length;
  const liveLoadTaskCount =
    runningJobsCount + queuedJobsCount > 0
      ? runningJobsCount + queuedJobsCount
      : multiJobs.filter((j) => j.status === 'paused').length;
  const effectiveLoadTaskCount = loadTaskOverride !== null ? loadTaskOverride : liveLoadTaskCount;
  const poolCapacity = getAccountPoolCapacity(accounts, settings.daily_comment_limit);
  const hostCpuCores = settings.host_cpu_cores ?? 16;
  const hostRamGb = settings.host_ram_gb ?? 32;
  const hostBandwidthMbps = settings.host_bandwidth_mbps ?? 100;
  const autoAllocation = computeAutoConcurrencyAllocation({
    proxyApiUrl: settings.proxy_api_url,
    proxyQpsLimit: settings.proxy_qps_limit ?? 6,
    readEngine: settings.read_engine || 'browser',
    activePostCount: Math.max(1, effectiveLoadTaskCount),
    autoConcurrency: settings.auto_concurrency !== false,
    manualConcurrency: settings.max_concurrency,
    modes: selectedModes,
    targetClicks: task.target_clicks,
    hostCpuCores,
    hostRamGb,
    hostBandwidthMbps,
  });
  const effectiveConcurrencyPerTask =
    settings.auto_concurrency !== false
      ? autoAllocation.perPostConcurrency
      : settings.max_concurrency;

  // Keep settings.max_concurrency synchronized with auto allocation when auto_concurrency is enabled
  useEffect(() => {
    if (settings.auto_concurrency === false || previewTenantId) return;
    if (settings.max_concurrency !== autoAllocation.perPostConcurrency) {
      setSettings((prev) => ({
        ...prev,
        max_concurrency: autoAllocation.perPostConcurrency,
      }));
    }
  }, [
    autoAllocation.perPostConcurrency,
    settings.auto_concurrency,
    settings.max_concurrency,
    previewTenantId,
  ]);

  const autoTargetProxyNum = computeAutoProxyNum(
    Math.max(1, effectiveLoadTaskCount),
    effectiveConcurrencyPerTask,
    undefined,
    {
      complexityFactor: autoAllocation.complexityWeight,
      totalRemainingClicks: Math.max(1, effectiveLoadTaskCount) * Math.max(1, task.target_clicks),
    }
  );

  const isTunnelProxy = isTunnelProxyAddress(settings.proxy_api_url);
  const tunnelSummary = isTunnelProxy ? parseTunnelProxySummary(settings.proxy_api_url) : null;

  // Automatically sync proxy API num= parameter when active task count or concurrency changes (extraction APIs only)
  useEffect(() => {
    const rawUrl = (settings.proxy_api_url || '').trim();
    if (!rawUrl || isTunnelProxyAddress(rawUrl)) return;
    const syncedUrl = applyProxyBatchNumToUrl(rawUrl, autoTargetProxyNum);
    if (syncedUrl && syncedUrl !== rawUrl) {
      setSettings((prev) => ({
        ...prev,
        proxy_api_url: applyProxyBatchNumToUrl(prev.proxy_api_url || '', autoTargetProxyNum),
      }));
    }
  }, [autoTargetProxyNum, settings.proxy_api_url]);

  const proxyBatchNum = extractProxyBatchSize(settings.proxy_api_url);
  const loadAssessment = evaluateSystemLoad({
    taskCount: effectiveLoadTaskCount,
    concurrencyPerTask: effectiveConcurrencyPerTask,
    proxyBatchNum,
    proxyQpsLimit: settings.proxy_qps_limit ?? 6,
    autoConcurrency: settings.auto_concurrency !== false,
    isTunnelProxy,
    proxyApiUrl: settings.proxy_api_url,
    availableAccounts: poolCapacity.availableAccounts,
    availableLikeH: poolCapacity.availableLikeH,
    dailyCommentLimit: settings.daily_comment_limit,
    readEngine: settings.read_engine || 'browser',
    avgLikesPerTask: task.target_likes,
    avgCommentsPerTask: task.target_comments,
    hostCpuCores,
    hostRamGb,
    hostBandwidthMbps,
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#090708] text-zinc-100 relative selection:bg-[#FF5A1A]/30 selection:text-orange-100">
      {/* Ambient Volcanic Crimson-Ember Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[440px] bg-[radial-gradient(ellipse_75%_50%_at_50%_-15%,rgba(220,38,38,0.16),rgba(249,115,22,0.08)_52%,transparent_100%)] z-0"
      />

      {/* Strict 3-Zone Top Bar Contract (hidden in pure Tenant Workspace preview) */}
      {!(previewTenant && activeTab === 'console') && activeTab !== 'guide' && (
      <header className="sticky top-0 z-30 bg-[#0C0809]/85 backdrop-blur-xl border-b border-orange-500/15 px-4 sm:px-6 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-y-2 gap-x-8">
        {/* Zone 1: Brand Emblem + Wordmark */}
        <a
          href="#console"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('console');
          }}
          className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display group"
        >
          <EastMoneyLogo size={36} className="shrink-0" />
          <span className="inline-flex items-baseline gap-1.5">
            <span>东财天枢</span>
            <span className="text-[10px] font-mono font-semibold tracking-[0.18em] text-[#FF6A1A] uppercase">
              PIVOT
            </span>
          </span>
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav
          aria-label="主工作区导航"
          className="order-3 md:order-2 w-full md:w-auto flex items-center gap-6 text-xs sm:text-sm font-medium text-zinc-400 overflow-x-auto pt-1 md:pt-0"
        >
          <a
            href="#console"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('console');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'console'
                ? 'text-white border-b-2 border-[#FF5A1A] font-semibold'
                : 'hover:text-orange-100'
            }`}
          >
            任务控制台
          </a>
          <a
            href="#tenants"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('tenants');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'tenants'
                ? 'text-white border-b-2 border-[#FF5A1A] font-semibold'
                : 'hover:text-orange-100'
            }`}
          >
            租户月卡 SaaS
          </a>
          <a
            href="#accounts"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('accounts');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'accounts'
                ? 'text-white border-b-2 border-[#FF5A1A] font-semibold'
                : 'hover:text-orange-100'
            }`}
          >
            账号与代理池
          </a>
          <a
            href="#comments"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('comments');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'comments'
                ? 'text-white border-b-2 border-[#FF5A1A] font-semibold'
                : 'hover:text-orange-100'
            }`}
          >
            评论与风控
          </a>
          <a
            href="#code"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('code');
            }}
            className={`py-1 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'code'
                ? 'text-white border-b-2 border-[#FF5A1A] font-semibold'
                : 'hover:text-orange-100'
            }`}
          >
            源码与导出
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="order-2 md:order-3 flex items-center shrink-0">
          <button
            type="button"
            onClick={handleExportFullZip}
            className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] rounded-lg shadow-[inset_0_1px_0_0_rgba(255,255,255,0.25)] hover:shadow-lg hover:shadow-orange-600/30 transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            一键下载完整包 (.zip)
          </button>
        </div>
      </header>
      )}

      {/* Main Content Workspace */}
      <main className="relative z-10 flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {activeTab === 'guide' ? (
          <VipGuideView
            defaultBrandTitle={
              previewTenant?.vipBrandTitle?.trim() || '东财声量 · 独享增效中枢'
            }
            defaultBadgeLabel={
              previewTenant?.vipBadgeLabel?.trim() || '机构独享席位'
            }
            defaultAccessUrl="https://vip.zjacai.com"
            onBack={() => setActiveTab(previewTenant ? 'console' : 'tenants')}
          />
        ) : previewTenant && activeTab === 'console' ? (
          <CustomerWorkspaceView
            tenant={previewTenant}
            task={task}
            setTask={setTask}
            settings={settings}
            setSettings={setSettings}
            accounts={accounts}
            setAccounts={setAccounts}
            multiJobs={multiJobs}
            selectedModes={selectedModes}
            setSelectedModes={setSelectedModes}
            onLaunchMultiTask={handleLaunchMultiTask}
            onLaunchBatchUrls={handleLaunchBatchUrls}
            onControlMultiJob={handleControlMultiJob}
            onChangeTenantPassword={handleUpdateTenantPassword}
            onUpdateTenantConfig={handleUpdateTenantConfig}
            logs={logs}
            perfBuckets={perfBuckets}
            shareAdminAccountPool={saasSettings.shareAdminAccountPool}
            onOpenVipGuide={() => setActiveTab('guide')}
            onExitPreview={() => setPreviewTenantId(null)}
          />
        ) : (
          <>
            {previewTenant && (
              <div className="rounded-xl border border-orange-500/35 bg-[#1B0D0B]/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 font-semibold">
                    客户视角模拟
                  </span>
                  <span className="text-white font-medium">
                    {previewTenant.displayName} ({previewTenant.username})
                  </span>
                  <span className="text-stone-400 font-mono">
                    {previewTenant.planName} · {getTenantEffectiveStatus(previewTenant).label} · 上限 {previewTenant.maxConcurrency}并发 × {previewTenant.maxActiveTasks}篇
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewTenantId(null)}
                  className="px-2.5 py-1 rounded bg-[#1E1415] hover:bg-[#2A1B1D] border border-orange-500/20 text-stone-200 cursor-pointer"
                >
                  返回管理员视角
                </button>
              </div>
            )}
            {/* Global Status Overview: 4 KPI Cards + Stress/Load Evaluator */}
            <section aria-label="核心运行指标与负载评估" className="space-y-3.5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {/* Bento Card 1: Online Accounts */}
                <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-400">可用账号</span>
                    <span className="text-emerald-400 font-mono">h: {poolCapacity.availableLikeH}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
                      {readyOnlineCount}/{accounts.length}
                    </span>
                    <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                      启用 {enabledCount} · 评余 {poolCapacity.availableCommentQuota}
                    </span>
                  </div>
                </div>

                {/* Bento Card 2: Proxy Pool Status */}
                <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-400">代理池 (托管)</span>
                    <span className="text-emerald-400 font-mono">
                      {isTunnelProxy ? '青果/隧道直连' : '自动调 num'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums truncate">
                      {isTunnelProxy
                        ? '隧道直连'
                        : proxyBatchNum > 0
                        ? `num=${proxyBatchNum}`
                        : '未设num'}
                    </span>
                    <span className="text-[11px] text-stone-500 font-mono tabular-nums truncate">
                      {isTunnelProxy
                        ? tunnelSummary?.displayAddress || '每次请求换IP'
                        : `续期 ${settings.proxy_ttl_seconds ?? 110}s`}
                    </span>
                  </div>
                </div>

                {/* Bento Card 3: Credential Completeness */}
                <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-400">凭证完整度</span>
                    <span className="text-orange-400 font-mono tabular-nums">
                      {completeAuthCount}/{accounts.length}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
                      {credentialCompleteness}%
                    </div>
                    <div className="w-full h-1.5 bg-[#201618] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] transition-all duration-300"
                        style={{ width: `${credentialCompleteness}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bento Card 4: Multi-Task Queue Telemetry */}
                <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 flex flex-col justify-between gap-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-400">任务队列</span>
                    <span className="text-orange-400 font-mono tabular-nums">共 {multiJobs.length} 篇</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
                      {runningJobsCount > 0 ? `${runningJobsCount} 运行中` : `${queuedJobsCount} 待启动`}
                    </span>
                    <span className="text-[11px] text-stone-500 font-mono tabular-nums">
                      暂停 {pausedJobsCount} · 完 {completedJobsCount}
                    </span>
                  </div>
                </div>
              </div>

              {/* Global Stress / Load Assessment Strip */}
              <div
                aria-label="全局压力负载评估"
                className={`rounded-2xl border p-4 transition-colors ${
                  loadAssessment.level === 'overload'
                    ? 'bg-rose-950/35 border-rose-500/45'
                    : loadAssessment.level === 'high'
                    ? 'bg-amber-950/30 border-amber-500/40'
                    : 'bg-zinc-900/70 border-white/10'
                }`}
              >
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  {/* Left: Load Controls (Task Count x Concurrency) */}
                  <div className="lg:col-span-4 flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white whitespace-nowrap">压力负载评估</span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded-md whitespace-nowrap ${
                          loadAssessment.level === 'overload'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : loadAssessment.level === 'high'
                            ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                            : loadAssessment.level === 'medium'
                            ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        }`}
                      >
                        {loadAssessment.levelLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-mono">
                      <label htmlFor="load-task-count-input" className="text-zinc-400">
                        篇数
                      </label>
                      <input
                        id="load-task-count-input"
                        aria-label="负载评估任务总数"
                        type="number"
                        min={0}
                        max={99}
                        value={effectiveLoadTaskCount}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(99, Number(e.target.value) || 0));
                          setLoadTaskOverride(val);
                        }}
                        className="w-14 px-2 py-1 text-right font-mono font-bold text-white bg-zinc-950 border border-white/15 rounded-lg focus:outline-none focus:border-blue-500"
                      />
                      <span className="text-zinc-500">×</span>
                      <label htmlFor="load-conc-input" className="text-zinc-400">
                        {settings.auto_concurrency !== false ? '自动并发' : '并发'}
                      </label>
                      <input
                        id="load-conc-input"
                        aria-label="单篇并发数"
                        type="number"
                        min={1}
                        max={60}
                        disabled={settings.auto_concurrency !== false}
                        title={
                          settings.auto_concurrency !== false
                            ? '当前为自动分配并发模式，由宿主机硬件(16C/32G/100M) + 代理模式 + 篇数与复杂度自动计算'
                            : '手动覆盖单篇并发数'
                        }
                        value={effectiveConcurrencyPerTask}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(60, Number(e.target.value) || 1));
                          setSettings((prev) => ({
                            ...prev,
                            auto_concurrency: false,
                            max_concurrency: val,
                          }));
                        }}
                        className="w-14 px-2 py-1 text-right font-mono font-bold text-white bg-zinc-950 border border-white/15 disabled:opacity-75 disabled:text-blue-300 rounded-lg focus:outline-none focus:border-blue-500"
                      />
                      {loadTaskOverride !== null && (
                        <button
                          type="button"
                          onClick={() => setLoadTaskOverride(null)}
                          className="px-2 py-1 text-[11px] text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          还原实时
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Middle: CPU & RAM Estimate Bar */}
                  <div className="lg:col-span-3 space-y-1.5">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-zinc-400">
                        CPU 预估{' '}
                        <strong
                          className={
                            loadAssessment.level === 'overload'
                              ? 'text-rose-400'
                              : loadAssessment.level === 'high'
                              ? 'text-amber-300'
                              : 'text-white'
                          }
                        >
                          ~{loadAssessment.estimatedCpuPercent}%
                        </strong>
                      </span>
                      <span className="text-zinc-400">
                        内存 ~{loadAssessment.estimatedRamGb}G · 带宽 ~{loadAssessment.estimatedBandwidthMbps}M · {loadAssessment.totalWorkers}窗
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="预估 CPU 占用百分比"
                      aria-valuenow={loadAssessment.estimatedCpuPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="w-full h-2 bg-zinc-800 rounded-full overflow-hidden"
                    >
                      <div
                        className={`h-full transition-all duration-300 ${
                          loadAssessment.level === 'overload'
                            ? 'bg-rose-500'
                            : loadAssessment.level === 'high'
                            ? 'bg-amber-400'
                            : loadAssessment.level === 'medium'
                            ? 'bg-blue-500'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${loadAssessment.estimatedCpuPercent}%` }}
                      />
                    </div>
                  </div>

                  {/* Right: Proxy & Account Backup Tips */}
                  <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
                    <div
                      className={`px-3 py-2 rounded-xl border ${
                        loadAssessment.proxyNeedsAdjust
                          ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                          : 'bg-zinc-950/70 border-white/10 text-emerald-300'
                      }`}
                    >
                      <span className="text-zinc-400 mr-1.5">代理:</span>
                      {loadAssessment.proxyHint}
                    </div>
                    <div
                      className={`px-3 py-2 rounded-xl border ${
                        loadAssessment.accountNeedsBackup
                          ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                          : 'bg-zinc-950/70 border-white/10 text-emerald-300'
                      }`}
                    >
                      <span className="text-zinc-400 mr-1.5">账号:</span>
                      {loadAssessment.accountHint}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {activeTab === 'console' && (
              <TaskConsoleView
                task={task}
                setTask={setTask}
                settings={settings}
                setSettings={setSettings}
                accounts={accounts}
                setAccounts={setAccounts}
                logs={logs}
                isRunning={isRunning}
                activeSoloMode={activeSoloMode}
                onSelectSoloMode={handleSelectSoloMode}
                onRunSoloMode={handleRunSoloMode}
                multiJobs={multiJobs}
                selectedModes={selectedModes}
                onToggleModeSelection={handleToggleModeSelection}
                onLaunchMultiTask={handleLaunchMultiTask}
                onControlMultiJob={handleControlMultiJob}
                activeAccountId={activeAccountId}
                onToggleRun={handleToggleTopRun}
                onStepOnce={() => executeSingleStep()}
                onResetStats={handleResetStats}
                stats={stats}
                perfBuckets={perfBuckets}
                onNavigateTab={setActiveTab}
                onExportZip={handleExportFullZip}
                onExportPatchZip={handleExportUpgradePatchZip}
              />
            )}
          </>
        )}

        {activeTab === 'tenants' && (
          <TenantSaasView
            tenants={tenants}
            setTenants={setTenants}
            saasSettings={saasSettings}
            setSaasSettings={setSaasSettings}
            proxyIpUnitPriceRmb={settings.proxy_ip_unit_price_rmb}
            onUpdateProxyIpUnitPriceRmb={(perIpRmb) =>
              setSettings((prev) => ({ ...prev, proxy_ip_unit_price_rmb: perIpRmb }))
            }
            adminReadyAccountsCount={poolCapacity.availableAccounts}
            adminLikeHCount={poolCapacity.availableLikeH}
            previewTenantId={previewTenantId}
            onSelectPreviewTenant={(tid) => {
              setPreviewTenantId(tid);
              if (tid) {
                const target = tenants.find((x) => x.id === tid);
                if (target) {
                  setSettings((prev) => ({
                    ...prev,
                    max_concurrency: Math.min(prev.max_concurrency, target.maxConcurrency),
                  }));
                }
                setActiveTab('console');
              }
            }}
            onExportFullZip={handleExportFullZip}
            onExportPatchZip={handleExportUpgradePatchZip}
            onOpenVipGuide={() => setActiveTab('guide')}
          />
        )}

        {activeTab === 'accounts' && (
          <AccountPoolView
            accounts={accounts}
            setAccounts={setAccounts}
            settings={settings}
            setSettings={setSettings}
            task={task}
            setTask={setTask}
          />
        )}

        {activeTab === 'comments' && (
          <CommentRiskView
            task={task}
            setTask={setTask}
            settings={settings}
            setSettings={setSettings}
          />
        )}

        {activeTab === 'code' && (
          <CodeRepairHubView
            accounts={accounts}
            task={task}
            settings={settings}
            tenants={tenants}
            saasSettings={saasSettings}
            onExportPatchZip={handleExportUpgradePatchZip}
          />
        )}
      </main>

      {/* Subtle Footer */}
      <footer className="relative z-10 border-t border-orange-500/15 bg-[#0C0809]/95 py-4 px-6 text-xs text-zinc-500">
        <div className="max-w-[1360px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2">
            <EastMoneyLogo size={20} className="shrink-0" />
            <span>东财天枢 · EastMoney Pivot 炽焰曜石旗舰版</span>
          </div>
          {previewTenant && activeTab === 'console' ? (
            <div className="text-zinc-500 font-mono">
              专属云端托管工作台 · 数据独立物理隔离
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('code')}
                className="text-zinc-400 hover:text-orange-100 transition-colors cursor-pointer"
              >
                查看 5 处 Python 源码修复详情
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={handleExportFullZip}
                className="text-[#FF7A18] hover:text-orange-300 font-medium cursor-pointer"
              >
                下载完整运行包 (.zip)
              </button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
