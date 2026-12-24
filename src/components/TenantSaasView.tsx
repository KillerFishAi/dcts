import React, { useState } from 'react';
import {
  Copy,
  Check,
  Download,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  Eye,
  Share2,
  Crown,
  Send,
  Settings2,
  X,
  BookOpen,
  BarChart3,
  FileSpreadsheet,
} from 'lucide-react';
import {
  SAAS_PLAN_PRESETS,
  SaasPlanTier,
  SaasServerSettings,
  TenantAccount,
  addDaysIso,
  buildTenantDeliveryCard,
  evaluateClusterTenantCapacity,
  formatDateIso,
  getTenantEffectiveStatus,
  isEnterpriseVipTenant,
} from '../engine/tenantEngine';
import {
  DEFAULT_PROXY_IP_UNIT_PRICE_RMB,
  buildBillingCsv,
  buildBillingSummaryReport,
  buildDemoBillingSeed,
  unitPricePer1kToPerIp,
  unitPricePerIpToPer1k,
} from '../engine/billingEngine';

interface TenantSaasViewProps {
  tenants: TenantAccount[];
  setTenants: React.Dispatch<React.SetStateAction<TenantAccount[]>>;
  saasSettings: SaasServerSettings;
  setSaasSettings: React.Dispatch<React.SetStateAction<SaasServerSettings>>;
  proxyIpUnitPriceRmb?: number;
  onUpdateProxyIpUnitPriceRmb?: (perIpRmb: number) => void;
  adminReadyAccountsCount: number;
  adminLikeHCount: number;
  previewTenantId: string | null;
  onSelectPreviewTenant: (tenantId: string | null) => void;
  onExportFullZip: () => void;
  onExportPatchZip: () => void;
  onOpenVipGuide?: () => void;
}

export const TenantSaasView: React.FC<TenantSaasViewProps> = ({
  tenants,
  setTenants,
  saasSettings,
  setSaasSettings,
  proxyIpUnitPriceRmb,
  onUpdateProxyIpUnitPriceRmb,
  adminReadyAccountsCount,
  adminLikeHCount,
  previewTenantId,
  onSelectPreviewTenant,
  onExportFullZip,
  onExportPatchZip,
  onOpenVipGuide,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('Zmt' + Math.floor(100000 + Math.random() * 899999));
  const [displayName, setDisplayName] = useState('');
  const [planTier, setPlanTier] = useState<SaasPlanTier>('enterprise_vip');
  const [maxConcurrency, setMaxConcurrency] = useState<number>(
    SAAS_PLAN_PRESETS.enterprise_vip.maxConcurrency
  );
  const [maxActiveTasks, setMaxActiveTasks] = useState<number>(
    SAAS_PLAN_PRESETS.enterprise_vip.maxActiveTasks
  );
  const [validDays, setValidDays] = useState<number>(30);
  const [vipBrandTitle, setVipBrandTitle] = useState<string>('');
  const [vipBadgeLabel, setVipBadgeLabel] = useState<string>('企业独享席位');
  const [hideExpiryCountdown, setHideExpiryCountdown] = useState<boolean>(true);
  const [formError, setFormError] = useState<string>('');
  const [serverOrigin, setServerOrigin] = useState<string>(
    `http://你的ECS公网IP:${saasSettings.port}`
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingVipTenant, setEditingVipTenant] = useState<TenantAccount | null>(null);
  const [billingDays, setBillingDays] = useState<7 | 30>(30);
  const [billingTab, setBillingTab] = useState<'tenant' | 'day'>('tenant');
  const [pricePer1kText, setPricePer1kText] = useState<string>(() =>
    unitPricePerIpToPer1k(proxyIpUnitPriceRmb ?? DEFAULT_PROXY_IP_UNIT_PRICE_RMB).toFixed(2)
  );

  const effectivePerIpRmb = unitPricePer1kToPerIp(
    Number.isFinite(Number(pricePer1kText))
      ? Number(pricePer1kText)
      : unitPricePerIpToPer1k(proxyIpUnitPriceRmb ?? DEFAULT_PROXY_IP_UNIT_PRICE_RMB)
  );
  const demoBillingSeed = React.useMemo(() => buildDemoBillingSeed(tenants), [tenants]);
  const billingReport = React.useMemo(
    () =>
      buildBillingSummaryReport({
        dailyTenantRows: demoBillingSeed.dailyTenantRows,
        dailyProxyRows: demoBillingSeed.dailyProxyRows,
        tenants,
        unitPricePerIpRmb: effectivePerIpRmb,
        daysWindow: billingDays,
      }),
    [demoBillingSeed, tenants, effectivePerIpRmb, billingDays]
  );

  const handlePricePer1kChange = (raw: string) => {
    setPricePer1kText(raw);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0 && onUpdateProxyIpUnitPriceRmb) {
      onUpdateProxyIpUnitPriceRmb(unitPricePer1kToPerIp(num));
    }
  };

  const handleExportBillingCsv = () => {
    const csv = buildBillingCsv(billingReport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eastmoney_billing_${billingDays}d.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const capacity = evaluateClusterTenantCapacity(tenants);

  const handlePlanChange = (nextTier: SaasPlanTier) => {
    setPlanTier(nextTier);
    const preset = SAAS_PLAN_PRESETS[nextTier];
    setMaxConcurrency(preset.maxConcurrency);
    setMaxActiveTasks(preset.maxActiveTasks);
    setValidDays(preset.defaultDays);
    if (nextTier === 'enterprise_vip') {
      setVipBadgeLabel('企业独享席位');
      setHideExpiryCountdown(true);
    } else {
      setVipBadgeLabel('');
      setHideExpiryCountdown(false);
    }
  };

  const handleAddTenant = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUser = username.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanUser || cleanUser === 'admin') {
      setFormError('请输入有效的英文/数字账号名（且不能为 admin）');
      return;
    }
    if (!password.trim() || password.trim().length < 4) {
      setFormError('登录密码至少 4 位');
      return;
    }
    if (tenants.some((t) => t.username.toLowerCase() === cleanUser.toLowerCase())) {
      setFormError(`账号 ${cleanUser} 已存在`);
      return;
    }
    setFormError('');
    const preset = SAAS_PLAN_PRESETS[planTier];
    const today = formatDateIso(new Date());
    const cleanName = displayName.trim() || cleanUser;
    const created: TenantAccount = {
      id: `ten-${Date.now()}`,
      username: cleanUser,
      password: password.trim(),
      displayName: cleanName,
      planTier,
      planName: preset.label,
      expiresAt: addDaysIso(today, Math.max(1, validDays)),
      enabled: true,
      maxConcurrency: Math.max(1, Math.min(60, maxConcurrency)),
      maxActiveTasks: Math.max(1, Math.min(50, maxActiveTasks)),
      activeJobs: 0,
      accountsCount: 0,
      notes:
        planTier === 'enterprise_vip'
          ? '企业独享席位 · 专线保障 + Telegram 战报自动推送'
          : '自带账号与代理池 · 物理隔离',
      vipBrandTitle:
        vipBrandTitle.trim() ||
        (planTier === 'enterprise_vip' ? `${cleanName} · 专属云端中枢` : ''),
      vipBadgeLabel:
        vipBadgeLabel.trim() || (planTier === 'enterprise_vip' ? '企业独享席位' : ''),
      hideExpiryCountdown: planTier === 'enterprise_vip' ? hideExpiryCountdown : false,
      telegramEnabled: false,
      telegramBotToken: '',
      telegramChatId: '',
      telegramApiBase: 'https://api.telegram.org',
      telegramProxyUrl: '',
    };
    setTenants((prev) => [created, ...prev]);
    setUsername('');
    setDisplayName('');
    setVipBrandTitle('');
    setPassword('Zmt' + Math.floor(100000 + Math.random() * 899999));
  };

  const handleSaveVipEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVipTenant) return;
    setTenants((prev) =>
      prev.map((t) =>
        t.id === editingVipTenant.id
          ? {
              ...t,
              displayName: editingVipTenant.displayName.trim() || t.displayName,
              planTier: editingVipTenant.planTier,
              planName: SAAS_PLAN_PRESETS[editingVipTenant.planTier]?.label || t.planName,
              maxConcurrency: Math.max(1, Math.min(60, Number(editingVipTenant.maxConcurrency) || 1)),
              maxActiveTasks: Math.max(1, Math.min(50, Number(editingVipTenant.maxActiveTasks) || 1)),
              vipBrandTitle: (editingVipTenant.vipBrandTitle || '').trim(),
              vipBadgeLabel: (editingVipTenant.vipBadgeLabel || '').trim(),
              hideExpiryCountdown: Boolean(editingVipTenant.hideExpiryCountdown),
              telegramEnabled: Boolean(editingVipTenant.telegramEnabled),
              telegramBotToken: (editingVipTenant.telegramBotToken || '').trim(),
              telegramChatId: (editingVipTenant.telegramChatId || '').trim(),
              telegramApiBase:
                (editingVipTenant.telegramApiBase || 'https://api.telegram.org').trim() ||
                'https://api.telegram.org',
              telegramProxyUrl: (editingVipTenant.telegramProxyUrl || '').trim(),
            }
          : t
      )
    );
    setEditingVipTenant(null);
  };

  const handleRenew30 = (id: string) => {
    const today = formatDateIso(new Date());
    setTenants((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const status = getTenantEffectiveStatus(t, today);
        const base = status.daysRemaining < 0 ? today : t.expiresAt;
        return {
          ...t,
          enabled: true,
          expiresAt: addDaysIso(base, 30),
        };
      })
    );
  };

  const handleToggleEnabled = (id: string) => {
    setTenants((prev) =>
      prev.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t))
    );
  };

  const handleDeleteTenant = (id: string) => {
    if (previewTenantId === id) {
      onSelectPreviewTenant(null);
    }
    setTenants((prev) => prev.filter((t) => t.id !== id));
  };

  const handleCopyCard = (tenant: TenantAccount) => {
    const text = buildTenantDeliveryCard(tenant, serverOrigin, saasSettings.shareAdminAccountPool);
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(tenant.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const firstActiveTenant =
    tenants.find((t) => isEnterpriseVipTenant(t) && getTenantEffectiveStatus(t).canLogin) ||
    tenants.find((t) => getTenantEffectiveStatus(t).canLogin) ||
    tenants[0] ||
    null;

  return (
    <div className="space-y-5">
      {/* Edit VIP Brand & Telegram Modal */}
      {editingVipTenant && (
        <div
          id="saas-edit-vip-modal"
          role="dialog"
          aria-modal="true"
          aria-label="编辑尊享席位与 Telegram 配置"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveVipEdit}
            className="w-full max-w-lg bg-[#120D0F] border border-[#F5C77E]/30 rounded-2xl p-5 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#F5C77E]" />
                <h3 className="text-sm font-bold text-white">
                  VIP 尊享抬头与 Telegram 推送配置（{editingVipTenant.username}）
                </h3>
              </div>
              <button
                type="button"
                aria-label="关闭 VIP 配置弹窗"
                onClick={() => setEditingVipTenant(null)}
                className="p-1 rounded-lg text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-zinc-400 mb-1">套餐档位</label>
                <select
                  value={editingVipTenant.planTier}
                  onChange={(e) => {
                    const nextTier = e.target.value as SaasPlanTier;
                    const preset = SAAS_PLAN_PRESETS[nextTier];
                    setEditingVipTenant((cur) =>
                      cur
                        ? {
                            ...cur,
                            planTier: nextTier,
                            maxConcurrency: preset.maxConcurrency,
                            maxActiveTasks: preset.maxActiveTasks,
                            vipBadgeLabel:
                              nextTier === 'enterprise_vip'
                                ? cur.vipBadgeLabel || '企业独享席位'
                                : cur.vipBadgeLabel,
                            hideExpiryCountdown:
                              nextTier === 'enterprise_vip' ? true : cur.hideExpiryCountdown,
                          }
                        : cur
                    );
                  }}
                  className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white"
                >
                  {Object.values(SAAS_PLAN_PRESETS).map((p) => (
                    <option key={p.tier} value={p.tier}>
                      {p.label} ({p.priceLabel})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-zinc-400 mb-1">单篇并发</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={editingVipTenant.maxConcurrency}
                    onChange={(e) =>
                      setEditingVipTenant((cur) =>
                        cur ? { ...cur, maxConcurrency: Number(e.target.value) || 1 } : cur
                      )
                    }
                    className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-zinc-400 mb-1">同时篇数</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={editingVipTenant.maxActiveTasks}
                    onChange={(e) =>
                      setEditingVipTenant((cur) =>
                        cur ? { ...cur, maxActiveTasks: Number(e.target.value) || 1 } : cur
                      )
                    }
                    className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">VIP 专属大抬头（白标名称）</label>
                <input
                  type="text"
                  value={editingVipTenant.vipBrandTitle || ''}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, vipBrandTitle: e.target.value } : cur
                    )
                  }
                  placeholder="如 量化投研 · 专属云端中枢"
                  className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white"
                />
              </div>
              <div>
                <label className="block text-zinc-400 mb-1">VIP 尊享徽章文案</label>
                <input
                  type="text"
                  value={editingVipTenant.vipBadgeLabel || ''}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, vipBadgeLabel: e.target.value } : cur
                    )
                  }
                  placeholder="如 企业独享席位"
                  className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-[#F5C77E]"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(editingVipTenant.hideExpiryCountdown)}
                onChange={(e) =>
                  setEditingVipTenant((cur) =>
                    cur ? { ...cur, hideExpiryCountdown: e.target.checked } : cur
                  )
                }
                className="accent-[#F5C77E]"
              />
              隐藏顶部「月卡/剩 X 天」字样（显示黑金「专线保障中」，仅到期前 3 天温和提醒）
            </label>
            <div className="pt-2.5 border-t border-white/10 space-y-2.5">
              <label className="flex items-center justify-between text-zinc-200 font-medium cursor-pointer">
                <span className="inline-flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-[#F5C77E]" />
                  启用 Telegram 自动战报推送
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(editingVipTenant.telegramEnabled)}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, telegramEnabled: e.target.checked } : cur
                    )
                  }
                  className="accent-[#FF6A1A]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="password"
                  value={editingVipTenant.telegramBotToken || ''}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, telegramBotToken: e.target.value } : cur
                    )
                  }
                  placeholder="Telegram Bot Token"
                  className="px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                />
                <input
                  type="text"
                  value={editingVipTenant.telegramChatId || ''}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, telegramChatId: e.target.value } : cur
                    )
                  }
                  placeholder="Chat ID (个人或群组)"
                  className="px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={editingVipTenant.telegramApiBase || 'https://api.telegram.org'}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, telegramApiBase: e.target.value } : cur
                    )
                  }
                  placeholder="API 地址或 Cloudflare 反代"
                  className="px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                />
                <input
                  type="text"
                  value={editingVipTenant.telegramProxyUrl || ''}
                  onChange={(e) =>
                    setEditingVipTenant((cur) =>
                      cur ? { ...cur, telegramProxyUrl: e.target.value } : cur
                    )
                  }
                  placeholder="HTTP 代理 (选填)"
                  className="px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg text-white font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingVipTenant(null)}
                className="px-3.5 py-2 rounded-lg text-zinc-400 hover:text-white bg-[#1A1113] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg font-semibold text-white bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] cursor-pointer"
              >
                保存 VIP 配置
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Header & Deployment Actions */}
      <div className="bg-[#120D0F] border border-orange-500/[0.15] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#FF8A3D] font-medium">
            <ShieldCheck className="w-4 h-4 text-[#FF6A1A]" />
            <span>方案 A · 云端多租户 SaaS 托管（0 源码落地 · 批量自动接力 · 月卡到期自动锁停）</span>
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight font-display">
            租户月卡管理与云端交付中心
          </h1>
          <p className="text-xs text-zinc-400">
            客户仅通过网页账密登录使用专属工作台（支持多篇批量自动排队、题材热评速填、一键复制结单战报与自助改密），数据物理隔离在 tenants/ 目录。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {previewTenantId ? (
            <button
              type="button"
              onClick={() => onSelectPreviewTenant(null)}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 cursor-pointer"
            >
              退出租户视角预览
            </button>
          ) : (
            firstActiveTenant && (
              <button
                type="button"
                onClick={() => onSelectPreviewTenant(firstActiveTenant.id)}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#1C1214] hover:bg-[#27181B] text-orange-100 border border-orange-500/25 flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Eye className="w-3.5 h-3.5 text-[#FF6A1A]" />
                体验租户工作台 ({firstActiveTenant.displayName})
              </button>
            )
          )}
          {onOpenVipGuide && (
            <button
              type="button"
              id="saas-open-vip-guide-btn"
              onClick={onOpenVipGuide}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#1A1510] hover:bg-[#261E15] text-[#F5C77E] border border-[#F5C77E]/35 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#F5C77E]" />
              VIP 图文教程 (网页/导出HTML)
            </button>
          )}
          <button
            type="button"
            onClick={onExportPatchZip}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            无损补丁 (.zip · 保留客户数据)
          </button>
          <button
            type="button"
            onClick={onExportFullZip}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-white flex items-center gap-1.5 cursor-pointer transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            导出多租户完整包 (.zip)
          </button>
        </div>
      </div>

      {/* Host Capacity & Server Access Config */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          className={`lg:col-span-7 rounded-2xl border p-4 space-y-2.5 ${
            capacity.oversold
              ? 'bg-rose-950/30 border-rose-500/40'
              : 'bg-[#120D0F] border-orange-500/[0.14]'
          }`}
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white">ECS 多租户承载评估 (16核 32G / 100Mbps 基准)</span>
            <span
              className={`font-mono font-semibold ${
                capacity.oversold ? 'text-rose-300' : 'text-emerald-400'
              }`}
            >
              {capacity.capacityHint}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs font-mono">
            <div className="bg-[#0A0708] border border-orange-500/10 rounded-xl p-2.5">
              <div className="text-zinc-500">有效月卡</div>
              <div className="text-lg font-bold text-white mt-0.5">
                {capacity.activeTenants}/{capacity.totalTenants} 户
              </div>
            </div>
            <div className="bg-[#0A0708] border border-orange-500/10 rounded-xl p-2.5">
              <div className="text-zinc-500">已售峰值槽位</div>
              <div className="text-lg font-bold text-[#FF8A3D] mt-0.5">
                {capacity.soldMaxWorkers} 窗
              </div>
            </div>
            <div className="bg-[#0A0708] border border-orange-500/10 rounded-xl p-2.5">
              <div className="text-zinc-500">满载峰值预估</div>
              <div className="text-lg font-bold text-amber-300 mt-0.5">
                ~{capacity.peakCpuEstimatePercent}% CPU · {capacity.peakRamEstimateGb}G
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white">服务端监听与交付地址</span>
            <label className="inline-flex items-center gap-1.5 text-emerald-400 cursor-pointer">
              <input
                type="checkbox"
                checked={saasSettings.listenHost === '0.0.0.0'}
                onChange={(e) =>
                  setSaasSettings((prev) => ({
                    ...prev,
                    listenHost: e.target.checked ? '0.0.0.0' : '127.0.0.1',
                  }))
                }
                className="accent-emerald-500"
              />
              公网绑定 (0.0.0.0)
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label htmlFor="saas-admin-pwd" className="block text-[11px] text-zinc-400 mb-1">
                管理员 (admin) 初始密码
              </label>
              <input
                id="saas-admin-pwd"
                type="text"
                value={saasSettings.adminPassword}
                onChange={(e) =>
                  setSaasSettings((prev) => ({ ...prev, adminPassword: e.target.value }))
                }
                className="w-full px-2.5 py-1.5 bg-zinc-950 border border-white/15 rounded-lg text-white font-mono"
              />
            </div>
            <div>
              <label htmlFor="saas-origin-input" className="block text-[11px] text-zinc-400 mb-1">
                客户访问网址 (用于生成交付卡)
              </label>
              <input
                id="saas-origin-input"
                type="text"
                value={serverOrigin}
                onChange={(e) => setServerOrigin(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-zinc-950 border border-white/15 rounded-lg text-white font-mono"
              />
            </div>
          </div>
          <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Share2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>账号池分享</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                    saasSettings.shareAdminAccountPool
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {saasSettings.shareAdminAccountPool ? '已开启' : '已关闭'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                {saasSettings.shareAdminAccountPool
                  ? `租户可共享管理员账号池（${adminReadyAccountsCount} 号 / h:${adminLikeHCount}），后端调度不暴露 Cookie`
                  : '关闭时各租户仅使用自身导入的独立账号池（物理隔离）'}
              </p>
            </div>
            <button
              id="saas-share-account-pool-toggle"
              type="button"
              role="switch"
              aria-checked={saasSettings.shareAdminAccountPool}
              aria-label="账号池分享开关"
              onClick={() =>
                setSaasSettings((prev) => ({
                  ...prev,
                  shareAdminAccountPool: !prev.shareAdminAccountPool,
                }))
              }
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                saasSettings.shareAdminAccountPool
                  ? 'bg-emerald-500 border-emerald-400'
                  : 'bg-zinc-800 border-white/15'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  saasSettings.shareAdminAccountPool ? 'translate-x-5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Add New Tenant Form */}
      <form
        onSubmit={handleAddTenant}
        className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">开通新月卡客户</h2>
          {formError && <span className="text-xs text-rose-400 font-medium">{formError}</span>}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 items-end text-xs">
          <div>
            <label htmlFor="tenant-user-input" className="block text-[11px] text-zinc-400 mb-1">
              登录账号
            </label>
            <input
              id="tenant-user-input"
              type="text"
              placeholder="如 zmt_wang"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono"
            />
          </div>
          <div>
            <label htmlFor="tenant-pwd-input" className="block text-[11px] text-zinc-400 mb-1">
              登录密码
            </label>
            <input
              id="tenant-pwd-input"
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono"
            />
          </div>
          <div>
            <label htmlFor="tenant-name-input" className="block text-[11px] text-zinc-400 mb-1">
              客户备注
            </label>
            <input
              id="tenant-name-input"
              type="text"
              placeholder="如 王总自媒体"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white"
            />
          </div>
          <div>
            <label htmlFor="tenant-plan-select" className="block text-[11px] text-zinc-400 mb-1">
              套餐档位
            </label>
            <select
              id="tenant-plan-select"
              value={planTier}
              onChange={(e) => handlePlanChange(e.target.value as SaasPlanTier)}
              className="w-full px-2 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white"
            >
              {Object.values(SAAS_PLAN_PRESETS).map((p) => (
                <option key={p.tier} value={p.tier}>
                  {p.label} ({p.priceLabel})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="tenant-conc-input" className="block text-[11px] text-zinc-400 mb-1">
              单篇并发上限
            </label>
            <input
              id="tenant-conc-input"
              type="number"
              min={1}
              max={60}
              value={maxConcurrency}
              onChange={(e) => setMaxConcurrency(Math.max(1, Number(e.target.value) || 1))}
              className="w-full px-2.5 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono"
            />
          </div>
          <div>
            <label htmlFor="tenant-tasks-input" className="block text-[11px] text-zinc-400 mb-1">
              最大同时篇数 / 天数
            </label>
            <div className="flex gap-1.5">
              <input
                id="tenant-tasks-input"
                type="number"
                min={1}
                max={50}
                title="最多同时运行篇数"
                value={maxActiveTasks}
                onChange={(e) => setMaxActiveTasks(Math.max(1, Number(e.target.value) || 1))}
                className="w-1/2 px-2 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-white font-mono"
              />
              <input
                id="tenant-days-input"
                type="number"
                min={1}
                max={365}
                title="开通天数"
                value={validDays}
                onChange={(e) => setValidDays(Math.max(1, Number(e.target.value) || 30))}
                className="w-1/2 px-2 py-1.5 bg-[#0A0708] border border-orange-500/15 focus:border-[#FF5A1A] focus:outline-none rounded-lg text-emerald-300 font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-1.5 px-3 bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-white font-semibold rounded-lg flex items-center justify-center gap-1 cursor-pointer transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            开通租户
          </button>
        </div>
        {planTier === 'enterprise_vip' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[#F5C77E]/15 text-xs items-center">
            <input
              type="text"
              value={vipBrandTitle}
              onChange={(e) => setVipBrandTitle(e.target.value)}
              placeholder="VIP 专属工作台抬头（如 XX投研 · 专属云端中枢）"
              className="px-2.5 py-1.5 bg-[#0A0708] border border-[#F5C77E]/25 focus:border-[#F5C77E] focus:outline-none rounded-lg text-white"
            />
            <input
              type="text"
              value={vipBadgeLabel}
              onChange={(e) => setVipBadgeLabel(e.target.value)}
              placeholder="尊享席位徽章（如 企业独享席位）"
              className="px-2.5 py-1.5 bg-[#0A0708] border border-[#F5C77E]/25 focus:border-[#F5C77E] focus:outline-none rounded-lg text-[#F5C77E]"
            />
            <label className="inline-flex items-center gap-2 text-[#F5C77E]/90 cursor-pointer">
              <input
                type="checkbox"
                checked={hideExpiryCountdown}
                onChange={(e) => setHideExpiryCountdown(e.target.checked)}
                className="accent-[#F5C77E]"
              />
              去月卡感（顶部隐藏到期倒计时）
            </label>
          </div>
        )}
      </form>

      {/* Tenant List Table */}
      <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white">已开通月卡租户列表 ({tenants.length})</h2>
          <span className="text-[11px] text-zinc-400 font-mono">
            到期或停用后，服务端立即拒绝登录并自动停止其在跑任务
          </span>
        </div>

        <div className="overflow-x-auto border border-orange-500/10 rounded-xl bg-[#0A0708]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-orange-500/10 text-zinc-400 bg-[#0D090B]">
                <th className="py-2.5 px-3 font-medium">客户 / 登录账号</th>
                <th className="py-2.5 px-3 font-medium">套餐与配额限制</th>
                <th className="py-2.5 px-3 font-medium">到期日 / 状态</th>
                <th className="py-2.5 px-3 font-medium">隔离目录</th>
                <th className="py-2.5 px-3 font-medium text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {tenants.map((t) => {
                const eff = getTenantEffectiveStatus(t);
                const isPreviewing = previewTenantId === t.id;
                return (
                  <tr key={t.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-white">{t.displayName}</span>
                        {isEnterpriseVipTenant(t) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[#F5C77E]/35 bg-[#F5C77E]/10 text-[#F5C77E] inline-flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" />
                            {t.vipBadgeLabel || '独享席位'}
                          </span>
                        )}
                        {t.telegramEnabled && t.telegramChatId && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            TG 已绑
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400">
                        {t.username} · 密: {t.password}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="text-orange-200 font-semibold">{t.planName}</div>
                      <div className="text-[11px] text-zinc-400">
                        并发≤{t.maxConcurrency} · 同时≤{t.maxActiveTasks}篇
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="text-zinc-200">{t.expiresAt}</div>
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          eff.code === 'active'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : eff.code === 'expiring_soon'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {eff.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-400">
                      <div>tenants/{t.username}/config.json</div>
                      {saasSettings.shareAdminAccountPool && (
                        <div className="text-[10px] text-emerald-400 mt-0.5">
                          已共享 admin 号池 ({adminReadyAccountsCount}号)
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRenew30(t.id)}
                          className="px-2 py-1 rounded bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 cursor-pointer inline-flex items-center gap-1"
                          title="续费 30 天"
                        >
                          <RefreshCw className="w-3 h-3" />
                          +30天
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleEnabled(t.id)}
                          className={`px-2 py-1 rounded border cursor-pointer inline-flex items-center gap-1 ${
                            t.enabled
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                          }`}
                        >
                          {t.enabled ? (
                            <>
                              <UserX className="w-3 h-3" />
                              停用
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3 h-3" />
                              启用
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyCard(t)}
                          className="px-2 py-1 rounded bg-[#1A1113] hover:bg-[#26171A] text-zinc-200 border border-orange-500/15 cursor-pointer inline-flex items-center gap-1"
                        >
                          {copiedId === t.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              已复制
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              交付卡
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingVipTenant({ ...t })}
                          className="px-2 py-1 rounded bg-[#1F1711] hover:bg-[#2B2016] text-[#F5C77E] border border-[#F5C77E]/30 cursor-pointer inline-flex items-center gap-1"
                          title="配置 VIP 专属抬头、动态配额与 Telegram 战报推送"
                        >
                          <Settings2 className="w-3 h-3" />
                          VIP配置
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectPreviewTenant(isPreviewing ? null : t.id)}
                          className={`px-2 py-1 rounded border cursor-pointer inline-flex items-center gap-1 ${
                            isPreviewing
                              ? 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] text-white border-[#FF8A3D]/60'
                              : 'bg-[#1A1113] hover:bg-[#26171A] text-orange-100 border-orange-500/20'
                          }`}
                          title="模拟该客户登录控制台时的界面与限流"
                        >
                          <Eye className="w-3 h-3" />
                          {isPreviewing ? '预览中' : '视角'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTenant(t.id)}
                          aria-label={`删除租户 ${t.username}`}
                          className="p-1 rounded bg-rose-500/10 hover:bg-rose-500/25 text-rose-300 border border-rose-500/25 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Persistent Daily & Per-Tenant Usage and Cost Billing Panel */}
      <div
        id="saas-billing-ledger-card"
        className="bg-[#120D0F] border border-orange-500/[0.16] rounded-2xl p-4 space-y-3.5"
      >
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#FF6A1A]" />
              <h2 className="text-sm font-bold text-white">
                按天 / 按租户持久化账单与成本核算（jobs_state.db 持久化 · 重启不归零）
              </h2>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              服务端每 15 秒增量落盘代理实扣 IP 与各租户交付量，按权重分摊每户真实成本；导出端管理员顶栏点「📊 账单统计」即看实时真账本。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label
              htmlFor="saas-billing-price-1k"
              className="inline-flex items-center gap-1.5 bg-[#0A0708] border border-orange-500/20 rounded-lg px-2.5 py-1 text-zinc-300"
            >
              <span>每千 IP 单价</span>
              <input
                id="saas-billing-price-1k"
                type="number"
                step="0.01"
                min={0}
                max={1000}
                value={pricePer1kText}
                onChange={(e) => handlePricePer1kChange(e.target.value)}
                className="w-16 bg-transparent text-right font-mono font-semibold text-[#FF8A3D] focus:outline-none"
              />
              <span className="text-zinc-500">元</span>
            </label>
            <button
              type="button"
              id="saas-billing-win-7"
              onClick={() => setBillingDays(7)}
              className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer transition-colors ${
                billingDays === 7
                  ? 'bg-[#FF6A1A]/20 border-[#FF6A1A]/60 text-orange-200 font-semibold'
                  : 'bg-[#0A0708] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              近 7 天
            </button>
            <button
              type="button"
              id="saas-billing-win-30"
              onClick={() => setBillingDays(30)}
              className={`px-2.5 py-1 rounded-lg border font-mono cursor-pointer transition-colors ${
                billingDays === 30
                  ? 'bg-[#FF6A1A]/20 border-[#FF6A1A]/60 text-orange-200 font-semibold'
                  : 'bg-[#0A0708] border-white/10 text-zinc-400 hover:text-white'
              }`}
            >
              近 30 天
            </button>
            <button
              type="button"
              id="saas-billing-export-csv"
              onClick={handleExportBillingCsv}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 inline-flex items-center gap-1 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              导出 CSV 对账单
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
          <div className="bg-[#0A0708] border border-orange-500/15 rounded-xl p-3">
            <div className="text-zinc-500">今日预估花费</div>
            <div
              id="saas-billing-today-cost"
              className="text-xl font-bold text-[#FF8A3D] mt-0.5 tabular-nums"
            >
              ¥{billingReport.today.cost_rmb.toFixed(2)}
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              {billingReport.today.jobs_completed} 篇 · {billingReport.today.reads.toLocaleString()} 阅读
            </div>
          </div>
          <div className="bg-[#0A0708] border border-orange-500/15 rounded-xl p-3">
            <div className="text-zinc-500">今日实扣 IP / 复用</div>
            <div className="text-xl font-bold text-emerald-400 mt-0.5 tabular-nums">
              {billingReport.today.billed_ips.toLocaleString()} IP
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              实扣复用 {billingReport.today.reuse_ratio.toFixed(2)}x
            </div>
          </div>
          <div className="bg-[#0A0708] border border-orange-500/15 rounded-xl p-3">
            <div className="text-zinc-500">近 {billingDays} 天累计花费</div>
            <div
              id="saas-billing-period-cost"
              className="text-xl font-bold text-white mt-0.5 tabular-nums"
            >
              ¥{billingReport.period_total.cost_rmb.toFixed(2)}
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              均价 ¥{billingReport.period_total.avg_cost_per_job_rmb.toFixed(2)}/篇 · 实扣{' '}
              {billingReport.period_total.billed_ips.toLocaleString()} IP
            </div>
          </div>
          <div className="bg-[#0A0708] border border-orange-500/15 rounded-xl p-3">
            <div className="text-zinc-500">按日均推算月成本</div>
            <div className="text-xl font-bold text-amber-300 mt-0.5 tabular-nums">
              ¥{billingReport.period_total.projected_30d_rmb.toFixed(2)}
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              活跃 {billingReport.period_total.active_days} 天 · 复用{' '}
              {billingReport.period_total.reuse_ratio.toFixed(2)}x
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            id="saas-billing-tab-tenant"
            onClick={() => setBillingTab('tenant')}
            className={`px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${
              billingTab === 'tenant'
                ? 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] text-white border-[#FF8A3D]/60 font-semibold'
                : 'bg-[#0A0708] border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            按租户核算 ({billingReport.by_tenant.length})
          </button>
          <button
            type="button"
            id="saas-billing-tab-day"
            onClick={() => setBillingTab('day')}
            className={`px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${
              billingTab === 'day'
                ? 'bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] text-white border-[#FF8A3D]/60 font-semibold'
                : 'bg-[#0A0708] border-white/10 text-zinc-400 hover:text-white'
            }`}
          >
            按天走势明细 ({billingReport.by_day.length} 天)
          </button>
        </div>

        <div className="overflow-x-auto border border-orange-500/10 rounded-xl bg-[#0A0708]">
          {billingTab === 'tenant' ? (
            <table id="saas-billing-tenant-table" className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-orange-500/10 text-zinc-400 bg-[#0D090B]">
                  <th className="py-2 px-3 font-medium">租户 / 备注</th>
                  <th className="py-2 px-3 font-medium">完成篇数</th>
                  <th className="py-2 px-3 font-medium">阅读 / 点赞 / 评论</th>
                  <th className="py-2 px-3 font-medium">分摊实扣 IP</th>
                  <th className="py-2 px-3 font-medium">单篇均价</th>
                  <th className="py-2 px-3 font-medium text-right">预估成本</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono">
                {billingReport.by_tenant.map((row) => (
                  <tr key={row.tenant} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-3 font-sans">
                      <div className="font-semibold text-white">{row.display_name}</div>
                      <div className="text-[11px] font-mono text-zinc-500">{row.tenant}</div>
                    </td>
                    <td className="py-2 px-3 text-zinc-200">{row.jobs_completed} 篇</td>
                    <td className="py-2 px-3 text-zinc-300">
                      {row.reads.toLocaleString()} /{' '}
                      <span className="text-emerald-400">{row.likes}</span> /{' '}
                      <span className="text-indigo-300">{row.comments}</span>
                    </td>
                    <td className="py-2 px-3 text-orange-200">
                      {row.est_billed_ips.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-zinc-400">
                      ¥{row.avg_cost_per_job_rmb.toFixed(2)}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-[#FF8A3D]">
                      ¥{row.cost_rmb.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table id="saas-billing-day-table" className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-orange-500/10 text-zinc-400 bg-[#0D090B]">
                  <th className="py-2 px-3 font-medium">日期</th>
                  <th className="py-2 px-3 font-medium">完成篇数</th>
                  <th className="py-2 px-3 font-medium">阅读 / 点赞 / 评论</th>
                  <th className="py-2 px-3 font-medium">提取 / 实扣 IP</th>
                  <th className="py-2 px-3 font-medium">复用倍率</th>
                  <th className="py-2 px-3 font-medium text-right">当日成本</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono">
                {billingReport.by_day.map((row) => (
                  <tr key={row.day} className="hover:bg-white/[0.02]">
                    <td className="py-2 px-3 text-white font-semibold">{row.day}</td>
                    <td className="py-2 px-3 text-zinc-200">{row.jobs_completed} 篇</td>
                    <td className="py-2 px-3 text-zinc-300">
                      {row.reads.toLocaleString()} /{' '}
                      <span className="text-emerald-400">{row.likes}</span> /{' '}
                      <span className="text-indigo-300">{row.comments}</span>
                    </td>
                    <td className="py-2 px-3 text-orange-200">
                      {row.extracted_ips.toLocaleString()} / {row.billed_ips.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-emerald-400">{row.reuse_ratio.toFixed(2)}x</td>
                    <td className="py-2 px-3 text-right font-bold text-[#FF8A3D]">
                      ¥{row.cost_rmb.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 3-Step ECS Deployment Note */}
      <div className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl p-4 text-xs text-zinc-400 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="bg-[#0A0708] rounded-xl p-3 border border-orange-500/10">
          <div className="font-bold text-white mb-1">1. 覆盖升级 ECS 服务端</div>
          <p>点击上方「无损补丁 (.zip)」解压覆盖到阿里云目录（自动保留原 config.json 与客户数据）。</p>
        </div>
        <div className="bg-[#0A0708] rounded-xl p-3 border border-orange-500/10">
          <div className="font-bold text-white mb-1">2. 放行端口 / 启动服务</div>
          <p>ECS 安全组放行 8686 端口，运行「0_服务端公网后台启动(无界面).bat」即可公网访问。</p>
        </div>
        <div className="bg-[#0A0708] rounded-xl p-3 border border-orange-500/10">
          <div className="font-bold text-white mb-1">3. 发号收租 · 0 源码外泄</div>
          <p>管理员用 admin 登录管理租户与续费；客户仅见专属工作台与自身任务，到期自动停机锁死。</p>
        </div>
      </div>
    </div>
  );
};
