import type express from 'express';

export interface StageTiming {
  name: string;
  durationMs: number;
  desc?: string;
}

export interface RequestPerfRecord {
  timestamp: string;
  route: string;
  status: number;
  totalMs: number;
  cacheStatus: 'hit-memory' | 'hit-disk' | 'coalesced' | 'miss' | 'bypass';
  model?: string;
  attempts?: number;
  upstreamMs?: number;
  itemCount?: number;
  responseBytes?: number;
  errorCode?: string;
  stages: Record<string, number>;
}

interface RouteRollup {
  samples: RequestPerfRecord[];
  totalRequests: number;
  cacheHits: number;
  coalescedHits: number;
  errors: number;
  timeouts: number;
}

const MAX_SAMPLES_PER_ROUTE = 120;
const SLOW_REQUEST_THRESHOLD_MS = 5000;
const routeStats = new Map<string, RouteRollup>();

function roundMs(ms: number): number {
  return Math.round(ms * 10) / 10;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return roundMs(sorted[idx]);
}

export class RequestPerfTracker {
  public readonly route: string;
  private readonly startTime: number;
  private readonly stages: StageTiming[] = [];
  private cacheStatus: RequestPerfRecord['cacheStatus'] = 'miss';
  private model?: string;
  private attempts?: number;
  private upstreamMs?: number;
  private itemCount?: number;
  private errorCode?: string;

  constructor(route: string) {
    this.route = route;
    this.startTime = performance.now();
  }

  public recordStage(name: string, durationMs: number, desc?: string): void {
    this.stages.push({ name, durationMs: roundMs(durationMs), desc });
  }

  public async timeStage<T>(name: string, fn: () => Promise<T>, desc?: string): Promise<T> {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      this.recordStage(name, performance.now() - t0, desc);
    }
  }

  public setCacheStatus(status: RequestPerfRecord['cacheStatus']): void {
    this.cacheStatus = status;
  }

  public setUpstreamMeta(meta: { model?: string; attempts?: number; upstreamMs?: number }): void {
    if (meta.model) this.model = meta.model;
    if (typeof meta.attempts === 'number') this.attempts = meta.attempts;
    if (typeof meta.upstreamMs === 'number') this.upstreamMs = roundMs(meta.upstreamMs);
  }

  public setItemCount(count: number): void {
    this.itemCount = count;
  }

  public setErrorCode(code: string): void {
    this.errorCode = code;
  }

  public getElapsedMs(): number {
    return roundMs(performance.now() - this.startTime);
  }

  public buildServerTimingHeader(): string {
    const totalMs = this.getElapsedMs();
    const tokens = this.stages.map((s) => {
      const safeName = s.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const descPart = s.desc ? `;desc="${s.desc.replace(/"/g, '')}"` : '';
      return `${safeName};dur=${s.durationMs}${descPart}`;
    });
    tokens.push(`cache;desc="${this.cacheStatus}"`);
    if (this.model) {
      tokens.push(`model;desc="${this.model}"`);
    }
    tokens.push(`total;dur=${totalMs}`);
    return tokens.join(', ');
  }

  public finalize(res: express.Response, status: number, responseBytes?: number): RequestPerfRecord {
    const totalMs = this.getElapsedMs();
    const headerVal = this.buildServerTimingHeader();
    if (!res.headersSent) {
      res.setHeader('Server-Timing', headerVal);
      res.setHeader('X-Vigilytics-Cache', this.cacheStatus);
    }

    const stageMap: Record<string, number> = {};
    for (const s of this.stages) {
      stageMap[s.name] = roundMs((stageMap[s.name] || 0) + s.durationMs);
    }

    const record: RequestPerfRecord = {
      timestamp: new Date().toISOString(),
      route: this.route,
      status,
      totalMs,
      cacheStatus: this.cacheStatus,
      model: this.model,
      attempts: this.attempts,
      upstreamMs: this.upstreamMs,
      itemCount: this.itemCount,
      responseBytes,
      errorCode: this.errorCode,
      stages: stageMap,
    };

    recordPerfMetric(record);

    const logLine = `[Vigilytics Perf] route=${record.route} status=${status} total=${totalMs}ms cache=${record.cacheStatus}${
      record.model ? ` model=${record.model}` : ''
    }${typeof record.attempts === 'number' ? ` attempts=${record.attempts}` : ''}${
      typeof record.upstreamMs === 'number' ? ` upstream=${record.upstreamMs}ms` : ''
    }${typeof record.itemCount === 'number' ? ` items=${record.itemCount}` : ''}${
      record.errorCode ? ` err=${record.errorCode}` : ''
    } stages=${JSON.stringify(stageMap)}`;

    if (totalMs >= SLOW_REQUEST_THRESHOLD_MS || status >= 500) {
      console.warn(logLine);
    } else {
      console.log(logLine);
    }

    return record;
  }
}

export function recordPerfMetric(record: RequestPerfRecord): void {
  let rollup = routeStats.get(record.route);
  if (!rollup) {
    rollup = {
      samples: [],
      totalRequests: 0,
      cacheHits: 0,
      coalescedHits: 0,
      errors: 0,
      timeouts: 0,
    };
    routeStats.set(record.route, rollup);
  }

  rollup.totalRequests += 1;
  if (record.cacheStatus === 'hit-memory' || record.cacheStatus === 'hit-disk') {
    rollup.cacheHits += 1;
  } else if (record.cacheStatus === 'coalesced') {
    rollup.coalescedHits += 1;
  }
  if (record.status >= 400) {
    rollup.errors += 1;
  }
  if (record.errorCode === 'GEMINI_TIMEOUT' || record.status === 504) {
    rollup.timeouts += 1;
  }

  rollup.samples.push(record);
  if (rollup.samples.length > MAX_SAMPLES_PER_ROUTE) {
    rollup.samples.shift();
  }
}

export function getPerfDiagnosticsSnapshot() {
  const routes: Record<string, any> = {};

  for (const [route, rollup] of routeStats.entries()) {
    const durations = rollup.samples.map((s) => s.totalMs).sort((a, b) => a - b);
    const upstreamDurations = rollup.samples
      .map((s) => s.upstreamMs)
      .filter((v): v is number => typeof v === 'number')
      .sort((a, b) => a - b);

    const avgMs =
      durations.length > 0
        ? roundMs(durations.reduce((acc, v) => acc + v, 0) / durations.length)
        : 0;

    routes[route] = {
      totalRequests: rollup.totalRequests,
      cacheHits: rollup.cacheHits,
      coalescedHits: rollup.coalescedHits,
      cacheHitRatePct:
        rollup.totalRequests > 0
          ? roundMs(((rollup.cacheHits + rollup.coalescedHits) / rollup.totalRequests) * 100)
          : 0,
      errors: rollup.errors,
      timeouts: rollup.timeouts,
      latencyMs: {
        avg: avgMs,
        p50: percentile(durations, 50),
        p95: percentile(durations, 95),
        max: durations.length > 0 ? roundMs(durations[durations.length - 1]) : 0,
      },
      upstreamLatencyMs: {
        p50: percentile(upstreamDurations, 50),
        p95: percentile(upstreamDurations, 95),
        max: upstreamDurations.length > 0 ? roundMs(upstreamDurations[upstreamDurations.length - 1]) : 0,
      },
      recentSamples: rollup.samples.slice(-8),
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    routes,
  };
}
