import { TenantAccount } from './tenantEngine';

export interface DailyTenantUsageRecord {
  day: string; // YYYY-MM-DD
  tenant: string;
  jobs_completed: number;
  reads: number;
  likes: number;
  comments: number;
  proxy_hits: number;
  est_billed_ips: number;
}

export interface DailyProxyUsageRecord {
  day: string; // YYYY-MM-DD
  api_calls: number;
  extracted_ips: number;
  billed_ips: number;
  assigned_hits: number;
  hard_evicts: number;
}

export interface BillingDayRow {
  day: string;
  jobs_completed: number;
  reads: number;
  likes: number;
  comments: number;
  extracted_ips: number;
  billed_ips: number;
  assigned_hits: number;
  hard_evicts: number;
  reuse_ratio: number;
  cost_rmb: number;
}

export interface BillingTenantRow {
  tenant: string;
  display_name: string;
  jobs_completed: number;
  reads: number;
  likes: number;
  comments: number;
  est_billed_ips: number;
  cost_rmb: number;
  avg_cost_per_job_rmb: number;
}

export interface BillingSummaryReport {
  days_window: number;
  unit_price_per_ip_rmb: number;
  unit_price_per_1k_rmb: number;
  today: {
    day: string;
    jobs_completed: number;
    reads: number;
    likes: number;
    comments: number;
    extracted_ips: number;
    billed_ips: number;
    reuse_ratio: number;
    cost_rmb: number;
  };
  period_total: {
    active_days: number;
    jobs_completed: number;
    reads: number;
    likes: number;
    comments: number;
    extracted_ips: number;
    billed_ips: number;
    reuse_ratio: number;
    cost_rmb: number;
    avg_cost_per_job_rmb: number;
    projected_30d_rmb: number;
  };
  by_day: BillingDayRow[];
  by_tenant: BillingTenantRow[];
}

/**
 * Default unit price calibrated to 51daili direct 3-min pool:
 * 200 RMB => 220 credits, 0.0012 credits/IP => ~0.0010909 RMB/IP (~1.09 RMB / 1,000 IPs).
 */
export const DEFAULT_PROXY_IP_UNIT_PRICE_RMB = 0.001091;

export function normalizeUnitPricePer1k(rawPer1k: number): number {
  const n = Number(rawPer1k);
  if (!Number.isFinite(n) || n < 0) return Number((DEFAULT_PROXY_IP_UNIT_PRICE_RMB * 1000).toFixed(2));
  return Math.min(1000, Math.max(0, Number(n.toFixed(4))));
}

export function unitPricePer1kToPerIp(per1kRmb: number): number {
  return normalizeUnitPricePer1k(per1kRmb) / 1000;
}

export function unitPricePerIpToPer1k(perIpRmb: number): number {
  const n = Number(perIpRmb);
  if (!Number.isFinite(n) || n < 0) return Number((DEFAULT_PROXY_IP_UNIT_PRICE_RMB * 1000).toFixed(2));
  return Number((n * 1000).toFixed(2));
}

export function calculateProxyCostRmb(billedIps: number, unitPricePerIpRmb: number): number {
  const ips = Math.max(0, Number(billedIps) || 0);
  const price = Math.max(0, Number(unitPricePerIpRmb) || 0);
  return Number((ips * price).toFixed(2));
}

/**
 * Proportionally allocates a batch of real billed IPs across concurrent tenants
 * based on each tenant's incremental action weight (reads + likes + comments).
 */
export function allocateBilledIpsAcrossTenants(
  deltaBilledIps: number,
  tenantDeltas: Record<string, { reads: number; likes: number; comments: number }>
): Record<string, number> {
  const result: Record<string, number> = {};
  const entries = Object.entries(tenantDeltas)
    .map(([tenant, d]) => ({
      tenant,
      weight: Math.max(0, Number(d.reads) || 0) + Math.max(0, Number(d.likes) || 0) + Math.max(0, Number(d.comments) || 0),
    }))
    .filter((x) => x.weight > 0);
  const totalWeight = entries.reduce((sum, x) => sum + x.weight, 0);
  if (deltaBilledIps <= 0 || totalWeight <= 0) {
    return result;
  }
  for (const item of entries) {
    result[item.tenant] = Number(((deltaBilledIps * item.weight) / totalWeight).toFixed(3));
  }
  return result;
}

export function buildBillingSummaryReport(params: {
  dailyTenantRows: DailyTenantUsageRecord[];
  dailyProxyRows: DailyProxyUsageRecord[];
  tenants: TenantAccount[];
  unitPricePerIpRmb: number;
  daysWindow?: number;
  todayIso?: string;
}): BillingSummaryReport {
  const daysWindow = Math.max(1, Math.min(365, Math.floor(params.daysWindow ?? 30)));
  const todayIso = params.todayIso || new Date().toISOString().slice(0, 10);
  const cutoffDate = new Date(`${todayIso}T00:00:00Z`);
  cutoffDate.setUTCDate(cutoffDate.getUTCDate() - (daysWindow - 1));
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);

  const unitPerIp = Math.max(0, Number(params.unitPricePerIpRmb) || 0);
  const unitPer1k = unitPricePerIpToPer1k(unitPerIp);

  const displayNameMap = new Map<string, string>();
  displayNameMap.set('admin', '管理员 (admin)');
  for (const t of params.tenants) {
    displayNameMap.set(t.username, t.displayName || t.username);
  }

  const dayMap = new Map<
    string,
    {
      jobs_completed: number;
      reads: number;
      likes: number;
      comments: number;
      extracted_ips: number;
      billed_ips: number;
      assigned_hits: number;
      hard_evicts: number;
      est_tenant_ips: number;
    }
  >();

  const tenantMap = new Map<
    string,
    {
      jobs_completed: number;
      reads: number;
      likes: number;
      comments: number;
      est_billed_ips: number;
    }
  >();

  const ensureDay = (day: string) => {
    let cur = dayMap.get(day);
    if (!cur) {
      cur = {
        jobs_completed: 0,
        reads: 0,
        likes: 0,
        comments: 0,
        extracted_ips: 0,
        billed_ips: 0,
        assigned_hits: 0,
        hard_evicts: 0,
        est_tenant_ips: 0,
      };
      dayMap.set(day, cur);
    }
    return cur;
  };

  for (const r of params.dailyTenantRows) {
    if (!r.day || r.day < cutoffIso || r.day > todayIso) continue;
    const d = ensureDay(r.day);
    d.jobs_completed += Math.max(0, r.jobs_completed || 0);
    d.reads += Math.max(0, r.reads || 0);
    d.likes += Math.max(0, r.likes || 0);
    d.comments += Math.max(0, r.comments || 0);
    d.est_tenant_ips += Math.max(0, r.est_billed_ips || 0);

    const tKey = r.tenant || 'admin';
    const curT = tenantMap.get(tKey) || {
      jobs_completed: 0,
      reads: 0,
      likes: 0,
      comments: 0,
      est_billed_ips: 0,
    };
    curT.jobs_completed += Math.max(0, r.jobs_completed || 0);
    curT.reads += Math.max(0, r.reads || 0);
    curT.likes += Math.max(0, r.likes || 0);
    curT.comments += Math.max(0, r.comments || 0);
    curT.est_billed_ips += Math.max(0, r.est_billed_ips || 0);
    tenantMap.set(tKey, curT);
  }

  for (const p of params.dailyProxyRows) {
    if (!p.day || p.day < cutoffIso || p.day > todayIso) continue;
    const d = ensureDay(p.day);
    d.extracted_ips += Math.max(0, p.extracted_ips || 0);
    d.billed_ips += Math.max(0, p.billed_ips || 0);
    d.assigned_hits += Math.max(0, p.assigned_hits || 0);
    d.hard_evicts += Math.max(0, p.hard_evicts || 0);
  }

  const byDay: BillingDayRow[] = Array.from(dayMap.entries())
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([day, v]) => {
      const effectiveBilled = v.billed_ips > 0 ? v.billed_ips : Math.round(v.est_tenant_ips);
      const effectiveAssigned = v.assigned_hits > 0 ? v.assigned_hits : v.reads + v.likes + v.comments;
      const reuse = effectiveBilled > 0 ? Number((effectiveAssigned / effectiveBilled).toFixed(2)) : 1.0;
      return {
        day,
        jobs_completed: v.jobs_completed,
        reads: v.reads,
        likes: v.likes,
        comments: v.comments,
        extracted_ips: v.extracted_ips,
        billed_ips: effectiveBilled,
        assigned_hits: effectiveAssigned,
        hard_evicts: v.hard_evicts,
        reuse_ratio: reuse,
        cost_rmb: calculateProxyCostRmb(effectiveBilled, unitPerIp),
      };
    });

  const byTenant: BillingTenantRow[] = Array.from(tenantMap.entries())
    .map(([tenant, v]) => {
      const estIps = Math.round(v.est_billed_ips);
      const cost = calculateProxyCostRmb(estIps, unitPerIp);
      const effectiveJobs = v.jobs_completed > 0 ? v.jobs_completed : Math.max(1, Math.round(v.reads / 1000));
      return {
        tenant,
        display_name: displayNameMap.get(tenant) || tenant,
        jobs_completed: v.jobs_completed,
        reads: v.reads,
        likes: v.likes,
        comments: v.comments,
        est_billed_ips: estIps,
        cost_rmb: cost,
        avg_cost_per_job_rmb: effectiveJobs > 0 ? Number((cost / effectiveJobs).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => b.cost_rmb - a.cost_rmb || b.reads - a.reads);

  const todayRow = byDay.find((d) => d.day === todayIso);
  const today = todayRow
    ? {
        day: todayIso,
        jobs_completed: todayRow.jobs_completed,
        reads: todayRow.reads,
        likes: todayRow.likes,
        comments: todayRow.comments,
        extracted_ips: todayRow.extracted_ips,
        billed_ips: todayRow.billed_ips,
        reuse_ratio: todayRow.reuse_ratio,
        cost_rmb: todayRow.cost_rmb,
      }
    : {
        day: todayIso,
        jobs_completed: 0,
        reads: 0,
        likes: 0,
        comments: 0,
        extracted_ips: 0,
        billed_ips: 0,
        reuse_ratio: 1.0,
        cost_rmb: 0,
      };

  const sumJobs = byDay.reduce((s, d) => s + d.jobs_completed, 0);
  const sumReads = byDay.reduce((s, d) => s + d.reads, 0);
  const sumLikes = byDay.reduce((s, d) => s + d.likes, 0);
  const sumComments = byDay.reduce((s, d) => s + d.comments, 0);
  const sumExtracted = byDay.reduce((s, d) => s + d.extracted_ips, 0);
  const sumBilled = byDay.reduce((s, d) => s + d.billed_ips, 0);
  const sumAssigned = byDay.reduce((s, d) => s + d.assigned_hits, 0);
  const totalCost = calculateProxyCostRmb(sumBilled, unitPerIp);
  const activeDays = byDay.filter((d) => d.reads > 0 || d.billed_ips > 0 || d.jobs_completed > 0).length;
  const projected30d = activeDays > 0 ? Number(((totalCost / activeDays) * 30).toFixed(2)) : 0;
  const effJobsTotal = sumJobs > 0 ? sumJobs : sumReads > 0 ? Math.max(1, Math.round(sumReads / 1000)) : 0;

  return {
    days_window: daysWindow,
    unit_price_per_ip_rmb: unitPerIp,
    unit_price_per_1k_rmb: unitPer1k,
    today,
    period_total: {
      active_days: activeDays,
      jobs_completed: sumJobs,
      reads: sumReads,
      likes: sumLikes,
      comments: sumComments,
      extracted_ips: sumExtracted,
      billed_ips: sumBilled,
      reuse_ratio: sumBilled > 0 ? Number((sumAssigned / sumBilled).toFixed(2)) : 1.0,
      cost_rmb: totalCost,
      avg_cost_per_job_rmb: effJobsTotal > 0 ? Number((totalCost / effJobsTotal).toFixed(2)) : 0,
      projected_30d_rmb: projected30d,
    },
    by_day: byDay,
    by_tenant: byTenant,
  };
}

export function buildBillingCsv(report: BillingSummaryReport): string {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines: string[] = [
    '\uFEFF报表类型,日期/租户,备注名称,完成篇数,累计阅读,累计点赞,累计评论,实扣IP,复用倍率,单篇均价(元),预估成本(元)',
  ];
  for (const t of report.by_tenant) {
    lines.push(
      [
        '按租户汇总',
        t.tenant,
        t.display_name,
        t.jobs_completed,
        t.reads,
        t.likes,
        t.comments,
        t.est_billed_ips,
        '-',
        t.avg_cost_per_job_rmb.toFixed(2),
        t.cost_rmb.toFixed(2),
      ]
        .map(esc)
        .join(',')
    );
  }
  for (const d of report.by_day) {
    lines.push(
      [
        '按天汇总',
        d.day,
        '全服汇总',
        d.jobs_completed,
        d.reads,
        d.likes,
        d.comments,
        d.billed_ips,
        `${d.reuse_ratio.toFixed(2)}x`,
        d.jobs_completed > 0 ? (d.cost_rmb / d.jobs_completed).toFixed(2) : '-',
        d.cost_rmb.toFixed(2),
      ]
        .map(esc)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

/**
 * Deterministic preview billing dataset aligned with current tenants so the Web Console
 * displays realistic multi-day / per-tenant cost analytics before exporting to ECS.
 */
export function buildDemoBillingSeed(tenants: TenantAccount[], todayIso?: string): {
  dailyTenantRows: DailyTenantUsageRecord[];
  dailyProxyRows: DailyProxyUsageRecord[];
} {
  const baseIso = todayIso || new Date().toISOString().slice(0, 10);
  const dayOffset = (offsetDays: number) => {
    const dt = new Date(`${baseIso}T00:00:00Z`);
    dt.setUTCDate(dt.getUTCDate() - offsetDays);
    return dt.toISOString().slice(0, 10);
  };

  const t1 = tenants[0]?.username || 'vip_quant';
  const t2 = tenants[1]?.username || 'zmt_alpha';
  const d0 = dayOffset(0);
  const d1 = dayOffset(1);
  const d2 = dayOffset(2);
  const d3 = dayOffset(3);
  const d4 = dayOffset(4);

  const dailyTenantRows: DailyTenantUsageRecord[] = [
    { day: d0, tenant: t1, jobs_completed: 38, reads: 38200, likes: 720, comments: 680, proxy_hits: 39600, est_billed_ips: 13200 },
    { day: d0, tenant: t2, jobs_completed: 14, reads: 14100, likes: 240, comments: 256, proxy_hits: 14596, est_billed_ips: 4860 },
    { day: d0, tenant: 'admin', jobs_completed: 6, reads: 5627, likes: 101, comments: 100, proxy_hits: 5828, est_billed_ips: 2123 },
    { day: d1, tenant: t1, jobs_completed: 32, reads: 32000, likes: 580, comments: 510, proxy_hits: 33090, est_billed_ips: 11200 },
    { day: d1, tenant: t2, jobs_completed: 16, reads: 16400, likes: 260, comments: 240, proxy_hits: 16900, est_billed_ips: 5720 },
    { day: d2, tenant: t1, jobs_completed: 28, reads: 28500, likes: 490, comments: 460, proxy_hits: 29450, est_billed_ips: 9980 },
    { day: d2, tenant: 'admin', jobs_completed: 8, reads: 8100, likes: 120, comments: 115, proxy_hits: 8335, est_billed_ips: 2840 },
    { day: d3, tenant: t1, jobs_completed: 34, reads: 34200, likes: 610, comments: 580, proxy_hits: 35390, est_billed_ips: 11850 },
    { day: d3, tenant: t2, jobs_completed: 12, reads: 12000, likes: 180, comments: 190, proxy_hits: 12370, est_billed_ips: 4210 },
    { day: d4, tenant: t1, jobs_completed: 25, reads: 25000, likes: 420, comments: 390, proxy_hits: 25810, est_billed_ips: 8820 },
  ];

  const dailyProxyRows: DailyProxyUsageRecord[] = [
    { day: d0, api_calls: 963, extracted_ips: 20183, billed_ips: 20183, assigned_hits: 90620, hard_evicts: 42 },
    { day: d1, api_calls: 812, extracted_ips: 17420, billed_ips: 16920, assigned_hits: 76140, hard_evicts: 36 },
    { day: d2, api_calls: 615, extracted_ips: 13240, billed_ips: 12820, assigned_hits: 57690, hard_evicts: 28 },
    { day: d3, api_calls: 774, extracted_ips: 16650, billed_ips: 16060, assigned_hits: 72270, hard_evicts: 31 },
    { day: d4, api_calls: 428, extracted_ips: 9240, billed_ips: 8820, assigned_hits: 39690, hard_evicts: 19 },
  ];

  return { dailyTenantRows, dailyProxyRows };
}
