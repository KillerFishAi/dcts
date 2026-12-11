import { AccountItem, STALE_LOGIN_COOKIE_KEYS, cleanRedundantLoginCookies } from './eastmoneyEngine';

export type FieldHealthStatus = 'ok' | 'warn' | 'expired' | 'missing';
export type AccountHealthGrade = 'healthy' | 'warning' | 'expired' | 'missing';

export type AccountProblemCategory =
  | 'stale_cookie'
  | 'missing_deviceid'
  | 'duplicate_h'
  | 'missing_h'
  | 'expired_cookie'
  | 'unharvested_new';

export const ACCOUNT_PROBLEM_LABELS: Record<AccountProblemCategory, string> = {
  stale_cookie: '冗余临时 Cookie',
  missing_deviceid: '缺 deviceid/like_deviceid',
  duplicate_h: '跨号重复 h',
  missing_h: '缺独立 h',
  expired_cookie: 'Cookie 过期/失效',
  unharvested_new: '未抓包新号',
};

export interface OnlineAccountProbeResult {
  status: 'valid' | 'expired' | 'network_error';
  detail?: string;
  latencyMs?: number;
}

export interface AccountFieldCheck {
  status: FieldHealthStatus;
  label: string;
  detail: string;
}

export interface AccountHealthItem {
  accountId: string;
  username: string;
  enabled: boolean;
  grade: AccountHealthGrade;
  score: number;
  canComment: boolean;
  canLike: boolean;
  cookieCheck: AccountFieldCheck;
  hCheck: AccountFieldCheck;
  deviceIdCheck: AccountFieldCheck;
  likeDeviceIdCheck: AccountFieldCheck;
  onlineStatus: 'local_only' | 'valid' | 'expired' | 'network_error';
  problemCategories: AccountProblemCategory[];
  staleKeyCount: number;
  issues: string[];
  suggestion: string;
}

export interface AccountPoolHealthReport {
  checkedAt: string;
  mode: 'local' | 'live';
  total: number;
  healthyCount: number;
  warningCount: number;
  expiredCount: number;
  missingCount: number;
  canLikeCount: number;
  canCommentCount: number;
  duplicateHCount: number;
  staleCookieCount: number;
  missingDeviceIdCount: number;
  missingHCount: number;
  unharvestedNewCount: number;
  categoryCounts: Record<AccountProblemCategory, number>;
  missingHUsernames: string[];
  expiredReloginUsernames: string[];
  unharvestedNewUsernames: string[];
  healthScore: number;
  items: AccountHealthItem[];
}

export interface AccountRepairSummary {
  cleanedCookieAccounts: number;
  removedCookieKeys: number;
  filledDeviceIdCount: number;
  filledLikeDeviceIdCount: number;
  clearedDuplicateHCount: number;
  disabledExpiredCount: number;
  disabledUnharvestedCount: number;
  scoreBefore: number;
  scoreAfter: number;
  healthyBefore: number;
  healthyAfter: number;
  missingHTargets: string[];
  expiredReloginTargets: string[];
  unharvestedNewTargets: string[];
}

export interface AccountRepairResult {
  updatedAccounts: AccountItem[];
  beforeReport: AccountPoolHealthReport;
  afterReport: AccountPoolHealthReport;
  summary: AccountRepairSummary;
}

export const DEFAULT_COMMENT_DEVICE_ID = '12dkmnjhbgtyhjko';
export const DEFAULT_LIKE_DEVICE_ID = '35dkmnjhbgtyhjko';

const DEFAULT_COMMENT_DEVICE_IDS = new Set([DEFAULT_COMMENT_DEVICE_ID]);
const DEFAULT_LIKE_DEVICE_IDS = new Set([DEFAULT_LIKE_DEVICE_ID]);
const PLACEHOLDER_H_VALUES = new Set([
  '90b7a8d5b8cc464806ef9032f5c308e2',
  'h_ready_verified',
  'your_h_here',
]);
const PLACEHOLDER_COOKIE_VALUES = new Set(['ready', 'test', 'demo', 'placeholder', 'none', 'null']);

function extractCookieValue(cookie: string, key: string): string {
  const re = new RegExp(`(?:^|;\\s*)${key}=([^;\\s]+)`, 'i');
  const m = (cookie || '').match(re);
  return m && m[1] ? m[1].trim() : '';
}

function findStaleCookieKeys(cookie: string): string[] {
  if (!cookie) return [];
  const found: string[] = [];
  for (const seg of cookie.split(';')) {
    const trimmed = seg.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim();
    if (STALE_LOGIN_COOKIE_KEYS.has(k) || (k === 'sid' && v === '')) {
      found.push(k);
    }
  }
  return found;
}

function isPlaceholderToken(val: string): boolean {
  const lower = (val || '').trim().toLowerCase();
  if (!lower) return true;
  if (PLACEHOLDER_COOKIE_VALUES.has(lower)) return true;
  if (lower.startsWith('your_') || lower.includes('expired') || lower.includes('invalid')) {
    return true;
  }
  return false;
}

/**
 * Inspects a single EastMoney account across 4 credential dimensions and 6 problem categories:
 * stale_cookie, missing_deviceid, duplicate_h, missing_h, expired_cookie, unharvested_new.
 */
export function inspectAccountHealth(
  account: AccountItem,
  allAccounts: AccountItem[],
  dailyCommentLimit: number = 5,
  onlineProbe?: OnlineAccountProbeResult
): AccountHealthItem {
  const issues: string[] = [];
  const problemSet = new Set<AccountProblemCategory>();
  let score = 100;

  const cookieStr = (account.cookie || '').trim();
  const ctVal = extractCookieValue(cookieStr, 'ct');
  const utVal = extractCookieValue(cookieStr, 'ut');
  const staleKeys = findStaleCookieKeys(cookieStr);

  if (staleKeys.length > 0) {
    problemSet.add('stale_cookie');
  }

  // Count duplicate ct and h across pool
  const dupCtCount =
    ctVal && ctVal.length >= 8
      ? allAccounts.filter(
          (a) => a.username !== account.username && extractCookieValue(a.cookie || '', 'ct') === ctVal
        ).length
      : 0;

  const hVal = (account.h || '').trim();
  const dupHCount =
    hVal.length >= 8
      ? allAccounts.filter((a) => a.username !== account.username && (a.h || '').trim() === hVal).length
      : 0;

  // 1. Cookie (ct/ut) + online expiry check
  let cookieCheck: AccountFieldCheck;
  let onlineStatus: AccountHealthItem['onlineStatus'] = 'local_only';

  if (onlineProbe) {
    onlineStatus = onlineProbe.status;
  }

  if (account.status === 'pending_harvest' || (!cookieStr && !ctVal && !utVal)) {
    cookieCheck = {
      status: 'missing',
      label: '未提取',
      detail: '尚未提取 Cookie (ct/ut)，无法点赞或评论',
    };
    problemSet.add('unharvested_new');
    issues.push('Cookie 未提取（未抓包新号，缺少 ct 与 ut）');
    score -= 60;
  } else if (onlineProbe?.status === 'expired' || account.status === 'invalid_auth') {
    cookieCheck = {
      status: 'expired',
      label: '已过期',
      detail: onlineProbe?.detail || '东财登录态已失效，需重新登录抓包更新 Cookie',
    };
    problemSet.add('expired_cookie');
    issues.push(`Cookie 登录态已过期${onlineProbe?.detail ? `（${onlineProbe.detail}）` : ''}`);
    score -= 65;
  } else if (!ctVal || !utVal) {
    const missingParts = [!ctVal ? 'ct' : '', !utVal ? 'ut' : ''].filter(Boolean).join('/');
    cookieCheck = {
      status: 'expired',
      label: `缺 ${missingParts}`,
      detail: `Cookie 缺少关键登录字段 ${missingParts}，视为失效`,
    };
    problemSet.add('expired_cookie');
    issues.push(`Cookie 缺少 ${missingParts} 字段`);
    score -= 55;
  } else if (isPlaceholderToken(ctVal) || isPlaceholderToken(utVal) || ctVal.length < 6 || utVal.length < 6) {
    cookieCheck = {
      status: 'expired',
      label: '无效/占位',
      detail: 'ct/ut 长度异常或为占位值，需重新登录提取真实凭证',
    };
    problemSet.add('expired_cookie');
    issues.push('Cookie (ct/ut) 为无效或过期占位凭证');
    score -= 55;
  } else if (dupCtCount > 0) {
    cookieCheck = {
      status: 'warn',
      label: '重复 Cookie',
      detail: `与池内其他 ${dupCtCount} 个账号共用相同 ct，容易触发关联风控`,
    };
    issues.push(`Cookie (ct) 与其他 ${dupCtCount} 个账号重复`);
    score -= 25;
  } else if (staleKeys.length > 0) {
    cookieCheck = {
      status: 'warn',
      label: '含冗余字段',
      detail: `ct/ut 有效，但包含 ${staleKeys.length} 项冗余临时字段（可一键清洗）`,
    };
    issues.push(`Cookie 含 ${staleKeys.length} 项冗余临时字段`);
    score -= 8;
  } else if (onlineProbe?.status === 'network_error') {
    cookieCheck = {
      status: 'warn',
      label: '网络待复测',
      detail: onlineProbe.detail || '本地 ct/ut 完整，但在线探测超时（未判定失效）',
    };
    issues.push('在线登录态探测网络超时');
    score -= 10;
  } else {
    cookieCheck = {
      status: 'ok',
      label: onlineProbe?.status === 'valid' ? '在线有效' : '格式有效',
      detail:
        onlineProbe?.status === 'valid'
          ? `在线校验通过${onlineProbe.latencyMs ? ` (${onlineProbe.latencyMs}ms)` : ''}`
          : 'ct + ut 登录凭证完整',
    };
  }

  // 2. Like signature h check
  let hCheck: AccountFieldCheck;
  if (!hVal) {
    hCheck = {
      status: 'missing',
      label: '缺失 h',
      detail: '未提取点赞签名 h（可评论/刷阅读，但无法点赞）',
    };
    if (!problemSet.has('unharvested_new')) {
      problemSet.add('missing_h');
    }
    issues.push('缺少点赞签名 h（无法点赞）');
    score -= 20;
  } else if (PLACEHOLDER_H_VALUES.has(hVal.toLowerCase())) {
    hCheck = {
      status: 'warn',
      label: '默认占位 h',
      detail: '当前为示例/默认 h 签名，实盘点赞可能失败，建议补抓独立 h',
    };
    problemSet.add('missing_h');
    issues.push('点赞签名 h 为默认占位值');
    score -= 18;
  } else if (dupHCount > 0) {
    hCheck = {
      status: 'warn',
      label: '重复 shared_h',
      detail: `与其他 ${dupHCount} 个账号重复使用相同 h，建议清空重复项并补抓`,
    };
    problemSet.add('duplicate_h');
    issues.push(`点赞签名 h 与其他 ${dupHCount} 个账号重复`);
    score -= 18;
  } else if (!/^[a-fA-F0-9]{16,64}$/.test(hVal) && hVal.length < 16) {
    hCheck = {
      status: 'warn',
      label: '格式异常',
      detail: `h 签名长度过短 (${hVal.length}位)，正常应为 32 位十六进制签名`,
    };
    problemSet.add('missing_h');
    issues.push('点赞签名 h 格式异常');
    score -= 15;
  } else {
    hCheck = {
      status: 'ok',
      label: '独立有效',
      detail: `独立点赞签名 (${hVal.slice(0, 8)}...)`,
    };
  }

  // 3. Comment deviceid check
  const devId = (account.deviceid || '').trim();
  let deviceIdCheck: AccountFieldCheck;
  if (!devId) {
    deviceIdCheck = {
      status: 'missing',
      label: '缺失',
      detail: '缺少评论设备号 deviceid（可一键补全默认值）',
    };
    problemSet.add('missing_deviceid');
    issues.push('缺少评论 deviceid');
    score -= 15;
  } else if (DEFAULT_COMMENT_DEVICE_IDS.has(devId)) {
    deviceIdCheck = {
      status: 'warn',
      label: '默认指纹',
      detail: '使用系统默认评论 deviceid，建议抓包分配独立设备号',
    };
    issues.push('评论 deviceid 使用默认指纹');
    score -= 6;
  } else if (devId.length < 8) {
    deviceIdCheck = {
      status: 'warn',
      label: '偏短异常',
      detail: `评论 deviceid 长度仅 ${devId.length} 位`,
    };
    problemSet.add('missing_deviceid');
    issues.push('评论 deviceid 长度异常');
    score -= 10;
  } else {
    deviceIdCheck = {
      status: 'ok',
      label: '正常',
      detail: devId,
    };
  }

  // 4. Like like_deviceid check
  const likeDevId = (account.like_deviceid || '').trim();
  let likeDeviceIdCheck: AccountFieldCheck;
  if (!likeDevId) {
    likeDeviceIdCheck = {
      status: 'missing',
      label: '缺失',
      detail: '缺少点赞设备号 like_deviceid（可一键补全默认值）',
    };
    problemSet.add('missing_deviceid');
    issues.push('缺少点赞 like_deviceid');
    score -= 12;
  } else if (DEFAULT_LIKE_DEVICE_IDS.has(likeDevId)) {
    likeDeviceIdCheck = {
      status: 'warn',
      label: '默认指纹',
      detail: '使用系统默认点赞 like_deviceid',
    };
    issues.push('点赞 like_deviceid 使用默认指纹');
    score -= 5;
  } else if (likeDevId === devId && devId.length > 0) {
    likeDeviceIdCheck = {
      status: 'warn',
      label: '与评号同值',
      detail: 'like_deviceid 与评论 deviceid 相同，建议保持双设备号区分',
    };
    issues.push('双设备号同值');
    score -= 5;
  } else {
    likeDeviceIdCheck = {
      status: 'ok',
      label: '正常',
      detail: likeDevId,
    };
  }

  // Risk & quota notices
  const safeLimit = Math.max(1, Number(dailyCommentLimit) || 5);
  if (account.status === 'cooldown_captcha') {
    issues.push('当前处于 rc:2 验证码冷却期');
    score -= 10;
  }
  if ((account.daily_comments_used || 0) >= safeLimit) {
    issues.push(`今日评论已达上限 (${account.daily_comments_used}/${safeLimit})`);
    score -= 8;
  }

  score = Math.max(0, Math.min(100, score));

  const cookieUsable = cookieCheck.status === 'ok' || cookieCheck.status === 'warn';
  const canComment =
    cookieUsable &&
    deviceIdCheck.status !== 'missing' &&
    account.status !== 'cooldown_captcha' &&
    (account.daily_comments_used || 0) < safeLimit;
  const canLike = cookieUsable && hCheck.status === 'ok' && likeDeviceIdCheck.status !== 'missing';

  let grade: AccountHealthGrade = 'healthy';
  if (cookieCheck.status === 'missing') {
    grade = 'missing';
  } else if (cookieCheck.status === 'expired') {
    grade = 'expired';
  } else if (
    cookieCheck.status === 'warn' ||
    hCheck.status !== 'ok' ||
    deviceIdCheck.status !== 'ok' ||
    likeDeviceIdCheck.status !== 'ok' ||
    issues.length > 0
  ) {
    grade = 'warning';
  }

  let suggestion = '凭证完备，可直接参与点赞与评论';
  if (grade === 'missing') {
    suggestion = '未抓包新号：需运行「单窗抓新号」自动登录提取凭证';
  } else if (grade === 'expired') {
    suggestion = '建议一键修复停用该号，并定向重登刷新 Cookie (ct/ut)';
  } else if (problemSet.has('duplicate_h')) {
    suggestion = '点「一键修复」清空重复 h 后定向免密补抓独立 h';
  } else if (problemSet.has('missing_h')) {
    suggestion = '可正常发评，建议「定向免密补抓 h」解锁独立点赞能力';
  } else if (problemSet.has('missing_deviceid')) {
    suggestion = '点「一键修复」自动补全缺失的 deviceid / like_deviceid';
  } else if (staleKeys.length > 0) {
    suggestion = '点「一键修复」清洗冗余临时 Cookie 字段';
  } else if (issues.length > 0) {
    suggestion = '基本可用，建议择机刷新设备指纹或解除冷却';
  }

  return {
    accountId: account.id,
    username: account.username,
    enabled: account.enabled,
    grade,
    score,
    canComment,
    canLike,
    cookieCheck,
    hCheck,
    deviceIdCheck,
    likeDeviceIdCheck,
    onlineStatus,
    problemCategories: Array.from(problemSet),
    staleKeyCount: staleKeys.length,
    issues,
    suggestion,
  };
}

/**
 * Generates a full health diagnostic report for an entire EastMoney account pool.
 */
export function runAccountPoolHealthReport(
  accounts: AccountItem[],
  dailyCommentLimit: number = 5,
  onlineProbeMap?: Record<string, OnlineAccountProbeResult>
): AccountPoolHealthReport {
  const mode: 'local' | 'live' =
    onlineProbeMap && Object.keys(onlineProbeMap).length > 0 ? 'live' : 'local';
  const items = accounts.map((acc) =>
    inspectAccountHealth(acc, accounts, dailyCommentLimit, onlineProbeMap?.[acc.username])
  );

  let healthyCount = 0;
  let warningCount = 0;
  let expiredCount = 0;
  let missingCount = 0;
  let canLikeCount = 0;
  let canCommentCount = 0;
  let duplicateHCount = 0;
  let staleCookieCount = 0;
  let missingDeviceIdCount = 0;
  let missingHCount = 0;
  let unharvestedNewCount = 0;
  let scoreSum = 0;

  const categoryCounts: Record<AccountProblemCategory, number> = {
    stale_cookie: 0,
    missing_deviceid: 0,
    duplicate_h: 0,
    missing_h: 0,
    expired_cookie: 0,
    unharvested_new: 0,
  };
  const missingHUsernames: string[] = [];
  const expiredReloginUsernames: string[] = [];
  const unharvestedNewUsernames: string[] = [];

  for (const item of items) {
    scoreSum += item.score;
    if (item.grade === 'healthy') healthyCount += 1;
    else if (item.grade === 'warning') warningCount += 1;
    else if (item.grade === 'expired') expiredCount += 1;
    else missingCount += 1;

    if (item.canLike) canLikeCount += 1;
    if (item.canComment) canCommentCount += 1;

    for (const cat of item.problemCategories) {
      categoryCounts[cat] += 1;
    }
    if (item.problemCategories.includes('duplicate_h')) duplicateHCount += 1;
    if (item.problemCategories.includes('stale_cookie')) staleCookieCount += 1;
    if (item.problemCategories.includes('missing_deviceid')) missingDeviceIdCount += 1;
    if (item.problemCategories.includes('missing_h')) {
      missingHCount += 1;
      if (!item.problemCategories.includes('expired_cookie') && !item.problemCategories.includes('unharvested_new')) {
        missingHUsernames.push(item.username);
      }
    }
    if (item.problemCategories.includes('expired_cookie')) {
      expiredReloginUsernames.push(item.username);
    }
    if (item.problemCategories.includes('unharvested_new')) {
      unharvestedNewCount += 1;
      unharvestedNewUsernames.push(item.username);
    }
  }

  const healthScore = items.length > 0 ? Math.round(scoreSum / items.length) : 0;

  return {
    checkedAt: new Date().toTimeString().split(' ')[0],
    mode,
    total: items.length,
    healthyCount,
    warningCount,
    expiredCount,
    missingCount,
    canLikeCount,
    canCommentCount,
    duplicateHCount,
    staleCookieCount,
    missingDeviceIdCount,
    missingHCount,
    unharvestedNewCount,
    categoryCounts,
    missingHUsernames,
    expiredReloginUsernames,
    unharvestedNewUsernames,
    healthScore,
    items,
  };
}

/**
 * Disables accounts that are expired or missing credentials so tasks do not waste retries on dead accounts.
 */
export function disableUnhealthyAccounts(
  accounts: AccountItem[],
  report: AccountPoolHealthReport
): { updatedAccounts: AccountItem[]; disabledCount: number } {
  const badMap = new Map<string, AccountHealthItem>();
  for (const it of report.items) {
    if (it.grade === 'expired' || it.grade === 'missing') {
      badMap.set(it.accountId, it);
    }
  }
  let disabledCount = 0;
  const updatedAccounts = accounts.map((acc) => {
    const bad = badMap.get(acc.id);
    if (!bad) return acc;
    if (acc.enabled) {
      disabledCount += 1;
    }
    return {
      ...acc,
      enabled: false,
      status: bad.grade === 'expired' ? ('invalid_auth' as const) : acc.status,
      notes: `体检已自动停用：${bad.issues[0] || bad.cookieCheck.label}`,
    };
  });
  return { updatedAccounts, disabledCount };
}

/**
 * One-click closed-loop problem account repair:
 * 1. Clean all redundant temporary cookies across the entire pool
 * 2. Fill missing default deviceid / like_deviceid
 * 3. Clear cross-account duplicate h (preserving the first valid owner)
 * 4. Disable confirmed expired / unharvested accounts
 * 5. Build targeted re-harvest manifests (missing_h & expired_relogin & unharvested_new) + before/after diff summary
 */
export function repairProblemAccounts(
  accounts: AccountItem[],
  beforeReportInput?: AccountPoolHealthReport,
  dailyCommentLimit: number = 5,
  onlineProbeMap?: Record<string, OnlineAccountProbeResult>
): AccountRepairResult {
  const beforeReport =
    beforeReportInput || runAccountPoolHealthReport(accounts, dailyCommentLimit, onlineProbeMap);
  const itemById = new Map<string, AccountHealthItem>();
  for (const it of beforeReport.items) {
    itemById.set(it.accountId, it);
  }

  let cleanedCookieAccounts = 0;
  let removedCookieKeys = 0;
  let filledDeviceIdCount = 0;
  let filledLikeDeviceIdCount = 0;
  let clearedDuplicateHCount = 0;
  let disabledExpiredCount = 0;
  let disabledUnharvestedCount = 0;

  const seenValidH = new Set<string>();

  const updatedAccounts = accounts.map((acc) => {
    const diag = itemById.get(acc.id);
    let nextCookie = acc.cookie || '';
    let nextDeviceId = (acc.deviceid || '').trim();
    let nextLikeDeviceId = (acc.like_deviceid || '').trim();
    let nextH = (acc.h || '').trim();
    let nextEnabled = acc.enabled;
    let nextStatus = acc.status;
    let nextNotes = acc.notes;

    // 1. Clean redundant temporary cookies
    if (nextCookie) {
      const { cleaned, removedKeys } = cleanRedundantLoginCookies(nextCookie);
      if (removedKeys.length > 0) {
        cleanedCookieAccounts += 1;
        removedCookieKeys += removedKeys.length;
        nextCookie = cleaned;
      }
    }

    // 2. Auto-fill missing / malformed deviceid & like_deviceid
    if (!nextDeviceId || nextDeviceId.length < 8) {
      nextDeviceId = DEFAULT_COMMENT_DEVICE_ID;
      filledDeviceIdCount += 1;
    }
    if (!nextLikeDeviceId || nextLikeDeviceId.length < 8) {
      nextLikeDeviceId = DEFAULT_LIKE_DEVICE_ID;
      filledLikeDeviceIdCount += 1;
    }

    // 3. Clear cross-account duplicate h while preserving the first valid non-expired owner
    const isExpired = Boolean(diag && diag.problemCategories.includes('expired_cookie'));
    const isUnharvested = Boolean(diag && diag.problemCategories.includes('unharvested_new'));
    if (nextH) {
      const lowerH = nextH.toLowerCase();
      if (PLACEHOLDER_H_VALUES.has(lowerH)) {
        nextH = '';
        clearedDuplicateHCount += 1;
      } else if (seenValidH.has(nextH)) {
        nextH = '';
        clearedDuplicateHCount += 1;
      } else if (!isExpired && !isUnharvested) {
        seenValidH.add(nextH);
      }
    }

    // 4. Auto-disable confirmed expired / unharvested accounts
    if (isExpired) {
      if (nextEnabled) disabledExpiredCount += 1;
      nextEnabled = false;
      nextStatus = 'invalid_auth';
      nextNotes = '一键修复已停用：Cookie 过期/失效，待定向重登';
    } else if (isUnharvested) {
      if (nextEnabled) disabledUnharvestedCount += 1;
      nextEnabled = false;
      nextStatus = 'pending_harvest';
      nextNotes = '一键修复已停用：未抓包新号，待抓取凭证';
    }

    return {
      ...acc,
      cookie: nextCookie,
      deviceid: nextDeviceId,
      like_deviceid: nextLikeDeviceId,
      h: nextH,
      enabled: nextEnabled,
      status: nextStatus,
      notes: nextNotes,
    };
  });

  const afterReport = runAccountPoolHealthReport(updatedAccounts, dailyCommentLimit, onlineProbeMap);

  return {
    updatedAccounts,
    beforeReport,
    afterReport,
    summary: {
      cleanedCookieAccounts,
      removedCookieKeys,
      filledDeviceIdCount,
      filledLikeDeviceIdCount,
      clearedDuplicateHCount,
      disabledExpiredCount,
      disabledUnharvestedCount,
      scoreBefore: beforeReport.healthScore,
      scoreAfter: afterReport.healthScore,
      healthyBefore: beforeReport.healthyCount,
      healthyAfter: afterReport.healthyCount,
      missingHTargets: afterReport.missingHUsernames,
      expiredReloginTargets: afterReport.expiredReloginUsernames,
      unharvestedNewTargets: afterReport.unharvestedNewUsernames,
    },
  };
}
