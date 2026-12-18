import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'vigilytics-store.json');

export interface StoredUser {
  id: string;
  name: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  phoneVerified: boolean;
  passwordHash?: string; // format: scrypt:<saltHex>:<derivedHex>
  googleSub?: string;
  avatar?: string;
  provider: 'email_password' | 'google' | 'mobile_otp';
  createdAt: string;
  lastLoginAt: string;
  role?: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  phoneVerified: boolean;
  avatar?: string;
  provider: 'email_password' | 'google' | 'mobile_otp';
  createdAt: string;
  lastLoginAt: string;
  role?: string;
}

export interface StoredChatMessage {
const GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite' as const;
const GEMINI_FAST_MODEL = 'gemini-4-hydrogen' as const;
const FREE_TIER_GEMINI_MODELS = [GEMINI_PRIMARY_MODEL, GEMINI_FAST_MODEL] as const;
  timestamp: string;
  attachments?: Array<{ name: string; type: string }>;
}

export interface StoredChatThread {
  id: string;
  title: string;
  updatedAt: string;
  createdAt: string;
  messages: StoredChatMessage[];
}

export interface StoredDiseaseNote {
  id: string;
  diseaseName: string;
  summary: string;
  savedAt: string;
  dossier: any;
}

export interface StoredDrugSearch {
  id: string;
  drugName: string;
  genericName?: string;
  drugClass?: string;
  route?: string;
  brandExamples?: string;
  searchedAt: string;
}

export interface StoredClinicalAnalysis {
  id: string;
  kind: 'casesheet' | 'ddi' | 'med_error' | 'adr';
  title: string;
  summary: string;
  savedAt: string;
  payload?: any;
}

export interface StoredUserPreferences {
  compactMode: boolean;
  defaultClinicalDetail: 'concise' | 'detailed';
  saveSearchHistory: boolean;
  privacyWarningAcknowledged: boolean;
}

export interface UserDataBucket {
  chats: StoredChatThread[];
  savedDiseases: StoredDiseaseNote[];
  drugSearches: StoredDrugSearch[];
  clinicalAnalyses: StoredClinicalAnalysis[];
  preferences: StoredUserPreferences;
  legacyHistory: any[];
}

interface PersistedDatabase {
  version: number;
  users: Record<string, StoredUser>;
  userData: Record<string, UserDataBucket>;
  revokedTokens: Record<string, number>; // jti -> expMs
}

const DEFAULT_PREFERENCES: StoredUserPreferences = {
  compactMode: false,
  defaultClinicalDetail: 'concise',
  saveSearchHistory: true,
  privacyWarningAcknowledged: false,
};

function createEmptyBucket(): UserDataBucket {
  return {
    chats: [],
    savedDiseases: [],
    drugSearches: [],
    clinicalAnalyses: [],
    preferences: { ...DEFAULT_PREFERENCES },
    legacyHistory: [],
  };
}

// Runtime session signing secret (prefers SESSION_SECRET env var; persists fallback in memory)
const SESSION_SIGNING_SECRET = (() => {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) return fromEnv;
  // Derive deterministic-per-installation secret if file exists or create one inside data/
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    const secretPath = path.join(DATA_DIR, '.session-secret');
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
})();

const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

// Ephemeral short-lived security maps
export const pendingOAuthStates = new Map<string, { createdAt: number; returnOrigin: string }>();
export const pendingPasswordResets = new Map<string, { userId: string; email: string; expiresAt: number }>();

class PersistentStore {
  private db: PersistedDatabase = {
    version: 2,
    users: {},
    userData: {},
    revokedTokens: {},
  };

  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isFlushing = false;
  private flushPending = false;

  constructor() {
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
      }
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.db = {
            version: parsed.version || 2,
            users: parsed.users || {},
            userData: parsed.userData || {},
            revokedTokens: parsed.revokedTokens || {},
          };
          this.pruneExpiredRevocations();
        }
      }
    } catch (err) {
      console.warn('[Vigilytics Store] Starting with fresh store due to read issue:', err);
    }
  }

  private save(): void {
    this.pruneExpiredRevocations();
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushAsync();
    }, 150);
  }

  private async flushAsync(): Promise<void> {
    if (this.isFlushing) {
      this.flushPending = true;
      return;
    }
    this.isFlushing = true;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmpPath = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmpPath, JSON.stringify(this.db), { mode: 0o600 });
      await fs.promises.rename(tmpPath, STORE_FILE);
    } catch (err) {
      console.error('[Vigilytics Store] Failed to persist store:', err);
    } finally {
      this.isFlushing = false;
      if (this.flushPending) {
        this.flushPending = false;
        this.save();
      }
    }
  }

  private pruneExpiredRevocations(): void {
    const now = Date.now();
    for (const [jti, exp] of Object.entries(this.db.revokedTokens)) {
      if (exp < now) {
        delete this.db.revokedTokens[jti];
      }
    }
  }

  public toPublicUser(user: StoredUser): PublicUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      phoneNumber: user.phoneNumber,
      phoneVerified: user.phoneVerified,
      avatar: user.avatar,
      provider: user.provider,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
      role: user.role,
    };
  }

  public hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt:${salt}:${derived}`;
  }

  public verifyPassword(password: string, storedHash?: string): boolean {
    if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, originalHex] = parts;
    try {
      const derivedBuf = crypto.scryptSync(password, salt, 64);
      const originalBuf = Buffer.from(originalHex, 'hex');
      if (derivedBuf.length !== originalBuf.length) return false;
      return crypto.timingSafeEqual(derivedBuf, originalBuf);
    } catch {
      return false;
    }
  }

  public validatePasswordStrength(password: string): string | null {
    if (!password || typeof password !== 'string') {
      return 'Password is required.';
    }
    if (password.length < 8) {
      return 'Password must be at least 8 characters long.';
    }
    if (!/[A-Z]/.test(password)) {
      return 'Password must include at least one uppercase letter.';
    }
    if (!/[a-z]/.test(password)) {
      return 'Password must include at least one lowercase letter.';
    }
    if (!/\d/.test(password)) {
      return 'Password must include at least one number.';
    }
    return null;
  }

  public issueToken(userId: string): string {
    const payload = {
      sub: userId,
      jti: crypto.randomBytes(12).toString('hex'),
      iat: Date.now(),
      exp: Date.now() + TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  public verifyToken(token: string): { userId: string; jti: string; exp: number } | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    try {
      const expectedSig = crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(encoded).digest('base64url');
      const sigBuf = Buffer.from(sig);
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return null;
      }
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'));
      if (!payload || !payload.sub || !payload.exp || !payload.jti) return null;
      if (Date.now() > payload.exp) return null;
      if (this.db.revokedTokens[payload.jti]) return null;
      if (!this.db.users[payload.sub]) return null;
      return { userId: payload.sub, jti: payload.jti, exp: payload.exp };
    } catch {
      return null;
    }
  }

  public revokeToken(token: string): void {
    const verified = this.verifyToken(token);
    if (verified) {
      this.db.revokedTokens[verified.jti] = verified.exp;
      this.save();
    }
  }

  public findUserById(id: string): StoredUser | undefined {
    return this.db.users[id];
  }

  public findUserByEmail(email: string): StoredUser | undefined {
    const clean = email.trim().toLowerCase();
    return Object.values(this.db.users).find((u) => u.email?.toLowerCase() === clean);
  }

  public findUserByPhone(phone: string): StoredUser | undefined {
    const clean = phone.trim().replace(/[^\d+]/g, '');
    return Object.values(this.db.users).find((u) => u.phoneNumber === clean);
  }

  public findUserByGoogleSub(sub: string): StoredUser | undefined {
    return Object.values(this.db.users).find((u) => u.googleSub === sub);
  }

  public upsertUser(user: StoredUser): StoredUser {
    this.db.users[user.id] = user;
    if (!this.db.userData[user.id]) {
      this.db.userData[user.id] = createEmptyBucket();
    }
    this.save();
    return user;
  }

  public getUserData(userId: string): UserDataBucket {
    if (!this.db.userData[userId]) {
      this.db.userData[userId] = createEmptyBucket();
      this.save();
    }
    const bucket = this.db.userData[userId];
    return {
      chats: bucket.chats || [],
      savedDiseases: bucket.savedDiseases || [],
      drugSearches: bucket.drugSearches || [],
      clinicalAnalyses: bucket.clinicalAnalyses || [],
      preferences: { ...DEFAULT_PREFERENCES, ...(bucket.preferences || {}) },
      legacyHistory: bucket.legacyHistory || [],
    };
  }

  public upsertChat(userId: string, thread: StoredChatThread): StoredChatThread[] {
    const bucket = this.getUserData(userId);
    const filtered = bucket.chats.filter((c) => c.id !== thread.id);
    bucket.chats = [thread, ...filtered].slice(0, 60);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.chats;
  }

  public deleteChat(userId: string, chatId: string): StoredChatThread[] {
    const bucket = this.getUserData(userId);
    bucket.chats = bucket.chats.filter((c) => c.id !== chatId);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.chats;
  }

  public saveDiseaseNote(userId: string, note: StoredDiseaseNote): StoredDiseaseNote[] {
    const bucket = this.getUserData(userId);
    const key = note.diseaseName.trim().toLowerCase();
    const filtered = bucket.savedDiseases.filter(
      (d) => d.id !== note.id && d.diseaseName.trim().toLowerCase() !== key
    );
    bucket.savedDiseases = [note, ...filtered].slice(0, 100);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.savedDiseases;
  }

  public deleteDiseaseNote(userId: string, noteId: string): StoredDiseaseNote[] {
    const bucket = this.getUserData(userId);
    bucket.savedDiseases = bucket.savedDiseases.filter((d) => d.id !== noteId);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.savedDiseases;
  }

  public saveDrugSearch(userId: string, entry: StoredDrugSearch): StoredDrugSearch[] {
    const bucket = this.getUserData(userId);
    if (bucket.preferences.saveSearchHistory === false) {
      return bucket.drugSearches;
    }
    const key = entry.drugName.trim().toLowerCase();
    const filtered = bucket.drugSearches.filter(
      (s) => s.id !== entry.id && s.drugName.trim().toLowerCase() !== key
    );
    bucket.drugSearches = [entry, ...filtered].slice(0, 80);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.drugSearches;
  }

  public deleteDrugSearch(userId: string, id: string): StoredDrugSearch[] {
    const bucket = this.getUserData(userId);
    bucket.drugSearches = bucket.drugSearches.filter((s) => s.id !== id);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.drugSearches;
  }

  public saveClinicalAnalysis(userId: string, entry: StoredClinicalAnalysis): StoredClinicalAnalysis[] {
    const bucket = this.getUserData(userId);
    const filtered = bucket.clinicalAnalyses.filter((a) => a.id !== entry.id);
    bucket.clinicalAnalyses = [entry, ...filtered].slice(0, 80);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.clinicalAnalyses;
  }

  public deleteClinicalAnalysis(userId: string, id: string): StoredClinicalAnalysis[] {
    const bucket = this.getUserData(userId);
    bucket.clinicalAnalyses = bucket.clinicalAnalyses.filter((a) => a.id !== id);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.clinicalAnalyses;
  }

  public updatePreferences(userId: string, patch: Partial<StoredUserPreferences>): StoredUserPreferences {
    const bucket = this.getUserData(userId);
    bucket.preferences = { ...bucket.preferences, ...patch };
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.preferences;
  }

  public clearAllUserData(userId: string): UserDataBucket {
    const existingPrefs = this.getUserData(userId).preferences;
    const fresh = createEmptyBucket();
    fresh.preferences = existingPrefs;
    this.db.userData[userId] = fresh;
    this.save();
    return fresh;
  }

  public addLegacyHistory(userId: string, item: any): any[] {
    const bucket = this.getUserData(userId);
    bucket.legacyHistory = [item, ...bucket.legacyHistory.filter((i) => i.id !== item.id)].slice(0, 200);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.legacyHistory;
  }

  public deleteLegacyHistoryItem(userId: string, id: string): any[] {
    const bucket = this.getUserData(userId);
    bucket.legacyHistory = bucket.legacyHistory.filter((i) => i.id !== id);
    this.db.userData[userId] = bucket;
    this.save();
    return bucket.legacyHistory;
  }

  public clearLegacyHistory(userId: string): void {
    const bucket = this.getUserData(userId);
    bucket.legacyHistory = [];
    this.db.userData[userId] = bucket;
    this.save();
  }
}

export const store = new PersistentStore();
