import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Palette,
  RefreshCw,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import { AppUser, UserDataStore } from '../types/auth';
import { useStudio } from '../studio/StudioContext';
import { authService } from '../services/authService';
import { userDataService } from '../services/userDataService';
import {
  FIREBASE_STORAGE_BUCKET,
  FirestoreConnectionState,
  getFirestoreConnectionState,
  subscribeFirestoreConnection,
  testConnection,
} from '../firebase';
import { MainNavTab } from './HistoryView';

interface SettingsViewProps {
  user: AppUser | null;
  onOpenAuth: () => void;
  onNavigate: (tab: MainNavTab, opts?: { subTab?: string; query?: string; threadId?: string }) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ user, onOpenAuth, onNavigate }) => {
  const { isOwnerMode, setStudioOpen, setStudioTab, publishedVersion } = useStudio();
  const [data, setData] = useState<UserDataStore>(() => userDataService.getSnapshot());
  const [dbState, setDbState] = useState<FirestoreConnectionState>(() => getFirestoreConnectionState());
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    configured: boolean;
    fastModel?: string;
    primaryModel?: string;
    keySource?: string | null;
    setupHint?: string;
  } | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res?.ai) setAiStatus(res.ai);
        else if (typeof res?.aiConfigured === 'boolean') {
          setAiStatus({ configured: res.aiConfigured });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const unsubData = userDataService.subscribe(setData);
    const unsubDb = subscribeFirestoreConnection(setDbState);
    return () => {
      unsubData();
      unsubDb();
    };
  }, []);

  const handleSignOut = async () => {
    setSigningOut(true);
    setErrorMessage(null);
    try {
      await authService.signOut();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to sign out right now.');
    } finally {
      setSigningOut(false);
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    setErrorMessage(null);
    try {
      await userDataService.clearAllData();
      setConfirmClear(false);
      setStatusMessage('All saved chats, notes, and searches were removed from Cloud Firestore.');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to clear saved data.');
    } finally {
      setClearing(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await authService.resendVerificationEmail();
      setStatusMessage(res.message);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshProfile = async () => {
    setVerifyBusy(true);
    setErrorMessage(null);
    try {
      await authService.refreshUserProfile();
      await testConnection();
      setStatusMessage('Account profile and Firestore status refreshed.');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not refresh profile.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const providerLabel =
    user?.provider === 'google'
      ? 'Google (Firebase Auth)'
      : user?.provider === 'phone' || user?.provider === 'mobile_otp'
        ? 'Phone SMS OTP (Firebase Auth)'
        : 'Email & Password (Firebase Auth)';

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12">
      <div className="max-w-3xl mx-auto space-y-6">
        {statusMessage && (
          <div className="mono-card p-3.5 flex items-center gap-2.5 text-xs text-zinc-200 border-zinc-700">
            <CheckCircle2 className="w-4 h-4 text-zinc-200 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {(errorMessage || data.syncError) && (
          <div className="mono-card p-3.5 flex items-center gap-2.5 text-xs text-zinc-200 border-zinc-700">
            <AlertCircle className="w-4 h-4 text-zinc-300 shrink-0" />
            <span>{errorMessage || data.syncError}</span>
          </div>
        )}

        {/* Design Studio Card (Owner / Antigravity only — hidden from regular users) */}
        {isOwnerMode && (
        <section className="mono-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Palette className="w-4 h-4 text-zinc-300" />
              <span>Design Studio (Owner Only)</span>
            </h2>
            <p className="text-xs text-zinc-400">
              Only visible in your Antigravity workspace (`Ctrl+Shift+E`). Customize tab placement, search bar, text, colors, and pages, then publish live to all users. v{publishedVersion}.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStudioTab('pages');
                setStudioOpen(true);
              }}
              className="px-3 py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-medium text-zinc-200 cursor-pointer"
            >
              Pages
            </button>
            <button
              type="button"
              onClick={() => {
                setStudioTab('layout');
                setStudioOpen(true);
              }}
              className="studio-btn-accent px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Open Studio
            </button>
          </div>
        </section>
        )}

        {/* Gemini AI Engine Status Card */}
        {aiStatus && (
          <section className="mono-card p-5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-white">Gemini AI Status</h2>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  aiStatus.configured
                    ? 'border-emerald-700/70 bg-emerald-950/50 text-emerald-300'
                    : 'border-amber-700/70 bg-amber-950/50 text-amber-200'
                }`}
              >
                {aiStatus.configured ? 'Connected' : 'Not Configured'}
              </span>
            </div>
            {aiStatus.configured ? (
              <p className="text-xs text-zinc-400">
                Active models: <span className="font-mono text-zinc-200">{aiStatus.fastModel}</span> (fast) ·{' '}
                <span className="font-mono text-zinc-200">{aiStatus.primaryModel}</span> (primary)
                {aiStatus.keySource ? ` · Key via ${aiStatus.keySource}` : ''}.
              </p>
            ) : (
              <p className="text-xs text-zinc-400">
                {aiStatus.setupHint || 'Add GEMINI_API_KEY to .env in the project root and restart the server to enable AI chat, monographs, and case-sheet analysis.'}
              </p>
            )}
          </section>
        )}

        {/* Account Card */}
        <section className="mono-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full border border-zinc-700 object-cover shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-sm font-semibold text-white shrink-0">
                  {user ? user.name.slice(0, 2).toUpperCase() : <User className="w-5 h-5 text-zinc-400" />}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white truncate">
                  {user ? user.name : 'Not Signed In'}
                </h2>
                <p className="text-xs text-zinc-400 truncate">
                  {user
                    ? user.email || user.phoneNumber || 'Authenticated Account'
                    : 'Sign in to store your chats, disease notes, and searches privately in Cloud Firestore.'}
                </p>
              </div>
            </div>

            {user ? (
              <button
                type="button"
                disabled={signingOut}
                onClick={handleSignOut}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 disabled:opacity-50 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
              >
                {signingOut ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
                <span>Sign out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in</span>
              </button>
            )}
          </div>

          {user && (
            <div className="pt-3 border-t border-zinc-800/80 space-y-3">
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-zinc-400">
                <span>
                  Method: <strong className="text-zinc-200 font-medium">{providerLabel}</strong>
                </span>
                {user.phoneNumber && (
                  <span>
                    Phone: <strong className="text-zinc-200 font-mono font-normal">{user.phoneNumber}</strong>
                  </span>
                )}
                <span>
                  Member since:{' '}
                  <strong className="text-zinc-200 font-medium">
                    {new Date(user.createdAt).toLocaleDateString()}
                  </strong>
                </span>
              </div>

              {user.email && !user.emailVerified && user.provider === 'email_password' && (
                <div className="p-3 rounded-xl bg-[#09090b] border border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    <span>Email address not yet verified.</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={handleResendVerification}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer disabled:opacity-50"
                    >
                      Resend email
                    </button>
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={handleRefreshProfile}
                      className="px-2.5 py-1 rounded-lg border border-zinc-700 hover:bg-zinc-900 text-zinc-300 cursor-pointer disabled:opacity-50"
                    >
                      Refresh
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Preferences */}
        <section className="mono-card p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Preferences</h3>
          <div className="space-y-3 text-sm">
            <label className="flex items-center justify-between gap-4 cursor-pointer">
              <div>
                <p className="text-zinc-200 font-medium">Save recent drug searches</p>
                <p className="text-xs text-zinc-500">Store recently viewed medicines in your private Firestore history.</p>
              </div>
              <input
                type="checkbox"
                checked={data.preferences.saveSearchHistory}
                onChange={(e) =>
                  userDataService.updatePreferences({ saveSearchHistory: e.target.checked }).catch(() => {})
                }
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </label>

            <div className="flex items-center justify-between gap-4 pt-2 border-t border-zinc-800/80">
              <div>
                <p className="text-zinc-200 font-medium">Default clinical detail level</p>
                <p className="text-xs text-zinc-500">Choose concise fast answers or comprehensive breakdowns.</p>
              </div>
              <select
                value={data.preferences.defaultClinicalDetail}
                onChange={(e) =>
                  userDataService
                    .updatePreferences({
                      defaultClinicalDetail: e.target.value as 'concise' | 'detailed',
                    })
                    .catch(() => {})
                }
                className="px-3 py-1.5 rounded-lg bg-[#09090b] border border-zinc-800 text-xs text-zinc-100 focus:outline-none"
              >
                <option value="concise">Concise (Fast)</option>
                <option value="detailed">Detailed</option>
              </select>
            </div>
          </div>
        </section>

        {/* Saved Data Management */}
        <section className="mono-card p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Your Cloud Firestore Data</h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                Stored privately under your user ID. Other users cannot access your records.
              </p>
            </div>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="text-xs text-zinc-400 hover:text-white px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 cursor-pointer"
              >
                Clear all
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={handleClearAll}
                  className="text-xs bg-white text-zinc-950 font-medium px-3 py-1.5 rounded-lg cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {clearing && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>Confirm clear</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-xs text-zinc-400 hover:text-white px-2 py-1.5 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          {data.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Syncing workspace from Cloud Firestore...</span>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
              <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <div className="text-lg font-mono font-semibold text-white">{data.chats.length}</div>
                <div className="text-[11px] text-zinc-500">Chats</div>
              </div>
              <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <div className="text-lg font-mono font-semibold text-white">{(data.savedAnswers || []).length}</div>
                <div className="text-[11px] text-zinc-500">Answers</div>
              </div>
              <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <div className="text-lg font-mono font-semibold text-white">{data.savedDiseases.length}</div>
                <div className="text-[11px] text-zinc-500">Diseases</div>
              </div>
              <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80">
                <div className="text-lg font-mono font-semibold text-white">{data.savedDrugs.length}</div>
                <div className="text-[11px] text-zinc-500">Drugs</div>
              </div>
              <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 col-span-2 sm:col-span-1">
                <div className="text-lg font-mono font-semibold text-white">{data.drugSearches.length}</div>
                <div className="text-[11px] text-zinc-500">Searches</div>
              </div>
            </div>
          )}

          {data.savedDiseases.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <p className="text-xs font-medium text-zinc-400">Saved Disease Notes</p>
              <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800/80 overflow-hidden">
                {data.savedDiseases.slice(0, 6).map((note) => (
                  <div
                    key={note.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#09090b] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('disease', { subTab: 'disease', query: note.diseaseName })
                      }
                      className="text-zinc-200 hover:text-white truncate text-left cursor-pointer"
                    >
                      {note.diseaseName}
                    </button>
                    <button
                      type="button"
                      onClick={() => userDataService.deleteDiseaseNote(note.id).catch(() => {})}
                      aria-label="Delete disease note"
                      className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.savedDrugs.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-medium text-zinc-400">Saved Drug Monographs</p>
              <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800/80 overflow-hidden">
                {data.savedDrugs.slice(0, 6).map((note) => (
                  <div
                    key={note.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-[#09090b] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate('drugs', { subTab: 'lookup', query: note.drugName })
                      }
                      className="text-zinc-200 hover:text-white truncate text-left cursor-pointer"
                    >
                      {note.drugName}
                    </button>
                    <button
                      type="button"
                      onClick={() => userDataService.deleteDrugNote(note.id).catch(() => {})}
                      aria-label="Delete saved drug note"
                      className="text-zinc-500 hover:text-zinc-200 p-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Firebase Connection Status */}
        <section className="mono-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-zinc-400" />
              <h3 className="text-sm font-semibold text-white">Cloud Database Connection</h3>
            </div>
            <button
              type="button"
              onClick={handleRefreshProfile}
              disabled={verifyBusy}
              className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
              <span>Verify</span>
            </button>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1.5 border-b border-zinc-800/70">
              <span className="text-zinc-400">Firebase Project</span>
              <span className="font-mono text-zinc-200">{dbState.projectId}</span>
            </div>
            <div className="flex items-center justify-between gap-2 py-1.5 border-b border-zinc-800/70">
              <span className="text-zinc-400">Cloud Firestore</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-zinc-200 text-right">
                {dbState.status === 'connected' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-zinc-200 shrink-0" />
                ) : dbState.status === 'checking' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <span>{dbState.message}</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 py-1.5">
              <span className="text-zinc-400">Firebase Storage</span>
              <span className="font-mono text-zinc-300 truncate max-w-[60%] text-right">
                {FIREBASE_STORAGE_BUCKET || 'Not configured'}
              </span>
            </div>
          </div>
        </section>

        {/* Clinical Privacy Safeguard */}
        <section className="mono-card p-4 flex items-start gap-3 text-xs text-zinc-400 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-zinc-300 shrink-0 mt-0.5" />
          <div>
            <p className="text-zinc-200 font-medium">Clinical Data Privacy Notice</p>
            <p className="mt-0.5">
              Remove or mask direct patient identifiers (full names, phone numbers, MRNs, addresses) before uploading case sheets or saving clinical summaries. Vigilytics is a clinical decision-support tool and does not replace licensed medical judgment.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
};

export default SettingsView;
