import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const DISK_CACHE_FILE = path.join(DATA_DIR, 'reference-cache.json');

export interface CacheEntry<T = string> {
  key: string;
  namespace: string;
  value: T;
  createdAt: number;
  expiresAt: number;
  persistable: boolean;
}

export interface CacheLookupResult<T = string> {
  hit: boolean;
  source?: 'hit-memory' | 'hit-disk';
  value?: T;
}

const MAX_MEMORY_ENTRIES = 500;
const MAX_DISK_ENTRIES = 250;
const DISK_FLUSH_DEBOUNCE_MS = 1200;

export function hashKey(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function normalizeTextToken(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function canonicalizeDrugList(drugs: unknown[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const item of drugs) {
    const token = normalizeTextToken(typeof item === 'string' ? item : String(item || ''));
    if (!token || seen.has(token)) continue;
    seen.add(token);
    normalized.push(token);
  }
  normalized.sort();
  return normalized;
}

const DEFAULT_NOOP_CONTEXT_VALUES = new Set([
  '',
  'normal',
  'none',
  'n/a',
  'na',
  'unknown',
  'not documented',
  'no',
  'false',
]);

export function canonicalizePatientContext(
  ctx: Record<string, unknown> | undefined | null
): { normalized: Record<string, string | boolean | number>; hasFreeTextPiiRisk: boolean } {
  if (!ctx || typeof ctx !== 'object') {
    return { normalized: {}, hasFreeTextPiiRisk: false };
  }

  const normalized: Record<string, string | boolean | number> = {};
  let hasFreeTextPiiRisk = false;
  const keys = Object.keys(ctx).sort();

  for (const k of keys) {
    const val = ctx[k];
    if (val === null || val === undefined) continue;

    if (typeof val === 'boolean') {
      if (val) normalized[k] = true;
      continue;
    }

    if (typeof val === 'number' && Number.isFinite(val)) {
      normalized[k] = val;
      continue;
    }

    const strVal = normalizeTextToken(String(val));
    if (!strVal || DEFAULT_NOOP_CONTEXT_VALUES.has(strVal)) continue;

    // Ignore untouched UI default placeholder age='65' only if explicitly default? Keep age if provided,
    // but treat free-text notes / comorbidities / allergies / custom text as non-persistable to disk.
    if (
      k === 'comorbidities' ||
      k === 'clinicalNotes' ||
      k === 'allergies' ||
      k === 'notes' ||
      k === 'medicalHistory' ||
      strVal.length > 40
    ) {
      hasFreeTextPiiRisk = true;
    }

    normalized[k] = strVal;
  }

  return { normalized, hasFreeTextPiiRisk };
}

export class AnalysisCache {
  private readonly memory = new Map<string, CacheEntry<any>>();
  private readonly inFlight = new Map<string, Promise<any>>();
  private readonly diskBackedKeys = new Set<string>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isFlushing = false;
  private flushPending = false;

  constructor() {
    this.loadDiskCacheSyncAtBoot();
  }

  private loadDiskCacheSyncAtBoot(): void {
    try {
      if (!fs.existsSync(DISK_CACHE_FILE)) return;
      const raw = fs.readFileSync(DISK_CACHE_FILE, 'utf-8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed?.entries)) return;
      const now = Date.now();
      for (const entry of parsed.entries as CacheEntry<any>[]) {
        if (!entry || typeof entry.key !== 'string' || typeof entry.expiresAt !== 'number') continue;
        if (entry.expiresAt <= now) continue;
        this.memory.set(entry.key, { ...entry, persistable: true });
        this.diskBackedKeys.add(entry.key);
      }
      this.evictIfNeeded();
    } catch {
      // Ignore corrupt cache file and start fresh cleanly
    }
  }

  private evictIfNeeded(): void {
    const now = Date.now();
    for (const [k, entry] of this.memory.entries()) {
      if (entry.expiresAt <= now) {
        this.memory.delete(k);
        this.diskBackedKeys.delete(k);
      }
    }
    while (this.memory.size > MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memory.keys().next().value;
      if (!oldestKey) break;
      this.memory.delete(oldestKey);
      this.diskBackedKeys.delete(oldestKey);
    }
  }

  private scheduleDiskFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushToDiskAsync();
    }, DISK_FLUSH_DEBOUNCE_MS);
  }

  private async flushToDiskAsync(): Promise<void> {
    if (this.isFlushing) {
      this.flushPending = true;
      return;
    }
    this.isFlushing = true;
    try {
      const now = Date.now();
      const persistableEntries: CacheEntry<any>[] = [];
      for (const entry of this.memory.values()) {
        if (entry.persistable && entry.expiresAt > now) {
          persistableEntries.push(entry);
        }
      }
      // Keep only most recently used persistable entries (Map preserves insertion/LRU order)
      const trimmed = persistableEntries.slice(-MAX_DISK_ENTRIES);
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmpFile = `${DISK_CACHE_FILE}.tmp.${process.pid}`;
      await fs.promises.writeFile(
        tmpFile,
        JSON.stringify({ version: 1, updatedAt: now, entries: trimmed }),
        'utf-8'
      );
      await fs.promises.rename(tmpFile, DISK_CACHE_FILE);
    } catch (err) {
      console.warn('[Vigilytics Cache] Async reference cache flush skipped:', err instanceof Error ? err.message : err);
    } finally {
      this.isFlushing = false;
      if (this.flushPending) {
        this.flushPending = false;
        this.scheduleDiskFlush();
      }
    }
  }

  public get<T = string>(key: string): CacheLookupResult<T> {
    const entry = this.memory.get(key);
    if (!entry) return { hit: false };
    if (entry.expiresAt <= Date.now()) {
      this.memory.delete(key);
      this.diskBackedKeys.delete(key);
      return { hit: false };
    }
    // Refresh LRU order
    this.memory.delete(key);
    this.memory.set(key, entry);
    const source: 'hit-memory' | 'hit-disk' = this.diskBackedKeys.has(key) ? 'hit-disk' : 'hit-memory';
    return { hit: true, source, value: entry.value as T };
  }

  public set<T = string>(
    key: string,
    value: T,
    options: { namespace: string; ttlMs: number; persistable?: boolean }
  ): void {
    const now = Date.now();
    const persistable = Boolean(options.persistable);
    const entry: CacheEntry<T> = {
      key,
      namespace: options.namespace,
      value,
      createdAt: now,
      expiresAt: now + options.ttlMs,
      persistable,
    };

    if (this.memory.has(key)) {
      this.memory.delete(key);
    }
    this.memory.set(key, entry);
    this.evictIfNeeded();

    if (persistable) {
      this.scheduleDiskFlush();
    }
  }

  public async withSingleFlight<T>(
    key: string,
    producer: () => Promise<T>
  ): Promise<{ value: T; coalesced: boolean }> {
    const existing = this.inFlight.get(key);
    if (existing) {
      const value = (await existing) as T;
      return { value, coalesced: true };
    }

    const promise = producer().finally(() => {
      this.inFlight.delete(key);
    });
    this.inFlight.set(key, promise);
    const value = await promise;
    return { value, coalesced: false };
  }

  public getStats() {
    let persistableCount = 0;
    const byNamespace: Record<string, number> = {};
    const now = Date.now();
    for (const entry of this.memory.values()) {
      if (entry.expiresAt <= now) continue;
      if (entry.persistable) persistableCount += 1;
      byNamespace[entry.namespace] = (byNamespace[entry.namespace] || 0) + 1;
    }
    return {
      memoryEntries: this.memory.size,
      maxMemoryEntries: MAX_MEMORY_ENTRIES,
      persistableEntries: persistableCount,
      inFlightRequests: this.inFlight.size,
      byNamespace,
    };
  }
}

export const analysisCache = new AnalysisCache();
