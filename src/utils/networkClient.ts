import { parseServerTiming, recordClientPerf } from './perfMonitor';

/**
 * Resilient network fetch helper with request timeout, slow-wait feedback hook,
 * Server-Timing measurement, and bounded retry when explicitly enabled.
 * Defaults to maxRetries = 0 for server-retried AI routes to prevent retry amplification.
 */
export interface ResilientFetchOptions extends RequestInit {
  timeoutMs?: number;
  maxRetries?: number;
  operationName?: string;
  slowThresholdMs?: number;
  onSlowWait?: () => void;
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

export async function fetchJsonWithRetry<T = any>(
  url: string,
  options: ResilientFetchOptions = {}
): Promise<{ ok: boolean; status: number; data: T; elapsedMs: number; cacheStatus: string | null }> {
  const {
    timeoutMs = 36000,
    maxRetries = 0,
    signal: externalSignal,
    operationName,
    slowThresholdMs = 4500,
    onSlowWait,
    ...fetchInit
  } = options;

  const opName = operationName || url;
  const startedAt = performance.now();
  let lastError: unknown = null;

  const slowTimer =
    onSlowWait && slowThresholdMs > 0
      ? window.setTimeout(() => {
          try {
            onSlowWait();
          } catch {}
        }, slowThresholdMs)
      : null;

  try {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (externalSignal?.aborted) {
        const abortErr = new Error('Request cancelled');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      const timer = window.setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(url, {
          ...fetchInit,
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);

        const data = (await response.json().catch(() => ({}))) as T;
        const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
        const timing = parseServerTiming(response.headers.get('Server-Timing'));
        const cacheHeader = response.headers.get('X-Vigilytics-Cache') || timing.cacheStatus;

        if (response.ok || !isRetryableStatus(response.status) || attempt === maxRetries) {
          recordClientPerf({
            timestamp: new Date().toISOString(),
            operation: opName,
            url,
            status: response.status,
            clientTotalMs: elapsedMs,
            serverTotalMs: timing.serverTotalMs,
            cacheStatus: cacheHeader,
            serverStages: timing.stages,
            timedOut: response.status === 504,
          });
          return { ok: response.ok, status: response.status, data, elapsedMs, cacheStatus: cacheHeader };
        }

        await new Promise((resolve) => window.setTimeout(resolve, 650 * (attempt + 1)));
      } catch (err: any) {
        window.clearTimeout(timer);
        externalSignal?.removeEventListener('abort', onExternalAbort);

        if (externalSignal?.aborted) {
          const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
          recordClientPerf({
            timestamp: new Date().toISOString(),
            operation: opName,
            url,
            status: 0,
            clientTotalMs: elapsedMs,
            serverTotalMs: null,
            cacheStatus: null,
            serverStages: {},
            cancelled: true,
          });
          const abortErr = new Error('Request cancelled');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        lastError = err;
        const isTimeout = err?.name === 'AbortError';
        if (attempt < maxRetries && !isTimeout) {
          await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
          continue;
        }

        const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
        recordClientPerf({
          timestamp: new Date().toISOString(),
          operation: opName,
          url,
          status: isTimeout ? 504 : 0,
          clientTotalMs: elapsedMs,
          serverTotalMs: null,
          cacheStatus: null,
          serverStages: {},
          timedOut: isTimeout,
          error: isTimeout ? 'timeout' : 'network_error',
        });

        if (isTimeout) {
          throw new Error('The analysis timed out before verification could finish. Please retry.');
        }
        throw new Error('Connection interrupted before verification could finish. Please check your internet and retry.');
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error('Unable to reach clinical analysis server. Please retry.');
  } finally {
    if (slowTimer !== null) {
      window.clearTimeout(slowTimer);
    }
  }
}
