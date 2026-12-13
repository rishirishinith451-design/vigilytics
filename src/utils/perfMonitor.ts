/**
 * Client-side performance measurement ring buffer.
 * Parses standard Server-Timing headers and records end-to-end timings
 * for diagnosability without adding telemetry clutter to the UI.
 */

export interface ClientPerfSample {
  timestamp: string;
  operation: string;
  url: string;
  status: number;
  clientTotalMs: number;
  serverTotalMs: number | null;
  cacheStatus: string | null;
  serverStages: Record<string, number>;
  timedOut?: boolean;
  cancelled?: boolean;
  error?: string;
}

const MAX_SAMPLES = 100;
const samples: ClientPerfSample[] = [];

export function parseServerTiming(header: string | null): {
  serverTotalMs: number | null;
  stages: Record<string, number>;
  cacheStatus: string | null;
} {
  const stages: Record<string, number> = {};
  let serverTotalMs: number | null = null;
  let cacheStatus: string | null = null;

  if (!header) {
    return { serverTotalMs, stages, cacheStatus };
  }

  for (const part of header.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const segments = trimmed.split(';').map((s) => s.trim());
    const name = segments[0];
    let dur: number | null = null;
    let desc: string | null = null;

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.startsWith('dur=')) {
        const parsed = Number(seg.slice(4));
        if (Number.isFinite(parsed)) dur = Math.round(parsed * 10) / 10;
      } else if (seg.startsWith('desc=')) {
        desc = seg.slice(5).replace(/^"|"$/g, '');
      }
    }

    if (name === 'total' && dur !== null) {
      serverTotalMs = dur;
    } else if (name === 'cache' && desc) {
      cacheStatus = desc;
    } else if (dur !== null) {
      stages[name] = dur;
    }
  }

  return { serverTotalMs, stages, cacheStatus };
}

export function recordClientPerf(sample: ClientPerfSample): void {
  samples.push(sample);
  if (samples.length > MAX_SAMPLES) {
    samples.shift();
  }
}

export function getClientPerfSamples(): ClientPerfSample[] {
  return [...samples];
}

export function getClientPerfSummary() {
  const byOp: Record<string, { count: number; avgMs: number; maxMs: number; cacheHits: number; errors: number }> = {};
  for (const s of samples) {
    if (!byOp[s.operation]) {
      byOp[s.operation] = { count: 0, avgMs: 0, maxMs: 0, cacheHits: 0, errors: 0 };
    }
    const bucket = byOp[s.operation];
    bucket.count += 1;
    bucket.avgMs += s.clientTotalMs;
    if (s.clientTotalMs > bucket.maxMs) bucket.maxMs = s.clientTotalMs;
    if (s.cacheStatus === 'hit-memory' || s.cacheStatus === 'hit-disk' || s.cacheStatus === 'client-cache') {
      bucket.cacheHits += 1;
    }
    if (s.status >= 400 || s.error || s.timedOut) {
      bucket.errors += 1;
    }
  }
  for (const bucket of Object.values(byOp)) {
    bucket.avgMs = bucket.count > 0 ? Math.round((bucket.avgMs / bucket.count) * 10) / 10 : 0;
  }
  return { totalSamples: samples.length, byOperation: byOp, recent: samples.slice(-15) };
}

// Expose read-only diagnostic hook on window for DevTools profiling without cluttering UI
if (typeof window !== 'undefined') {
  (window as any).__vigilyticsPerf = {
    getSummary: getClientPerfSummary,
    getSamples: getClientPerfSamples,
  };
}
