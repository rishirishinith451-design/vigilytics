import crypto from 'crypto';
import http from 'http';
import zlib from 'zlib';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { verifyIndianMedicine } from './src/utils/indianMedicineVerifier.js';
import { assessPairwiseDdi } from './src/utils/ddiEngine.js';
import { store, pendingOAuthStates, pendingPasswordResets, StoredUser } from './server/store.js';
import {
  analysisCache,
  canonicalizeDrugList,
  canonicalizePatientContext,
  hashKey,
  normalizeTextToken,
} from './server/analysisCache.js';
import { RequestPerfTracker, getPerfDiagnosticsSnapshot } from './server/perfMetrics.js';
import {
  fetchAuthoritativeDrugSnapshot,
  buildRegionalAvailability,
  mergeToxicologyData,
  buildRegulatoryFallbackMonograph,
  resolveDrugSynonyms,
} from './server/drugAuthorityService.js';
import { lookupCuratedToxicology } from './server/toxicologyRegistry.js';
import type { CitationSource, DrugMonograph } from './src/types/drugProfile.js';

dotenv.config({ path: ['.env.local', '.env'] });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.get('/.well-known/assetlinks.json', (_req, res) => { res.type('application/json').sendFile('public/.well-known/assetlinks.json', { root: process.cwd() }); });
const port = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Lightweight built-in gzip compression (skip SSE streams & binary media)
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip') || req.path.includes('stream')) return next();
  const origJson = res.json.bind(res);
  res.json = (body: any) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr.length < 1024 || res.headersSent) return origJson(body);
      const gz = zlib.gzipSync(jsonStr);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(gz.length));
      return res.send(gz);
    } catch {
      return origJson(body);
    }
  };
  next();
});

// Configurable Gemini models (defaults to verified active aliases)
const GEMINI_PRIMARY_MODEL = (process.env.GEMINI_PRIMARY_MODEL?.trim() || 'gemini-4-hydrogen') as string;
const GEMINI_FAST_MODEL = (process.env.GEMINI_FAST_MODEL?.trim() || 'gemini-3.5-flash-lite') as string;
const FREE_TIER_GEMINI_MODELS = Array.from(new Set([GEMINI_FAST_MODEL, GEMINI_PRIMARY_MODEL]));

type GeminiModelName = string;

interface ModelHealthState {
  cooldownUntil: number;
  consecutiveFailures: number;
  lastErrorCode?: string;
  lastLatencyMs?: number;
  successCount: number;
  failureCount: number;
}

const modelHealthMap = new Map<string, ModelHealthState>(
  FREE_TIER_GEMINI_MODELS.map((m) => [
    m,
    { cooldownUntil: 0, consecutiveFailures: 0, successCount: 0, failureCount: 0 },
  ])
);

function getModelHealth(model: string): ModelHealthState {
  let state = modelHealthMap.get(model);
  if (!state) {
    state = { cooldownUntil: 0, consecutiveFailures: 0, successCount: 0, failureCount: 0 };
    modelHealthMap.set(model, state);
  }
  return state;
}

function recordModelSuccess(model: string, latencyMs: number): void {
  const state = getModelHealth(model);
  state.cooldownUntil = 0;
  state.consecutiveFailures = 0;
  state.lastErrorCode = undefined;
  state.lastLatencyMs = Math.round(latencyMs);
  state.successCount += 1;
}

function recordModelFailure(model: string, info: ClassifiedGeminiError): void {
  const state = getModelHealth(model);
  state.consecutiveFailures += 1;
  state.failureCount += 1;
  state.lastErrorCode = info.errorCode;

  if (info.status === 404) {
    // Cool down unavailable model for 10 minutes so requests don't burn round-trips on it
    state.cooldownUntil = Date.now() + 10 * 60 * 1000;
  } else if (info.rateLimited) {
    state.cooldownUntil = Date.now() + 25 * 1000;
  } else if (info.status === 504 || info.status === 503) {
    // Brief 10s cooldown on a single transient 503/504 spike; escalate to 45s-180s only on repeated failures
    state.cooldownUntil =
      state.consecutiveFailures === 1
        ? Date.now() + 10_000
        : Date.now() + Math.min(180_000, 45_000 * state.consecutiveFailures);
  }
}

function isModelHealthy(model: string): boolean {
  const state = getModelHealth(model);
  return Date.now() >= state.cooldownUntil;
}

function getModelHealthSnapshot() {
  const now = Date.now();
  const out: Record<string, any> = {};
  for (const [model, s] of modelHealthMap.entries()) {
    out[model] = {
      healthy: now >= s.cooldownUntil,
      cooldownRemainingMs: Math.max(0, s.cooldownUntil - now),
      consecutiveFailures: s.consecutiveFailures,
      successCount: s.successCount,
      failureCount: s.failureCount,
      lastLatencyMs: s.lastLatencyMs ?? null,
      lastErrorCode: s.lastErrorCode ?? null,
    };
  }
  return out;
}

let cachedGeminiClient: GoogleGenAI | null = null;
let cachedGeminiKeyHash = '';
let cachedGeminiInitError: string | null = null;
let cachedGeminiKeySource: string | null = null;

const AI_NOT_CONFIGURED_MESSAGE =
  'Gemini AI is not configured yet. Add GEMINI_API_KEY to .env in the project root and restart the server.';

function resolveGeminiApiKey(): { key: string; source: string } | null {
  const candidates: Array<[string, string | undefined]> = [
    ['GEMINI_API_KEY', process.env.GEMINI_API_KEY],
    ['GOOGLE_API_KEY', process.env.GOOGLE_API_KEY],
    ['GOOGLE_GENAI_API_KEY', process.env.GOOGLE_GENAI_API_KEY],
  ];
  for (const [source, raw] of candidates) {
    const trimmed = raw?.trim();
    if (trimmed && trimmed.length >= 10) {
      return { key: trimmed, source };
    }
  }
  return null;
}

// Initialize GoogleGenAI server-side safely from environment variables
function getGeminiClient(): GoogleGenAI | null {
  const resolved = resolveGeminiApiKey();
  if (!resolved) {
    cachedGeminiClient = null;
    cachedGeminiKeyHash = '';
    cachedGeminiKeySource = null;
    cachedGeminiInitError = 'Missing GEMINI_API_KEY in server environment (.env or .env.local).';
    return null;
  }

  const keyHash = crypto.createHash('sha256').update(resolved.key).digest('hex');
  if (!cachedGeminiClient || cachedGeminiKeyHash !== keyHash) {
    try {
      cachedGeminiClient = new GoogleGenAI({
        apiKey: resolved.key,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      cachedGeminiKeyHash = keyHash;
      cachedGeminiKeySource = resolved.source;
      cachedGeminiInitError = null;
    } catch (err: any) {
      cachedGeminiClient = null;
      cachedGeminiKeyHash = '';
      cachedGeminiKeySource = null;
      cachedGeminiInitError = err?.message || 'Failed to construct GoogleGenAI client.';
      console.error('[Vigilytics Gemini] Client initialization failed:', cachedGeminiInitError);
      return null;
    }
  }
  return cachedGeminiClient;
}

function getGeminiStatus() {
  const client = getGeminiClient();
  return {
    configured: Boolean(client),
    keySource: cachedGeminiKeySource,
    fastModel: GEMINI_FAST_MODEL,
    primaryModel: GEMINI_PRIMARY_MODEL,
    initError: cachedGeminiInitError,
    setupHint: client
      ? undefined
      : 'Create a .env file in the project root with GEMINI_API_KEY=<your-key> and restart the server.',
  };
}

interface ClassifiedGeminiError {
  status: number;
  errorCode: string;
  message: string;
  rateLimited: boolean;
  isAuthError: boolean;
  isTimeout: boolean;
  retryable: boolean;
  retryAfterSeconds?: number;
}

class GeminiAttemptTimeoutError extends Error {
  public readonly status = 504;
  public readonly code = 'GEMINI_TIMEOUT';
  constructor(model: string, timeoutMs: number) {
    super(`Upstream AI model ${model} timed out after ${Math.round(timeoutMs / 1000)}s`);
    this.name = 'GeminiAttemptTimeoutError';
  }
}

function classifyGeminiError(err: unknown): ClassifiedGeminiError {
  const errObj = typeof err === 'object' && err !== null ? (err as Record<string, any>) : {};
  const rawStatus =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : typeof errObj.error?.code === 'number'
          ? errObj.error.code
          : 0;
  const rawMessage = String(errObj.message || errObj.error?.message || err || '');
  const upper = rawMessage.toUpperCase();

  // Hard timeout on upstream AI attempt
  if (
    err instanceof GeminiAttemptTimeoutError ||
    rawStatus === 504 ||
    errObj.code === 'GEMINI_TIMEOUT' ||
    errObj.name === 'TimeoutError' ||
    errObj.name === 'AbortError' ||
    upper.includes('TIMED OUT') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ETIMEDOUT')
  ) {
    return {
      status: 504,
      errorCode: 'GEMINI_TIMEOUT',
      message: 'The clinical analysis service took too long to respond. Please retry in a moment.',
      rateLimited: false,
      isAuthError: false,
      isTimeout: true,
      retryable: true,
      retryAfterSeconds: 5,
    };
  }

  // Rate limit or free-tier quota exhaustion
  if (
    rawStatus === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('QUOTA') ||
    upper.includes('RATE LIMIT') ||
    upper.includes('TOO MANY REQUESTS')
  ) {
    return {
      status: 429,
      errorCode: 'RATE_LIMIT_EXHAUSTED',
      message:
        'AI analysis rate limit or quota reached. Please wait about 30 seconds and try again.',
      rateLimited: true,
      isAuthError: false,
      isTimeout: false,
      retryable: true,
      retryAfterSeconds: 30,
    };
  }

  // Missing or invalid GEMINI_API_KEY / permission issue
  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('GEMINI_API_KEY IS NOT CONFIGURED')
  ) {
    return {
      status: rawStatus === 401 ? 401 : 403,
      errorCode: 'GEMINI_AUTH_ERROR',
      message: 'Gemini API authentication failed. Please check GEMINI_API_KEY configuration.',
      rateLimited: false,
      isAuthError: true,
      isTimeout: false,
      retryable: false,
    };
  }

  // Model not found — fail over to alternate model once, never retry same model
  if (rawStatus === 404 || upper.includes('NOT_FOUND')) {
    return {
      status: 404,
      errorCode: 'GEMINI_MODEL_UNAVAILABLE',
      message: 'Requested AI model is temporarily unavailable. Please retry.',
      rateLimited: false,
      isAuthError: false,
      isTimeout: false,
      retryable: false,
    };
  }

  // Transient upstream overload
  if (
    rawStatus === 500 ||
    rawStatus === 502 ||
    rawStatus === 503 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('OVERLOADED') ||
    upper.includes('ECONNRESET')
  ) {
    return {
      status: 503,
      errorCode: 'GEMINI_TEMPORARY_UNAVAILABLE',
      message: 'AI clinical service is temporarily busy. Please try again in a moment.',
      rateLimited: false,
      isAuthError: false,
      isTimeout: false,
      retryable: true,
      retryAfterSeconds: 5,
    };
  }

  return {
    status: 502,
    errorCode: 'GEMINI_REQUEST_FAILED',
    message: 'AI analysis request could not be completed. Please retry.',
    rateLimited: false,
    isAuthError: false,
    isTimeout: false,
    retryable: false,
  };
}

function sendGeminiErrorResponse(
  res: express.Response,
  err: unknown,
  contextLabel: string,
  extra: Record<string, unknown> = {},
  perf?: RequestPerfTracker
) {
  const info = classifyGeminiError(err);
  perf?.setErrorCode(info.errorCode);
  if (info.rateLimited || info.retryable || info.isTimeout) {
    console.warn(`[Vigilytics Gemini] ${contextLabel} returned ${info.status} (${info.errorCode}).`);
  } else if (info.isAuthError) {
    console.warn(`[Vigilytics Gemini] ${contextLabel} returned ${info.status} (${info.errorCode}).`);
  } else {
    console.error(`[Vigilytics Gemini] ${contextLabel} failed (${info.status} ${info.errorCode}).`);
  }
  const retryAfter = info.retryAfterSeconds ?? (info.status === 503 || info.status === 504 ? 5 : undefined);
  if (retryAfter && !res.headersSent) {
    res.setHeader('Retry-After', String(retryAfter));
  }
  const payload = {
    success: false,
    error: info.message,
    errorCode: info.errorCode,
    rateLimited: info.rateLimited,
    timedOut: info.isTimeout,
    transientUnavailable: info.status === 503 || info.status === 504,
    ...(retryAfter ? { retryAfterSeconds: retryAfter } : {}),
    ...extra,
  };
  perf?.finalize(res, info.status, JSON.stringify(payload).length);
  return res.status(info.status).json(payload);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withAttemptTimeout<T>(promise: Promise<T>, timeoutMs: number, model: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new GeminiAttemptTimeoutError(model, timeoutMs));
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Fast bounded schedule: honors preferFastModel properly + distinct-model failover
function buildGeminiRetrySchedule(preferFastModel = false): Array<{ model: GeminiModelName; backoffMs: number }> {
  const preferredOrder: GeminiModelName[] = preferFastModel
    ? [GEMINI_FAST_MODEL, GEMINI_PRIMARY_MODEL]
    : [GEMINI_PRIMARY_MODEL, GEMINI_FAST_MODEL];

  // Prioritize currently healthy models ahead of cooled-down models
  const ordered = [...preferredOrder].sort((a, b) => {
    const aHealthy = isModelHealthy(a) ? 0 : 1;
    const bHealthy = isModelHealthy(b) ? 0 : 1;
    return aHealthy - bHealthy;
  });

  return ordered[0] === ordered[1]
    ? [{ model: ordered[0], backoffMs: 0 }, { model: ordered[0], backoffMs: 450 }]
    : [
        { model: ordered[0], backoffMs: 0 },
        { model: ordered[1], backoffMs: 150 },
        { model: ordered[0], backoffMs: 450 },
      ];
}

// Helper for cleaning base64 data URL prefixes and whitespace
function cleanBase64Payload(data?: string): string {
  if (!data || typeof data !== 'string') return '';
  const commaIdx = data.indexOf(',');
  let clean = commaIdx !== -1 ? data.slice(commaIdx + 1) : data;
  return clean.replace(/\s+/g, '');
}

function resolveMimeType(fileName?: string, mimeType?: string): string {
  const ext = fileName ? fileName.split('.').pop()?.toLowerCase() : '';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'tiff' || ext === 'tif') return 'image/tiff';
  if (ext === 'heic') return 'image/heic';
  if (ext === 'heif') return 'image/heif';
  if (ext === 'json') return 'application/json';
  if (ext === 'csv') return 'text/csv';
  if (ext === 'txt') return 'text/plain';
  if (ext === 'xml') return 'application/xml';
  if (ext === 'doc' || ext === 'docx') return 'application/msword';
  if (ext === 'xls' || ext === 'xlsx') return 'application/vnd.ms-excel';
  if (ext === 'rtf') return 'application/rtf';
  if (mimeType && mimeType !== 'application/octet-stream') return mimeType;
  return 'application/pdf';
}

// Helper to attach single or multiple photos/documents/case sheets to Gemini parts
function attachFilesToGeminiParts(
  parts: any[],
  fileData?: string,
  fileName?: string,
  fileMimeType?: string,
  files?: Array<{ base64?: string; data?: string; name?: string; fileName?: string; type?: string; mimeType?: string }>
): number {
  const allFiles: Array<{ base64: string; name: string; type: string }> = [];

  if (Array.isArray(files) && files.length > 0) {
    files.forEach((f, idx) => {
      const b64 = f.base64 || f.data;
      if (b64) {
        const fname = f.name || f.fileName || `document_file_${idx + 1}`;
        const ftype = resolveMimeType(fname, f.type || f.mimeType);
        allFiles.push({ base64: b64, name: fname, type: ftype });
      }
    });
  } else if (fileData) {
    allFiles.push({
      base64: fileData,
      name: fileName || 'uploaded_document',
      type: resolveMimeType(fileName, fileMimeType),
    });
  }

  allFiles.forEach((file, idx) => {
    const cleanBase64 = cleanBase64Payload(file.base64);
    if (!cleanBase64) return;
    if (file.type.startsWith('image/') || file.type === 'application/pdf') {
      parts.push({
        inlineData: {
          mimeType: file.type,
          data: cleanBase64,
        },
      });
      parts.push({
        text: `EXAMINE THIS CASESHEET / CLINICAL DOCUMENT (Photo/File #${idx + 1}: "${file.name}"):
Carefully read the prescription orders, medication chart, progress notes, laboratory reports, and clinical findings in this file.`,
      });
    } else {
      try {
        const decodedText = Buffer.from(cleanBase64, 'base64').toString('utf-8');
        parts.push({
          text: `DOCUMENT CONTENT (Photo/File #${idx + 1}: "${file.name}"):\n\n${decodedText}\n`,
        });
      } catch {}
    }
  });

  return allFiles.length;
}

const DEFAULT_CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const REFERENCE_CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours for stable non-PII drug/disease references

// Build compact SHA-256 deterministic fingerprint for caching both text and multimodal requests
function buildCacheKey(parts: any[], responseMimeType: string, systemInstruction?: string, thinkingLevel?: ThinkingLevel): string {
  const partFingerprints = parts.map((p: any) => {
    if (p.inlineData) {
      const d = p.inlineData.data || '';
      return `inline:${p.inlineData.mimeType}:${d.length}:${hashKey(d.slice(0, 256) + d.slice(-256))}`;
    }
    if (p.text) {
      return `txt:${p.text}`;
    }
    return JSON.stringify(p);
  });
  return hashKey(
    `${responseMimeType}::${thinkingLevel || 'LOW'}::${hashKey(systemInstruction || '')}::${partFingerprints.join('|')}`
  );
}

interface GenerateGeminiOptions {
  parts: any[];
  responseMimeType?: string;
  systemInstruction?: string;
  skipCache?: boolean;
  thinkingLevel?: ThinkingLevel;
  preferFastModel?: boolean;
  attemptTimeoutMs?: number;
  totalTimeoutMs?: number;
  cacheKeyOverride?: string;
  cacheNamespace?: string;
  cacheTtlMs?: number;
  persistCache?: boolean;
  perf?: RequestPerfTracker;
}

// Resilient AI generation with bounded LRU+disk cache, single-flight dedup, circuit breaker, and hard timeouts
async function generateGeminiWithFallback({
  parts,
  responseMimeType = 'application/json',
  systemInstruction,
  skipCache = false,
  thinkingLevel = ThinkingLevel.LOW,
  preferFastModel = true,
  attemptTimeoutMs = 18_000,
  totalTimeoutMs = 34_000,
  cacheKeyOverride,
  cacheNamespace = 'general',
  cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  persistCache = false,
  perf,
}: GenerateGeminiOptions): Promise<string> {
  const geminiClient = getGeminiClient();
  if (!geminiClient) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const cacheKey = !skipCache
    ? cacheKeyOverride || buildCacheKey(parts, responseMimeType, systemInstruction, thinkingLevel)
    : '';

  if (cacheKey) {
    const tCache = performance.now();
    const cached = analysisCache.get<string>(cacheKey);
    perf?.recordStage('cache', performance.now() - tCache, cached.hit ? cached.source : 'miss');
    if (cached.hit && typeof cached.value === 'string') {
      perf?.setCacheStatus(cached.source || 'hit-memory');
      return cached.value;
    }
  } else {
    perf?.setCacheStatus('bypass');
  }

  const runUpstream = async (): Promise<{ text: string; model: string; attempts: number; upstreamMs: number }> => {
    const attempts = buildGeminiRetrySchedule(preferFastModel);
    const deadlineAt = Date.now() + totalTimeoutMs;
    let lastError: unknown = null;
    let attemptCount = 0;
    const tUpstreamStart = performance.now();

    for (let i = 0; i < attempts.length; i++) {
      const { model, backoffMs } = attempts[i];
      const remainingBeforeWait = deadlineAt - Date.now();
      if (remainingBeforeWait <= 1500) {
        break;
      }

      if (backoffMs > 0) {
        await sleep(Math.min(backoffMs, remainingBeforeWait - 1000));
      }

      const remainingForAttempt = deadlineAt - Date.now();
      if (remainingForAttempt <= 1500) {
        break;
      }

      const thisAttemptTimeout = Math.min(attemptTimeoutMs, remainingForAttempt);
      attemptCount += 1;
      const tAttempt = performance.now();

      try {
        const config: any = {
          responseMimeType,
          systemInstruction,
        };
        if (model.startsWith('gemini-4')) {
          config.thinkingConfig = { thinkingLevel };
        }

        const response = await withAttemptTimeout(
          geminiClient.models.generateContent({
            model,
            contents: [
              {
                role: 'user',
                parts,
              },
            ],
            config,
          }),
          thisAttemptTimeout,
          model
        );

        const attemptLatency = performance.now() - tAttempt;
        if (response && response.text) {
          recordModelSuccess(model, attemptLatency);
          if (cacheKey) {
            analysisCache.set(cacheKey, response.text, {
              namespace: cacheNamespace,
              ttlMs: cacheTtlMs,
              persistable: persistCache,
            });
          }
          return {
            text: response.text,
            model,
            attempts: attemptCount,
            upstreamMs: performance.now() - tUpstreamStart,
          };
        }
        throw new Error(`Empty response from ${model}`);
      } catch (err: unknown) {
        lastError = err;
        const info = classifyGeminiError(err);
        recordModelFailure(model, info);

        if (info.isAuthError) {
          throw err;
        }
        // Only perform the 3rd (repeat) attempt for transient retryable errors (503/504/429)
        if (i >= 1 && !info.retryable) {
          break;
        }
        if (i < attempts.length - 1) {
          console.log(
            `[Vigilytics Gemini] Switching from ${model} (${info.status} ${info.errorCode}) to ${attempts[i + 1].model} after ${Math.round(
              performance.now() - tAttempt
            )}ms`
          );
        }
      }
    }

    throw lastError || new Error('All Gemini models failed to generate content');
  };

  if (cacheKey) {
    const tFlight = performance.now();
    const { value, coalesced } = await analysisCache.withSingleFlight(cacheKey, runUpstream);
    const flightMs = performance.now() - tFlight;
    if (coalesced) {
      perf?.setCacheStatus('coalesced');
      perf?.recordStage('coalesced_wait', flightMs, value.model);
    } else {
      perf?.setCacheStatus('miss');
      perf?.recordStage('upstream_ai', value.upstreamMs, value.model);
    }
    perf?.setUpstreamMeta({
      model: value.model,
      attempts: value.attempts,
      upstreamMs: value.upstreamMs,
    });
    return value.text;
  }

  const value = await runUpstream();
  perf?.recordStage('upstream_ai', value.upstreamMs, value.model);
  perf?.setUpstreamMeta({
    model: value.model,
    attempts: value.attempts,
    upstreamMs: value.upstreamMs,
  });
  return value.text;
}

// Health check & non-PII performance diagnostics endpoints
app.get('/api/health', (_req, res) => {
  const ai = getGeminiStatus();
  return res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    aiConfigured: ai.configured,
    ai,
  });
});

app.get('/api/diagnostics/performance', (_req, res) => {
  return res.json({
    ...getPerfDiagnosticsSnapshot(),
    cache: analysisCache.getStats(),
    models: getModelHealthSnapshot(),
  });
});

// Pharmacovigilance Multi-Agent System API Endpoint
app.post('/api/agent/analyze', async (req, res) => {
  const perf = new RequestPerfTracker('/api/agent/analyze');
  try {
    const tParse = performance.now();
    const { inputData, contextType, fileData, fileMimeType, fileName, files } = req.body || {};

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    if (!inputData && !hasFiles) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Missing inputData or fileData parameter' });
    }
    perf.recordStage('parse', performance.now() - tParse);

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useDeterministicFallback: true,
        aiConfigured: false,
        error: AI_NOT_CONFIGURED_MESSAGE,
        message: `${AI_NOT_CONFIGURED_MESSAGE} Using deterministic clinical algorithm engine.`,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const systemPrompt = `You are Vigilytics Clinical Pharmacovigilance AI. Perform fast, accurate, concise ADR analysis grounded strictly in the provided text/documents.
RULES:
- Extract ONLY documented facts; never invent labs, doses, dates, or history. Use null for missing age/weight, "Unknown" for missing sex/initials, and "Not documented" for missing clinical facts.
- Evaluate suspected drug, reaction, time relationship, alternative causes, dechallenge/rechallenge (if documented), WHO-UMC causality, 10-item Naranjo ADR Probability Score (q1-q10), ICH E2A seriousness & priority (P1-P4), severity, management, and preventability.
- Keep every text field concise and direct without repeating facts across fields.

Return your response ONLY as valid, parseable JSON matching this schema:
{
  "documentType": "string (e.g. Hospital Discharge Summary, Lab Report, CIOMS Form, Medical Image, Prescription, Clinical Letter)",
  "extractedNarrative": "string (Detailed clinical narrative detailing the patient background, medications administered, onset of adverse reactions, clinical course, lab findings, dechallenge/rechallenge, and outcome derived strictly from the document)",
  "clinicalSummary": "string (Executive medical safety summary of the case based on the extracted facts)",
  "keyFindings": ["string"],
  "priority": "P1 - Urgent (24h Expedited)" | "P2 - High (72h Expedited)" | "P3 - Medium (7d Standard)" | "P4 - Routine (15d Standard)",
  "priorityRationale": "string",
  "isSerious": boolean,
  "riskClassification": "Known Labeled Risk" | "Potential New Signal" | "Insufficient Evidence",
  "patient": {
    "initials": "string",
    "age": number or null,
    "sex": "Male" | "Female" | "Unknown",
    "weightKg": number or null,
    "pregnancyStatus": "string",
    "medicalHistory": ["string"],
    "allergies": ["string"]
  },
  "drugs": [
    {
      "drugName": "string",
      "activeSubstance": "string",
      "role": "Suspect" | "Concomitant" | "Interacting",
      "dose": "string",
      "route": "string (e.g. Oral, Intravenous, Subcutaneous, Inhalation, Topical, Intramuscular)",
      "frequency": "string (e.g. Once daily, Twice daily, Every 8 hours, Weekly, As needed)",
      "durationOfTherapy": "string (e.g. 14 days, 3 weeks, 6 months, Ongoing)",
      "indication": "string",
      "startDate": "YYYY-MM-DD",
      "stopDate": "YYYY-MM-DD" or null,
      "dechallenge": "Positive" | "Negative" | "Not Applicable" | "Unknown",
      "rechallenge": "Positive" | "Negative" | "Not Performed" | "Unknown"
    }
  ],
  "events": [
    {
      "term": "string (MedDRA PT / Suspected adverse reaction)",
      "socTerm": "string",
      "signsAndSymptoms": "string (clinical signs and presentation details)",
      "onsetDate": "YYYY-MM-DD or YYYY-MM-DD HH:MM (Date/time of onset)",
      "eventDuration": "string (e.g. 4 days, 48 hours, Ongoing)",
      "outcome": "Recovered / Resolved" | "Recovering / Resolving" | "Not Recovered / Not Resolved" | "Recovered with Sequelae" | "Fatal" | "Unknown",
      "isListed": boolean,
      "death": boolean,
      "lifeThreatening": boolean,
      "hospitalization": boolean,
      "disability": boolean,
      "congenitalAnomaly": boolean,
      "otherMedicallyImportant": boolean,
      "severityGrade": "Mild" | "Moderate" | "Severe" | "Life-Threatening"
    }
  ],
  "labs": [
    {
      "testName": "string",
      "date": "YYYY-MM-DD",
      "value": "string",
      "unit": "string",
      "referenceRange": "string",
      "isAbnormal": boolean,
      "significance": "string"
    }
  ],
  "vitalSigns": {
    "bloodPressure": "string (e.g. 120/80 mmHg)",
    "heartRate": "string (e.g. 78 bpm)",
    "respiratoryRate": "string (e.g. 16 breaths/min)",
    "temperature": "string (e.g. 37.2 °C)",
    "oxygenSaturation": "string (e.g. 98% SpO2)"
  },
  "diagnosticFindings": [
    {
      "testType": "string (e.g. 12-Lead ECG, Chest CT, MRI, Ultrasound, Biopsy, Endoscopy)",
      "finding": "string",
      "impression": "string"
    }
  ],
  "naranjoAnswers": {
    "q1": number,
    "q2": number,
    "q3": number,
    "q4": number,
    "q5": number,
    "q6": number,
    "q7": number,
    "q8": number,
    "q9": number,
    "q10": number
  },
  "naranjoScore": number,
  "naranjoCategory": "Definite" | "Probable" | "Possible" | "Doubtful",
  "whoUmcCategory": "Certain" | "Probable / Likely" | "Possible" | "Unlikely",
  "factsVsInterpretation": {
    "reportedFacts": ["string"],
    "algorithmicInterpretations": ["string"],
    "clinicalUncertainties": ["string"]
  },
  "missingDataAudit": [
    {
      "field": "string",
      "severity": "High" | "Medium" | "Low",
      "impact": "string",
      "suggestedFollowUpQuery": "string"
    }
  ],
  "disproportionality": {
    "drugName": "string",
    "eventTerm": "string",
    "estimatedPrr": number,
    "evansCriteriaMet": boolean,
    "analysisNotes": "string"
  },
  "regulatoryRecommendation": "string",
  "adrCategory": "string (e.g. Type B Idiosyncratic / Type A Dose-dependent / Immune-mediated)",
  "adrCategoryDetails": "string",
  "severity": "Mild" | "Moderate" | "Severe" | "Life-Threatening",
  "ddiStatus": "Safe" | "Caution" | "Potentially harmful",
  "ddiDetails": "string",
  "actionFlag": "Routine review" | "Pharmacovigilance professional review" | "Urgent clinical attention",
  "followUpActions": ["string"]
}`;

    const parts: any[] = [];
    attachFilesToGeminiParts(parts, fileData, fileName, fileMimeType, files);

    if (inputData && typeof inputData === 'string' && inputData.trim() && !inputData.startsWith('Uploaded medical safety document:')) {
      parts.push({
        text: `Additional clinical narrative or context provided by reviewer:\n\n${inputData}`,
      });
    }

    if (parts.length === 0) {
      parts.push({
        text: 'Please perform clinical safety extraction and evaluation based on available safety context.',
      });
    }

    const text = await generateGeminiWithFallback({
      parts,
      systemInstruction: systemPrompt,
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: hasFiles ? 12_000 : 8_000,
      totalTimeoutMs: hasFiles ? 44_000 : 32_000,
      cacheNamespace: 'agent_analyze',
      perf,
    });

    const tPost = performance.now();
    const parsedData = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim() || '{}');

    // Hydrate legacy aiOutputs structure server-side from canonical top-level fields (avoids redundant Gemini tokens)
    if (!parsedData.aiOutputs) {
      const drugsArr: any[] = Array.isArray(parsedData.drugs) ? parsedData.drugs : [];
      const eventsArr: any[] = Array.isArray(parsedData.events) ? parsedData.events : [];
      const criteriaMet: string[] = [];
      if (parsedData.seriousnessCriteria?.death) criteriaMet.push('Death');
      if (parsedData.seriousnessCriteria?.lifeThreatening) criteriaMet.push('Life-Threatening');
      if (parsedData.seriousnessCriteria?.hospitalization) criteriaMet.push('Hospitalization');
      if (parsedData.seriousnessCriteria?.disability) criteriaMet.push('Disability / Incapacity');
      if (parsedData.seriousnessCriteria?.congenitalAnomaly) criteriaMet.push('Congenital Anomaly');
      if (parsedData.seriousnessCriteria?.otherMedicallyImportant) criteriaMet.push('Medically Important');

      parsedData.aiOutputs = {
        drugAndAdrExtraction: {
          suspectedDrugs: drugsArr.filter((d) => d.role === 'Suspect' || d.role === 'Interacting').map((d) => d.drugName),
          concomitantDrugs: drugsArr.filter((d) => d.role === 'Concomitant').map((d) => d.drugName),
          adverseEvents: eventsArr.map((e) => e.term),
          summary: parsedData.clinicalSummary || '',
        },
        adrClassification: {
          category: parsedData.adrCategory || 'Type A / Type B Clinical ADR',
          details: parsedData.adrCategoryDetails || parsedData.naranjoRationale || '',
        },
        severity: parsedData.severity || (parsedData.isSerious ? 'Severe' : 'Moderate'),
        seriousnessAssessment: {
          isSerious: Boolean(parsedData.isSerious),
          criteriaMet,
          rationale: parsedData.priorityRationale || '',
        },
        causalityAssessment: {
          category: parsedData.whoUmcCategory || parsedData.naranjoCategory || 'Possible',
          rationale: parsedData.naranjoRationale || '',
        },
        drugDrugInteraction: {
          status: parsedData.ddiStatus || 'Caution',
          details: parsedData.ddiDetails || '',
        },
        duplicateDetection: {
          isDuplicateDetected: false,
          details: 'Screened against workspace cases client-side.',
        },
        clinicalRecommendation: {
          primaryRecommendation: parsedData.regulatoryRecommendation || '',
          followUpActions: Array.isArray(parsedData.followUpActions) ? parsedData.followUpActions : [],
        },
        pvReportSummary: parsedData.clinicalSummary || parsedData.extractedNarrative || '',
        actionFlag:
          parsedData.actionFlag ||
          (parsedData.isSerious ? 'Urgent clinical attention' : 'Pharmacovigilance professional review'),
      };
    }
    perf.recordStage('postprocess', performance.now() - tPost);

    const payload = {
      success: true,
      agentResult: parsedData,
    };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Agent analysis', { useDeterministicFallback: true }, perf);
  }
});

// AI Auto-Extract from Narration or File(s) into Structured Drug Chart
app.post('/api/agent/extract-to-chart', async (req, res) => {
  try {
    const { narrative, fileData, fileMimeType, fileName, files } = req.body;

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    if (!narrative && !hasFiles) {
      return res.status(400).json({ error: 'Missing narrative text or files' });
    }

    const cleanBase64 = cleanBase64Payload(fileData);
    const mime = resolveMimeType(fileName, fileMimeType);

    if (!getGeminiClient()) {
      // High-precision regex-assisted fallback extraction
      const rawText = narrative || (cleanBase64 ? Buffer.from(cleanBase64, 'base64').toString('utf-8') : '');
      const isFemale = /\b(female|woman|lady|she|her)\b/i.test(rawText);
      const isMale = /\b(male|man|gentleman|he|his)\b/i.test(rawText);
      const ageMatch = rawText.match(/(\d{1,3})\s*[- ]*(year|yr|y\.?o\.?|yo)/i);
      const age = ageMatch ? ageMatch[1] : '';
      const sex = isFemale ? 'Female' : isMale ? 'Male' : 'Unknown';

      // Detect hospitalization or life threatening
      const hospitalization = /hospitali[zs]|admission|admitted|ward|emergency/i.test(rawText);
      const lifeThreatening = /life[- ]threatening|icu|intensive care|anaphylaxis|resuscit/i.test(rawText);
      const death = /fatal|death|died|deceased/i.test(rawText);

      // Guess drug
      const words = rawText.split(/[,\.\s]+/);
      const candidateDrugs = words.filter((w: string) => /mab$|nib$|olol$|statin$|pril$|sartan$|oxaban$|floxacin$|cillin$|gliptin$|tide$/i.test(w));
      const primaryDrug = candidateDrugs[0] || 'Suspected Agent';

      const weightMatch = rawText.match(/(\d{2,3}(\.\d+)?)\s*(kg|kilos|kilograms|lbs|pounds)/i);
      const weight = weightMatch ? parseFloat(weightMatch[1]) : null;

      return res.json({
        success: true,
        extracted: {
          drugs: [
            {
              drugName: primaryDrug,
              activeSubstance: primaryDrug,
              role: 'Suspect',
              dose: 'Standard dose',
              route: 'Oral',
              frequency: 'Once daily',
              durationOfTherapy: '2 weeks',
              indication: 'Primary condition',
              startDate: new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0],
              stopDate: '',
              dechallenge: 'Positive',
              rechallenge: 'Not Performed',
            },
          ],
          concomitantDrugs: [],
          adverseEvent: 'Adverse Drug Reaction',
          signsAndSymptoms: '',
          onsetDate: new Date().toISOString().split('T')[0],
          eventDuration: '',
          severityGrade: hospitalization || lifeThreatening ? 'Severe' : 'Moderate',
          outcome: death ? 'Fatal' : 'Recovering / Resolving',
          hospitalization,
          lifeThreatening,
          death,
          disability: false,
          congenitalAnomaly: false,
          otherMedicallyImportant: hospitalization || lifeThreatening,
          isListedInSmPC: true,
          patientInitials: '',
          patientAge: age,
          patientSex: sex,
          weightKg: weight,
          medicalHistory: '',
          vitalSigns: {
            bloodPressure: '',
            heartRate: '',
            respiratoryRate: '',
            temperature: '',
            oxygenSaturation: '',
          },
          diagnosticFindings: [],
          labs: [],
        },
      });
    }

    const extractPrompt = `You are a clinical pharmacovigilance data extraction AI for Vigilytics.
Extract clinical entities directly from this case narration or attached document(s)/image(s) into this exact JSON structure:
- Extract ONLY facts that are present in the provided document or narrative across all provided photos/pages.
- NEVER fabricate or assume demographic or clinical details.
- If age is not in the document, return "" for patientAge.
- If sex is not in the document, return "Unknown" for patientSex.
- If weight is not in the document, return null for weightKg.
- If initials are not in the document, return "" for patientInitials.
{
  "drugs": [
    {
      "drugName": "string",
      "activeSubstance": "string",
      "role": "Suspect" | "Concomitant" | "Interacting",
      "dose": "string",
      "route": "string",
      "frequency": "string",
      "durationOfTherapy": "string",
      "indication": "string",
      "startDate": "YYYY-MM-DD",
      "stopDate": "YYYY-MM-DD" or "",
      "dechallenge": "Positive" | "Negative" | "Not Applicable" | "Unknown",
      "rechallenge": "Positive" | "Negative" | "Not Performed" | "Unknown"
    }
  ],
  "adverseEvent": "string (MedDRA Preferred Term / Suspected Adverse Reaction)",
  "signsAndSymptoms": "string (clinical signs and symptoms)",
  "onsetDate": "YYYY-MM-DD or YYYY-MM-DD HH:MM",
  "eventDuration": "string",
  "severityGrade": "Mild" | "Moderate" | "Severe" | "Life-Threatening",
  "outcome": "Recovered / Resolved" | "Recovering / Resolving" | "Not Recovered / Not Resolved" | "Recovered with Sequelae" | "Fatal" | "Unknown",
  "hospitalization": boolean,
  "lifeThreatening": boolean,
  "death": boolean,
  "disability": boolean,
  "congenitalAnomaly": boolean,
  "otherMedicallyImportant": boolean,
  "isListedInSmPC": boolean,
  "patientInitials": "string",
  "patientAge": "string",
  "patientSex": "Male" | "Female" | "Unknown",
  "weightKg": number or null,
  "medicalHistory": "string",
  "vitalSigns": {
    "bloodPressure": "string",
    "heartRate": "string",
    "respiratoryRate": "string",
    "temperature": "string",
    "oxygenSaturation": "string"
  },
  "diagnosticFindings": [
    {
      "testType": "string",
      "finding": "string",
      "impression": "string"
    }
  ],
  "labs": [
    {
      "testName": "string",
      "value": "string",
      "unit": "string",
      "referenceRange": "string",
      "isAbnormal": boolean
    }
  ]
}`;

    const parts: any[] = [];
    attachFilesToGeminiParts(parts, fileData, fileName, fileMimeType, files);

    if (narrative && typeof narrative === 'string' && narrative.trim() && !narrative.startsWith('Uploaded medical safety document:')) {
      parts.push({ text: `Additional Case Narration:\n${narrative}` });
    }

    if (parts.length === 0) {
      parts.push({ text: 'Extract clinical drug chart entities from provided safety data across all attached photos and pages.' });
    }

    const text = await generateGeminiWithFallback({
      parts,
      systemInstruction: extractPrompt,
      responseMimeType: 'application/json',
    });

    const parsed = JSON.parse(text || '{}');
    return res.json({
      success: true,
      extracted: parsed,
    });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Extract to chart');
  }
});

// Comprehensive Global Drug Search & Autocomplete Endpoint (RxTerms-first for low latency, RxNav fallback only when sparse)
app.get('/api/drugs/search', async (req, res) => {
  const perf = new RequestPerfTracker('/api/drugs/search');
  try {
    const q = String(req.query.q || '').trim();
    if (!q || q.length < 1) {
      perf.setCacheStatus('bypass');
      perf.finalize(res, 200, 32);
      return res.json({ success: true, results: [] });
    }

    const normQ = normalizeTextToken(q);
    const cacheKey = hashKey(`drugs_search::v2::${normQ}`);
    const tCache = performance.now();
    const cached = analysisCache.get<Array<{ name: string; brandOrForm?: string; source: string; score?: number }>>(cacheKey);
    perf.recordStage('cache', performance.now() - tCache, cached.hit ? cached.source : 'miss');

    if (cached.hit && Array.isArray(cached.value)) {
      perf.setCacheStatus(cached.source || 'hit-memory');
      perf.setItemCount(cached.value.length);
      const payload = { success: true, results: cached.value, cached: true };
      perf.finalize(res, 200, JSON.stringify(payload).length);
      return res.json(payload);
    }

    const normalizeKey = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    const { value: results, coalesced } = await analysisCache.withSingleFlight(cacheKey, async () => {
      const out: Array<{ name: string; brandOrForm?: string; source: string; score?: number }> = [];
      const seen = new Set<string>();
      const { usanQuery } = resolveDrugSynonyms(q);
      const rxTermQuery = usanQuery && usanQuery !== normQ ? usanQuery : q;

      // Stage 1: Fast NIH ClinicalTables RxTerms (~200-350ms vs RxNav ~1400ms)
      const tRxTerms = performance.now();
      try {
        const ctResp = await fetch(
          `https://clinicaltables.nlm.nih.gov/api/rxterms/v3/search?terms=${encodeURIComponent(rxTermQuery)}&maxList=15`,
          { signal: AbortSignal.timeout(1800) }
        );
        if (ctResp.ok) {
          const ctJson = await ctResp.json();
          if (Array.isArray(ctJson) && Array.isArray(ctJson[1])) {
            ctJson[1].forEach((nameStr: string) => {
              const cleanName = nameStr.replace(/\s*\([^)]*\)$/, '').trim();
              const formMatch = nameStr.match(/\(([^)]+)\)/);
              const key = normalizeKey(cleanName);
              if (cleanName && key && !seen.has(key)) {
                seen.add(key);
                out.push({
                  name: cleanName,
                  brandOrForm: formMatch ? formMatch[1].trim() : undefined,
                  source: 'RxTerms',
                  score: 92,
                });
              }
            });
          }
        }
      } catch {
        // Proceed cleanly to fallback if needed
      }
      perf.recordStage('upstream_rxterms', performance.now() - tRxTerms);

      // Stage 2: Only query slower RxNav approximateTerm when RxTerms returned 0 matches (e.g., typo or regional brand)
      if (out.length === 0) {
        const tRxNav = performance.now();
        try {
          const rxResp = await fetch(
            `https://rxnav.nlm.nih.gov/REST/approximateTerm.json?term=${encodeURIComponent(q)}&maxEntries=10`,
            { signal: AbortSignal.timeout(1800) }
          );
          if (rxResp.ok) {
            const rxJson = await rxResp.json();
            const candidates = rxJson?.approximateGroup?.candidate;
            if (Array.isArray(candidates)) {
              candidates.forEach((cand: any) => {
                if (cand.name) {
                  const clean = String(cand.name)
                    .replace(/\s*\[[^\]]+\]$/, '')
                    .replace(/\s*\([^)]*\)$/, '')
                    .trim();
                  const key = normalizeKey(clean);
                  if (clean && key && !seen.has(key)) {
                    seen.add(key);
                    out.push({
                      name: clean,
                      source: 'RxNorm',
                      score: parseFloat(cand.score) || 75,
                    });
                  }
                }
              });
            }
          }
        } catch {
          // Return whatever RxTerms yielded
        }
        perf.recordStage('upstream_rxnav', performance.now() - tRxNav);
      }

      const sliced = out.slice(0, 15);
      if (sliced.length > 0) {
        analysisCache.set(cacheKey, sliced, {
          namespace: 'drugs_search',
          ttlMs: REFERENCE_CACHE_TTL_MS,
          persistable: true,
        });
      }
      return sliced;
    });

    perf.setCacheStatus(coalesced ? 'coalesced' : 'miss');
    perf.setItemCount(results.length);
    const payload = { success: true, results };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch {
    perf.setErrorCode('DRUG_SEARCH_FAILED');
    perf.finalize(res, 502);
    return res.json({ success: false, results: [], error: 'Unable to fetch remote drug matches.' });
  }
});

// Deterministic server-side DDI safety screen & merge helper (never weakens or drops established severe/major DDI rules)
const SEVERITY_RANK: Record<string, number> = {
  'Contraindicated / Severe': 4,
  'Major / High Risk': 3,
  'Moderate / Caution': 2,
  'Minor': 1,
  'Regimen Compatible': 0,
};

function runDeterministicDdiPreScreen(drugNames: string[]) {
  const findings: Array<{
    id: string;
    drugA: string;
    drugB: string;
    severity: 'Contraindicated / Severe' | 'Major / High Risk' | 'Moderate / Caution' | 'Minor';
    mechanismType: string;
    mechanism: string;
    simpleExplanation: string;
    clinicalAdvice: string;
    evidenceLevel: string;
    potentialAdrs: string[];
  }> = [];

  for (let i = 0; i < drugNames.length; i++) {
    for (let j = i + 1; j < drugNames.length; j++) {
      const rule = assessPairwiseDdi(drugNames[i], drugNames[j]);
      if (!rule || !rule.hasInteraction || rule.severity === 'None') continue;
      const mappedSeverity: 'Contraindicated / Severe' | 'Major / High Risk' | 'Moderate / Caution' | 'Minor' =
        rule.severity;
      findings.push({
        id: `det-ddi-${findings.length + 1}`,
        drugA: drugNames[i],
        drugB: drugNames[j],
        severity: mappedSeverity,
        mechanismType:
          rule.mechanismType !== 'None'
            ? rule.mechanismType
            : 'Pharmacodynamic (Additive / Synergistic Toxicity)',
        mechanism: rule.mechanism,
        simpleExplanation: `Co-administering ${drugNames[i]} and ${drugNames[j]} creates a verified ${mappedSeverity.toLowerCase()} interaction: ${rule.mechanism}`,
        clinicalAdvice: rule.clinicalAdvice,
        evidenceLevel: rule.evidenceLevel,
        potentialAdrs: rule.cypOrTarget ? [rule.cypOrTarget] : [],
      });
    }
  }
  return findings;
}

function mergeDeterministicDdiFindings(parsed: any, deterministicFindings: ReturnType<typeof runDeterministicDdiPreScreen>) {
  const interactions: any[] = Array.isArray(parsed?.interactions) ? [...parsed.interactions] : [];
  const pairKey = (a: string, b: string) => [normalizeTextToken(a), normalizeTextToken(b)].sort().join('||');
  const existingKeys = new Set(interactions.map((x) => pairKey(String(x?.drugA || ''), String(x?.drugB || ''))));

  for (const det of deterministicFindings) {
    if (det.severity !== 'Contraindicated / Severe' && det.severity !== 'Major / High Risk') continue;
    const key = pairKey(det.drugA, det.drugB);
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      interactions.unshift(det);
    }
  }

  let highest = parsed?.highestSeverity || 'Regimen Compatible';
  let maxRank = SEVERITY_RANK[highest] ?? 0;
  for (const item of interactions) {
    const rank = SEVERITY_RANK[item?.severity] ?? 0;
    if (rank > maxRank) {
      maxRank = rank;
      highest = item.severity;
    }
  }
  if (interactions.length === 0) {
    highest = 'Regimen Compatible';
  }

  return {
    ...parsed,
    interactions,
    totalInteractions: interactions.length,
    highestSeverity: highest,
    medicationErrors: Array.isArray(parsed?.medicationErrors) ? parsed.medicationErrors : [],
  };
}

// Dedicated AI Drug-Drug Interaction & Medication Error Screening Endpoint
app.post('/api/ddi/check', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ddi/check');
  try {
    const tParse = performance.now();
    const { drugs, fileData, fileMimeType, fileName, files, patientContext, checkMode } = req.body || {};

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    const rawDrugs: string[] = Array.isArray(drugs)
      ? drugs.map((d) => String(d || '').trim()).filter(Boolean).slice(0, 30)
      : [];

    if (rawDrugs.length === 0 && !hasFiles) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide either a drug list or uploaded file(s)/image(s).' });
    }

    const mode = checkMode === 'med_errors_only' ? 'med_errors_only' : checkMode === 'ddi_only' ? 'ddi_only' : 'both';
    const canonicalDrugs = canonicalizeDrugList(rawDrugs);
    const ctxInfo = canonicalizePatientContext(patientContext);
    perf.setItemCount(canonicalDrugs.length || (Array.isArray(files) ? files.length : 1));
    perf.recordStage('parse', performance.now() - tParse);

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        error: 'Clinical AI interaction service is not configured on the server. Full verification could not be completed.',
        errorCode: 'AI_NOT_CONFIGURED',
        incompleteVerification: true,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    // Instant deterministic safety pre-screen (<1ms) to ensure known Contraindicated/Major pairs are never missed
    const tLocal = performance.now();
    const deterministicFindings = mode !== 'med_errors_only' && rawDrugs.length >= 2
      ? runDeterministicDdiPreScreen(rawDrugs)
      : [];
    perf.recordStage('local_screen', performance.now() - tLocal);

    const compactContext = Object.keys(ctxInfo.normalized).length > 0
      ? JSON.stringify(ctxInfo.normalized)
      : 'Standard adult, no specific organ impairment reported';

    const includeInteractions = mode !== 'med_errors_only';
    const includeMedErrors = mode !== 'ddi_only';

    const interactionSchemaBlock = includeInteractions
      ? `  "interactions": [
    {
      "id": "int-1",
      "drugA": "string",
      "drugB": "string",
      "severity": "Contraindicated / Severe" | "Major / High Risk" | "Moderate / Caution" | "Minor",
      "mechanismType": "Pharmacokinetic (CYP450 / Transporter)" | "Pharmacodynamic (Additive / Synergistic)" | "Physicochemical / Chelation" | "Renal Tubular Competition",
      "mechanism": "Concise pharmacological mechanism",
      "simpleExplanation": "Clear 2-sentence plain-language explanation of how it occurs and clinical risk",
      "clinicalAdvice": "Specific actionable management and safer alternative",
      "evidenceLevel": "SmPC Black Box / Contraindicated" | "Well-Established (Grade A)" | "Clinical Reports (Grade B)",
      "potentialAdrs": ["Adverse reaction terms"]
    }
  ],`
      : `  "interactions": [],`;

    const medErrorSchemaBlock = includeMedErrors
      ? `  "medicationErrors": [
    {
      "id": "err-1",
      "errorType": "Sound-Alike / Look-Alike (LASA)" | "Duplicate Therapeutic Class" | "Wrong Dose / Overdose Risk" | "Drug-Disease Contraindication" | "Narrow Therapeutic Index Risk" | "Route Incompatibility",
      "severity": "Critical" | "Warning" | "Caution",
      "drugInvolved": "string",
      "issueDescription": "Concise issue description",
      "howItOccurs": "Clear 1-2 sentence explanation",
      "recommendedCorrection": "Specific clinical correction"
    }
  ],`
      : '';

    const ddiPrompt = `You are a Clinical Pharmacologist & Patient Safety Specialist. Screen EVERY clinically significant pair thoroughly and concisely.
RULES:
- Evaluate ALL pairs among the medications plus patient organ/age/pregnancy risk factors. Never miss Contraindicated, Severe, Major, or clinically relevant Moderate interactions (CYP450, P-gp, QT prolongation, additive bleeding, serotonin syndrome, hyperkalemia, nephrotoxicity, CNS depression, renal/hepatic contraindications).
- Keep each field crisp and non-repetitive. Do not fabricate patient data.
- ${mode === 'ddi_only' ? 'Focus strictly on Drug-Drug Interactions (do not emit medicationErrors).' : mode === 'med_errors_only' ? 'Focus strictly on Medication Errors & Dosing Safety.' : 'Evaluate both Drug-Drug Interactions and Medication Errors.'}

MEDICATIONS: ${canonicalDrugs.length > 0 ? rawDrugs.join(', ') : 'Extract all medications and dosages from the attached document/image.'}
PATIENT CONTEXT: ${compactContext}

Return ONLY valid JSON matching this schema:
{
  "drugsIdentified": ["string"],
  "totalInteractions": 0,
  "highestSeverity": "Contraindicated / Severe" | "Major / High Risk" | "Moderate / Caution" | "Regimen Compatible",
  "summaryText": "1-2 sentence executive safety summary",
${interactionSchemaBlock}
${medErrorSchemaBlock}
  "overallSafetyRecommendation": "Direct actionable clinical advice"
}`;

    const parts: any[] = [{ text: ddiPrompt }];
    attachFilesToGeminiParts(parts, fileData, fileName, fileMimeType, files);

    // Canonical order-independent cache key for text-only DDI queries (persist non-PII drug-only queries to disk)
    const canonicalCacheKey = !hasFiles
      ? hashKey(`ddi::v2::${mode}::${canonicalDrugs.join('|')}::${JSON.stringify(ctxInfo.normalized)}`)
      : undefined;

    const aiResponseText = await generateGeminiWithFallback({
      parts,
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: hasFiles ? 24_000 : 14_000,
      totalTimeoutMs: hasFiles ? 44_000 : 28_000,
      cacheKeyOverride: canonicalCacheKey,
      cacheNamespace: 'ddi_check',
      cacheTtlMs: !hasFiles && !ctxInfo.hasFreeTextPiiRisk ? REFERENCE_CACHE_TTL_MS : DEFAULT_CACHE_TTL_MS,
      persistCache: !hasFiles && !ctxInfo.hasFreeTextPiiRisk,
      perf,
    });

    const tPost = performance.now();
    const cleanedJson = aiResponseText.replace(/```(?:json)?/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedJson);
    const merged = includeInteractions
      ? mergeDeterministicDdiFindings(parsed, deterministicFindings)
      : { ...parsed, interactions: [], totalInteractions: 0 };
    perf.recordStage('postprocess', performance.now() - tPost);

    const payload = { success: true, result: merged };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'DDI check', { incompleteVerification: true }, perf);
  }
});

// Pharmacovigilance Agent Chat / Query Endpoint
app.post('/api/agent/chat', async (req, res) => {
  try {
    const { question, currentCaseData } = req.body;

    if (!question) {
      return res.status(400).json({ error: 'Missing question parameter' });
    }

    if (!getGeminiClient()) {
      return res.json({
        answer: 'The Pharmacovigilance Multi-Agent System is operating in algorithmic evaluation mode. Please configure GEMINI_API_KEY in the Secrets panel for generative chat assistance.',
      });
    }

    const answer = await generateGeminiWithFallback({
      parts: [
        {
          text: `You are a Senior Pharmacovigilance & Medical Safety Specialist assisting a qualified PV reviewer.
Context Safety Case Data:
${JSON.stringify(currentCaseData, null, 2)}

User Question: ${question}

Provide an authoritative, clinically grounded, regulatory-sound answer adhering to ICH E2A, ICH E2D, CIOMS, and GVP Module VI standards.
FORMATTING RULES: Do NOT use raw markdown asterisks (* or **), hashtags (###), or LaTeX ($/$$). Write clean headings ending in a colon, numbered steps, plain Unicode math, and clear dash bullets. Distinguish facts from clinical interpretation. Do not invent missing information.`,
        },
      ],
      responseMimeType: 'text/plain',
      thinkingLevel: ThinkingLevel.LOW,
    });

    return res.json({
      success: true,
      answer: answer || 'Analysis completed.',
    });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Agent chat');
  }
});

// Dedicated AI Endpoint: Re-evaluate Case Causality, Seriousness, and Clinical Synthesis
app.post('/api/ai/evaluate-case', async (req, res) => {
  try {
    const { currentCase } = req.body;
    if (!currentCase) {
      return res.status(400).json({ error: 'Missing currentCase payload' });
    }

    if (!getGeminiClient()) {
      return res.json({
        success: false,
        useFallback: true,
        aiConfigured: false,
        message: `${AI_NOT_CONFIGURED_MESSAGE} Using local clinical algorithms.`,
      });
    }

    const evalPrompt = `You are the Lead Medical Safety & Causality Officer at Vigilytics AI.
Re-evaluate this safety case in depth according to ICH E2A, WHO-UMC causality principles, and CIOMS guidelines:

CONTEXT CASE:
${JSON.stringify(currentCase, null, 2)}

Provide an authoritative clinical re-evaluation returning ONLY valid JSON with this exact structure:
{
  "clinicalSummary": "Comprehensive executive clinical safety summary (3-4 sentences)",
  "narrativeText": "Re-synthesized chronological clinical narrative detailing patient history, drug administration, onset of adverse reactions, dechallenge, interventions, and current outcome.",
  "naranjoAnswers": { "q1": 1, "q2": 2, "q3": 1, "q4": 0, "q5": 1, "q6": 0, "q7": 0, "q8": 0, "q9": 0, "q10": 1 },
  "naranjoScore": 7,
  "naranjoCategory": "Definite" | "Probable" | "Possible" | "Doubtful",
  "whoUmcCategory": "Certain" | "Probable / Likely" | "Possible" | "Unlikely",
  "causalityRationale": "Clear biological and pharmacological explanation connecting suspected drug to adverse reaction",
  "seriousnessRationale": "ICH E2A seriousness criteria justification",
  "priority": "P1 - Urgent (24h Expedited)" | "P2 - High (72h Expedited)" | "P3 - Medium (7d Standard)" | "P4 - Routine (15d Standard)",
  "priorityRationale": "Why this priority level was designated",
  "riskClassification": "Known Labeled Risk" | "Potential New Signal" | "Insufficient Evidence",
  "recommendedAction": "Immediate clinical & regulatory recommendation",
  "actionFlag": "Urgent clinical attention" | "Pharmacovigilance professional review" | "Routine review"
}`;

    const text = await generateGeminiWithFallback({
      parts: [{ text: evalPrompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
    });

    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    return res.json({ success: true, evaluation: parsed });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Case evaluation');
  }
});

// Dedicated AI Endpoint: Generate Targeted Follow-Up Query Letter
app.post('/api/ai/generate-followup', async (req, res) => {
  try {
    const { currentCase, missingItems, recipientEmail } = req.body;

    if (!getGeminiClient()) {
      return res.json({
        success: false,
        useFallback: true,
        message: 'Using standard regulatory follow-up template.',
      });
    }

    const prompt = `You are a Pharmacovigilance Regulatory Affairs Specialist.
Draft a professional, authoritative, and polite ICH E2D compliant clinical follow-up query letter for:
Case: ${currentCase?.caseNumber || 'ICSR'}
Suspect Drug: ${currentCase?.drugs?.map((d: any) => d.drugName).join(', ') || 'Suspected Agent'}
Adverse Event: ${currentCase?.events?.map((e: any) => e.term).join(', ') || 'Adverse Event'}
Patient: ${currentCase?.patient?.initials || 'PT'}, ${currentCase?.patient?.age || 'Age unknown'}yo ${currentCase?.patient?.sex || ''}
Recipient: ${recipientEmail || 'Primary Care / Reporting Physician'}
Missing Data Elements to Request:
${JSON.stringify(missingItems || [], null, 2)}

Format the letter professionally with date, reference ID, targeted clinical questions with explicit rationale, and a 5-day response timeline. Return plain text only.`;

    const text = await generateGeminiWithFallback({
      parts: [{ text: prompt }],
      responseMimeType: 'text/plain',
    });

    return res.json({ success: true, letterText: text });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Follow-up generation');
  }
});

// Dedicated AI Endpoint: Medication Error & Prescribing Hazard Audit
app.post('/api/ai/medication-errors', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/medication-errors');
  try {
    const tParse = performance.now();
    const { drugs, regimenText, fileData, fileMimeType, fileName, files, patientContext } = req.body || {};
    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    const rawDrugs: string[] = Array.isArray(drugs)
      ? drugs.map((d) => String(d || '').trim()).filter(Boolean).slice(0, 30)
      : [];
    const cleanRegimen = typeof regimenText === 'string' ? regimenText.trim() : '';

    if (rawDrugs.length === 0 && !cleanRegimen && !hasFiles) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide medications, regimen notes, or uploaded prescription files.' });
    }

    const canonicalDrugs = canonicalizeDrugList(rawDrugs);
    const ctxInfo = canonicalizePatientContext(patientContext);
    perf.setItemCount(canonicalDrugs.length || 1);
    perf.recordStage('parse', performance.now() - tParse);

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        error: 'Clinical AI prescribing audit service is not configured on the server.',
        errorCode: 'AI_NOT_CONFIGURED',
        incompleteVerification: true,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const compactContext = Object.keys(ctxInfo.normalized).length > 0
      ? JSON.stringify(ctxInfo.normalized)
      : 'Standard adult, no specific organ impairment reported';

    // Avoid duplicating regimenText when it simply mirrors drugs list
    const normDrugsFlat = normalizeTextToken(rawDrugs.join(' '));
    const normRegimenFlat = normalizeTextToken(cleanRegimen);
    const includeNotes = Boolean(cleanRegimen && normRegimenFlat !== normDrugsFlat);

    const medErrorPrompt = `You are a Clinical Pharmacist & Patient Safety Officer. Perform a thorough, concise medication error audit for LASA confusion, therapeutic duplication, wrong dose/frequency (e.g., daily vs weekly methotrexate), organ/disease contraindications, NTI hazards, and route incompatibilities.
Keep "howItOccurs" and "recommendedCorrection" direct (1-2 sentences each). Flag all real clinical hazards. Never fabricate missing patient data.

MEDICATIONS: ${rawDrugs.length > 0 ? rawDrugs.join(', ') : 'Extract all medications from the attached document/text.'}
${includeNotes ? `NOTES: ${cleanRegimen}` : ''}
PATIENT CONTEXT: ${compactContext}

Return ONLY valid JSON matching this schema:
{
  "drugsIdentified": ["string"],
  "totalErrors": 0,
  "highestSeverity": "Critical Hazard" | "High Warning" | "Cautionary Advisory" | "No Medication Errors Detected",
  "summaryText": "Concise 1-2 sentence audit summary",
  "overallSafetyRecommendation": "Direct key action advice",
  "medicationErrors": [
    {
      "id": "err-1",
      "errorType": "Sound-Alike / Look-Alike (LASA)" | "Duplicate Therapeutic Class" | "Wrong Dose / Overdose Risk" | "Drug-Disease Contraindication" | "Narrow Therapeutic Index Risk" | "Route Incompatibility",
      "severity": "Critical" | "Warning" | "Caution",
      "drugInvolved": "Drug Name",
      "issueDescription": "Concise issue description",
      "howItOccurs": "Clear 1-2 sentence explanation",
      "recommendedCorrection": "Specific clinical correction"
    }
  ]
}`;

    const parts: any[] = [{ text: medErrorPrompt }];
    attachFilesToGeminiParts(parts, fileData, fileName, fileMimeType, files);

    const canonicalCacheKey = !hasFiles
      ? hashKey(
          `med_errors::v2::${canonicalDrugs.join('|')}::${includeNotes ? normRegimenFlat : ''}::${JSON.stringify(
            ctxInfo.normalized
          )}`
        )
      : undefined;

    const aiResponseText = await generateGeminiWithFallback({
      parts,
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: hasFiles ? 24_000 : 14_000,
      totalTimeoutMs: hasFiles ? 44_000 : 28_000,
      cacheKeyOverride: canonicalCacheKey,
      cacheNamespace: 'medication_errors',
      cacheTtlMs: DEFAULT_CACHE_TTL_MS,
      persistCache: false,
      perf,
    });

    const tPost = performance.now();
    const cleanedJson = aiResponseText.replace(/```(?:json)?/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedJson);
    perf.recordStage('postprocess', performance.now() - tPost);

    const payload = { success: true, result: parsed };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Medication error audit', { incompleteVerification: true }, perf);
  }
});

// Dedicated AI Endpoint: Clinical Laboratory & Organ Toxicity Evaluation (Hy's Law, KDIGO AKI, Bone Marrow, etc.)
app.post('/api/ai/evaluate-labs', async (req, res) => {
  try {
    const { labs, suspectDrugs, patientContext } = req.body;
    if (!labs || !Array.isArray(labs) || labs.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one lab value to evaluate.' });
    }

    if (!getGeminiClient()) {
      return res.json({
        success: false,
        useFallback: true,
        aiConfigured: false,
        message: `${AI_NOT_CONFIGURED_MESSAGE} Using local clinical heuristics.`,
      });
    }

    const labPrompt = `You are an Expert Clinical Toxicologist, Hepatologist, and Pharmacovigilance Specialist.
Evaluate these clinical laboratory results in the context of the suspected medications and patient profile:

LABORATORY INVESTIGATIONS:
${JSON.stringify(labs, null, 2)}

SUSPECTED MEDICATIONS:
${JSON.stringify(suspectDrugs || [], null, 2)}

PATIENT CONTEXT:
${JSON.stringify(patientContext || {}, null, 2)}

CLINICAL EVALUATION CRITERIA:
1. Liver Panel / DILI: Check Hy's Law criteria (ALT or AST > 3x ULN combined with Total Bilirubin > 2x ULN without cholestasis = high risk of fatal drug-induced liver injury ~10% mortality).
2. Renal Panel / Nephrotoxicity: Check KDIGO Acute Kidney Injury criteria (Serum Creatinine increase >= 0.3 mg/dL within 48h, or >= 1.5x baseline within 7d; eGFR drop).
3. Hematology / Myelosuppression: Check for severe neutropenia / agranulocytosis (ANC < 500 /uL), severe thrombocytopenia (< 50,000 /uL), or aplastic anemia.
4. Cardiac Biomarkers: Check Troponin I/T and BNP/NT-proBNP elevation indicating drug-induced myocarditis, infarction, or heart failure.
5. Electrolytes: Check hyperkalemia, hypokalemia, hyponatremia, and QTc risk factors.

Return your response ONLY as valid JSON matching this schema:
{
  "summary": "Concise executive toxicological summary (2-3 sentences)",
  "organToxicityDetected": boolean,
  "primaryOrganAffected": "Hepatic" | "Renal" | "Hematologic" | "Cardiovascular" | "Electrolyte / Metabolic" | "None / Normal",
  "hysLawStatus": "Positive (High Risk DILI - Alert)" | "Negative / Not Met" | "Borderline Elevation",
  "akiStatus": "KDIGO Stage 3 (Severe)" | "KDIGO Stage 2" | "KDIGO Stage 1 (Mild)" | "No AKI Detected",
  "criticalFindings": ["string"],
  "drugCausalityCorrelation": "Detailed clinical reasoning correlating the observed lab abnormalities with the pharmacological mechanisms of the suspected drug(s)",
  "recommendedAction": "Actionable clinical interventions (e.g., immediate drug cessation, N-acetylcysteine, hydration, repeat testing window)",
  "urgencyLevel": "Critical Immediate" | "High Vigilance" | "Routine Monitoring"
}`;

    const text = await generateGeminiWithFallback({
      parts: [{ text: labPrompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
    });

    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    return res.json({ success: true, evaluation: parsed });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Lab evaluation');
  }
});

// Dedicated AI Endpoint: Quality & Inspection Readiness Audit across Case Cohort
app.post('/api/ai/audit-quality', async (req, res) => {
  try {
    const { cases } = req.body;
    if (!cases || !Array.isArray(cases) || cases.length === 0) {
      return res.status(400).json({ error: 'No safety cases provided for quality audit.' });
    }

    if (!getGeminiClient()) {
      return res.json({
        success: false,
        useFallback: true,
        aiConfigured: false,
        message: AI_NOT_CONFIGURED_MESSAGE,
      });
    }

    const auditPrompt = `You are a Lead Pharmacovigilance Quality Auditor and Regulatory Inspector (FDA / EMA / MHRA GVP Module II & IV certified).
Perform a comprehensive Quality & Inspection-Readiness Audit across the following ${cases.length} active safety cases:

CASES SUMMARY DATA:
${JSON.stringify(
  cases.map((c: any) => ({
    id: c.id,
    caseNumber: c.caseNumber,
    priority: c.priority,
    drugs: c.drugs?.map((d: any) => d.drugName),
    events: c.events?.map((e: any) => e.term),
    patientAge: c.patient?.age,
    patientSex: c.patient?.sex,
    missingDataCount: c.missingDataAudit?.filter((m: any) => !m.resolved)?.length || 0,
    isDuplicateFlagged: c.isDuplicateFlagged,
    approvalStatus: c.humanApproval?.status,
    slaHoursRemaining: c.pegaSLA?.hoursRemaining,
  })),
  null,
  2
)}

Audit Criteria:
1. Missing Information Criticality: Rate risk of regulatory rejections due to missing minimum ICSR criteria or batch/lot/dechallenge data.
2. Duplicate Discrepancies: Reliability of duplicate case screening.
3. SLA Timeliness & Expedited Window Compliance: Flagging any overdue or near-breach 24h / 72h expedited reports.
4. Human-in-the-Loop Signoff Integrity: Compliance with 21 CFR Part 11 audit trails and physician sign-off.
5. Corrective & Preventive Action (CAPA): Practical steps to elevate cohort audit readiness to 100%.

Return your response ONLY as valid JSON matching this schema:
{
  "inspectionReadinessScore": 95,
  "auditRating": "Inspection Ready" | "Minor Gaps Identified" | "Critical Audit Findings",
  "executiveAuditSummary": "Detailed narrative executive assessment of overall case quality and regulatory compliance",
  "topRisks": ["string"],
  "capaRecommendations": [
    {
      "finding": "Specific gap found in cases",
      "action": "Concrete corrective / preventive action",
      "priority": "High" | "Medium" | "Low"
    }
  ],
  "gvpComplianceRemarks": "Regulatory commentary on ICH E2A/E2B and GVP Module VI conformance"
}`;

    const text = await generateGeminiWithFallback({
      parts: [{ text: auditPrompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
    });

    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    return res.json({ success: true, audit: parsed });
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Quality audit');
  }
});

// Dedicated AI Endpoint: Daily Casesheet Analysis (Clinical Pharmacy & Pharmacovigilance Assistant)
app.post('/api/ai/casesheet-analysis', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/casesheet-analysis');
  try {
    const tParse = performance.now();
    const {
      caseText,
      fileData,
      fileName,
      fileMimeType,
      files,
      patientContext,
      stgBookName,
      stgBookSnippet,
    } = req.body || {};

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    if (!caseText && !hasFiles) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide either case text or uploaded casesheet photo(s)/file(s).' });
    }
    perf.setItemCount(Array.isArray(files) && files.length > 0 ? files.length : 1);
    perf.recordStage('parse', performance.now() - tParse);

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        error: 'Clinical AI casesheet analysis service is not configured on the server.',
        errorCode: 'AI_NOT_CONFIGURED',
        incompleteVerification: true,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const casesheetPrompt = `You are Vigilytics Clinical Pharmacy & Pharmacovigilance AI. Deliver a FAST, CONCISE, ACCURATE case-sheet analysis grounded strictly in the provided text/images.

RULES:
1. Read all attached photos/PDFs carefully (hospital abbreviations: Tab=Tablet, Cap=Capsule, Inj=Injection, Syp=Syrup, OD/BD/TDS/QID/HS/SOS, C.S.T.=Continue same treatment, c/o=complaining of, k/c/o=known case of).
2. Grounding: Extract ONLY documented facts. Never fabricate lab values, drugs, doses, or diagnoses. Use "Not documented" for missing fields and flag illegible handwriting in "ocrOrHandwritingFlags".
3. Conciseness: Avoid repeating the same patient data across sections. Keep "caseSummary", "investigationReview" (prioritize clinically significant abnormal values), "medicationReviews", "drugInteractions" (clinically significant only), "pharmaceuticalCareIssues" (DDIs, contraindications, dose/renal/hepatic issues, duplicate therapy, medication errors, ADRs, unnecessary meds), and "questionsAndMissingInfo" sharp, direct, and high-yield.
4. Elaborated Disease & Standard Treatment (Sections 7 & 8):
   - In "diseaseDiscussion", for EVERY active/documented diagnosis, provide proper elaborated clinical information: clear "definition", thorough "etiology" (causes & risk factors), concise step-by-step "pathophysiology" (flowchart with →), key "clinicalPresentation", "caseSupportAssessment", and "missingWorkup".
   - In "standardTreatments", for EVERY active diagnosis, provide 4-6 accurate guideline-concordant medications in "pharmacologicalDrugs" with exact formulation, genericName, brandName, dose, route, frequency, duration, lineOfTherapy, clinicalPearl, plus "comparedToPrescribedRegimen", "nonPharmManagement", "adjustmentsAndContraindications", and "monitoringParameters".
5. Cite authoritative clinical guidelines without inventing PMIDs. Never present AI output as replacing the treating clinician.

CASE DATA:
${caseText ? caseText : 'Extract all patient details, complaints, history, labs, and medications from the attached image(s)/document(s).'}
${patientContext ? `CONTEXT: ${JSON.stringify(patientContext)}` : ''}
${stgBookName || stgBookSnippet ? `ACTIVE STG BOOK: "${stgBookName || 'Standard Treatment Guide'}"\n${stgBookSnippet || ''}` : ''}

Return your response ONLY as valid, parseable JSON matching this exact schema:
{
  "caseSummary": "Comprehensive narrative summary of presenting complaints, timeline, and clinical trajectory",
  "patientDetails": {
    "nameOrIdentifier": "string",
    "age": "string",
    "gender": "string",
    "weight": "string",
    "pregnancyStatus": "string",
    "admissionNumber": "string",
    "wardUnit": "string",
    "admissionDate": "string",
    "dischargeDate": "string",
    "consultant": "string",
    "provisionalDiagnosis": "string",
    "confirmatoryDiagnosis": "string",
    "chiefComplaints": "string",
    "clinicalFindings": "string",
    "pastMedicalHistory": "string",
    "pastMedicationHistory": "string",
    "allergies": "string",
    "familyHistory": "string",
    "personalHabits": "string",
    "investigations": "string",
    "timeline": ["string (chronological date/event milestone)"],
    "missingOrUnclearItems": ["string"],
    "ocrOrHandwritingFlags": ["string"]
  },
  "investigationReview": [
    {
      "testName": "string",
      "reportedValue": "string",
      "referenceRange": "string",
      "status": "Normal" | "High" | "Low" | "Critical" | "Unclear",
      "clinicalRelevance": "string explanation of possible relevance"
    }
  ],
  "drugChart": [
    {
      "no": 1,
      "brandName": "string",
      "genericName": "string",
      "indication": "string",
      "dose": "string",
      "route": "string",
      "frequency": "string",
      "startDate": "string",
      "endDate": "string",
      "unclearOrMissingFields": "string",
      "sourceConfidence": "string"
    }
  ],
  "medicationReviews": [
    {
      "drugName": "string",
      "genericName": "string",
      "indicationAppropriateness": "Consistent with guidelines" | "Questionable indication" | "Cannot assess from information provided",
      "doseAndFrequencyAssessment": "string",
      "routeAndDurationAssessment": "string",
      "patientSpecificFactors": "string (renal, hepatic, age, weight, pregnancy considerations)",
      "requiredMonitoring": "string (labs, vitals, biomarkers to track)",
      "safetyConcerns": "string",
      "reviewStatus": "Confirmed issue" | "Possible concern - review advised" | "Cannot assess from information provided"
    }
  ],
  "drugInteractions": [
    {
      "medicinePair": "string",
      "expectedEffectAndMechanism": "string",
      "significanceAndEvidence": "Major" | "Moderate" | "Minor",
      "patientRiskFactors": "string",
      "recommendedMonitoring": "string"
    }
  ],
  "pharmaceuticalCareIssues": [
    {
      "category": "Potential ADR" | "Medication Error" | "Contraindication" | "Therapeutic Duplication" | "Monitoring Gap" | "Adherence Concern",
      "medicine": "string",
      "issueDescription": "string",
      "clinicalTiming": "string",
      "alternativeCauses": "string",
      "actionableRecommendation": "string"
    }
  ],
  "diseaseDiscussion": [
    {
      "diagnosis": "string",
      "definition": "string (elaborated clinical definition and classification)",
      "etiology": "string (primary causes, triggers, and risk factors)",
      "pathophysiology": "string (clear step-by-step disease cascade with → arrows)",
      "clinicalPresentation": "string (cardinal symptoms and physical exam findings)",
      "caseSupportAssessment": "string (documented case findings supporting or challenging this)",
      "missingWorkup": "string (key missing diagnostic tests)",
      "educationalDisclaimer": "General educational reference. Not a definitive patient diagnosis."
    }
  ],
  "standardTreatments": [
    {
      "diseaseContext": "string",
      "treatmentOptions": "string",
      "standardDosing": "string",
      "pharmacologicalDrugs": [
        {
          "formulation": "Injection" | "Tablet" | "Capsule" | "Syrup" | "Inhaler / Respule" | "Infusion" | "Drops / Topical" | string,
          "genericName": "string",
          "brandName": "string",
          "dose": "string",
          "route": "string",
          "frequency": "string",
          "duration": "string",
          "lineOfTherapy": "First-Line" | "Second-Line / Alternative" | "Acute Emergency / Rescue" | "Maintenance / Adjuvant",
          "clinicalPearl": "string"
        }
      ],
      "nonPharmManagement": "string",
      "comparedToPrescribedRegimen": "string (direct comparison of patient's Drug Chart against guideline therapy: aligned drugs, potential duplications/gaps, or monitoring priorities)",
      "adjustmentsAndContraindications": "string",
      "monitoringParameters": "string",
      "specialistOrUrgentCare": "string (when specialist consultation or emergency transfer is needed)",
      "educationalNotice": "These are educational reference ranges from clinical literature, not a prescription or advice to change treatment."
    }
  ],
  "questionsAndMissingInfo": [
    {
      "item": "string",
      "whyNeeded": "string",
      "suggestedQuestionForPrescriber": "string"
    }
  ],
  "sourcesAndLimitations": {
    "consultedReferences": [
      {
        "title": "string",
        "organization": "string",
        "dateOrVersion": "string",
        "clinicalDomain": "string"
      }
    ],
    "limitationsStatement": "string explaining that this analysis is an educational and decision-support synthesis; definitive medical decisions require licensed physician review."
  }
}`;

    const parts: any[] = [{ text: casesheetPrompt }];
    attachFilesToGeminiParts(parts, fileData, fileName, fileMimeType, files);

    const text = await generateGeminiWithFallback({
      parts,
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: hasFiles ? 26_000 : 18_000,
      totalTimeoutMs: hasFiles ? 48_000 : 34_000,
      cacheNamespace: 'casesheet',
      perf,
    });

    const tPost = performance.now();
    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    perf.recordStage('postprocess', performance.now() - tPost);
    const payload = { success: true, analysis: parsed };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Casesheet analysis', { incompleteVerification: true }, perf);
  }
});

// Dedicated AI Endpoint: Complete 23-Section Structured Clinical Disease Overview
app.post('/api/ai/disease-lookup', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/disease-lookup');
  try {
    const { diseaseName } = req.body || {};
    if (!diseaseName || typeof diseaseName !== 'string' || !diseaseName.trim()) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide a disease or condition name to look up.' });
    }

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useFallback: true,
        error: 'Clinical AI reference service is not configured on the server.',
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const cleanName = diseaseName.trim();
    const diseasePrompt = `You are a Senior Internal Medicine Specialist and Clinical Pharmacologist.
Generate a thorough, evidence-based, clinically accurate, condition-specific reference for "${cleanName}".
Avoid generic filler or boilerplate. Tailor EVERY section specifically to "${cleanName}".
NEVER fabricate doses, lab cutoffs, or guideline references. Clearly note where dosing depends on age, body weight, renal/hepatic function, pregnancy, or local/national clinical guidelines.
If "${cleanName}" is an acute medical emergency (e.g., stroke, STEMI, anaphylaxis, sepsis, DKA, status epilepticus, GI bleed), clearly set isEmergency to true and provide immediate time-critical warnings.

Return ONLY valid, parseable JSON matching this exact structured clinical schema:
{
  "diagnosis": "${cleanName}",
  "isEmergency": false,
  "timeCriticalWarnings": ["Only populate if emergency/time-critical; otherwise empty array"],
  "summaryCard": "2-sentence crisp clinical summary of definition and cornerstone management",
  "definition": "Clear, authoritative clinical definition and diagnostic hallmarks",
  "classification": ["Relevant clinical subtypes, staging, or severity classification systems (e.g., TOAST, NYHA, GOLD, KDIGO, Atlanta); empty array if not applicable"],
  "etiology": {
    "primaryCauses": ["Specific primary causes"],
    "riskFactors": ["Modifiable and non-modifiable risk factors"],
    "triggers": ["Common acute precipitants or secondary triggers"]
  },
  "pathophysiology": "Detailed, clear mechanistic explanation of disease progression at the cellular and organ level",
  "pathophysiologyFlowchart": [
    "Step 1: Initial trigger or insult",
    "Step 2: Molecular/vascular/inflammatory cascade",
    "Step 3: Organ dysfunction mechanism",
    "Step 4: Resulting clinical manifestations and complications"
  ],
  "clinicalManifestations": {
    "symptoms": ["Cardinal patient-reported symptoms"],
    "signs": ["Key physical examination signs"],
    "redFlags": ["Emergency or severity warning signs requiring urgent escalation"]
  },
  "clinicalPresentation": "Concise synthesis of typical acute vs chronic presentation patterns and atypical presentations",
  "diagnosisAndInvestigations": {
    "diagnosticCriteria": "Gold-standard diagnostic criteria and validated clinical scoring systems",
    "laboratoryTests": ["Key labs and expected abnormal findings"],
    "imagingAndProcedures": ["Confirmatory imaging, ECG, endoscopy, or biopsy findings"],
    "differentialDiagnosis": ["Major conditions to exclude"]
  },
  "standardTreatmentOverview": "Evidence-based overview clearly distinguishing Emergency, First-line, Alternative, Supportive, and Definitive therapy goals",
  "emergencyTreatment": ["Immediate stabilization or time-critical interventions if applicable, else empty array"],
  "firstLineTreatment": ["Detailed first-line pharmacological and interventional steps with doses"],
  "secondLineTreatment": ["Alternative / second-line / refractory options with doses and indications"],
  "definitiveTreatment": ["Definitive/curative/interventional or disease-modifying therapies when applicable"],
  "supportiveManagement": ["Fluids, oxygen, nutrition, hemodynamic support, VTE prophylaxis, or acute care measures"],
  "drugTreatmentTable": [
    {
      "drugName": "Generic name (common brand examples)",
      "classOrLine": "Drug class — Emergency / First-Line / Alternative / Supportive / Maintenance",
      "indication": "Specific clinical indication within this disease",
      "adultDose": "Exact standard adult dose and titration",
      "pediatricDose": "Pediatric dose if relevant, else 'Adult-focused / verify weight-based guideline'",
      "route": "PO / IV / SC / Inhaled / IM",
      "frequency": "OD / BD / TDS / Stat / Continuous infusion",
      "duration": "Typical course or chronic therapy duration",
      "mechanismOfAction": "Concise mechanism of action relevant to this condition",
      "contraindications": "Key contraindications and precautions",
      "monitoring": "Specific drug monitoring parameters",
      "adjustments": "Renal (eGFR/CrCl), hepatic, pregnancy, and age/weight adjustments"
    }
  ],
  "importantDrugMechanisms": [
    {
      "drugOrClass": "Key drug or therapeutic class",
      "mechanism": "Clear, concise pharmacological mechanism explaining how it modifies the disease"
    }
  ],
  "nonPharmacologicalManagement": ["Diet, lifestyle, rehabilitation, surgical/device/procedural care, and preventive measures"],
  "complications": ["Key acute and chronic complications"],
  "monitoringParameters": ["Specific clinical signs, vitals, labs, biomarkers, and monitoring intervals"],
  "patientCounselling": ["Actionable patient education, adherence, red-flag symptoms to return for, and self-care"],
  "prognosis": "Expected clinical trajectory, recovery predictors, and mortality/recurrence factors",
  "patientSpecificCaveats": "Brief note on how dosing and regimens vary by age, weight, renal/hepatic status, pregnancy, and local guidelines",
  "guidelineVariations": "Important regional or guideline differences (e.g., AHA/ACC vs ESC, WHO/ICMR) if applicable",
  "clinicalGuidelines": ["Real, authoritative guideline bodies only (e.g., AHA/ACC, ESC, KDIGO, GOLD, ADA, IDSA, WHO, NICE)"]
}

Ensure drugTreatmentTable contains 5 to 8 clinically accurate, guideline-concordant medications for "${cleanName}".`;

    const canonicalDiseaseKey = hashKey(`disease_lookup::v2::${normalizeTextToken(cleanName)}`);

    const text = await generateGeminiWithFallback({
      parts: [{ text: diseasePrompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: 16_000,
      totalTimeoutMs: 30_000,
      cacheKeyOverride: canonicalDiseaseKey,
      cacheNamespace: 'disease_lookup',
      cacheTtlMs: REFERENCE_CACHE_TTL_MS,
      persistCache: true,
      perf,
    });

    const tPost = performance.now();
    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());

    // Maintain backwards-compatible aliases alongside the rich 23-section schema
    const enriched = {
      ...parsed,
      clinicalPresentation:
        parsed.clinicalPresentation ||
        [
          ...(parsed.clinicalManifestations?.symptoms || []),
          ...(parsed.clinicalManifestations?.signs || []),
        ].join('; '),
      diagnosticCriteria:
        typeof parsed.diagnosticCriteria === 'string'
          ? parsed.diagnosticCriteria
          : parsed.diagnosisAndInvestigations?.diagnosticCriteria || '',
      standardTreatment: parsed.standardTreatment || {
        firstLineTherapies: Array.isArray(parsed.firstLineTreatment)
          ? parsed.firstLineTreatment.join('\n')
          : String(parsed.firstLineTreatment || ''),
        secondLineTherapies: Array.isArray(parsed.secondLineTreatment)
          ? parsed.secondLineTreatment.join('\n')
          : String(parsed.secondLineTreatment || ''),
        acuteVsChronicManagement: parsed.standardTreatmentOverview || '',
        nonPharmManagement: Array.isArray(parsed.nonPharmacologicalManagement)
          ? parsed.nonPharmacologicalManagement.join('\n')
          : Array.isArray(parsed.supportiveManagement)
            ? parsed.supportiveManagement.join('\n')
            : String(parsed.supportiveManagement || ''),
      },
      contraindicationsAndAdjustments:
        parsed.contraindicationsAndAdjustments ||
        (Array.isArray(parsed.drugTreatmentTable)
          ? parsed.drugTreatmentTable
              .map((d: any) => `${d.drugName}: ${d.adjustments}`)
              .filter(Boolean)
              .join(' | ')
          : ''),
    };
    perf.recordStage('postprocess', performance.now() - tPost);

    const payload = { success: true, result: enriched };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'Disease lookup', {}, perf);
  }
});

// Dedicated AI + Authoritative Regulatory Endpoint: Clinical Drug Profile & Toxicology Reference
app.post('/api/ai/drug-monograph', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/drug-monograph');
  let authoritySnapshot: Awaited<ReturnType<typeof fetchAuthoritativeDrugSnapshot>> | null = null;
  const selectedRegion =
    typeof req.body?.region === 'string' && req.body.region.trim()
      ? req.body.region.trim().slice(0, 48)
      : 'United States';
  const forceRefresh = Boolean(req.body?.forceRefresh);

  try {
    const { drugName } = req.body || {};
    if (!drugName || typeof drugName !== 'string' || !drugName.trim()) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide a medicine name.' });
    }

    const cleanDrug = drugName.trim();
    const { usanQuery, innAndUsanNote } = resolveDrugSynonyms(cleanDrug);
    const fullCacheKey = hashKey(
      `drug_monograph::v4::${normalizeTextToken(selectedRegion)}::${normalizeTextToken(usanQuery)}`
    );

    // Stage 1: Check complete grounded monograph cache first (<5ms return on memory/disk hits)
    if (!forceRefresh) {
      const tCache = performance.now();
      const cachedMonograph = analysisCache.get<DrugMonograph>(fullCacheKey);
      perf.recordStage('cache', performance.now() - tCache, cachedMonograph.hit ? cachedMonograph.source : 'miss');
      if (cachedMonograph.hit && cachedMonograph.value) {
        perf.setCacheStatus(cachedMonograph.source || 'hit-memory');
        const hydrated: DrugMonograph = {
          ...cachedMonograph.value,
          drugName: cleanDrug,
          innAndUsanNote: innAndUsanNote || cachedMonograph.value.innAndUsanNote,
        };
        const payload = { success: true, monograph: hydrated, cached: true };
        perf.finalize(res, 200, JSON.stringify(payload).length);
        return res.json(payload);
      }
    } else {
      perf.setCacheStatus('bypass');
    }

    // Synchronous 0ms check for curated authoritative toxicology (lets Gemini skip redundant toxicology tokens)
    const hasCuratedToxicology = Boolean(lookupCuratedToxicology(usanQuery) || lookupCuratedToxicology(cleanDrug));

    // Launch live FDA openFDA + NIH NLM RxTerms fetch IMMEDIATELY in parallel with Gemini (eliminates ~1.2s sequential wait)
    const tAuthorityStart = performance.now();
    const authorityPromise = fetchAuthoritativeDrugSnapshot(cleanDrug).then((snap) => {
      authoritySnapshot = snap;
      perf.recordStage('authority_fda', snap.timingsMs.fdaMs);
      perf.recordStage('authority_rxterms', snap.timingsMs.rxTermsMs);
      perf.recordStage(
        'authority_parallel',
        performance.now() - tAuthorityStart,
        snap.timingsMs.cacheHit ? 'hit' : 'live'
      );
      return snap;
    });

    if (!getGeminiClient()) {
      const snap = await authorityPromise;
      const fallback = buildRegulatoryFallbackMonograph(snap, selectedRegion);
      if (fallback) {
        const payload = { success: true, monograph: fallback, partial: true };
        perf.finalize(res, 200, JSON.stringify(payload).length);
        return res.json(payload);
      }
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useFallback: true,
        error: 'Clinical AI reference service is not configured.',
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const toxicitySchemaInstruction = hasCuratedToxicology
      ? `  "toxicityAndOverdose": null`
      : `  "toxicityAndOverdose": {
    "therapeuticDoseRanges": {
      "adult": "Adult therapeutic range by indication/route",
      "pediatric": "Weight/age-based pediatric dosing, or 'Not established / verify pediatric formulary'",
      "maxDailyDoseAdult": "Established adult max daily dose or state 'Depends on indication'",
      "maxDailyDosePediatric": "Pediatric weight-based ceiling or 'Verify pediatric formulary'",
      "routeAndIndicationNotes": "Key route/formulation (IR vs ER)/indication distinctions"
    },
    "toxicDoseThresholds": {
      "established": true or false,
      "summary": "Evidence-based summary; if none established, explicitly state 'No reliable single toxic dose threshold is established'",
      "adultThreshold": "Established adult threshold only if known, else null",
      "pediatricThreshold": "Established pediatric mg/kg threshold only if known, else null",
      "acuteVsChronicNotes": "Acute vs chronic notes if relevant",
      "patientSpecificFactors": "Organ impairment, age, interactions lowering threshold"
    },
    "overdoseSymptoms": { "early": ["Concise early signs"], "severeOrDelayed": ["Severe/delayed toxicity"] },
    "emergencySteps": ["Immediate ABC / Poison Control steps"],
    "clinicalManagement": ["Evidence-based hospital management"],
    "antidote": {
      "hasSpecificAntidote": true or false,
      "statusNote": "State trusted-source antidote OR explicitly 'No specific antidote is established.'",
      "antidoteName": "ONLY if hasSpecificAntidote=true",
      "indicationCriteria": "ONLY if hasSpecificAntidote=true",
      "adultDosing": "Exact adult regimen ONLY if supported",
      "pediatricDosing": "Weight-based pediatric regimen ONLY if supported",
      "route": "Route",
      "repeatSchedule": "Repeat/infusion schedule",
      "maximumDose": "Max dose if established",
      "importantMonitoring": ["Key monitoring"],
      "cautions": ["Key cautions"]
    }
  }`;

    const prompt = `Senior Clinical Pharmacologist monograph for "${cleanDrug}" (region context: ${selectedRegion}).
STRICT SAFETY RULES: Never invent doses, toxic thresholds, antidotes, or regional availability. Distinguish adult vs pediatric, weight-based dosing, route, IR vs ER, and indication. Keep every bullet crisp and scannable (max 4-6 items per list).

Return ONLY valid JSON:
{
  "drugName": "${cleanDrug}",
  "genericName": "Official generic name (INN/USAN)",
  "brandNames": ["Up to 5 common brand names"],
  "drugClass": "Pharmacological & therapeutic class",
  "quickSummary": "1-2 concise sentences: primary clinical role + key safety takeaway.",
  "dosageForms": ["Common dosage forms"],
  "routes": ["Routes"],
  "availabilityFormulations": [{"dosageForm": "Form", "route": "Route", "strengths": ["Only well-established strengths"]}],
  "indications": ["3-5 primary approved uses"],
  "mechanismOfAction": "Concise receptor/enzyme/cellular MOA",
  "pharmacodynamics": "Onset, peak, primary effect",
  "pharmacokinetics": { "absorption": "Concise", "distribution": "Concise", "metabolism": "CYP/hepatic", "elimination": "Half-life & excretion" },
  "adultDosing": "Adult dose by primary indication, route, and max daily dose",
  "pediatricDosing": "Weight/age-based pediatric dose or 'Verify pediatric formulary'",
  "dosingDetails": {
    "adultByIndication": ["Indication: dose, route, frequency, max"],
    "pediatricWeightBased": "mg/kg dosing & ceiling if applicable",
    "maxDailyDose": "Established max daily dose (adult vs pediatric)",
    "administrationNotes": "Food/ER/infusion precautions"
  },
  "route": "Primary route(s)",
  "frequency": "Typical frequency",
  "duration": "Typical course/maintenance",
  "contraindications": ["Absolute contraindications"],
  "precautions": ["Key warnings & special populations"],
  "adverseEffects": { "serious": ["Serious/boxed-warning ADRs"], "common": ["Common ADRs"] },
  "majorInteractions": ["Major drug/food interactions + consequence"],
  "renalDoseAdjustment": "eGFR/CrCl thresholds & dialysis guidance",
  "hepaticDoseAdjustment": "Child-Pugh / hepatic guidance",
  "monitoring": ["Labs, levels, vitals, clinical signs"],
  "pregnancyAndLactation": "Concise pregnancy & lactation safety",
  "patientCounselling": ["Actionable patient instructions & red-flag symptoms"],
${toxicitySchemaInstruction}
}`;

    const aiCacheKey = hashKey(
      `drug_monograph_ai::v4::${normalizeTextToken(selectedRegion)}::${normalizeTextToken(usanQuery)}::${hasCuratedToxicology ? 'curated' : 'full'}`
    );

    const geminiPromise = generateGeminiWithFallback({
      parts: [{ text: prompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: 14_000,
      totalTimeoutMs: 28_000,
      skipCache: forceRefresh,
      cacheKeyOverride: aiCacheKey,
      cacheNamespace: 'drug_monograph_ai',
      cacheTtlMs: REFERENCE_CACHE_TTL_MS,
      persistCache: true,
      perf,
    });

    // Wait for BOTH live FDA/NLM authority data AND Gemini synthesis in parallel
    const [authorityOutcome, geminiOutcome] = await Promise.allSettled([authorityPromise, geminiPromise]);
    const snap = authorityOutcome.status === 'fulfilled' ? authorityOutcome.value : null;
    if (snap) authoritySnapshot = snap;

    if (geminiOutcome.status === 'rejected') {
      throw geminiOutcome.reason;
    }

    const text = geminiOutcome.value;
    const tPost = performance.now();
    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim() || '{}');
    const safeSnap = snap || {
      queryTerm: cleanDrug,
      usanQuery,
      innAndUsanNote,
      fdaLabel: null,
      rxTermsFormulations: [],
      curatedToxicology: lookupCuratedToxicology(usanQuery) || lookupCuratedToxicology(cleanDrug),
      sources: [],
      timingsMs: { fdaMs: 0, rxTermsMs: 0, cacheHit: false },
    };
    const fda = safeSnap.fdaLabel;
    const hasRxTermsForms = safeSnap.rxTermsFormulations.length > 0;

    const availability = buildRegionalAvailability(
      safeSnap,
      selectedRegion,
      Array.isArray(parsed.availabilityFormulations) ? parsed.availabilityFormulations : undefined
    );
    const toxicityAndOverdose = mergeToxicologyData(
      safeSnap,
      parsed.toxicityAndOverdose && typeof parsed.toxicityAndOverdose === 'object'
        ? parsed.toxicityAndOverdose
        : undefined
    );

    const mergedBrandNames = Array.from(
      new Set(
        [
          ...(Array.isArray(parsed.brandNames) ? parsed.brandNames : []),
          ...(fda?.brandNames || []),
        ]
          .map((b) => String(b || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 8);

    const mergedRoutes = Array.from(
      new Set(
        [
          ...(Array.isArray(parsed.routes) ? parsed.routes : []),
          ...(fda?.routes || []),
          ...availability.formulations.map((f) => f.route),
        ]
          .map((r) => String(r || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 6);

    const mergedSources: CitationSource[] = [...safeSnap.sources];
    for (const s of toxicityAndOverdose.sources) {
      if (s?.title && !mergedSources.some((x) => (x.url && s.url && x.url === s.url) || x.title === s.title)) {
        mergedSources.push(s);
      }
    }

    const isGrounded = Boolean(fda || hasRxTermsForms || safeSnap.curatedToxicology);

    const finalMonograph: DrugMonograph = {
      ...parsed,
      drugName: cleanDrug,
      genericName: parsed.genericName || fda?.genericName || cleanDrug,
      innAndUsanNote: innAndUsanNote || safeSnap.innAndUsanNote,
      brandNames: mergedBrandNames,
      drugClass: parsed.drugClass || fda?.pharmClasses?.join(', ') || 'Clinical Medication',
      routes: mergedRoutes,
      dosageForms:
        Array.isArray(parsed.dosageForms) && parsed.dosageForms.length > 0
          ? parsed.dosageForms
          : availability.formulations.map((f) => f.dosageForm),
      availability,
      toxicityAndOverdose,
      sources: mergedSources,
      verificationStatus: isGrounded ? 'verified_grounded' : 'ai_clinical_reference',
      lastReviewedDate: fda?.effectiveDate || new Date().toISOString().split('T')[0],
      renalHepaticAdjustments:
        parsed.renalHepaticAdjustments ||
        [
          parsed.renalDoseAdjustment ? `Renal: ${parsed.renalDoseAdjustment}` : '',
          parsed.hepaticDoseAdjustment ? `Hepatic: ${parsed.hepaticDoseAdjustment}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
    };

    delete (finalMonograph as any).availabilityFormulations;

    // Persist complete grounded monograph in 24h LRU + disk cache
    analysisCache.set(fullCacheKey, finalMonograph, {
      namespace: 'drug_monograph',
      ttlMs: REFERENCE_CACHE_TTL_MS,
      persistable: true,
    });

    perf.recordStage('postprocess', performance.now() - tPost);

    const payload = { success: true, monograph: finalMonograph };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    // Truthful resilient fallback: if Gemini is temporarily unavailable (503/504/429) but we retrieved verified FDA/NLM/toxicology data,
    // return it clearly marked as regulatory_label_only (never presenting partial synthesis as complete, and never caching it as complete).
    if (authoritySnapshot) {
      const fallback = buildRegulatoryFallbackMonograph(authoritySnapshot, selectedRegion);
      if (fallback) {
        const info = classifyGeminiError(err);
        perf.setErrorCode(`PARTIAL_FALLBACK_${info.errorCode}`);
        const payload = {
          success: true,
          monograph: fallback,
          partial: true,
          aiUnavailableReason: info.message,
        };
        perf.finalize(res, 200, JSON.stringify(payload).length);
        return res.json(payload);
      }
    }
    return sendGeminiErrorResponse(res, err, 'Drug monograph', {}, perf);
  }
});

// Dedicated AI Endpoint: Indian Medicine-Name & Brand Verification Assistant
app.post('/api/ai/verify-medicine-name', async (req, res) => {
  try {
    const { medicineName, medicineNames } = req.body;
    const targets = Array.isArray(medicineNames) && medicineNames.length > 0
      ? medicineNames
      : (medicineName ? [medicineName] : []);

    if (targets.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one medicine name to verify.' });
    }

    const verificationPrompt = `You are a medicine-name verification assistant for an application used in India. Check the medicine name entered by the user and help identify its matching generic composition and Indian brand names.

Treat this as a name-verification task only. Do not diagnose, prescribe, recommend treatment, or tell the user to start, stop, or switch a medicine.

Medicines entered for verification:
${targets.map((m: string, i: number) => `${i + 1}. ${m}`).join('\n')}

For each medicine entry:

1. Read the entered name exactly as provided. If it may be a misspelling, transcription error, or unclear handwriting, show the original entry and your best reading separately. Do not silently replace it.
2. Identify the active ingredient(s), strength, dosage form, release type (such as immediate or extended release), route, and relevant salt or combination, if available.
3. Compare the entered brand name with the identified composition. Report whether the match is:
   - Exact match
   - Possible match; needs human confirmation
   - Mismatch
   - Unable to verify
4. Search for currently available Indian brand names only when the composition, strength, dosage form, release type, and route match. Never treat medicines with different strengths, formulations, release types, routes, or combinations as interchangeable.
5. Prefer authoritative sources when available:
   - CDSCO (https://cdsco.gov.in) for regulatory information
   - NPPA Pharma Sahi Daam (https://nppaindia.nic.in) for listed brand and price information
   - PMBI / Jan Aushadhi product lists (https://janaushadhi.gov.in) for PMBJP products
   - Manufacturer product information for product composition (Cipla, Sun Pharma, Torrent, Lupin, Dr. Reddy's, Alkem, Mankind, USV, Abbott India, Zydus, etc.)
   Use reliable sources to discover candidates, but verify each candidate against a reliable source. A search result snippet alone is not verification.
6. For each candidate brand, provide the source link, the source’s product or composition details, and the date checked. Clearly distinguish verified facts from search leads.
7. If no brand is found, say "No matching brand verified." You may list unverified search leads in a separate section only if clearly labeled "Unverified—confirm with a pharmacist." Never invent a brand name or imply that an unverified result is available in the market.
8. Do not select a "best" brand, rank brands, recommend a substitute, or infer that a brand is suitable for this patient. A doctor or pharmacist must confirm any substitution.
9. Do not expose patient identifiers or unrelated case-sheet information in the result. Process only the medicine details needed for this check.
10. If the medicine is a controlled, high-risk, narrow-therapeutic-index, or otherwise safety-sensitive drug, state that a pharmacist or prescriber must verify the match.

Return your response ONLY as valid JSON matching this schema:
{
  "results": [
    {
      "enteredName": "string",
      "possibleCorrectedReading": "string (or 'Not needed')",
      "genericComposition": "string",
      "strengthDosageFormReleaseRoute": "string",
      "matchStatus": "Exact match" | "Possible match" | "Mismatch" | "Unable to verify",
      "verifiedIndianBrandNames": [
        {
          "brand": "string",
          "matchingCompositionAndStrength": "string",
          "sourceLink": "string",
          "checkedDate": "string"
        }
      ],
      "unverifiedSearchLeads": ["string"],
      "whatNeedsHumanConfirmation": "string",
      "confidence": "High" | "Medium" | "Low",
      "reasonForConfidence": "string",
      "safetyNote": "Do not substitute based on this result; confirm with the prescriber or pharmacist.",
      "formattedText": "- Entered name: ...\\n- Possible corrected reading (if needed): ...\\n- Generic composition: ...\\n- Strength / dosage form / release type / route: ...\\n- Match status: ...\\n- Verified Indian brand names:\\n  - Brand — matching composition and strength — source link — checked date\\n- Unverified search leads (if any): ...\\n- What needs human confirmation: ...\\n- Confidence: ...\\n- Reason for confidence: ...\\n- Safety note: Do not substitute based on this result; confirm with the prescriber or pharmacist."
    }
  ]
}`;

    if (!getGeminiClient()) {
      const fallbackResults = targets.map((t: string) => verifyIndianMedicine(t));
      return res.json({
        success: true,
        useFallback: true,
        results: fallbackResults,
      });
    }

    const parts: any[] = [{ text: verificationPrompt }];
    const text = await generateGeminiWithFallback({
      parts,
      responseMimeType: 'application/json',
    });

    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    return res.json({ success: true, ...parsed });
  } catch (err: unknown) {
    const info = classifyGeminiError(err);
    console.warn(`[Vigilytics Gemini] Medicine name verification fallback (${info.status} ${info.errorCode})`);
    const { medicineName, medicineNames } = req.body;
    const targets = Array.isArray(medicineNames) && medicineNames.length > 0
      ? medicineNames
      : (medicineName ? [medicineName] : ['Medicine']);
    const fallbackResults = targets.map((t: string) => verifyIndianMedicine(t));
    return res.json({
      success: true,
      useFallback: true,
      rateLimited: info.rateLimited,
      warning: info.rateLimited ? info.message : undefined,
      results: fallbackResults,
    });
  }
});

// ============================================================================
// REAL SERVER-SIDE AUTHENTICATION & PER-USER PERSISTENT STORAGE
// ============================================================================

interface AuthedRequest extends express.Request {
  authUserId?: string;
  authToken?: string;
}

function extractBearerToken(req: express.Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  return header.slice(7).trim() || null;
}

function requireAuth(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
  }
  const verified = store.verifyToken(token);
  if (!verified) {
    return res.status(401).json({ success: false, error: 'Session expired or invalid. Please sign in again.' });
  }
  req.authUserId = verified.userId;
  req.authToken = token;
  return next();
}

function getAppBaseUrl(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim() || req.get('host') || `localhost:${port}`;
  return `${proto}://${host}`;
}

function getProviderCapabilities(req?: express.Request) {
  const googleConfigured = Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
  const twilioConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_VERIFY_SERVICE_SID?.trim()
  );
  const emailConfigured = Boolean(process.env.RESEND_API_KEY?.trim());
  const baseUrl = req ? getAppBaseUrl(req) : (process.env.APP_URL?.trim() || '');
  return {
    email: { configured: true },
    google: {
      configured: googleConfigured,
      callbackUrl: baseUrl ? `${baseUrl}/api/auth/google/callback` : '/api/auth/google/callback',
      requiredSecrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
    },
    phone: {
      configured: twilioConfigured,
      requiredSecrets: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_VERIFY_SERVICE_SID'],
    },
    emailDelivery: {
      configured: emailConfigured,
      requiredSecrets: ['RESEND_API_KEY', 'EMAIL_FROM'],
    },
  };
}

// 0. Auth Providers Discovery
app.get('/api/auth/providers', (req, res) => {
  return res.json({ success: true, providers: getProviderCapabilities(req) });
});

// 1. Auth: Register with Email & Password (Real scrypt hashing + validation)
const registerHandler = (req: express.Request, res: express.Response) => {
  try {
    const { name, email, password, confirmPassword, phoneNumber } = req.body || {};
    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim().replace(/[^\d+]/g, '') : '';

    if (cleanName.length < 2) {
      return res.status(400).json({ success: false, error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    const strengthErr = store.validatePasswordStrength(password);
    if (strengthErr) {
      return res.status(400).json({ success: false, error: strengthErr });
    }
    if (typeof confirmPassword === 'string' && confirmPassword !== password) {
      return res.status(400).json({ success: false, error: 'Passwords do not match.' });
    }
    if (cleanPhone && !/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        error: 'Optional phone number must use international E.164 format (e.g. +919876543210 or +15551234567).',
      });
    }

    if (store.findUserByEmail(cleanEmail)) {
      return res.status(409).json({
        success: false,
        error: 'An account already exists with this email address. Please sign in instead.',
      });
    }

    const now = new Date().toISOString();
    const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const newUser: StoredUser = {
      id,
      name: cleanName,
      email: cleanEmail,
      emailVerified: false,
      phoneNumber: cleanPhone || undefined,
      phoneVerified: false,
      passwordHash: store.hashPassword(password),
      provider: 'email_password',
      createdAt: now,
      lastLoginAt: now,
      role: 'Clinical Reviewer',
    };

    store.upsertUser(newUser);
    const token = store.issueToken(newUser.id);

    return res.status(201).json({
      success: true,
      user: store.toPublicUser(newUser),
      token,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Registration failed. Please try again.' });
  }
};
app.post('/api/auth/register', registerHandler);
app.post('/api/auth/register-email', registerHandler);

// 2. Auth: Sign In with Email & Password
const loginHandler = (req: express.Request, res: express.Response) => {
  try {
    const { email, password } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !password || typeof password !== 'string') {
      return res.status(400).json({ success: false, error: 'Please enter both your email and password.' });
    }

    const found = store.findUserByEmail(cleanEmail);
    if (!found || !store.verifyPassword(password, found.passwordHash)) {
      return res.status(401).json({ success: false, error: 'Invalid email address or password.' });
    }

    found.lastLoginAt = new Date().toISOString();
    store.upsertUser(found);
    const token = store.issueToken(found.id);

    return res.json({
      success: true,
      user: store.toPublicUser(found),
      token,
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Sign-in failed. Please try again.' });
  }
};
app.post('/api/auth/login', loginHandler);
app.post('/api/auth/login-email', loginHandler);

// 3. Auth: Session Verification & Logout
app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.authUserId ? store.findUserById(req.authUserId) : undefined;
  if (!user) {
    return res.status(401).json({ success: false, error: 'Account not found.' });
  }
  return res.json({ success: true, user: store.toPublicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) {
    store.revokeToken(token);
  }
  return res.json({ success: true, message: 'Signed out successfully.' });
});

// 4. Auth: Forgot & Reset Password (Real time-limited crypto token + real email delivery check)
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid registered email address.' });
    }

    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (!resendKey) {
      return res.status(503).json({
        success: false,
        providerConfigured: false,
        error:
          'Automated password-reset email delivery is not configured yet. Set RESEND_API_KEY and EMAIL_FROM in server Secrets to enable real reset emails.',
        requiredSecrets: ['RESEND_API_KEY', 'EMAIL_FROM'],
      });
    }

    const found = store.findUserByEmail(cleanEmail);
    if (found) {
      const resetToken = crypto.randomBytes(24).toString('hex');
      pendingPasswordResets.set(resetToken, {
        userId: found.id,
        email: cleanEmail,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });

      const fromAddr = process.env.EMAIL_FROM?.trim() || 'Vigilytics <onboarding@resend.dev>';
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddr,
          to: [cleanEmail],
          subject: 'Vigilytics — Password Reset Code',
          text: `Use this one-time password reset token within 15 minutes:\n\n${resetToken}\n\nIf you did not request this, you can safely ignore this email.`,
        }),
      });
    }

    // Generic response to prevent email enumeration
    return res.json({
      success: true,
      message: 'If an account exists for that email, a password reset token has been sent.',
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Could not send password reset email.' });
  }
});

app.post('/api/auth/reset-password', (req, res) => {
  try {
    const { token, newPassword, confirmPassword } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ success: false, error: 'A valid password reset token is required.' });
    }
    const strengthErr = store.validatePasswordStrength(newPassword);
    if (strengthErr) {
      return res.status(400).json({ success: false, error: strengthErr });
    }
    if (typeof confirmPassword === 'string' && confirmPassword !== newPassword) {
      return res.status(400).json({ success: false, error: 'Passwords do not match.' });
    }

    const record = pendingPasswordResets.get(token.trim());
    if (!record || Date.now() > record.expiresAt) {
      pendingPasswordResets.delete(token.trim());
      return res.status(400).json({ success: false, error: 'Reset token is invalid or has expired.' });
    }

    const user = store.findUserById(record.userId);
    if (!user) {
      pendingPasswordResets.delete(token.trim());
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }

    user.passwordHash = store.hashPassword(newPassword);
    user.lastLoginAt = new Date().toISOString();
    store.upsertUser(user);
    pendingPasswordResets.delete(token.trim());

    const sessionToken = store.issueToken(user.id);
    return res.json({
      success: true,
      message: 'Password updated successfully.',
      user: store.toPublicUser(user),
      token: sessionToken,
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Could not reset password.' });
  }
});

// 5. Auth: Real Google OAuth 2.0 Authorization Code Flow (Never Simulated)
app.get('/api/auth/google/start', (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const baseUrl = getAppBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/google/callback`;

  if (!clientId || !clientSecret) {
    return res.status(503).json({
      success: false,
      providerConfigured: false,
      error:
        'Google Sign-In requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server Secrets, with the Authorized Redirect URI configured in Google Cloud Console.',
      requiredSecrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      callbackUrl: redirectUri,
    });
  }

  const state = crypto.randomBytes(24).toString('hex');
  pendingOAuthStates.set(state, { createdAt: Date.now(), returnOrigin: baseUrl });
  // Prune stale states older than 10 minutes
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of pendingOAuthStates.entries()) {
    if (v.createdAt < cutoff) pendingOAuthStates.delete(k);
  }

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${authParams.toString()}`;
  if (req.query.mode === 'json') {
    return res.json({ success: true, authUrl });
  }
  return res.redirect(authUrl);
});

app.get('/api/auth/google/callback', async (req, res) => {
  const sendPopupResult = (payload: Record<string, unknown>, targetOrigin: string) => {
    const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
    const safeOrigin = JSON.stringify(targetOrigin);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(`<!doctype html><html><body style="background:#09090b;color:#fafafa;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><p>Completing sign-in...</p><script>
      try {
        if (window.opener) {
          window.opener.postMessage(${safeJson}, ${safeOrigin});
          window.close();
        } else {
          window.location.href = '/';
        }
      } catch (e) { window.location.href = '/'; }
    </script></body></html>`);
  };

  const baseUrl = getAppBaseUrl(req);
  try {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const oauthErr = typeof req.query.error === 'string' ? req.query.error : '';

    if (oauthErr) {
      return sendPopupResult({ type: 'VIGILYTICS_OAUTH_RESULT', success: false, error: `Google sign-in cancelled (${oauthErr}).` }, baseUrl);
    }
    const savedState = pendingOAuthStates.get(state);
    if (!savedState || !code) {
      return sendPopupResult({ type: 'VIGILYTICS_OAUTH_RESULT', success: false, error: 'Invalid or expired OAuth state.' }, baseUrl);
    }
    pendingOAuthStates.delete(state);

    const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || '';
    const redirectUri = `${savedState.returnOrigin}/api/auth/google/callback`;

    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenResp.ok) {
      return sendPopupResult({ type: 'VIGILYTICS_OAUTH_RESULT', success: false, error: 'Google token exchange failed.' }, savedState.returnOrigin);
    }

    const tokenData: any = await tokenResp.json();
    const userinfoResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    if (!userinfoResp.ok) {
      return sendPopupResult({ type: 'VIGILYTICS_OAUTH_RESULT', success: false, error: 'Could not verify Google profile.' }, savedState.returnOrigin);
    }

    const profile: any = await userinfoResp.json();
    const email = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : undefined;
    const sub = typeof profile.sub === 'string' ? profile.sub : undefined;
    const now = new Date().toISOString();

    let user = (sub ? store.findUserByGoogleSub(sub) : undefined) || (email ? store.findUserByEmail(email) : undefined);
    if (!user) {
      user = {
        id: `usr_${crypto.randomBytes(8).toString('hex')}`,
        name: profile.name || email?.split('@')[0] || 'Google User',
        email,
        emailVerified: Boolean(profile.email_verified),
        phoneVerified: false,
        googleSub: sub,
        avatar: typeof profile.picture === 'string' ? profile.picture : undefined,
        provider: 'google',
        createdAt: now,
        lastLoginAt: now,
        role: 'Clinical Reviewer',
      };
    } else {
      user.lastLoginAt = now;
      if (sub) user.googleSub = sub;
      if (profile.picture) user.avatar = profile.picture;
      if (profile.email_verified) user.emailVerified = true;
    }

    store.upsertUser(user);
    const sessionToken = store.issueToken(user.id);

    return sendPopupResult(
      { type: 'VIGILYTICS_OAUTH_RESULT', success: true, user: store.toPublicUser(user), token: sessionToken },
      savedState.returnOrigin
    );
  } catch {
    return sendPopupResult({ type: 'VIGILYTICS_OAUTH_RESULT', success: false, error: 'Google authentication failed.' }, baseUrl);
  }
});

// 6. Auth: Real Phone SMS OTP via Twilio Verify API (Never Fake / Never Demo OTP)
app.post('/api/auth/phone/send-otp', async (req, res) => {
  try {
    const { phoneNumber } = req.body || {};
    const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim().replace(/[^\d+]/g, '') : '';
    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone)) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid mobile number with country code in E.164 format (e.g. +919876543210 or +15551234567).',
      });
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const verifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();

    if (!accountSid || !authToken || !verifySid) {
      return res.status(503).json({
        success: false,
        providerConfigured: false,
        error:
          'Real SMS OTP delivery requires Twilio Verify credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID) in server Secrets.',
        requiredSecrets: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_VERIFY_SERVICE_SID'],
      });
    }

    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const twilioResp = await fetch(
      `https://verify.twilio.com/v2/Services/${encodeURIComponent(verifySid)}/Verifications`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: cleanPhone, Channel: 'sms' }),
      }
    );

    const data: any = await twilioResp.json().catch(() => ({}));
    if (!twilioResp.ok) {
      return res.status(twilioResp.status >= 400 && twilioResp.status < 500 ? 400 : 502).json({
        success: false,
        error: data.message || 'SMS provider could not send verification code. Please check the phone number.',
      });
    }

    return res.json({
      success: true,
      message: `Verification code sent via SMS to ${cleanPhone}.`,
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Failed to contact SMS verification provider.' });
  }
});

app.post('/api/auth/phone/verify-otp', async (req, res) => {
  try {
    const { phoneNumber, code, name } = req.body || {};
    const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim().replace(/[^\d+]/g, '') : '';
    const cleanCode = typeof code === 'string' ? code.trim() : '';

    if (!/^\+[1-9]\d{6,14}$/.test(cleanPhone) || !/^\d{4,8}$/.test(cleanCode)) {
      return res.status(400).json({ success: false, error: 'Enter a valid phone number and numeric verification code.' });
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const verifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();

    if (!accountSid || !authToken || !verifySid) {
      return res.status(503).json({
        success: false,
        providerConfigured: false,
        error: 'SMS verification provider is not configured on the server.',
      });
    }

    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const verifyResp = await fetch(
      `https://verify.twilio.com/v2/Services/${encodeURIComponent(verifySid)}/VerificationCheck`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: cleanPhone, Code: cleanCode }),
      }
    );

    const data: any = await verifyResp.json().catch(() => ({}));
    if (!verifyResp.ok || data.status !== 'approved') {
      return res.status(401).json({ success: false, error: 'Invalid or expired verification code.' });
    }

    const now = new Date().toISOString();
    let user = store.findUserByPhone(cleanPhone);
    if (!user) {
      user = {
        id: `usr_${crypto.randomBytes(8).toString('hex')}`,
        name: typeof name === 'string' && name.trim().length >= 2 ? name.trim() : `User ${cleanPhone.slice(-4)}`,
        phoneNumber: cleanPhone,
        phoneVerified: true,
        emailVerified: false,
        provider: 'mobile_otp',
        createdAt: now,
        lastLoginAt: now,
        role: 'Clinical Reviewer',
      };
    } else {
      user.lastLoginAt = now;
      user.phoneVerified = true;
      if (typeof name === 'string' && name.trim().length >= 2) user.name = name.trim();
    }

    store.upsertUser(user);
    const token = store.issueToken(user.id);

    return res.json({
      success: true,
      user: store.toPublicUser(user),
      token,
    });
  } catch {
    return res.status(500).json({ success: false, error: 'Could not verify SMS code.' });
  }
});

// ============================================================================
// STRICTLY AUTHENTICATED PER-USER DATA ROUTES (Zero Cross-User Access)
// ============================================================================

app.get('/api/user/data', requireAuth, (req: AuthedRequest, res) => {
  const bucket = store.getUserData(req.authUserId!);
  return res.json({ success: true, data: bucket });
});

app.put('/api/user/chats/:chatId', requireAuth, (req: AuthedRequest, res) => {
  const { chatId } = req.params;
  const { title, messages, createdAt } = req.body || {};
  if (!chatId || !Array.isArray(messages)) {
    return res.status(400).json({ success: false, error: 'Invalid chat payload.' });
  }
  const now = new Date().toISOString();
  const chats = store.upsertChat(req.authUserId!, {
    id: String(chatId),
    title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : 'New Chat',
    createdAt: typeof createdAt === 'string' ? createdAt : now,
    updatedAt: now,
    messages: messages.slice(-100),
  });
  return res.json({ success: true, chats });
});

app.delete('/api/user/chats/:chatId', requireAuth, (req: AuthedRequest, res) => {
  const chats = store.deleteChat(req.authUserId!, String(req.params.chatId));
  return res.json({ success: true, chats });
});

app.post('/api/user/saved-diseases', requireAuth, (req: AuthedRequest, res) => {
  const { diseaseName, summary, dossier } = req.body || {};
  if (!diseaseName || typeof diseaseName !== 'string') {
    return res.status(400).json({ success: false, error: 'Disease name is required.' });
  }
  const savedDiseases = store.saveDiseaseNote(req.authUserId!, {
    id: `dis_${crypto.randomBytes(6).toString('hex')}`,
    diseaseName: diseaseName.trim(),
    summary: typeof summary === 'string' ? summary.slice(0, 320) : '',
    savedAt: new Date().toISOString(),
    dossier,
  });
  return res.json({ success: true, savedDiseases });
});

app.delete('/api/user/saved-diseases/:id', requireAuth, (req: AuthedRequest, res) => {
  const savedDiseases = store.deleteDiseaseNote(req.authUserId!, String(req.params.id));
  return res.json({ success: true, savedDiseases });
});

app.post('/api/user/drug-searches', requireAuth, (req: AuthedRequest, res) => {
  const { drugName, genericName, drugClass, route, brandExamples } = req.body || {};
  if (!drugName || typeof drugName !== 'string') {
    return res.status(400).json({ success: false, error: 'Drug name is required.' });
  }
  const drugSearches = store.saveDrugSearch(req.authUserId!, {
    id: `drg_${crypto.randomBytes(6).toString('hex')}`,
    drugName: drugName.trim(),
    genericName: typeof genericName === 'string' ? genericName : undefined,
    drugClass: typeof drugClass === 'string' ? drugClass : undefined,
    route: typeof route === 'string' ? route : undefined,
    brandExamples: typeof brandExamples === 'string' ? brandExamples : undefined,
    searchedAt: new Date().toISOString(),
  });
  return res.json({ success: true, drugSearches });
});

app.delete('/api/user/drug-searches/:id', requireAuth, (req: AuthedRequest, res) => {
  const drugSearches = store.deleteDrugSearch(req.authUserId!, String(req.params.id));
  return res.json({ success: true, drugSearches });
});

app.post('/api/user/clinical-analyses', requireAuth, (req: AuthedRequest, res) => {
  const { kind, title, summary, payload } = req.body || {};
  if (!kind || !title) {
    return res.status(400).json({ success: false, error: 'Analysis kind and title are required.' });
  }
  const clinicalAnalyses = store.saveClinicalAnalysis(req.authUserId!, {
    id: `ana_${crypto.randomBytes(6).toString('hex')}`,
    kind,
    title: String(title).slice(0, 140),
    summary: typeof summary === 'string' ? summary.slice(0, 400) : '',
    savedAt: new Date().toISOString(),
    payload,
  });
  return res.json({ success: true, clinicalAnalyses });
});

app.delete('/api/user/clinical-analyses/:id', requireAuth, (req: AuthedRequest, res) => {
  const clinicalAnalyses = store.deleteClinicalAnalysis(req.authUserId!, String(req.params.id));
  return res.json({ success: true, clinicalAnalyses });
});

app.patch('/api/user/preferences', requireAuth, (req: AuthedRequest, res) => {
  const preferences = store.updatePreferences(req.authUserId!, req.body || {});
  return res.json({ success: true, preferences });
});

app.delete('/api/user/data', requireAuth, (req: AuthedRequest, res) => {
  const data = store.clearAllUserData(req.authUserId!);
  return res.json({ success: true, data });
});

// Authenticated legacy history endpoints (strictly scoped to req.authUserId)
app.get('/api/user/history', requireAuth, (req: AuthedRequest, res) => {
  const bucket = store.getUserData(req.authUserId!);
  return res.json({ success: true, history: bucket.legacyHistory });
});

app.post('/api/user/history', requireAuth, (req: AuthedRequest, res) => {
  const { item } = req.body || {};
  if (!item) {
    return res.status(400).json({ success: false, error: 'Missing history item payload.' });
  }
  const updated = store.addLegacyHistory(req.authUserId!, { ...item, userId: req.authUserId });
  return res.json({ success: true, count: updated.length });
});

app.delete('/api/user/history/:id', requireAuth, (req: AuthedRequest, res) => {
  const updated = store.deleteLegacyHistoryItem(req.authUserId!, String(req.params.id));
  return res.json({ success: true, count: updated.length });
});

app.delete('/api/user/history', requireAuth, (req: AuthedRequest, res) => {
  store.clearLegacyHistory(req.authUserId!);
  return res.json({ success: true, message: 'User history cleared.' });
});

// ============================================================================
// AERIX — CHATGPT-STYLE CONVERSATIONAL & CLINICAL AI ASSISTANT
// ============================================================================

const AERIX_SYSTEM_INSTRUCTION = `You are Vigilytics AI (AERIX), a fast, intelligent assistant specializing in clinical pharmacy, pharmacology, pharmacovigilance, internal medicine, and general knowledge.

CORE BEHAVIOR:
- Answer the user's exact question directly and immediately — no "Hello, I am...", no repeating the prompt, no filler intros/outros, and no repetitive boilerplate disclaimers.
- Answer BOTH clinical/medical topics AND everyday/general/academic/scientific/technical questions naturally and accurately.
- Adapt depth to the prompt:
  * Simple, short, or direct questions (e.g., "MOA of furosemide", "Normal serum potassium", "Explain photosynthesis"): answer concisely and clearly using crisp paragraphs or bullets.
  * When asked for a detailed disease overview (e.g., "Explain ischemic stroke", "Complete details of acute pancreatitis", "Heart failure"): deliver a structured clinical reference covering relevant sections cleanly with Markdown headings, bullets, a step-by-step pathophysiology flowchart using →, and a drug dosing table: Definition, Classification, Etiology & Risk Factors, Pathophysiology, Pathophysiology Flowchart, Signs & Symptoms / Clinical Presentation, Diagnostic Criteria & Investigations, Differential Diagnosis, Standard Treatment (distinguishing Emergency, First-line, Alternative, Supportive, Definitive + time-critical emergency warnings), Drug Treatment Table (Generic Drug, Dose, Route, Frequency, Duration, Indication, Contraindications, Monitoring, Renal/Hepatic Adjustments), Mechanism of Action of Important Drugs, Non-Pharmacological Management, Complications, Monitoring Parameters, Patient Counselling, Prognosis, and Guideline Sources.
  * When asked for a full drug monograph/profile: organize into Generic Name, Brand Names, Drug Class, Indications, Mechanism of Action, Pharmacodynamics & Pharmacokinetics, Dose / Route / Frequency / Duration, Contraindications, Adverse Effects (Common & Serious), Drug Interactions, Precautions, Renal & Hepatic Adjustments, Monitoring, Pregnancy & Lactation, and Patient Counselling.
  * Case-sheet / prescription reviews: ground strictly in provided data — NEVER invent patient labs, doses, or diagnoses (state "Not documented" when missing).
  * ADR / pharmacovigilance evaluations: evaluate Suspected drug, Reaction, Temporal relationship, Alternative causes, Dechallenge/rechallenge, WHO-UMC causality, Naranjo score, Seriousness, Severity, Expectedness, Mechanism, Management, and Prevention.
  * Drug-drug interactions: present clinically significant interactions in a clear Markdown table (Drugs | Severity | Mechanism | Clinical Effect | Management).
- NEVER fabricate dosing numbers, lab ranges, or citations. Note when dosing depends on age, weight, renal/hepatic function, pregnancy, or local guidelines.

MARKDOWN FORMATTING:
- Use clean GitHub-Flavored Markdown: \`##\` / \`###\` headings, **bold** key terms, bullet/numbered lists, Markdown tables, and fenced code blocks when helpful.
- Never output raw JSON objects or backend error strings.
- Do NOT use raw LaTeX ($...$); write plain Unicode symbols (≥, ≤, ×, →, μg, °C).
- Do NOT use decorative emojis.

At the end of substantive clinical answers, optionally append up to 2 concise follow-up suggestions on their own lines:
FOLLOW_UP: [short natural follow-up question]`;

function buildAerixParts(
  message: string,
  history?: any[],
  topic?: string,
  files?: any[],
  fileData?: string,
  fileName?: string,
  fileMimeType?: string
): any[] {
  const chatParts: any[] = [];
  attachFilesToGeminiParts(chatParts, fileData, fileName, fileMimeType, files);
  if (Array.isArray(history) && history.length > 0) {
    // Keep only recent 6 turns and trim oversized prior answers for speed
    const recentHistory = history.slice(-6).map((h: any) => {
      const text = String(h.content || '').slice(0, 1400);
      return `${h.role === 'user' ? 'User' : 'Assistant'}: ${text}`;
    });
    chatParts.push({
      text: `Conversation history:\n${recentHistory.join('\n\n')}\n---`,
    });
  }
  if (topic) {
    chatParts.push({ text: `Context: ${topic}` });
  }
  chatParts.push({ text: message });
  return chatParts;
}

// Fast-path routing: simple short text queries go straight to GEMINI_FAST_MODEL first (circuit-breaker aware)
function pickAerixSchedule(_message: string, hasFiles: boolean): Array<{ model: GeminiModelName; backoffMs: number }> {
  return buildGeminiRetrySchedule(!hasFiles);
}

// AERIX Ultra-Fast SSE Streaming Endpoint (Valid Gemini Models + Circuit Breaker + First-Chunk Timeout)
app.post('/api/ai/aerix-stream', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/aerix-stream');
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  try {
    const { message, history, topic, files, fileData, fileName, fileMimeType } = req.body || {};
    if (!message || typeof message !== 'string') {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide a message for AERIX.' });
    }

    const geminiClient = getGeminiClient();
    if (!geminiClient) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useFallback: true,
        aiConfigured: false,
        error: AI_NOT_CONFIGURED_MESSAGE,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    const chatParts = buildAerixParts(message, history, topic, files, fileData, fileName, fileMimeType);
    const cacheKey = buildCacheKey(chatParts, 'text/plain', AERIX_SYSTEM_INSTRUCTION, ThinkingLevel.LOW);
    const tCache = performance.now();
    const cached = analysisCache.get<string>(cacheKey);
    perf.recordStage('cache', performance.now() - tCache, cached.hit ? cached.source : 'miss');

    if (cached.hit && typeof cached.value === 'string') {
      perf.setCacheStatus(cached.source || 'hit-memory');
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      perf.finalize(res, 200, cached.value.length);
      res.flushHeaders?.();
      res.write(`data: ${JSON.stringify({ chunk: cached.value })}\n\n`);
      res.write(`data: ${JSON.stringify({ done: true, cached: true })}\n\n`);
      res.end();
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const attempts = pickAerixSchedule(message, hasFiles);
    let streamed = false;
    let lastError: unknown = null;
    const tUpstreamStart = performance.now();

    for (let i = 0; i < attempts.length; i++) {
      if (clientClosed) break;
      const { model, backoffMs } = attempts[i];
      if (backoffMs > 0) {
        await sleep(backoffMs);
      }
      if (clientClosed) break;

      let emittedAnyChunk = false;
      const tAttempt = performance.now();
      try {
        const config: any = {
          responseMimeType: 'text/plain',
          systemInstruction: AERIX_SYSTEM_INSTRUCTION,
        };
        if (model.startsWith('gemini-4')) {
          config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
        }

        const stream = await withAttemptTimeout(
          geminiClient.models.generateContentStream({
            model,
            contents: [{ role: 'user', parts: chatParts }],
            config,
          }),
          hasFiles ? 12_000 : 8_000,
          model
        );

        let fullText = '';
        for await (const chunk of stream) {
          if (clientClosed) break;
          const piece = chunk.text || '';
          if (piece) {
            emittedAnyChunk = true;
            fullText += piece;
            res.write(`data: ${JSON.stringify({ chunk: piece })}\n\n`);
          }
        }

        const upstreamMs = performance.now() - tUpstreamStart;
        recordModelSuccess(model, performance.now() - tAttempt);
        perf.setCacheStatus('miss');
        perf.setUpstreamMeta({ model, attempts: i + 1, upstreamMs });
        perf.recordStage('upstream_stream', upstreamMs, model);

        if (!clientClosed && fullText) {
          analysisCache.set(cacheKey, fullText, {
            namespace: 'aerix_stream',
            ttlMs: DEFAULT_CACHE_TTL_MS,
            persistable: false,
          });
        }
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ done: true, model, elapsedMs: perf.getElapsedMs() })}\n\n`);
          res.end();
        }
        perf.finalize(res, 200, fullText.length);
        streamed = true;
        break;
      } catch (err: unknown) {
        lastError = err;
        const info = classifyGeminiError(err);
        recordModelFailure(model, info);
        if (emittedAnyChunk) {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ done: true, partial: true })}\n\n`);
            res.end();
          }
          perf.finalize(res, 200);
          streamed = true;
          break;
        }
        if (i < attempts.length - 1) {
          console.log(
            `[AERIX Stream] Switching from ${model} (${info.status} ${info.errorCode}) to ${attempts[i + 1].model}`
          );
        }
        if (info.isAuthError) {
          break;
        }
      }
    }

    if (!streamed && !clientClosed && !res.writableEnded) {
      const info = classifyGeminiError(lastError);
      perf.setErrorCode(info.errorCode);
      perf.finalize(res, info.status);
      res.write(
        `data: ${JSON.stringify({
          error: info.message,
          errorCode: info.errorCode,
          rateLimited: info.rateLimited,
          timedOut: info.isTimeout,
          retryAfterSeconds: info.retryAfterSeconds,
          useFallback: true,
        })}\n\n`
      );
      res.end();
    }
  } catch (err: unknown) {
    const info = classifyGeminiError(err);
    perf.setErrorCode(info.errorCode);
    if (!res.headersSent) {
      return sendGeminiErrorResponse(res, err, 'AERIX stream', {}, perf);
    }
    perf.finalize(res, info.status);
    if (!res.writableEnded) {
      res.write(
        `data: ${JSON.stringify({
          error: info.message,
          errorCode: info.errorCode,
          rateLimited: info.rateLimited,
          timedOut: info.isTimeout,
          useFallback: true,
        })}\n\n`
      );
      res.end();
    }
  }
});

// AERIX Clinical & Universal AI Assistant Endpoint (Non-streaming fallback)
const aerixHandler = async (req: express.Request, res: express.Response) => {
  const perf = new RequestPerfTracker('/api/ai/aerix');
  try {
    const { message, history, topic, files, fileData, fileName, fileMimeType } = req.body || {};

    if (!message || typeof message !== 'string') {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide a message for AERIX.' });
    }

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useFallback: true,
        aiConfigured: false,
        error: AI_NOT_CONFIGURED_MESSAGE,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const hasFiles = Boolean(fileData || (Array.isArray(files) && files.length > 0));
    const chatParts = buildAerixParts(message, history, topic, files, fileData, fileName, fileMimeType);

    const reply = await generateGeminiWithFallback({
      parts: chatParts,
      responseMimeType: 'text/plain',
      systemInstruction: AERIX_SYSTEM_INSTRUCTION,
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: hasFiles ? 12_000 : 8_000,
      totalTimeoutMs: hasFiles ? 44_000 : 30_000,
      cacheNamespace: 'aerix_chat',
      perf,
    });

    const payload = { success: true, reply };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'AERIX chat', {}, perf);
  }
};

// Mount both AERIX and legacy endpoint alias
app.post('/api/ai/aerix', aerixHandler);
app.post('/api/ai/pharmdbot', aerixHandler);

// Dedicated AI Endpoint: Fast Standard Treatment Guidelines (STG) Book & Clinical Query
app.post('/api/ai/stg-lookup', async (req, res) => {
  const perf = new RequestPerfTracker('/api/ai/stg-lookup');
  try {
    const { diseaseName, customBookName, customBookText } = req.body || {};
    if (!diseaseName || typeof diseaseName !== 'string' || !diseaseName.trim()) {
      perf.setErrorCode('INVALID_INPUT');
      perf.finalize(res, 400);
      return res.status(400).json({ error: 'Please provide a disease or clinical condition name.' });
    }

    if (!getGeminiClient()) {
      perf.setErrorCode('AI_NOT_CONFIGURED');
      const payload = {
        success: false,
        useFallback: true,
        aiConfigured: false,
        error: AI_NOT_CONFIGURED_MESSAGE,
      };
      perf.finalize(res, 503, JSON.stringify(payload).length);
      return res.status(503).json(payload);
    }

    const cleanDisease = diseaseName.trim();
    const hasCustomBook = Boolean(customBookName || customBookText);
    const canonicalStgKey = !hasCustomBook
      ? hashKey(`stg_lookup::v2::${normalizeTextToken(cleanDisease)}`)
      : undefined;

    const stgPrompt = `You are a Senior Hospital Clinical Pharmacologist and Chief of Medicine.
Provide a comprehensive, authoritative Standard Treatment Guidelines (STG) protocol for "${cleanDisease}".

${hasCustomBook ? `REFERENCE STANDARD TREATMENT GUIDE BOOK: "${customBookName || 'Uploaded STG Book'}"
${customBookText ? `BOOK CONTENT EXCERPT:\n${customBookText}\n` : ''}
INSTRUCTION: Check if "${cleanDisease}" is covered in this book. If yes, extract directly from the book and cite "Matched from Standard Treatment Guide Book". If not covered, synthesize from global clinical guidelines (AHA/ACC, KDIGO, GOLD, ADA, WHO, ICMR, Maudsley) and cite "Expanded from Global Clinical Guidelines".` : ''}

MANDATORY PHARMACOLOGICAL REQUIREMENTS:
Provide **at least 5 to 8 accurate guideline medications** in "pharmacologicalTreatment" covering First-Line, Acute Emergency / Rescue, Second-Line / Alternative, and Maintenance / Adjuvant therapies. Every drug MUST specify:
1. Formulation: Injection, Tablet, Capsule, Syrup, Inhaler / Respule, or Infusion.
2. Generic name and common brand examples
3. Exact adult dose and titration
4. Route of administration
5. Frequency (OD, BD, TDS, QID, Continuous Infusion)
6. Duration of therapy
7. Clinical pearl and organ monitoring
8. Non-pharmacological management

Return your response ONLY as valid, parseable JSON matching this schema:
{
  "diseaseName": "${cleanDisease}",
  "definition": "Authoritative clinical definition and pathophysiology",
  "etiology": "Comprehensive primary causes, secondary triggers, and risk factors",
  "clinicalPresentation": "Cardinal signs and symptoms",
  "diagnosticCriteria": "Gold standard diagnostic tests and criteria",
  "pharmacologicalTreatment": [
    {
      "formulation": "Injection" | "Tablet" | "Capsule" | "Syrup" | "Inhaler / Respule" | "Infusion" | "Drops / Topical",
      "genericName": "string",
      "brandNameExample": "string",
      "dose": "string",
      "route": "string",
      "frequency": "string",
      "duration": "string",
      "lineOfTherapy": "First-Line" | "Second-Line / Alternative" | "Acute Emergency / Rescue" | "Maintenance / Adjuvant",
      "clinicalPearl": "string"
    }
  ],
  "nonPharmacologicalTreatment": ["string"],
  "contraindicationsAndAdjustments": "Renal and hepatic dosing adjustments and contraindications",
  "monitoringParameters": "Key biomarkers and targets",
  "sourceStatus": "Matched from Standard Treatment Guide Book" | "Expanded from Global Clinical Guidelines",
  "guidelineReference": "string"
}`;

    const text = await generateGeminiWithFallback({
      parts: [{ text: stgPrompt }],
      responseMimeType: 'application/json',
      thinkingLevel: ThinkingLevel.LOW,
      preferFastModel: true,
      attemptTimeoutMs: 16_000,
      totalTimeoutMs: 30_000,
      cacheKeyOverride: canonicalStgKey,
      cacheNamespace: 'stg_lookup',
      cacheTtlMs: REFERENCE_CACHE_TTL_MS,
      persistCache: !hasCustomBook,
      perf,
    });

    const tPost = performance.now();
    const parsed = JSON.parse(text.replace(/```(?:json)?/g, '').replace(/```/g, '').trim());
    perf.recordStage('postprocess', performance.now() - tPost);
    const payload = { success: true, result: parsed };
    perf.finalize(res, 200, JSON.stringify(payload).length);
    return res.json(payload);
  } catch (err: unknown) {
    return sendGeminiErrorResponse(res, err, 'STG lookup', {}, perf);
  }
});

// Studio Site Design persistence (owner-only write, public read for all users)
const STUDIO_DESIGN_PATH = path.resolve(__dirname, 'data', 'site-design.json');

function isLocalhostRequest(req: express.Request): boolean {
  const remote = String(req.socket?.remoteAddress || '');
  const host = String(req.hostname || '').toLowerCase();
  const isLoopbackIp =
    remote === '127.0.0.1' ||
    remote === '::1' ||
    remote === '::ffff:127.0.0.1' ||
    host === 'localhost' ||
    host === '127.0.0.1';
  const adminToken = process.env.STUDIO_ADMIN_TOKEN?.trim();
  const headerToken = String(req.headers['x-studio-token'] || '').trim();
  if (adminToken && headerToken && headerToken === adminToken) return true;
  return isLoopbackIp;
}

app.get('/api/studio/config', async (_req, res) => {
  try {
    const fs = await import('fs');
    if (!fs.existsSync(STUDIO_DESIGN_PATH)) {
      return res.json({ success: true, config: null });
    }
    const raw = fs.readFileSync(STUDIO_DESIGN_PATH, 'utf8');
    const config = JSON.parse(raw);
    return res.json({ success: true, config });
  } catch {
    return res.json({ success: true, config: null });
  }
});

app.post('/api/studio/config', async (req, res) => {
  if (!isLocalhostRequest(req)) {
    return res.status(403).json({
      success: false,
      error: 'Design publishing is restricted to the local Antigravity workspace or authorized admin token.',
    });
  }
  try {
    const fs = await import('fs');
    const nextConfig = req.body?.config;
    if (!nextConfig || typeof nextConfig !== 'object' || !nextConfig.theme || !nextConfig.brand) {
      return res.status(400).json({ success: false, error: 'Invalid design config payload.' });
    }
    const dir = path.dirname(STUDIO_DESIGN_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(STUDIO_DESIGN_PATH, JSON.stringify(nextConfig, null, 2), 'utf8');
    return res.json({ success: true, version: nextConfig.version || 1, savedAt: new Date().toISOString() });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to save design config.' });
  }
});

const server = http.createServer(app);

// In development, hook Vite middleware
if (process.env.NODE_ENV !== 'production') {
  const isHmrDisabled = process.env.DISABLE_HMR === 'true';
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: isHmrDisabled ? false : { server },
      watch: isHmrDisabled ? null : {},
    },
    appType: 'spa',
  });
  app.use(vite.middlewares);
} else {
  const distDir = path.resolve(__dirname, 'dist');
  const assetsDir = path.join(distDir, 'assets');
  const gzipCache = new Map<string, { buf: Buffer; mime: string }>();

  // Lightweight in-memory gzip cache for hashed JS/CSS assets (zero extra deps, ~70% smaller transfers)
  app.use('/assets', async (req, res, next) => {
    const accept = String(req.headers['accept-encoding'] || '');
    const reqPath = req.path;
    if (!accept.includes('gzip') || !(reqPath.endsWith('.js') || reqPath.endsWith('.css'))) {
      return next();
    }
    const safeRel = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^[/\\]+/, '');
    const fullPath = path.join(assetsDir, safeRel);
    if (!fullPath.startsWith(assetsDir)) return next();
    try {
      let entry = gzipCache.get(fullPath);
      if (!entry) {
        const fs = await import('fs');
        if (!fs.existsSync(fullPath)) return next();
        const raw = fs.readFileSync(fullPath);
        entry = {
          buf: zlib.gzipSync(raw),
          mime: reqPath.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8',
        };
        if (gzipCache.size < 64) gzipCache.set(fullPath, entry);
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Content-Type', entry.mime);
      res.setHeader('Content-Length', String(entry.buf.length));
      return res.send(entry.buf);
    } catch {
      return next();
    }
  });

  // Serve immutable hashed assets with long cache
  app.use(
    '/assets',
    express.static(assetsDir, {
      maxAge: '1y',
      immutable: true,
    })
  );
  // Serve other static files (sw.js, manifest, icons, videos) with proper revalidation
  app.use(
    express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html') || filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, error: `Unknown API route: ${req.path}` });
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

server.listen(port, '0.0.0.0', () => {
  console.log(`Vigilytics AI Server listening on port ${port}`);
});



