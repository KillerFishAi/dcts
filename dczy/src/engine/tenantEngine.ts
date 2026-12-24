export type SaasPlanTier =
  | 'trial'
  | 'monthly_basic'
  | 'monthly_pro'
  | 'monthly_vip'
  | 'enterprise_vip'
  | 'custom';

export interface SaasPlanPreset {
  tier: SaasPlanTier;
  label: string;
  defaultDays: number;
  maxConcurrency: number;
  maxActiveTasks: number;
  priceLabel: string;
}

export const SAAS_PLAN_PRESETS: Record<SaasPlanTier, SaasPlanPreset> = {
  enterprise_vip: {
    tier: 'enterprise_vip',
    label: '企业独享席位',
    defaultDays: 30,
    maxConcurrency: 16,
    maxActiveTasks: 12,
    priceLabel: '¥10,000 / 月（16核32G独享）',
  },
  trial: {
    tier: 'trial',
    label: '体验卡',
    defaultDays: 3,
    maxConcurrency: 3,
    maxActiveTasks: 2,
    priceLabel: '¥0 / 3天',
  },
  monthly_basic: {
    tier: 'monthly_basic',
    label: '基础月卡',
    defaultDays: 30,
    maxConcurrency: 5,
    maxActiveTasks: 4,
    priceLabel: '¥299 / 月',
  },
  monthly_pro: {
    tier: 'monthly_pro',
    label: '专业月卡',
    defaultDays: 30,
    maxConcurrency: 8,
    maxActiveTasks: 8,
    priceLabel: '¥499 / 月',
  },
  monthly_vip: {
    tier: 'monthly_vip',
    label: '旗舰月卡',
    defaultDays: 30,
    maxConcurrency: 16,
    maxActiveTasks: 12,
    priceLabel: '¥899 / 月',
  },
  custom: {
    tier: 'custom',
    label: '定制套餐',
    defaultDays: 30,
    maxConcurrency: 16,
    maxActiveTasks: 12,
    priceLabel: '自定义',
  },
};

export interface TenantAccount {
  id: string;
  username: string;
  password: string;
  displayName: string;
  planTier: SaasPlanTier;
  planName: string;
  expiresAt: string; // YYYY-MM-DD
  enabled: boolean;
  maxConcurrency: number;
  maxActiveTasks: number;
  activeJobs: number;
  accountsCount: number;
  notes?: string;
  // VIP white-label header & quiet luxury presentation
  vipBrandTitle?: string;
  vipBadgeLabel?: string;
  hideExpiryCountdown?: boolean;
  // Telegram Bot push delivery settings
  telegramEnabled?: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  telegramApiBase?: string;
  telegramProxyUrl?: string;
}

export interface SaasServerSettings {
  listenHost: string;
  port: number;
  adminPassword: string;
  allowPublicSignup: false;
  shareAdminAccountPool: boolean;
}

export const DEFAULT_SAAS_SETTINGS: SaasServerSettings = {
  listenHost: '0.0.0.0',
  port: 8686,
  adminPassword: 'admin888',
  allowPublicSignup: false,
  shareAdminAccountPool: false,
};

export interface EffectiveTenantAccountPool<T extends { username: string; enabled?: boolean }> {
  effectiveAccounts: T[];
  ownCount: number;
  sharedCount: number;
  usingSharedPool: boolean;
}

export function resolveTenantEffectiveAccounts<T extends { username: string; enabled?: boolean }>(
  tenantAccounts: T[],
  adminAccounts: T[],
  shareAdminAccountPool: boolean
): EffectiveTenantAccountPool<T> {
  const ownList = Array.isArray(tenantAccounts) ? tenantAccounts : [];
  if (!shareAdminAccountPool) {
    return {
      effectiveAccounts: [...ownList],
      ownCount: ownList.length,
      sharedCount: 0,
      usingSharedPool: false,
    };
  }
  const seen = new Set(ownList.map((a) => String(a.username || '').trim().toLowerCase()).filter(Boolean));
  const merged: T[] = [...ownList];
  let sharedCount = 0;
  for (const acc of adminAccounts || []) {
    if (acc.enabled === false) continue;
    const key = String(acc.username || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(acc);
    sharedCount += 1;
  }
  return {
    effectiveAccounts: merged,
    ownCount: ownList.length,
    sharedCount,
    usingSharedPool: true,
  };
}

export function formatDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const parts = String(baseIso || '').split('-').map((x) => parseInt(x, 10));
  let base: Date;
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    base = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  } else {
    const now = new Date();
    base = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  base.setUTCDate(base.getUTCDate() + Math.trunc(days));
  const y = base.getUTCFullYear();
  const m = String(base.getUTCMonth() + 1).padStart(2, '0');
  const d = String(base.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTenantDaysRemaining(expiresAt: string, nowIso?: string): number {
  const todayStr = nowIso || formatDateIso(new Date());
  const parseUtc = (iso: string): number => {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const expMs = parseUtc(expiresAt);
  const nowMs = parseUtc(todayStr);
  if (!Number.isFinite(expMs) || !Number.isFinite(nowMs)) return -1;
  return Math.floor((expMs - nowMs) / 86400000);
}

export type TenantStatusCode = 'active' | 'expiring_soon' | 'expired' | 'disabled';

export interface TenantEffectiveStatus {
  code: TenantStatusCode;
  label: string;
  daysRemaining: number;
  canLogin: boolean;
}

export function getTenantEffectiveStatus(
  tenant: TenantAccount,
  nowIso?: string
): TenantEffectiveStatus {
  const daysRemaining = getTenantDaysRemaining(tenant.expiresAt, nowIso);
  if (!tenant.enabled) {
    return {
      code: 'disabled',
      label: '已停用',
      daysRemaining,
      canLogin: false,
    };
  }
  if (daysRemaining < 0) {
    return {
      code: 'expired',
      label: `已到期 (${Math.abs(daysRemaining)}天)`,
      daysRemaining,
      canLogin: false,
    };
  }
  if (daysRemaining <= 3) {
    return {
      code: 'expiring_soon',
      label: daysRemaining === 0 ? '今日到期' : `剩 ${daysRemaining} 天`,
      daysRemaining,
      canLogin: true,
    };
  }
  return {
    code: 'active',
    label: `正常 · 剩 ${daysRemaining} 天`,
    daysRemaining,
    canLogin: true,
  };
}

export function extendTenantDays(
  tenant: TenantAccount,
  addDays: number,
  nowIso?: string
): TenantAccount {
  const todayStr = nowIso || formatDateIso(new Date());
  const rem = getTenantDaysRemaining(tenant.expiresAt, todayStr);
  const base = rem < 0 ? todayStr : tenant.expiresAt;
  return {
    ...tenant,
    enabled: true,
    expiresAt: addDaysIso(base, addDays),
  };
}

export interface TenantLimitCheck {
  allowed: boolean;
  cappedConcurrency: number;
  reason?: string;
}

export function enforceTenantLimits(
  tenant: TenantAccount,
  requestedConcurrency: number,
  runningTasksCount: number,
  nowIso?: string
): TenantLimitCheck {
  const status = getTenantEffectiveStatus(tenant, nowIso);
  if (!status.canLogin) {
    return {
      allowed: false,
      cappedConcurrency: 0,
      reason: !tenant.enabled ? '账号已停用，无法启动任务' : '月卡已到期，请联系续费后使用',
    };
  }
  if (runningTasksCount >= Math.max(1, tenant.maxActiveTasks)) {
    return {
      allowed: false,
      cappedConcurrency: Math.min(Math.max(1, requestedConcurrency), tenant.maxConcurrency),
      reason: `已达套餐上限（最多同时运行 ${tenant.maxActiveTasks} 篇）`,
    };
  }
  const capped = Math.max(1, Math.min(Math.trunc(requestedConcurrency) || 1, tenant.maxConcurrency));
  return {
    allowed: true,
    cappedConcurrency: capped,
  };
}

export interface ClusterTenantCapacity {
  totalTenants: number;
  activeTenants: number;
  expiredOrDisabledTenants: number;
  soldMaxWorkers: number;
  safeHostWorkerBudget: number;
  oversold: boolean;
  peakCpuEstimatePercent: number;
  peakRamEstimateGb: number;
  capacityHint: string;
}

export function evaluateClusterTenantCapacity(
  tenants: TenantAccount[],
  nowIso?: string
): ClusterTenantCapacity {
  const safeHostWorkerBudget = 96; // 16 vCPU / 31 GiB ECS safe Playwright worker ceiling
  let activeTenants = 0;
  let expiredOrDisabledTenants = 0;
  let soldMaxWorkers = 0;

  for (const t of tenants) {
    const st = getTenantEffectiveStatus(t, nowIso);
    if (st.canLogin) {
      activeTenants += 1;
      soldMaxWorkers += Math.max(1, t.maxConcurrency) * Math.max(1, t.maxActiveTasks);
    } else {
      expiredOrDisabledTenants += 1;
    }
  }

  const peakCpuEstimatePercent =
    soldMaxWorkers === 0 ? 3 : Math.min(99, Math.max(5, Math.round(soldMaxWorkers * 0.65)));
  const peakRamEstimateGb =
    soldMaxWorkers === 0 ? 0.5 : Number((0.5 + soldMaxWorkers * 0.22).toFixed(1));
  const oversold = soldMaxWorkers > safeHostWorkerBudget;

  let capacityHint = `余量充足 (已售 ${soldMaxWorkers}/${safeHostWorkerBudget} 并发槽)`;
  if (activeTenants === 0) {
    capacityHint = '暂无启用租户 · 单机可稳定托管 5~8 户';
  } else if (oversold) {
    capacityHint = `峰值已超单机安全上限 (${soldMaxWorkers}/${safeHostWorkerBudget} 槽) · 建议扩容或错峰限流`;
  }

  return {
    totalTenants: tenants.length,
    activeTenants,
    expiredOrDisabledTenants,
    soldMaxWorkers,
    safeHostWorkerBudget,
    oversold,
    peakCpuEstimatePercent,
    peakRamEstimateGb,
    capacityHint,
  };
}

export function buildTenantDeliveryCard(
  tenant: TenantAccount,
  serverOrigin: string,
  shareAdminAccountPool: boolean = false
): string {
  const cleanUrl = (serverOrigin || 'http://你的服务器IP:8686').replace(/\/+$/, '');
  return [
    `【东财天枢 · 云端专属工作台】`,
    `登录地址：${cleanUrl}`,
    `客户账号：${tenant.username}`,
    `登录密码：${tenant.password}`,
    `当前套餐：${tenant.planName}（上限 ${tenant.maxConcurrency}并发 × ${tenant.maxActiveTasks}篇）`,
    `有效期至：${tenant.expiresAt}`,
    shareAdminAccountPool
      ? `账号与代理：已由平台共享提供，登录后粘贴文章链接即可直接运行。`
      : `使用说明：浏览器直接打开即用，无需下载源码或安装环境；到期联系续费。`,
  ].join('\n');
}

export function createInitialTenants(todayIso?: string): TenantAccount[] {
  const base = todayIso || formatDateIso(new Date());
  return [
    {
      id: 'ten-1',
      username: 'zmt_zhang',
      password: 'Zm882190',
      displayName: '财经老张自媒体',
      planTier: 'monthly_basic',
      planName: '基础月卡',
      expiresAt: addDaysIso(base, 25),
      enabled: true,
      maxConcurrency: 5,
      maxActiveTasks: 4,
      activeJobs: 2,
      accountsCount: 45,
      notes: '首月付费客户 · 自带天启代理',
    },
    {
      id: 'ten-2',
      username: 'studio_vip',
      password: 'Vip99412',
      displayName: '量化投研工作室',
      planTier: 'enterprise_vip',
      planName: '企业独享席位',
      expiresAt: addDaysIso(base, 28),
      enabled: true,
      maxConcurrency: 8,
      maxActiveTasks: 8,
      activeJobs: 4,
      accountsCount: 120,
      notes: '独享尊享席位 · 专线保障 + Telegram 战报自动推送',
      vipBrandTitle: '量化投研 · 专属云端中枢',
      vipBadgeLabel: '企业独享席位',
      hideExpiryCountdown: true,
      telegramEnabled: false,
      telegramBotToken: '',
      telegramChatId: '',
      telegramApiBase: 'https://api.telegram.org',
      telegramProxyUrl: '',
    },
    {
      id: 'ten-3',
      username: 'trial_lin',
      password: 'Tr102938',
      displayName: '林先生试用',
      planTier: 'trial',
      planName: '体验卡',
      expiresAt: addDaysIso(base, 2),
      enabled: true,
      maxConcurrency: 3,
      maxActiveTasks: 2,
      activeJobs: 0,
      accountsCount: 12,
      notes: '3天意向试用，待转化月卡',
    },
    {
      id: 'ten-4',
      username: 'expired_chen',
      password: 'Ch667788',
      displayName: '陈先生 (已到期)',
      planTier: 'monthly_basic',
      planName: '基础月卡',
      expiresAt: addDaysIso(base, -3),
      enabled: true,
      maxConcurrency: 5,
      maxActiveTasks: 4,
      activeJobs: 0,
      accountsCount: 30,
      notes: '已自动锁停，续费+30天即恢复',
    },
  ];
}

export function extractCleanArticleUrl(rawInput: string): string {
  const s = String(rawInput || '').trim();
  if (!s) return '';
  const m = s.match(/https?:\/\/[^\s"'<>]*eastmoney\.com\/news\/\d+(?:\.html)?[^\s"'<>]*/i);
  if (m) return m[0];
  const digitsOnly = s.match(/(\d{15,30})/);
  if (digitsOnly && !s.includes('http')) {
    return `https://caifuhao.eastmoney.com/news/${digitsOnly[1]}`;
  }
  return s;
}

/**
 * Extracts 1 or multiple unique EastMoney Caifuhao article URLs from pasted text
 * (supports multi-line links, WeChat/App share paragraphs, or bare 15-30 digit article IDs).
 */
export function extractAllCleanArticleUrls(rawInput: string): string[] {
  const raw = String(rawInput || '')
    .replace(/\\n/g, '\n')
    .replace(/(https?:\/\/)/gi, ' $1')
    .trim();
  if (!raw) return [];

  const seenIds = new Set<string>();
  const results: string[] = [];

  const urlRegex = /https?:\/\/[^\s"'<>，。；、！【】[\]()]*eastmoney\.com\/news\/(\d{10,30})(?:\.html)?[^\s"'<>，。；、！【】[\]()]*/gi;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(raw)) !== null) {
    const id = match[1];
    if (!seenIds.has(id)) {
      seenIds.add(id);
      results.push(match[0]);
    }
  }

  // Also check lines/tokens for bare 15-30 digit article IDs that weren't part of full URLs
  const stripped = raw.replace(urlRegex, ' ');
  const bareIdRegex = /\b(\d{16,28})\b/g;
  let idMatch: RegExpExecArray | null;
  while ((idMatch = bareIdRegex.exec(stripped)) !== null) {
    const id = idMatch[1];
    if (!seenIds.has(id)) {
      seenIds.add(id);
      results.push(`https://caifuhao.eastmoney.com/news/${id}`);
    }
  }

  return results;
}

export type TenantCommentPresetKey = 'market_review' | 'tech_sector' | 'value_long' | 'warm_interact';

export interface TenantCommentPresetPack {
  key: TenantCommentPresetKey;
  label: string;
  tag: string;
  comments: string[];
}

export const TENANT_COMMENT_PRESETS: TenantCommentPresetPack[] = [
  {
    key: 'market_review',
    label: '盘面复盘',
    tag: '大盘/情绪/节奏',
    comments: [
      '今天这个量能配合得挺关键，缩量回踩不破支撑，后面还是看资金回流力度。',
      '复盘思路很清晰，现在确实是重结构轻指数的阶段，耐心等右侧确认信号。',
      '涨多了正常消化获利盘，只要主线逻辑没证伪，分歧反而是观察承接的好窗口。',
      '盘中分时承接其实不算弱，尾盘有不少资金提前拿先手，明天看持续性。',
      '现在最怕追高一日游，按博主说的盯住核心均线做低吸确实稳妥很多。',
      '情绪退潮期控制好仓位最重要，留得青山在，等下一轮主升共振再加码。',
      '北向和主力流向拆解得很透，这种有数据支撑的复盘比单纯喊多空靠谱多了。',
      '节奏踩准比选股还难，这篇把支撑位和防守线都讲明白了，先收藏慢慢看。',
    ],
  },
  {
    key: 'tech_sector',
    label: '科技赛道',
    tag: '半导体/AI/算力',
    comments: [
      '算力和半导体调整了一段时间，产业订单逻辑没变，主要看下周资金愿不愿意回流。',
      '硬科技这条线今年反复活跃，短期波动正常，重点还是看业绩能兑现的龙头。',
      '国产替代叠加AI应用落地，中期的景气度拐点越来越清晰了，值得持续跟踪。',
      '消费电子和PCB上游排产最近确实在回暖，机构调仓迹象挺明显的。',
      '科技股弹性大但渣男属性也强，不追一致高潮，等缩量回踩十日线更舒服。',
      '光模块和服务器订单能见度还是高，等这波估值消化完应该还有表现机会。',
      '设备端和材料端逻辑最硬，下游扩产只要不停，业绩底气就在。',
      '智能制造和机器人这块催化不少，选有真实客户定点的小票弹性可能更好。',
    ],
  },
  {
    key: 'value_long',
    label: '价值长线',
    tag: '高股息/基本面',
    comments: [
      '现金流和分红率摆在那，震荡市里拿住高股息底仓心态真的稳很多。',
      '好公司也要有好价格，趁市场情绪不高的时候分批建仓，时间会给回报。',
      '财报那几个核心指标拆得很细，ROE和自由现金流连续改善才是硬道理。',
      '短期股价受情绪影响，拉长到一两年维度看还是企业盈利增速说了算。',
      '估值已经回到历史偏低分位了，向下空间有限，适合用定投思维慢慢攒筹码。',
      '行业集中度提升对龙头是长期利好，熬过周期底部就能看到利润释放。',
      '少折腾短线追涨杀跌，挑两三家护城河深的龙头拿住，跑赢大多数人了。',
      '深度好文，没有浮躁的噱头，全是从产业链和财报出发的干货分析。',
    ],
  },
  {
    key: 'warm_interact',
    label: '互动暖场',
    tag: '通用干货点赞',
    comments: [
      '分析得有理有据，每天坚持看博主的复盘，少踩了不少坑，感谢分享！',
      '逻辑梳理得非常清楚，看完心里有底多了，点赞支持一下。',
      '干货满满的一篇，观点很客观不模棱两可，已经转发给身边股友了。',
      '这种实打实讲逻辑的帖子在财富号太难得了，持续关注博主更新！',
      '说得很中肯，不盲目看多也不刻意制造恐慌，理性投资才是长久之道。',
      '先赞后看养成习惯，每次关键节点博主的提示都很及时。',
      '视角很独到，把大家都忽略的细节挖出来了，受教了！',
      '思路打开了，准备按文里的框架再去翻翻相关公司的公告验证一下。',
    ],
  },
];

export function pickTenantPresetComments(
  key: TenantCommentPresetKey,
  count: number = 6,
  offsetSeed: number = 0
): string[] {
  const pack = TENANT_COMMENT_PRESETS.find((p) => p.key === key) || TENANT_COMMENT_PRESETS[0];
  const pool = pack.comments;
  if (pool.length === 0) return [];
  const take = Math.max(1, Math.min(pool.length, Math.trunc(count) || 6));
  const start = Math.abs(Math.trunc(offsetSeed)) % pool.length;
  const picked: string[] = [];
  for (let i = 0; i < take; i++) {
    picked.push(pool[(start + i) % pool.length]);
  }
  return picked;
}

export interface TenantJobReportSource {
  id: string;
  title?: string;
  url: string;
  resolved_url_id?: string;
  modes: ('click' | 'like' | 'comment')[];
  status: string;
  target_clicks: number;
  completed_clicks: number;
  target_likes: number;
  completed_likes: number;
  target_comments: number;
  completed_comments: number;
  observed_read_start?: number | null;
  observed_read_current?: number | null;
  created_at?: string;
}

export function buildTenantJobReportText(job: TenantJobReportSource): string {
  const statusCn: Record<string, string> = {
    completed: '已达标完结',
    running: '正在执行中',
    queued: '排队待启动',
    pending: '排队待启动',
    paused: '已暂停',
    stopped: '已停止',
  };
  const modes = Array.isArray(job.modes) && job.modes.length > 0 ? job.modes : ['click'];
  const urlId = job.resolved_url_id || (job.url.match(/\/news\/(\d+)/)?.[1] ?? '');
  const cleanUrl = urlId ? `https://caifuhao.eastmoney.com/news/${urlId}` : job.url;
  const titleTxt = (job.title || '').trim() || (urlId ? `财富号文章 #${urlId.slice(-8)}` : '财富号文章');

  const lines: string[] = [
    `【东财天枢 · 任务执行战报】`,
    `文章标题：${titleTxt}`,
    `原文链接：${cleanUrl}`,
    `当前状态：${statusCn[job.status] || job.status}${job.created_at ? `（创建于 ${job.created_at}）` : ''}`,
  ];

  const metricParts: string[] = [];
  if (modes.includes('click')) {
    metricParts.push(`有效阅读 ${job.completed_clicks}/${job.target_clicks}`);
  }
  if (modes.includes('like')) {
    metricParts.push(`点赞互动 ${job.completed_likes}/${job.target_likes}`);
  }
  if (modes.includes('comment')) {
    metricParts.push(`精选评论 ${job.completed_comments}/${job.target_comments}`);
  }
  if (metricParts.length > 0) {
    lines.push(`执行明细：${metricParts.join(' ｜ ')}`);
  }

  if (
    typeof job.observed_read_start === 'number' &&
    typeof job.observed_read_current === 'number'
  ) {
    const delta = job.observed_read_current - job.observed_read_start;
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    lines.push(`公开阅读：${job.observed_read_start} → ${job.observed_read_current}（净增 ${sign}）`);
  }

  return lines.join('\n');
}

export function buildTenantBatchReportText(jobs: TenantJobReportSource[]): string {
  if (!Array.isArray(jobs) || jobs.length === 0) {
    return '暂无可导出的任务战报';
  }
  const totalClicks = jobs.reduce((acc, j) => acc + (Number(j.completed_clicks) || 0), 0);
  const totalLikes = jobs.reduce((acc, j) => acc + (Number(j.completed_likes) || 0), 0);
  const totalComments = jobs.reduce((acc, j) => acc + (Number(j.completed_comments) || 0), 0);
  const header = [
    `【东财天枢 · 批量结单汇总战报（共 ${jobs.length} 篇）】`,
    `累计完成：阅读 +${totalClicks} ｜ 点赞 +${totalLikes} ｜ 评论 +${totalComments}`,
    `----------------------------------------`,
  ].join('\n');

  const body = jobs
    .map((j, idx) => {
      const urlId = j.resolved_url_id || (j.url.match(/\/news\/(\d+)/)?.[1] ?? '');
      const titleTxt = (j.title || '').trim() || (urlId ? `文章 #${urlId.slice(-8)}` : j.id);
      const parts: string[] = [];
      if (j.modes.includes('click')) parts.push(`阅 ${j.completed_clicks}/${j.target_clicks}`);
      if (j.modes.includes('like')) parts.push(`赞 ${j.completed_likes}/${j.target_likes}`);
      if (j.modes.includes('comment')) parts.push(`评 ${j.completed_comments}/${j.target_comments}`);
      return `${idx + 1}. ${titleTxt}（${parts.join(' · ')}）\n   ${urlId ? `https://caifuhao.eastmoney.com/news/${urlId}` : j.url}`;
    })
    .join('\n');

  return `${header}\n${body}`;
}

export interface PacingScheduleResult {
  mode: 'fast' | 'smooth';
  durationMinutes: number;
  perWorkerDelaySec: number;
  clicksPerMinute: number;
  recommendedConcurrency: number;
  summaryText: string;
}

/**
 * Computes natural smooth-pacing timing so targetClicks spreads evenly across durationMinutes
 * with organic per-worker intervals, while avoiding unnecessary browser slot overhead.
 */
export function computeNaturalPacingPlan(
  targetClicks: number,
  durationMinutes: number,
  maxConcurrency: number,
  mode: 'fast' | 'smooth' = 'fast'
): PacingScheduleResult {
  const clicks = Math.max(1, Math.trunc(Number(targetClicks) || 1));
  const maxConc = Math.max(1, Math.trunc(Number(maxConcurrency) || 3));
  const durMin = Math.max(5, Math.min(1440, Math.trunc(Number(durationMinutes) || 60)));

  if (mode !== 'smooth') {
    const estCpm = Math.max(6, Math.round(maxConc * 8));
    return {
      mode: 'fast',
      durationMinutes: 0,
      perWorkerDelaySec: 0,
      clicksPerMinute: estCpm,
      recommendedConcurrency: maxConc,
      summaryText: `极速直达 · 约 ${estCpm} 次/分钟`,
    };
  }

  const clicksPerMinute = Number((clicks / durMin).toFixed(1));
  // Each smooth worker comfortably serves ~4~6 reads/min; cap active workers needed so we don't waste slots or short-TTL IPs
  const idealWorkers = Math.max(1, Math.min(maxConc, Math.ceil(clicksPerMinute / 4)));
  const totalSec = durMin * 60;
  // Average browser read takes ~6s; subtract baseline execution time to get sleep interval per worker
  const rawPerWorkerInterval = (totalSec / clicks) * idealWorkers - 6;
  const perWorkerDelaySec = Number(Math.max(1.0, Math.min(600, rawPerWorkerInterval)).toFixed(1));
  const durLabel = durMin >= 60 && durMin % 60 === 0 ? `${durMin / 60} 小时` : `${durMin} 分钟`;

  return {
    mode: 'smooth',
    durationMinutes: durMin,
    perWorkerDelaySec,
    clicksPerMinute,
    recommendedConcurrency: idealWorkers,
    summaryText: `匀速自然投放 · ${durLabel}释放（约 ${clicksPerMinute} 次/分 · 自动缩容至 ${idealWorkers} 线程）`,
  };
}

/**
 * Parses a scheduled start specification into epoch milliseconds.
 * Prefers unambiguous epoch timestamp (scheduledStartTs in seconds or ms) when supplied,
 * otherwise parses local "YYYY-MM-DDTHH:MM[:SS]" reliably in local time or ISO strings with offset.
 */
export function parseScheduledStartMs(
  scheduledStartAt?: string | null,
  scheduledStartTs?: number | null
): number | null {
  if (typeof scheduledStartTs === 'number' && Number.isFinite(scheduledStartTs) && scheduledStartTs > 0) {
    return scheduledStartTs > 1e11 ? scheduledStartTs : Math.round(scheduledStartTs * 1000);
  }
  const raw = String(scheduledStartAt || '').trim();
  if (!raw) return null;
  // Explicit naive local datetime (from <input type="datetime-local">): YYYY-MM-DDTHH:MM[:SS]
  const localMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (localMatch) {
    const dt = new Date(
      Number(localMatch[1]),
      Number(localMatch[2]) - 1,
      Number(localMatch[3]),
      Number(localMatch[4]),
      Number(localMatch[5]),
      Number(localMatch[6] || 0),
      0
    );
    const ms = dt.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Evaluates whether a scheduled job's start timestamp is due.
 * Empty timestamps are immediately due; malformed non-empty timestamps return false (fail-safe, never fire prematurely).
 */
export function isScheduledJobDue(
  scheduledStartAt?: string | null,
  nowMs: number = Date.now(),
  scheduledStartTs?: number | null
): boolean {
  const hasTs = typeof scheduledStartTs === 'number' && Number.isFinite(scheduledStartTs) && scheduledStartTs > 0;
  const raw = String(scheduledStartAt || '').trim();
  if (!hasTs && !raw) return true;
  const targetMs = parseScheduledStartMs(raw, scheduledStartTs);
  if (targetMs === null) return false;
  return targetMs <= nowMs;
}

export function formatScheduledStartLabel(
  scheduledStartAt?: string | null,
  nowMs: number = Date.now(),
  scheduledStartTs?: number | null
): string {
  const raw = String(scheduledStartAt || '').trim();
  const parsed = parseScheduledStartMs(raw, scheduledStartTs);
  if (parsed === null) return raw;
  const d = new Date(parsed);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const diffMin = Math.ceil((parsed - nowMs) / 60000);
  const nowDate = new Date(nowMs);
  const sameDay =
    d.getFullYear() === nowDate.getFullYear() &&
    d.getMonth() === nowDate.getMonth() &&
    d.getDate() === nowDate.getDate();
  const dayPrefix = sameDay ? '今日' : `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (diffMin <= 0) return `已到点 (${dayPrefix} ${hhmm})`;
  if (diffMin < 60) return `${dayPrefix} ${hhmm} 开跑（约 ${diffMin} 分钟后）`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return `${dayPrefix} ${hhmm} 开跑（约 ${hrs}小时${rem > 0 ? `${rem}分` : ''}后）`;
}

export function isEnterpriseVipTenant(tenant: TenantAccount): boolean {
  return (
    tenant.planTier === 'enterprise_vip' ||
    Boolean(tenant.vipBrandTitle && tenant.vipBrandTitle.trim()) ||
    Boolean(tenant.vipBadgeLabel && tenant.vipBadgeLabel.trim())
  );
}

/**
 * Formats a clean HTML Telegram Bot message for completed jobs (zero internal secrets/cookies).
 */
export function buildTelegramJobReportHtml(
  job: TenantJobReportSource & {
    pacing_mode?: 'fast' | 'smooth';
    pacing_duration_minutes?: number;
  },
  brandTitle: string = '东财天枢 · PIVOT'
): string {
  const esc = (s: string) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const urlId = job.resolved_url_id || (job.url.match(/\/news\/(\d+)/)?.[1] ?? '');
  const cleanUrl = urlId ? `https://caifuhao.eastmoney.com/news/${urlId}` : job.url;
  const titleTxt = (job.title || '').trim() || (urlId ? `财富号文章 #${urlId.slice(-8)}` : '财富号文章');
  const modes = Array.isArray(job.modes) && job.modes.length > 0 ? job.modes : ['click'];
  const metrics: string[] = [];
  if (modes.includes('click')) metrics.push(`阅读 <b>${job.completed_clicks}/${job.target_clicks}</b>`);
  if (modes.includes('like')) metrics.push(`点赞 <b>${job.completed_likes}/${job.target_likes}</b>`);
  if (modes.includes('comment')) metrics.push(`评论 <b>${job.completed_comments}/${job.target_comments}</b>`);

  const lines = [
    `🔥 <b>${esc(brandTitle)} · 结单战报</b>`,
    `📌 <b>${esc(titleTxt)}</b>`,
    `📊 执行达成：${metrics.join(' ｜ ')}`,
  ];
  if (job.pacing_mode === 'smooth' && job.pacing_duration_minutes) {
    lines.push(`🌊 投放节奏：匀速自然投放（${job.pacing_duration_minutes} 分钟曲线）`);
  }
  if (
    typeof job.observed_read_start === 'number' &&
    typeof job.observed_read_current === 'number'
  ) {
    const delta = job.observed_read_current - job.observed_read_start;
    lines.push(
      `📈 公开阅读：${job.observed_read_start} → <b>${job.observed_read_current}</b>（净增 <b>${delta >= 0 ? `+${delta}` : delta}</b>）`
    );
  }
  lines.push(`🔗 原文链接：${esc(cleanUrl)}`);
  return lines.join('\n');
}

export interface JobPredictionInput {
  url: string;
  batchUrlCount?: number;
  modes: ('click' | 'like' | 'comment')[];
  targetClicks: number;
  targetLikes: number;
  targetComments: number;
  concurrency: number;
  hasProxyApi: boolean;
  platformManagedProxy?: boolean;
  readyAccountsCount: number;
  availableLikeH: number;
  dailyCommentLimit: number;
  tenant: TenantAccount;
  runningJobsCount: number;
  autoConcurrency?: boolean;
  proxyQpsLimit?: number;
  activePostCount?: number;
  globalThrottled?: boolean;
  nowIso?: string;
}

export interface JobPredictionResult {
  status: 'ready' | 'warn' | 'blocked';
  headline: string;
  detail: string;
  estimatedMinutes: number;
  requiredAccounts: number;
  allocatedConcurrency: number;
  canStartNow: boolean;
  canQueue: boolean;
  immediateStartCount: number;
  autoQueuedCount: number;
}

export function predictTenantJobOutcome(input: JobPredictionInput): JobPredictionResult {
  const allUrls = extractAllCleanArticleUrls(input.url);
  const batchCount = Math.max(allUrls.length, input.batchUrlCount || 0);
  const cleanUrl = allUrls[0] || extractCleanArticleUrl(input.url);
  const urlMatch = cleanUrl.match(/\/news\/(\d+)/);
  const modes = input.modes.length > 0 ? input.modes : (['click'] as ('click' | 'like' | 'comment')[]);
  const needClick = modes.includes('click');
  const needLike = modes.includes('like');
  const needComment = modes.includes('comment');

  const limitCheck = enforceTenantLimits(
    input.tenant,
    input.concurrency,
    input.runningJobsCount,
    input.nowIso
  );

  const reqClicks = needClick ? Math.max(1, input.targetClicks) : 0;
  const reqLikes = needLike ? Math.max(1, input.targetLikes) : 0;
  const reqComments = needComment ? Math.max(1, input.targetComments) : 0;

  const needAccountsForComments =
    reqComments > 0 ? Math.ceil(reqComments / Math.max(1, input.dailyCommentLimit)) : 0;
  const requiredAccounts = Math.max(reqLikes, needAccountsForComments);

  const effConc = Math.max(1, Math.min(input.concurrency, input.tenant.maxConcurrency));
  const clickMins = reqClicks > 0 ? (reqClicks * 5) / (effConc * 60) : 0;
  const likeMins = reqLikes > 0 ? (reqLikes * 1.2) / 60 : 0;
  const commentMins = reqComments > 0 ? reqComments * 0.45 : 0;
  const estimatedMinutes = Math.max(1, Math.ceil(Math.max(clickMins, likeMins, commentMins)));

  const actionParts: string[] = [];
  if (reqClicks > 0) actionParts.push(`阅读 +${reqClicks}`);
  if (reqLikes > 0) actionParts.push(`点赞 +${reqLikes}`);
  if (reqComments > 0) actionParts.push(`评论 +${reqComments}`);
  const summaryText = actionParts.join(' · ') || '未选任务';

  const freeSlots = Math.max(0, Math.max(1, input.tenant.maxActiveTasks) - input.runningJobsCount);
  const effectivePosts = Math.max(1, batchCount);
  const immediateStartCount = Math.min(freeSlots, effectivePosts);
  const autoQueuedCount = Math.max(0, effectivePosts - immediateStartCount);

  const statusCheck = getTenantEffectiveStatus(input.tenant, input.nowIso);
  if (!statusCheck.canLogin) {
    return {
      status: 'blocked',
      headline: !input.tenant.enabled ? '账号已停用，暂停下单' : '月卡已到期，请联系续费后使用',
      detail: '续费或启用后即可恢复提交与运行任务',
      estimatedMinutes: 0,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: false,
      canQueue: false,
      immediateStartCount: 0,
      autoQueuedCount: 0,
    };
  }

  if (!urlMatch) {
    return {
      status: 'warn',
      headline: '粘贴财富号文章链接即可开始（支持一次粘贴多篇）',
      detail: `当前目标：${summaryText} · 智能分配 ${effConc}线程/篇 · 单篇预计约 ${estimatedMinutes} 分钟`,
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: false,
      canQueue: false,
      immediateStartCount: 0,
      autoQueuedCount: 0,
    };
  }

  if (needClick && !input.platformManagedProxy && !input.hasProxyApi) {
    return {
      status: 'warn',
      headline: '请先配置动态代理提取链接',
      detail: '刷阅读需要动态代理 IP，配置一次后后续自动复用',
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: false,
      canQueue: true,
      immediateStartCount: 0,
      autoQueuedCount: effectivePosts,
    };
  }

  if (reqLikes > input.availableLikeH) {
    return {
      status: 'warn',
      headline: `可用点赞账号不足（单篇需 ${reqLikes} 个，当前 ${input.availableLikeH} 个）`,
      detail: '建议调低点赞数或补充可用账号，避免执行到一半中断',
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: true,
      canQueue: true,
      immediateStartCount,
      autoQueuedCount,
    };
  }

  if (requiredAccounts > 0 && input.readyAccountsCount < requiredAccounts) {
    return {
      status: 'warn',
      headline: `账号余量偏紧（单篇需 ${requiredAccounts} 个，当前就绪 ${input.readyAccountsCount} 个）`,
      detail: '可先提交自动排队接力，或调低点赞/评论目标数',
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: true,
      canQueue: true,
      immediateStartCount,
      autoQueuedCount,
    };
  }

  if (!limitCheck.allowed) {
    return {
      status: 'warn',
      headline: `当前满槽运行中 (${input.runningJobsCount}/${input.tenant.maxActiveTasks} 篇) · 提交后将自动排队接力`,
      detail: `无需等待，直接点「排队自动接力」即可入列，前序文章跑完自动开跑`,
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: false,
      canQueue: true,
      immediateStartCount: 0,
      autoQueuedCount: effectivePosts,
    };
  }

  const accDesc =
    requiredAccounts > 0
      ? `需号约 ${requiredAccounts} 个 (池余 ${input.readyAccountsCount} ✅)`
      : '纯代理模式(不耗号 ✅)';
  const concDesc =
    input.autoConcurrency !== false
      ? `智能分配 ${effConc}线程/篇${input.globalThrottled ? '(全局防429排队)' : ''}`
      : `${effConc}线程/篇`;

  if (batchCount > 1) {
    const relayDesc =
      autoQueuedCount > 0
        ? `立即开跑 ${immediateStartCount} 篇 + ${autoQueuedCount} 篇满槽自动接力`
        : `${batchCount} 篇将全部立即并发开跑`;
    return {
      status: 'ready',
      headline: `✅ 已识别 ${batchCount} 篇文章：${relayDesc}`,
      detail: `每篇执行 ${summaryText} · ${concDesc} · ${accDesc} · 单篇约 ${estimatedMinutes} 分钟`,
      estimatedMinutes,
      requiredAccounts,
      allocatedConcurrency: effConc,
      canStartNow: true,
      canQueue: true,
      immediateStartCount,
      autoQueuedCount,
    };
  }

  return {
    status: 'ready',
    headline: `✅ 预判就绪：将执行 ${summaryText}`,
    detail: `文章 ${urlMatch[1].slice(-8)} · ${concDesc} · ${accDesc} · 约 ${estimatedMinutes} 分钟完成`,
    estimatedMinutes,
    requiredAccounts,
    allocatedConcurrency: effConc,
    canStartNow: true,
    canQueue: true,
    immediateStartCount: 1,
    autoQueuedCount: 0,
  };
}


