import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PerformanceBucket,
  derivePerformanceSeries,
} from '../engine/telemetryEngine';

interface RealtimePerfDashboardProps {
  buckets: PerformanceBucket[];
  isRunning: boolean;
  variant?: 'tenant' | 'admin';
}

type SeriesKey = 'reads' | 'likeRate' | 'commentRate';

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const RealtimePerfDashboard: React.FC<RealtimePerfDashboardProps> = ({
  buckets,
  isRunning,
  variant = 'tenant',
}) => {
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesKey, boolean>>({
    reads: true,
    likeRate: true,
    commentRate: true,
  });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState<number>(variant === 'admin' ? 1220 : 960);

  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w >= 280) setChartWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { points, summary } = useMemo(
    () => derivePerformanceSeries(buckets),
    [buckets]
  );

  const toggleSeries = (key: SeriesKey) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.reads && !next.likeRate && !next.commentRate) {
        return prev;
      }
      return next;
    });
  };

  // Chart viewport math (1:1 CSS pixel SVG coordinate space for crisp edge-to-edge layout)
  const W = chartWidth;
  const H = 142;
  const padL = 34;
  const padR = 40;
  const padT = 14;
  const padB = 24;
  const innerW = Math.max(120, W - padL - padR);
  const innerH = H - padT - padB;

  const maxReadsAxis = Math.max(10, Math.ceil(summary.peakReadsPerMin * 1.25 / 5) * 5);

  const stepX = points.length > 1 ? innerW / (points.length - 1) : innerW;

  const readCoords = points.map((pt, idx) => ({
    x: padL + idx * stepX,
    y: padT + innerH - (Math.min(maxReadsAxis, pt.reads) / maxReadsAxis) * innerH,
  }));

  const likeCoords = points.map((pt, idx) => ({
    x: padL + idx * stepX,
    y: padT + innerH - (Math.max(0, Math.min(100, pt.likeRate)) / 100) * innerH,
  }));

  const commentCoords = points.map((pt, idx) => ({
    x: padL + idx * stepX,
    y: padT + innerH - (Math.max(0, Math.min(100, pt.commentRate)) / 100) * innerH,
  }));

  const readPath = buildSmoothPath(readCoords);
  const readAreaPath =
    readCoords.length > 1
      ? `${readPath} L ${readCoords[readCoords.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${readCoords[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';
  const likePath = buildSmoothPath(likeCoords);
  const commentPath = buildSmoothPath(commentCoords);

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length ? hoverIdx : null;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;
  const activeX = activeIdx !== null ? padL + activeIdx * stepX : null;

  const gradId = variant === 'tenant' ? 'perfReadGradTenant' : 'perfReadGradAdmin';

  return (
    <section
      id={variant === 'tenant' ? 'tenant-perf-dashboard' : 'admin-perf-dashboard'}
      aria-label="近10分钟实时执行效率仪表盘"
      className="bg-[#120D0F] border border-orange-500/[0.14] rounded-2xl overflow-hidden"
    >
      {/* Top Header + 3 Crisp KPI Figures */}
      <div className="px-5 py-3.5 sm:px-6 border-b border-orange-500/[0.1] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-white">近 10 分钟实时效率</h2>
          <span className="text-xs text-zinc-500 font-mono tabular-nums">
            {isRunning ? '执行采集更新中' : '窗口监控就绪'} · 截至 {summary.latestLabel}
          </span>
        </div>

        {/* Interactive Legend / KPI Toggle Bar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 tabular-nums">
          <button
            type="button"
            onClick={() => toggleSeries('reads')}
            aria-pressed={visibleSeries.reads}
            className={`group flex items-baseline gap-2 text-left transition-opacity cursor-pointer ${
              visibleSeries.reads ? 'opacity-100' : 'opacity-40 hover:opacity-70'
            }`}
          >
            <span className="inline-block w-2.5 h-0.5 rounded-full bg-[#FF6A1A] self-center" />
            <span className="text-xs text-zinc-400">阅读数</span>
            <span
              data-testid="perf-total-reads"
              className="text-sm font-semibold font-mono text-white"
            >
              {summary.totalReads10m}
            </span>
            <span className="text-[11px] font-mono text-zinc-500">
              ({summary.readsPerMin}/分)
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleSeries('likeRate')}
            aria-pressed={visibleSeries.likeRate}
            className={`group flex items-baseline gap-2 text-left transition-opacity cursor-pointer ${
              visibleSeries.likeRate ? 'opacity-100' : 'opacity-40 hover:opacity-70'
            }`}
          >
            <span className="inline-block w-2.5 h-0.5 rounded-full bg-emerald-400 self-center" />
            <span className="text-xs text-zinc-400">点赞成功率</span>
            <span
              data-testid="perf-like-rate"
              className="text-sm font-semibold font-mono text-emerald-400"
            >
              {summary.avgLikeRate.toFixed(1)}%
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleSeries('commentRate')}
            aria-pressed={visibleSeries.commentRate}
            className={`group flex items-baseline gap-2 text-left transition-opacity cursor-pointer ${
              visibleSeries.commentRate ? 'opacity-100' : 'opacity-40 hover:opacity-70'
            }`}
          >
            <span className="inline-block w-2.5 h-0.5 rounded-full bg-amber-400 self-center" />
            <span className="text-xs text-zinc-400">评论成功率</span>
            <span
              data-testid="perf-comment-rate"
              className="text-sm font-semibold font-mono text-amber-300"
            >
              {summary.avgCommentRate.toFixed(1)}%
            </span>
          </button>
        </div>
      </div>

      {/* Dynamic Dual-Axis Line Chart */}
      <div className="px-4 py-3 sm:px-6 relative">
        {/* Compact Hover / Latest Readout Strip */}
        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-500 mb-1.5">
          <span>左轴：阅读增量 (次/分)</span>
          {activePoint ? (
            <span className="text-zinc-200">
              {activePoint.label} · 阅读{' '}
              <strong className="text-[#FF7A18]">{activePoint.reads}</strong> · 点赞{' '}
              <strong className="text-emerald-400">{activePoint.likeRate.toFixed(1)}%</strong> · 评论{' '}
              <strong className="text-amber-300">{activePoint.commentRate.toFixed(1)}%</strong>
            </span>
          ) : (
            <span>悬停折线查看单分钟明细 · 右轴：成功率 (%)</span>
          )}
        </div>

        <div ref={chartWrapRef} className="w-full">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="近10分钟阅读数、点赞成功率与评论成功率动态折线图"
          className="w-full h-[142px] block select-none overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FF5A1A" stopOpacity="0.28" />
              <stop offset="65%" stopColor="#DC2626" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#DC2626" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Horizontal Hairline Grid + Dual Y-Axis Labels */}
          {[0, 0.5, 1].map((ratio) => {
            const y = padT + innerH * (1 - ratio);
            const leftVal = Math.round(maxReadsAxis * ratio);
            const rightVal = Math.round(100 * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  y1={y}
                  x2={W - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray={ratio === 0 ? undefined : '3 4'}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#71717A"
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {leftVal}
                </text>
                <text
                  x={W - padR + 8}
                  y={y + 3.5}
                  textAnchor="start"
                  fill="#71717A"
                  fontSize="10"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {rightVal}%
                </text>
              </g>
            );
          })}

          {/* Reads Soft Area & Line */}
          {visibleSeries.reads && readAreaPath && (
            <path d={readAreaPath} fill={`url(#${gradId})`} />
          )}
          {visibleSeries.reads && readPath && (
            <path
              d={readPath}
              fill="none"
              stroke="#FF6A1A"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Like Success Rate Line */}
          {visibleSeries.likeRate && likePath && (
            <path
              d={likePath}
              fill="none"
              stroke="#34D399"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Comment Success Rate Line */}
          {visibleSeries.commentRate && commentPath && (
            <path
              d={commentPath}
              fill="none"
              stroke="#F59E0B"
              strokeWidth="1.8"
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Active Hover Crosshair & Nodes */}
          {activeX !== null && activeIdx !== null && (
            <g>
              <line
                x1={activeX}
                y1={padT}
                x2={activeX}
                y2={padT + innerH}
                stroke="rgba(255,106,26,0.28)"
                strokeWidth="1"
              />
              {visibleSeries.reads && (
                <circle
                  cx={readCoords[activeIdx].x}
                  cy={readCoords[activeIdx].y}
                  r="4"
                  fill="#FF6A1A"
                  stroke="#0C0809"
                  strokeWidth="2"
                />
              )}
              {visibleSeries.likeRate && (
                <circle
                  cx={likeCoords[activeIdx].x}
                  cy={likeCoords[activeIdx].y}
                  r="3.5"
                  fill="#34D399"
                  stroke="#0C0809"
                  strokeWidth="2"
                />
              )}
              {visibleSeries.commentRate && (
                <circle
                  cx={commentCoords[activeIdx].x}
                  cy={commentCoords[activeIdx].y}
                  r="3.5"
                  fill="#F59E0B"
                  stroke="#0C0809"
                  strokeWidth="2"
                />
              )}
            </g>
          )}

          {/* Latest Minute Terminal Dots (subtle, non-pulsing) */}
          {activeIdx === null && points.length > 0 && (
            <g>
              {visibleSeries.reads && (
                <circle
                  cx={readCoords[readCoords.length - 1].x}
                  cy={readCoords[readCoords.length - 1].y}
                  r="3"
                  fill="#FF6A1A"
                />
              )}
              {visibleSeries.likeRate && (
                <circle
                  cx={likeCoords[likeCoords.length - 1].x}
                  cy={likeCoords[likeCoords.length - 1].y}
                  r="2.8"
                  fill="#34D399"
                />
              )}
              {visibleSeries.commentRate && (
                <circle
                  cx={commentCoords[commentCoords.length - 1].x}
                  cy={commentCoords[commentCoords.length - 1].y}
                  r="2.8"
                  fill="#F59E0B"
                />
              )}
            </g>
          )}

          {/* X-Axis Timestamps */}
          {points.map((pt, idx) => {
            const x = padL + idx * stepX;
            const isHighlighted = activeIdx === idx;
            return (
              <text
                key={pt.minuteTs}
                x={x}
                y={H - 5}
                textAnchor="middle"
                fill={isHighlighted ? '#E4E4E7' : '#71717A'}
                fontSize="10"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {pt.label}
              </text>
            );
          })}

          {/* Invisible Hover Hit Columns */}
          {points.map((pt, idx) => {
            const colW = stepX;
            const x = padL + idx * stepX - colW / 2;
            return (
              <rect
                key={`hit-${pt.minuteTs}`}
                x={Math.max(padL, x)}
                y={padT}
                width={colW}
                height={innerH + padB}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>
        </div>
      </div>
    </section>
  );
};
