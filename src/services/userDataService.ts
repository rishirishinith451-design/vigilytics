import {
  Unsubscribe,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatMessageRecord,
  ChatThreadRecord,
  SavedAiAnswer,
  SavedClinicalAnalysis,
  SavedDiseaseNote,
  SavedDrugNote,
  SavedDrugSearch,
  UserDataStore,
  UserPreferences,
} from '../types/auth';
import { authService, DEFAULT_USER_PREFERENCES } from './authService';

const EMPTY_STORE: UserDataStore = {
  chats: [],
  savedAnswers: [],
  savedDiseases: [],
  savedDrugs: [],
  drugSearches: [],
  clinicalAnalyses: [],
  preferences: { ...DEFAULT_USER_PREFERENCES },
  legacyHistory: [],
  isLoading: false,
  syncError: null,
};

function clamp(value: unknown, maxLen: number, fallback = ''): string {
  const s = String(value ?? '').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

function toSafeDocId(raw: string, prefix: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  const candidate = cleaned ? `${prefix}_${cleaned}` : `${prefix}_${Date.now().toString(36)}`;
  return candidate.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function sanitizeExistingId(id: string, prefix: string): string {
  const cleaned = id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned.length >= 1 ? cleaned : `${prefix}_${Date.now().toString(36)}`;
}

function timestampToIso(value: any): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value?.toDate === 'function') {
    try {
      return value.toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (value instanceof Date) return value.toISOString();
  return new Date().toISOString();
}

function sortByIsoDesc<T>(items: T[], getIso: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const ta = new Date(getIso(a)).getTime() || 0;
    const tb = new Date(getIso(b)).getTime() || 0;
    return tb - ta;
  });
}

/**
 * Recursively strips `undefined` and non-serializable values so Firestore never rejects writes.
 */
function sanitizeFirestoreValue(value: any, depth = 0): any {
  if (depth > 8 || value === null || value === undefined) return null;
  if (typeof value === 'string') return value.slice(0, 60000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value
      .slice(0, 100)
      .filter((item) => item !== undefined)
      .map((item) => sanitizeFirestoreValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = sanitizeFirestoreValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

function sanitizeChatMessages(messages: ChatMessageRecord[]): Array<Record<string, any>> {
  return (messages || []).slice(-100).map((m, idx) => {
    const clean: Record<string, any> = {
      id: sanitizeExistingId(m.id || `msg_${idx}_${Date.now().toString(36)}`, 'msg'),
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content ?? '').slice(0, 60000),
      timestamp: clamp(m.timestamp, 64, new Date().toISOString()),
    };
    if (Array.isArray(m.attachments) && m.attachments.length > 0) {
      clean.attachments = m.attachments.slice(0, 10).map((a) => ({
        name: clamp(a?.name, 160, 'attachment'),
        type: clamp(a?.type, 80, 'application/octet-stream'),
      }));
    }
    return clean;
  });
}

class UserDataService {
  private cache: UserDataStore = { ...EMPTY_STORE };
  private activeUid: string | null = null;
  private activeUnsubs: Unsubscribe[] = [];
  private listeners: Array<(data: UserDataStore) => void> = [];
  private pendingInitialLoads = 0;

  constructor() {
    authService.subscribe((session) => {
      const uid = session.isAuthenticated && session.user ? session.user.id : null;
      if (uid && uid !== this.activeUid) {
        this.attachListeners(uid);
      } else if (!uid && this.activeUid) {
        this.detachListeners();
        this.cache = { ...EMPTY_STORE, preferences: { ...DEFAULT_USER_PREFERENCES } };
        this.notify();
      }
    });
  }

  public subscribe(listener: (data: UserDataStore) => void): () => void {
    this.listeners.push(listener);
    listener(this.cache);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach((l) => {
      try {
        l(this.cache);
      } catch {}
    });
  }

  public getSnapshot(): UserDataStore {
    return this.cache;
  }

  private detachListeners(): void {
    this.activeUnsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {}
    });
    this.activeUnsubs = [];
    this.activeUid = null;
    this.pendingInitialLoads = 0;
  }

  private markInitialLoaded(): void {
    if (this.pendingInitialLoads > 0) {
      this.pendingInitialLoads -= 1;
      if (this.pendingInitialLoads === 0 && this.cache.isLoading) {
        this.cache = { ...this.cache, isLoading: false };
        this.notify();
      }
    }
  }

  private attachListeners(uid: string): void {
    this.detachListeners();
    this.activeUid = uid;
    this.pendingInitialLoads = 4;
    this.cache = {
      ...EMPTY_STORE,
      preferences: { ...DEFAULT_USER_PREFERENCES },
      isLoading: true,
      syncError: null,
    };
    this.notify();

    let profileLoaded = false;
    let chatsLoaded = false;
    let notesLoaded = false;
    let historyLoaded = false;

    const recordError = (err: unknown, op: OperationType, path: string) => {
      try {
        handleFirestoreError(err, op, path);
      } catch {
        // handleFirestoreError logs structured JSON; expose clean message to UI state
      }
      const msg = err instanceof Error ? err.message : 'Unable to sync data with Cloud Firestore.';
      this.cache = { ...this.cache, isLoading: false, syncError: msg };
      this.notify();
    };

    // 1. User Profile & Preferences listener: /users/{uid}
    const profilePath = `users/${uid}`;
    const unsubProfile = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          const prefs = data?.preferences || {};
          this.cache = {
            ...this.cache,
            preferences: {
              compactMode: Boolean(prefs.compactMode),
              defaultClinicalDetail: prefs.defaultClinicalDetail === 'detailed' ? 'detailed' : 'concise',
              saveSearchHistory: prefs.saveSearchHistory !== false,
              privacyWarningAcknowledged: Boolean(prefs.privacyWarningAcknowledged),
            },
            syncError: null,
          };
        }
        if (!profileLoaded) {
          profileLoaded = true;
          this.markInitialLoaded();
        }
        this.notify();
      },
      (err) => recordError(err, OperationType.GET, profilePath)
    );

    // 2. Chats listener: /users/{uid}/chats (ownerId filter required by security rules)
    const chatsPath = `users/${uid}/chats`;
    const chatsQuery = query(
      collection(db, 'users', uid, 'chats'),
      where('ownerId', '==', uid),
      limit(60)
    );
    const unsubChats = onSnapshot(
      chatsQuery,
      (snap) => {
        const chats: ChatThreadRecord[] = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: raw.id || d.id,
            title: raw.title || 'Clinical consultation',
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
            messages: Array.isArray(raw.messages) ? raw.messages : [],
          };
        });
        this.cache = {
          ...this.cache,
          chats: sortByIsoDesc(chats, (c) => c.updatedAt),
          syncError: null,
        };
        if (!chatsLoaded) {
          chatsLoaded = true;
          this.markInitialLoaded();
        }
        this.notify();
      },
      (err) => recordError(err, OperationType.LIST, chatsPath)
    );

    // 3. Saved Notes listener: /users/{uid}/savedNotes
    const notesPath = `users/${uid}/savedNotes`;
    const notesQuery = query(
      collection(db, 'users', uid, 'savedNotes'),
      where('ownerId', '==', uid),
      limit(150)
    );
    const unsubNotes = onSnapshot(
      notesQuery,
      (snap) => {
        const savedDiseases: SavedDiseaseNote[] = [];
        const savedDrugs: SavedDrugNote[] = [];
        const savedAnswers: SavedAiAnswer[] = [];
        const clinicalAnalyses: SavedClinicalAnalysis[] = [];

        snap.docs.forEach((d) => {
          const raw = d.data();
          const savedAt = timestampToIso(raw.updatedAt || raw.createdAt);
          if (raw.noteType === 'disease') {
            savedDiseases.push({
              id: raw.id || d.id,
              diseaseName: raw.title || 'Disease Overview',
              summary: raw.summary || '',
              savedAt,
              dossier: raw.content || {},
            });
          } else if (raw.noteType === 'drug') {
            savedDrugs.push({
              id: raw.id || d.id,
              drugName: raw.title || 'Drug Monograph',
              summary: raw.summary || '',
              savedAt,
              monograph: raw.content || {},
            });
          } else if (raw.noteType === 'answer') {
            savedAnswers.push({
              id: raw.id || d.id,
              title: raw.title || 'Saved AI Answer',
              summary: raw.summary || '',
              content: typeof raw.content?.markdown === 'string' ? raw.content.markdown : raw.summary || '',
              threadId: typeof raw.content?.threadId === 'string' ? raw.content.threadId : undefined,
              savedAt,
            });
          } else if (
            raw.noteType === 'adr' ||
            raw.noteType === 'casesheet' ||
            raw.noteType === 'ddi' ||
            raw.noteType === 'med_error'
          ) {
            clinicalAnalyses.push({
              id: raw.id || d.id,
              kind: raw.noteType,
              title: raw.title || 'Clinical Analysis',
              summary: raw.summary || '',
              savedAt,
              payload: raw.content || {},
            });
          }
        });

        this.cache = {
          ...this.cache,
          savedAnswers: sortByIsoDesc(savedAnswers, (a) => a.savedAt),
          savedDiseases: sortByIsoDesc(savedDiseases, (n) => n.savedAt),
          savedDrugs: sortByIsoDesc(savedDrugs, (n) => n.savedAt),
          clinicalAnalyses: sortByIsoDesc(clinicalAnalyses, (a) => a.savedAt),
          syncError: null,
        };
        if (!notesLoaded) {
          notesLoaded = true;
          this.markInitialLoaded();
        }
        this.notify();
      },
      (err) => recordError(err, OperationType.LIST, notesPath)
    );

    // 4. Search History listener: /users/{uid}/searchHistory
    const historyPath = `users/${uid}/searchHistory`;
    const historyQuery = query(
      collection(db, 'users', uid, 'searchHistory'),
      where('ownerId', '==', uid),
      limit(80)
    );
    const unsubHistory = onSnapshot(
      historyQuery,
      (snap) => {
        const drugSearches: SavedDrugSearch[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: raw.id || d.id,
              drugName: raw.query || '',
              genericName: raw.genericName || undefined,
              drugClass: raw.drugClass || undefined,
              route: raw.route || undefined,
              brandExamples: raw.brandExamples || undefined,
              searchedAt: timestampToIso(raw.updatedAt || raw.createdAt),
            };
          })
          .filter((item) => item.drugName.length > 0);

        this.cache = {
          ...this.cache,
          drugSearches: sortByIsoDesc(drugSearches, (s) => s.searchedAt),
          syncError: null,
        };
        if (!historyLoaded) {
          historyLoaded = true;
          this.markInitialLoaded();
        }
        this.notify();
      },
      (err) => recordError(err, OperationType.LIST, historyPath)
    );

    this.activeUnsubs = [unsubProfile, unsubChats, unsubNotes, unsubHistory];
  }

  private async requireAuthenticatedUid(): Promise<string | null> {
    const fbUser = auth.currentUser;
    if (!fbUser) return null;
    await authService.ensureUserProfile(fbUser);
    return fbUser.uid;
  }

  // Save or update an AERIX chat thread in Cloud Firestore
  public async saveChatThread(thread: ChatThreadRecord): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const chatId = sanitizeExistingId(thread.id, 'chat');
    const chatPath = `users/${uid}/chats/${chatId}`;
    const chatRef = doc(db, 'users', uid, 'chats', chatId);
    const title = clamp(thread.title, 160, 'Clinical consultation');
    const messages = sanitizeChatMessages(thread.messages);

    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(chatRef);
        if (existing.exists()) {
          tx.update(chatRef, {
            title,
            messages,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(chatRef, {
            id: chatId,
            ownerId: uid,
            title,
            messages,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, chatPath);
    }
  }

  public async deleteChatThread(chatId: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(chatId, 'chat');
    const chatPath = `users/${uid}/chats/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'chats', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, chatPath);
    }
  }

  // Save a 15-section Disease Overview note in Cloud Firestore (deduplicated by disease name)
  public async saveDiseaseNote(note: Omit<SavedDiseaseNote, 'id' | 'savedAt'>): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const noteId = toSafeDocId(note.diseaseName, 'dis');
    const notePath = `users/${uid}/savedNotes/${noteId}`;
    const noteRef = doc(db, 'users', uid, 'savedNotes', noteId);
    const title = clamp(note.diseaseName, 200, 'Disease Overview');
    const summary = clamp(note.summary, 600, '');
    const content = sanitizeFirestoreValue(note.dossier || {}) || {};

    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(noteRef);
        if (existing.exists()) {
          tx.update(noteRef, {
            noteType: 'disease',
            title,
            summary,
            content,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(noteRef, {
            id: noteId,
            ownerId: uid,
            noteType: 'disease',
            title,
            summary,
            content,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, notePath);
    }
  }

  // Save a Drug Monograph note in Cloud Firestore (deduplicated by drug name)
  public async saveDrugNote(note: Omit<SavedDrugNote, 'id' | 'savedAt'>): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const noteId = toSafeDocId(note.drugName, 'drug');
    const notePath = `users/${uid}/savedNotes/${noteId}`;
    const noteRef = doc(db, 'users', uid, 'savedNotes', noteId);
    const title = clamp(note.drugName, 200, 'Drug Monograph');
    const summary = clamp(note.summary, 600, '');
    const content = sanitizeFirestoreValue(note.monograph || {}) || {};

    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(noteRef);
        if (existing.exists()) {
          tx.update(noteRef, {
            noteType: 'drug',
            title,
            summary,
            content,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(noteRef, {
            id: noteId,
            ownerId: uid,
            noteType: 'drug',
            title,
            summary,
            content,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, notePath);
    }
  }

  public async deleteDiseaseNote(id: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(id, 'dis');
    const notePath = `users/${uid}/savedNotes/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedNotes', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, notePath);
    }
  }

  public async deleteDrugNote(id: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(id, 'drug');
    const notePath = `users/${uid}/savedNotes/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedNotes', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, notePath);
    }
  }

  // Save a Drug Search History item in Cloud Firestore
  public async saveDrugSearch(entry: Omit<SavedDrugSearch, 'id' | 'searchedAt'>): Promise<void> {
    if (this.cache.preferences.saveSearchHistory === false) return;
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const searchId = toSafeDocId(entry.drugName, 'srch');
    const searchPath = `users/${uid}/searchHistory/${searchId}`;
    const searchRef = doc(db, 'users', uid, 'searchHistory', searchId);

    const payload = {
      category: 'drug' as const,
      query: clamp(entry.drugName, 200, 'Medication'),
      genericName: clamp(entry.genericName, 200, ''),
      drugClass: clamp(entry.drugClass, 200, ''),
      route: clamp(entry.route, 120, ''),
      brandExamples: clamp(entry.brandExamples, 300, ''),
    };

    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(searchRef);
        if (existing.exists()) {
          tx.update(searchRef, {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(searchRef, {
            id: searchId,
            ownerId: uid,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, searchPath);
    }
  }

  public async deleteDrugSearch(id: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(id, 'srch');
    const searchPath = `users/${uid}/searchHistory/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'searchHistory', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, searchPath);
    }
  }

  // Save a Clinical Analysis (ADR / Case Sheet / DDI / Med Error) in Cloud Firestore
  public async saveClinicalAnalysis(entry: Omit<SavedClinicalAnalysis, 'id' | 'savedAt'>): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const noteId = sanitizeExistingId(`ana_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, 'ana');
    const notePath = `users/${uid}/savedNotes/${noteId}`;
    const noteRef = doc(db, 'users', uid, 'savedNotes', noteId);

    try {
      await setDoc(noteRef, {
        id: noteId,
        ownerId: uid,
        noteType: entry.kind,
        title: clamp(entry.title, 200, 'Clinical Analysis'),
        summary: clamp(entry.summary, 600, ''),
        content: sanitizeFirestoreValue(entry.payload || {}) || {},
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, notePath);
    }
  }

  public async deleteClinicalAnalysis(id: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(id, 'ana');
    const notePath = `users/${uid}/savedNotes/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedNotes', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, notePath);
    }
  }

  // Save an individual AERIX AI Chat answer in Cloud Firestore
  public async saveAiAnswer(entry: {
    id?: string;
    title: string;
    content: string;
    threadId?: string;
  }): Promise<string | null> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return null;

    const noteId = entry.id
      ? sanitizeExistingId(entry.id, 'ans')
      : sanitizeExistingId(`ans_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, 'ans');
    const notePath = `users/${uid}/savedNotes/${noteId}`;
    const noteRef = doc(db, 'users', uid, 'savedNotes', noteId);
    const title = clamp(entry.title, 200, 'Saved AI Answer');
    const plainSummary = entry.content
      .replace(/[#*`>_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500);
    const content = sanitizeFirestoreValue({
      markdown: entry.content.slice(0, 50000),
      threadId: entry.threadId || '',
    });

    try {
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(noteRef);
        if (existing.exists()) {
          tx.update(noteRef, {
            noteType: 'answer',
            title,
            summary: plainSummary,
            content,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(noteRef, {
            id: noteId,
            ownerId: uid,
            noteType: 'answer',
            title,
            summary: plainSummary,
            content,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      return noteId;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, notePath);
    }
  }

  public async deleteAiAnswer(id: string): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;
    const safeId = sanitizeExistingId(id, 'ans');
    const notePath = `users/${uid}/savedNotes/${safeId}`;
    try {
      await deleteDoc(doc(db, 'users', uid, 'savedNotes', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, notePath);
    }
  }

  // Update workspace preferences in /users/{uid}
  public async updatePreferences(patch: Partial<UserPreferences>): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const merged: UserPreferences = {
      compactMode: Boolean(patch.compactMode ?? this.cache.preferences.compactMode),
      defaultClinicalDetail:
        (patch.defaultClinicalDetail ?? this.cache.preferences.defaultClinicalDetail) === 'detailed'
          ? 'detailed'
          : 'concise',
      saveSearchHistory: Boolean(patch.saveSearchHistory ?? this.cache.preferences.saveSearchHistory),
      privacyWarningAcknowledged: Boolean(
        patch.privacyWarningAcknowledged ?? this.cache.preferences.privacyWarningAcknowledged
      ),
    };

    const userPath = `users/${uid}`;
    try {
      await updateDoc(doc(db, 'users', uid), {
        preferences: merged,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  }

  // Delete all private subcollection documents for the signed-in user
  public async clearAllData(): Promise<void> {
    const uid = await this.requireAuthenticatedUid();
    if (!uid) return;

    const subcollections = ['chats', 'savedNotes', 'searchHistory'] as const;
    for (const sub of subcollections) {
      const subPath = `users/${uid}/${sub}`;
      try {
        const snap = await getDocs(
          query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(200))
        );
        if (!snap.empty) {
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, subPath);
      }
    }
  }
}

export const userDataService = new UserDataService();
