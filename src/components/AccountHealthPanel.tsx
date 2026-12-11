import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldOff,
  Sparkles,
  RefreshCw,
  Wrench,
  Copy,
  Check,
} from 'lucide-react';
import {
  ACCOUNT_PROBLEM_LABELS,
  AccountHealthGrade,
  AccountPoolHealthReport,
  AccountProblemCategory,
  AccountRepairSummary,
  FieldHealthStatus,
} from '../engine/accountHealthEngine';

interface AccountHealthPanelProps {
  report: AccountPoolHealthReport;
  isChecking?: boolean;
  onRecheck: () => void;
  onDisableExpired: () => void;
  onSanitizePool?: () => void;
  onOneClickRepair?: () => void;
  lastRepairSummary?: AccountRepairSummary | null;
  compact?: boolean;
}

type FilterKey = 'all' | 'issues' | 'expired' | 'healthy' | AccountProblemCategory;

const PROBLEM_CATEGORIES: AccountProblemCategory[] = [
  'stale_cookie',
  'missing_deviceid',
  'duplicate_h',
  'missing_h',
  'expired_cookie',
  'unharvested_new',
];

function fieldTextClass(status: FieldHealthStatus): string {
  switch (status) {
    case 'ok':
      return 'text-emerald-400';
    case 'warn':
      return 'text-amber-300';
    case 'expired':
      return 'text-rose-400';
    case 'missing':
      return 'text-zinc-500';
  }
}

function gradeMeta(grade: AccountHealthGrade): { label: string; color: string; dot: string } {
  switch (grade) {
    case 'healthy':
      return { label: '健康可用', color: 'text-emerald-400', dot: 'bg-emerald-400' };
    case 'warning':
      return { label: '部分异常', color: 'text-amber-300', dot: 'bg-amber-400' };
    case 'expired':
      return { label: '凭证过期', color: 'text-rose-400', dot: 'bg-rose-500' };
    case 'missing':
      return { label: '未提取', color: 'text-zinc-400', dot: 'bg-zinc-500' };
  }
}

function categoryBadgeClass(cat: AccountProblemCategory): string {
  switch (cat) {
    case 'expired_cookie':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    case 'duplicate_h':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/35';
    case 'missing_h':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    case 'stale_cookie':
      return 'bg-yellow-500/15 text-yellow-200 border-yellow-500/30';
    case 'missing_deviceid':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'unharvested_new':
      return 'bg-zinc-700/40 text-zinc-300 border-white/15';
  }
}

export const AccountHealthPanel: React.FC<AccountHealthPanelProps> = ({
  report,
  isChecking = false,
  onRecheck,
  onDisableExpired,
  onSanitizePool,
  onOneClickRepair,
  lastRepairSummary = null,
  compact = false,
}) => {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [copiedTarget, setCopiedTarget] = useState<'missing_h' | 'relogin' | null>(null);

  const invalidTotal = report.expiredCount + report.missingCount;
  const issueTotal = report.warningCount + invalidTotal;
  const hasAutoRepairable =
    report.staleCookieCount > 0 ||
    report.missingDeviceIdCount > 0 ||
    report.duplicateHCount > 0 ||
    report.expiredCount > 0 ||
    report.missingCount > 0;

  const filteredItems = report.items.filter((item) => {
    if (filter === 'issues') return item.grade !== 'healthy' || item.problemCategories.length > 0;
    if (filter === 'expired') return item.grade === 'expired' || item.grade === 'missing';
    if (filter === 'healthy') return item.grade === 'healthy';
    if (PROBLEM_CATEGORIES.includes(filter as AccountProblemCategory)) {
      return item.problemCategories.includes(filter as AccountProblemCategory);
    }
    return true;
  });

  const scoreColor =
    report.healthScore >= 85
      ? 'text-emerald-400'
      : report.healthScore >= 60
      ? 'text-amber-300'
      : 'text-rose-400';

  const handleCopyList = (kind: 'missing_h' | 'relogin', list: string[]) => {
    if (list.length === 0) return;
    navigator.clipboard?.writeText(list.join('\n')).catch(() => {});
    setCopiedTarget(kind);
    window.setTimeout(() => setCopiedTarget(null), 1800);
  };

  return (
    <section
      id={compact ? 'tenant-health-report' : 'account-health-report'}
      aria-label="账号池健康体检报告"
      className={`bg-[#0E1018] border border-white/[0.09] rounded-2xl overflow-hidden ${
        compact ? 'p-4 space-y-3.5' : 'p-6 space-y-5'
      }`}
    >
      {/* Top Summary Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
            <Activity className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="text-sm font-semibold text-white">
                账号池健康体检报告
              </h3>
              <span className={`text-sm font-mono font-bold tabular-nums ${scoreColor}`}>
                健康度 {report.healthScore} 分
              </span>
              <span aria-hidden="true" className="text-zinc-700">·</span>
              <span className="text-xs text-zinc-400 font-mono tabular-nums">
                检测时间 {report.checkedAt}
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              {report.mode === 'live'
                ? '已逐号核查东财在线登录态、冗余临时 Cookie、点赞签名 h 与双 deviceid 设备指纹，支持自检后一键闭环修复'
                : '已完成 6 类深度诊断（冗余 Cookie / 缺 deviceid / 跨号重复 h / 缺独立 h / 凭证过期 / 未抓包新号），导出服务端支持联网核验 + 定向自动补抓'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOneClickRepair && (hasAutoRepairable || report.missingHCount > 0) && (
            <button
              type="button"
              id={compact ? 'tenant-one-click-repair-btn' : 'admin-one-click-repair-btn'}
              onClick={onOneClickRepair}
              className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white border border-blue-400/30 inline-flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shadow-sm"
            >
              <Wrench className="w-3.5 h-3.5" />
              一键修复问题账号
            </button>
          )}
          {invalidTotal > 0 && (
            <button
              type="button"
              id={compact ? 'tenant-disable-expired-btn' : 'admin-disable-expired-btn'}
              onClick={onDisableExpired}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldOff className="w-3.5 h-3.5" />
              停用失效号 ({invalidTotal})
            </button>
          )}
          {onSanitizePool && (report.staleCookieCount > 0 || report.duplicateHCount > 0) && (
            <button
              type="button"
              onClick={onSanitizePool}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-500/30 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              清理冗余/重复 h
            </button>
          )}
          <button
            type="button"
            disabled={isChecking}
            onClick={onRecheck}
            className="px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.06] hover:bg-white/[0.11] disabled:opacity-50 text-zinc-200 border border-white/[0.1] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            {isChecking ? '体检中...' : '重新体检'}
          </button>
        </div>
      </div>

      {/* Before/After One-Click Repair Comparison Banner */}
      {lastRepairSummary && (
        <div
          id={compact ? 'tenant-repair-summary' : 'admin-repair-summary'}
          className="p-3.5 rounded-xl bg-emerald-950/30 border border-emerald-500/30 space-y-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-emerald-300">
              ✅ 一键修复闭环已完成 · 健康度 {lastRepairSummary.scoreBefore} → {lastRepairSummary.scoreAfter} 分（健康号 {lastRepairSummary.healthyBefore} → {lastRepairSummary.healthyAfter}）
            </span>
            <span className="text-[11px] font-mono text-zinc-400">
              本地客户端执行时已同步原子备份 config.backup.json
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-zinc-300 tabular-nums">
            <span>清洗冗余 Cookie {lastRepairSummary.cleanedCookieAccounts} 号（删 {lastRepairSummary.removedCookieKeys} 项）</span>
            <span className="text-zinc-600">·</span>
            <span>补齐 deviceid {lastRepairSummary.filledDeviceIdCount} / like_deviceid {lastRepairSummary.filledLikeDeviceIdCount}</span>
            <span className="text-zinc-600">·</span>
            <span>清空重复 h {lastRepairSummary.clearedDuplicateHCount} 号</span>
            <span className="text-zinc-600">·</span>
            <span>停用失效 {lastRepairSummary.disabledExpiredCount} / 未抓新号 {lastRepairSummary.disabledUnharvestedCount}</span>
          </div>

          {(lastRepairSummary.missingHTargets.length > 0 ||
            lastRepairSummary.expiredReloginTargets.length > 0) && (
            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2 text-[11px]">
              {lastRepairSummary.missingHTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCopyList('missing_h', lastRepairSummary.missingHTargets)}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedTarget === 'missing_h' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  复制待补抓独立 h 清单 ({lastRepairSummary.missingHTargets.length} 号)
                </button>
              )}
              {lastRepairSummary.expiredReloginTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCopyList('relogin', lastRepairSummary.expiredReloginTargets)}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedTarget === 'relogin' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  复制过期需重登清单 ({lastRepairSummary.expiredReloginTargets.length} 号)
                </button>
              )}
              <span className="text-zinc-400">
                在导出客户端面板可直接一键启动 auto_login_agent 定向补抓 h / 定向重登
              </span>
            </div>
          )}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-[#141722] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            健康可用
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-bold text-emerald-400">{report.healthyCount}</span>
            <span className="text-[11px] text-zinc-500">/ {report.total} 账号</span>
          </div>
        </div>

        <div className="bg-[#141722] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            缺 h / 冗余 / 指纹
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-bold text-amber-300">{report.warningCount}</span>
            <span className="text-[11px] text-zinc-500">可赞 {report.canLikeCount} · 可评 {report.canCommentCount}</span>
          </div>
        </div>

        <div className="bg-[#141722] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-rose-400" />
            Cookie 过期/失效
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-bold text-rose-400">{report.expiredCount}</span>
            <span className="text-[11px] text-zinc-500">需定向重登</span>
          </div>
        </div>

        <div className="bg-[#141722] border border-white/[0.06] rounded-xl px-3.5 py-2.5">
          <div className="text-[11px] text-zinc-400">未抓新号 / 重复 h</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-lg font-bold text-zinc-200">{report.unharvestedNewCount}</span>
            <span className="text-[11px] text-zinc-500">重复h {report.duplicateHCount} · 冗余 {report.staleCookieCount}</span>
          </div>
        </div>
      </div>

      {/* 6-Category Diagnostic Summary Chips (Clickable Filters) */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-zinc-500 mr-1">6 类问题归类：</span>
        {PROBLEM_CATEGORIES.map((cat) => {
          const cnt = report.categoryCounts[cat] || 0;
          const active = filter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(active ? 'all' : cat)}
              className={`px-2.5 py-1 rounded-lg border font-mono tabular-nums transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white border-blue-400'
                  : cnt > 0
                  ? categoryBadgeClass(cat)
                  : 'bg-zinc-900/60 text-zinc-500 border-white/[0.06] hover:text-zinc-300'
              }`}
            >
              {ACCOUNT_PROBLEM_LABELS[cat]} ({cnt})
            </button>
          );
        })}
      </div>

      {/* Primary Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-1 bg-[#090A0F] border border-white/[0.06] rounded-xl text-xs">
          {[
            { key: 'all' as FilterKey, label: `全部 (${report.total})` },
            { key: 'issues' as FilterKey, label: `仅看异常 (${issueTotal})` },
            { key: 'expired' as FilterKey, label: `过期/未抓 (${invalidTotal})` },
            { key: 'healthy' as FilterKey, label: `健康可用 (${report.healthyCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`px-3 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                filter === tab.key
                  ? 'bg-[#1C2336] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-zinc-500">
          显示 {filteredItems.length} / {report.total} 个账号
        </span>
      </div>

      {/* Per-Account Diagnostic Matrix */}
      <div className={`overflow-x-auto rounded-xl border border-white/[0.07] bg-[#0A0B10] ${compact ? 'max-h-60 overflow-y-auto' : 'max-h-80 overflow-y-auto'}`}>
        {filteredItems.length === 0 ? (
          <div className="py-8 text-center text-xs text-zinc-500">
            {filter === 'all' ? '当前账号池暂无账号' : '当前筛选条件下没有匹配账号'}
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#10121B] border-b border-white/[0.08] text-[11px] text-zinc-400">
              <tr>
                <th className="py-2.5 px-3">账号</th>
                <th className="py-2.5 px-3">结论</th>
                <th className="py-2.5 px-3">问题归类</th>
                <th className="py-2.5 px-3">Cookie (ct/ut)</th>
                <th className="py-2.5 px-3">点赞 h 签名</th>
                <th className="py-2.5 px-3">评论 deviceid</th>
                <th className="py-2.5 px-3">点赞 like_deviceid</th>
                <th className="py-2.5 px-3">诊断与建议</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs">
              {filteredItems.map((it) => {
                const gm = gradeMeta(it.grade);
                return (
                  <tr
                    key={it.accountId}
                    className={`hover:bg-white/[0.025] transition-colors ${
                      it.grade === 'expired' ? 'bg-rose-500/[0.04]' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono font-medium text-zinc-100 whitespace-nowrap">
                      {it.username}
                      {!it.enabled && (
                        <span className="ml-1.5 text-[10px] text-zinc-500">(已停用)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${gm.color}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${gm.dot}`} />
                        {gm.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {it.problemCategories.length === 0 ? (
                        <span className="text-[11px] text-emerald-400/90">无异常</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {it.problemCategories.map((cat) => (
                            <span
                              key={cat}
                              className={`px-1.5 py-0.5 rounded border text-[10px] ${categoryBadgeClass(cat)}`}
                            >
                              {ACCOUNT_PROBLEM_LABELS[cat]}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className={`py-2.5 px-3 whitespace-nowrap font-medium ${fieldTextClass(it.cookieCheck.status)}`} title={it.cookieCheck.detail}>
                      {it.cookieCheck.label}
                    </td>
                    <td className={`py-2.5 px-3 whitespace-nowrap font-medium ${fieldTextClass(it.hCheck.status)}`} title={it.hCheck.detail}>
                      {it.hCheck.label}
                    </td>
                    <td className={`py-2.5 px-3 whitespace-nowrap font-mono text-[11px] ${fieldTextClass(it.deviceIdCheck.status)}`} title={it.deviceIdCheck.detail}>
                      {it.deviceIdCheck.label}
                    </td>
                    <td className={`py-2.5 px-3 whitespace-nowrap font-mono text-[11px] ${fieldTextClass(it.likeDeviceIdCheck.status)}`} title={it.likeDeviceIdCheck.detail}>
                      {it.likeDeviceIdCheck.label}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-zinc-400 max-w-xs truncate" title={it.issues.length > 0 ? `${it.issues.join('；')} · ${it.suggestion}` : it.suggestion}>
                      {it.issues.length > 0 ? it.issues[0] : it.suggestion}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
