export interface PerformanceBucket {
  minuteTs: number;
  label: string;
  reads: number;
  likeSuccess: number;
  likeAttempts: number;
  commentSuccess: number;
  commentAttempts: number;
}

export interface PerformancePoint {
  minuteTs: number;
  label: string;
  reads: number;
  likeRate: number;
  commentRate: number;
  likeAttempts: number;
  commentAttempts: number;
}

export interface PerformanceSummary {
  totalReads10m: number;
  readsPerMin: number;
  peakReadsPerMin: number;
  avgLikeRate: number;
  avgCommentRate: number;
  totalLikeSuccess: number;
  totalLikeAttempts: number;
  totalCommentSuccess: number;
  totalCommentAttempts: number;
  latestLabel: string;
}

export interface PerformanceEventInput {
  type: 'read' | 'like' | 'comment';
  success: boolean;
  count?: number;
}

export const PERF_WINDOW_MINUTES = 10;
const MINUTE_MS = 60_000;

export function floorToMinute(tsMs: number): number {
  return Math.floor(tsMs / MINUTE_MS) * MINUTE_MS;
}

export function formatMinuteLabel(tsMs: number): string {
  const d = new Date(tsMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function createEmptyBucket(minuteTs: number): PerformanceBucket {
  return {
    minuteTs,
    label: formatMinuteLabel(minuteTs),
    reads: 0,
    likeSuccess: 0,
    likeAttempts: 0,
    commentSuccess: 0,
    commentAttempts: 0,
  };
}

/**
 * Generates a realistic 10-minute rolling seed window so users immediately see
 * readable execution trends before launching new jobs.
 */
export function createInitialPerformanceBuckets(nowMs: number = Date.now()): PerformanceBucket[] {
  const endMin = floorToMinute(nowMs);
  const seedReads = [18, 22, 26, 24, 31, 29, 34, 30, 27, 25];
  const seedLikeSucc = [8, 10, 12, 11, 14, 13, 15, 13, 12, 11];
  const seedLikeAtt = [8, 10, 12, 12, 14, 13, 15, 13, 12, 11];
  const seedCommSucc = [4, 5, 5, 4, 6, 5, 6, 5, 5, 4];
  const seedCommAtt = [4, 5, 6, 4, 6, 6, 6, 5, 5, 4];

  const buckets: PerformanceBucket[] = [];
  for (let i = 0; i < PERF_WINDOW_MINUTES; i++) {
    const minuteTs = endMin - (PERF_WINDOW_MINUTES - 1 - i) * MINUTE_MS;
    buckets.push({
      minuteTs,
      label: formatMinuteLabel(minuteTs),
      reads: seedReads[i],
      likeSuccess: seedLikeSucc[i],
      likeAttempts: seedLikeAtt[i],
      commentSuccess: seedCommSucc[i],
      commentAttempts: seedCommAtt[i],
    });
  }
  return buckets;
}

export function createZeroPerformanceBuckets(nowMs: number = Date.now()): PerformanceBucket[] {
  const endMin = floorToMinute(nowMs);
  const buckets: PerformanceBucket[] = [];
  for (let i = 0; i < PERF_WINDOW_MINUTES; i++) {
    const minuteTs = endMin - (PERF_WINDOW_MINUTES - 1 - i) * MINUTE_MS;
    buckets.push(createEmptyBucket(minuteTs));
  }
  return buckets;
}

/**
 * Advances the rolling 10-minute timeline to `nowMs`, preserving existing minute
 * buckets inside the window and pruning buckets older than 10 minutes.
 */
export function rollPerformanceWindow(
  buckets: PerformanceBucket[],
  nowMs: number = Date.now()
): PerformanceBucket[] {
  const endMin = floorToMinute(nowMs);
  const startMin = endMin - (PERF_WINDOW_MINUTES - 1) * MINUTE_MS;
  const byTs = new Map<number, PerformanceBucket>();
  for (const b of buckets) {
    const key = floorToMinute(b.minuteTs);
    if (key >= startMin && key <= endMin) {
      byTs.set(key, { ...b, minuteTs: key, label: formatMinuteLabel(key) });
    }
  }
  const rolled: PerformanceBucket[] = [];
  for (let i = 0; i < PERF_WINDOW_MINUTES; i++) {
    const ts = startMin + i * MINUTE_MS;
    rolled.push(byTs.get(ts) || createEmptyBucket(ts));
  }
  return rolled;
}

export function recordPerformanceEvent(
  buckets: PerformanceBucket[],
  event: PerformanceEventInput,
  nowMs: number = Date.now()
): PerformanceBucket[] {
  const rolled = rollPerformanceWindow(buckets, nowMs);
  const lastIdx = rolled.length - 1;
  const target = { ...rolled[lastIdx] };
  const delta = Math.max(1, Math.trunc(event.count ?? 1));

  if (event.type === 'read') {
    if (event.success) {
      target.reads += delta;
    }
  } else if (event.type === 'like') {
    target.likeAttempts += delta;
    if (event.success) {
      target.likeSuccess += delta;
    }
  } else if (event.type === 'comment') {
    target.commentAttempts += delta;
    if (event.success) {
      target.commentSuccess += delta;
    }
  }

  rolled[lastIdx] = target;
  return rolled;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function derivePerformanceSeries(buckets: PerformanceBucket[]): {
  points: PerformancePoint[];
  summary: PerformanceSummary;
} {
  const safeBuckets =
    buckets.length > 0 ? buckets : createZeroPerformanceBuckets();

  let totalReads10m = 0;
  let peakReadsPerMin = 0;
  let totalLikeSuccess = 0;
  let totalLikeAttempts = 0;
  let totalCommentSuccess = 0;
  let totalCommentAttempts = 0;

  let carryLikeRate = 100;
  let carryCommentRate = 100;

  const points: PerformancePoint[] = safeBuckets.map((b) => {
    totalReads10m += b.reads;
    if (b.reads > peakReadsPerMin) peakReadsPerMin = b.reads;
    totalLikeSuccess += b.likeSuccess;
    totalLikeAttempts += b.likeAttempts;
    totalCommentSuccess += b.commentSuccess;
    totalCommentAttempts += b.commentAttempts;

    const likeRate =
      b.likeAttempts > 0
        ? round1((b.likeSuccess / b.likeAttempts) * 100)
        : carryLikeRate;
    const commentRate =
      b.commentAttempts > 0
        ? round1((b.commentSuccess / b.commentAttempts) * 100)
        : carryCommentRate;

    carryLikeRate = likeRate;
    carryCommentRate = commentRate;

    return {
      minuteTs: b.minuteTs,
      label: b.label,
      reads: b.reads,
      likeRate,
      commentRate,
      likeAttempts: b.likeAttempts,
      commentAttempts: b.commentAttempts,
    };
  });

  const avgLikeRate =
    totalLikeAttempts > 0
      ? round1((totalLikeSuccess / totalLikeAttempts) * 100)
      : 100;
  const avgCommentRate =
    totalCommentAttempts > 0
      ? round1((totalCommentSuccess / totalCommentAttempts) * 100)
      : 100;

  return {
    points,
    summary: {
      totalReads10m,
      readsPerMin: round1(totalReads10m / Math.max(1, safeBuckets.length)),
      peakReadsPerMin,
      avgLikeRate,
      avgCommentRate,
      totalLikeSuccess,
      totalLikeAttempts,
      totalCommentSuccess,
      totalCommentAttempts,
      latestLabel: safeBuckets[safeBuckets.length - 1]?.label || '--:--',
    },
  };
}
