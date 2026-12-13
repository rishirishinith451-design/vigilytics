import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BookOpen,
  History,
  Loader2,
  Menu,
  MessageSquare,
  Pill,
  Settings,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { AuthSession } from './types/auth';
import { SafetyCase } from './types/pv';
import { authService } from './services/authService';
import { userDataService } from './services/userDataService';
import { HistoryView, MainNavTab } from './components/HistoryView';
import { DrugsHubView } from './components/DrugsHubView';
import { DiseaseOverviewView } from './components/DiseaseOverviewView';
import { AerixChatView } from './components/AerixChatView';
import { SettingsView } from './components/SettingsView';
import { AuthScreen } from './components/AuthScreen';
import { AuthModal } from './components/AuthModal';
import { ToastContainer } from './components/ToastContainer';
import { IntroVideoOverlay } from './components/IntroVideoOverlay';

const PvAgentConsole = lazy(() =>
  import('./components/PvAgentConsole').then((m) => ({ default: m.PvAgentConsole }))
);

interface NavItem {
  id: MainNavTab;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}

// 6 streamlined monochrome destinations â€” AI Chat is the primary default screen
const NAV_ITEMS: NavItem[] = [
  { id: 'chat', label: 'Chat', title: 'Vigilytics AI', icon: MessageSquare },
  { id: 'disease', label: 'Disease', title: 'Disease Reference', icon: BookOpen },
  { id: 'drugs', label: 'Drugs', title: 'Drugs & Safety', icon: Pill },
  { id: 'adr', label: 'ADR', title: 'ADR Analysis', icon: ShieldAlert },
  { id: 'history', label: 'History', title: 'Saved History', icon: History },
  { id: 'settings', label: 'Settings', title: 'Settings', icon: Settings },
];

const AdrSkeleton = () => (
  <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4 animate-pulse">
    <div className="h-12 bg-zinc-900 rounded-xl" />
    <div className="h-44 bg-zinc-900 rounded-xl" />
    <div className="h-32 bg-zinc-900 rounded-xl" />
  </div>
);

export function App() {
  const [activeTab, setActiveTab] = useState<MainNavTab>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);

  const [session, setSession] = useState<AuthSession>(() => authService.getSession());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Handoff state between Chat, Disease, Drugs, and Saved History
  const [drugsSubTab, setDrugsSubTab] = useState<'lookup' | 'ddi' | 'errors'>('lookup');
  const [drugsQuery, setDrugsQuery] = useState('');
  const [diseaseSubTab, setDiseaseSubTab] = useState<'disease' | 'casesheet'>('disease');
  const [diseaseQuery, setDiseaseQuery] = useState('');
  const [aerixPrompt, setAerixPrompt] = useState<string | null>(null);
  const [aerixThreadId, setAerixThreadId] = useState<string | null>(null);

  const [adrHistoryCases, setAdrHistoryCases] = useState<SafetyCase[]>([]);

  useEffect(() => {
    const unsub = authService.subscribe((nextSession) => {
      setSession(nextSession);
      if (!nextSession.isAuthenticated) {
        setActiveTab('chat');
        setAerixThreadId(null);
        setAerixPrompt(null);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 1. Auth Initialization Gate
  if (session.isInitializing) {
    return (
      <div className="min-h-dvh w-screen bg-[#09090b] text-zinc-100 flex flex-col items-center justify-center gap-3">
        <p className="text-base font-semibold tracking-[0.22em] text-white uppercase">
          VIGILYTICS
        </p>
        <div className="flex items-center gap-2 text-xs text-zinc-500">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          <span>Restoring session...</span>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated Gate
  if (!session.isAuthenticated || !session.user) {
    return (
      <>
        <AuthScreen />
        <IntroVideoOverlay />
        <ToastContainer />
      </>
    );
  }

  const user = session.user;

  const handleNavigate = (
    tab: MainNavTab,
    opts?: { subTab?: string; query?: string; threadId?: string }
  ) => {
    if (tab === 'drugs') {
      if (opts?.subTab === 'lookup' || opts?.subTab === 'ddi' || opts?.subTab === 'errors') {
        setDrugsSubTab(opts.subTab);
      }
      if (typeof opts?.query === 'string') {
        setDrugsQuery(opts.query);
      }
    }
    if (tab === 'disease') {
      if (opts?.subTab === 'disease' || opts?.subTab === 'casesheet') {
        setDiseaseSubTab(opts.subTab);
      }
      if (typeof opts?.query === 'string') {
        setDiseaseQuery(opts.query);
      }
    }
    if (tab === 'chat' && opts?.threadId) {
      setAerixThreadId(opts.threadId);
    }
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  const handleAskAerix = (prompt: string) => {
    setAerixThreadId(null);
    setAerixPrompt(prompt);
    setActiveTab('chat');
    setSidebarOpen(false);
  };

  const handleSaveAdrAnalysis = (newCase: SafetyCase) => {
    setAdrHistoryCases((prev) => [newCase, ...prev.filter((c) => c.id !== newCase.id)].slice(0, 30));
    const suspectDrug = newCase.drugs?.[0]?.drugName || 'Suspected Drug';
    const reaction = newCase.events?.[0]?.term || 'Adverse Reaction';
    userDataService
      .saveClinicalAnalysis({
        kind: 'adr',
        title: `${suspectDrug} â€” ${reaction}`,
        summary: `Naranjo: ${newCase.naranjoCategory || 'Evaluated'} (${newCase.naranjoScore ?? 'â€”'}) Â· WHO-UMC: ${newCase.whoUmcCategory || 'â€”'}`,
      })
      .catch(() => {});
  };

  const currentNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/75 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Monochrome Sidebar (Desktop Rail + Mobile Slide Drawer) */}
      <aside
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col bg-[#0d0d10] border-r border-zinc-800/80 transition-all duration-200 ${
          sidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full md:translate-x-0'
        } ${desktopSidebarCollapsed ? 'md:w-16' : 'md:w-56'}`}
      >
        <div className="h-12 md:h-14 px-4 flex items-center justify-between border-b border-zinc-800/70 shrink-0">
          {!desktopSidebarCollapsed && (
            <button
              type="button"
              onClick={() => handleNavigate('chat')}
              className="text-sm font-semibold tracking-tight text-white hover:text-zinc-200 transition-colors cursor-pointer"
            >
              Vigilytics
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (window.innerWidth < 768) {
                setSidebarOpen(false);
              } else {
                setDesktopSidebarCollapsed((v) => !v);
              }
            }}
            aria-label="Toggle sidebar"
            className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4 md:hidden" />
            <Menu className="w-4 h-4 hidden md:block" />
          </button>
        </div>

        <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                title={desktopSidebarCollapsed ? item.label : undefined}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-zinc-800/95 text-white'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/90'
                } ${desktopSidebarCollapsed ? 'md:justify-center md:px-0' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-zinc-800/70 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('settings')}
            className={`w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-zinc-900 transition-colors text-left cursor-pointer ${
              desktopSidebarCollapsed ? 'md:justify-center md:px-0' : ''
            }`}
          >
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full border border-zinc-700 object-cover shrink-0"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[11px] font-semibold text-white shrink-0">
                {user.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            {!desktopSidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-zinc-100 truncate">{user.name}</p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {user.email || user.phoneNumber || 'Signed in'}
                </p>
              </div>
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Minimal Slim Header (48px mobile / 56px desktop â€” zero visual clutter) */}
        <header className="h-12 md:h-14 shrink-0 px-3.5 sm:px-6 border-b border-zinc-900 bg-[#09090b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="md:hidden w-9 h-9 -ml-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-white tracking-tight truncate">
              {currentNav.title}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => handleNavigate('settings')}
            aria-label="Account settings"
            className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 hover:border-zinc-500 overflow-hidden flex items-center justify-center text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
          >
            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              user.name.slice(0, 2).toUpperCase()
            )}
          </button>
        </header>

        {/* Quiet Offline Indicator */}
        {!isOnline && (
          <div className="shrink-0 px-4 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center justify-center gap-2 text-xs text-zinc-300">
            <WifiOff className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>Offline â€” saved data and local drug search remain available.</span>
          </div>
        )}

        {/* Active View Canvas */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeTab === 'chat' && (
            <AerixChatView
              initialPrompt={aerixPrompt}
              onInitialPromptConsumed={() => setAerixPrompt(null)}
              activeThreadId={aerixThreadId}
              onThreadChange={setAerixThreadId}
              isOnline={isOnline}
            />
          )}

          {activeTab === 'disease' && (
            <DiseaseOverviewView
              initialTab={diseaseSubTab}
              initialQuery={diseaseQuery}
              onAskAerix={handleAskAerix}
              isOnline={isOnline}
            />
          )}

          {activeTab === 'drugs' && (
            <DrugsHubView
              initialTab={drugsSubTab}
              initialQuery={drugsQuery}
              onAskAerix={handleAskAerix}
              isOnline={isOnline}
            />
          )}

          {activeTab === 'adr' && (
            <div className="h-full overflow-y-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-5 pb-20 md:pb-10">
              <div className="max-w-5xl mx-auto monochrome-legacy-host">
                <Suspense fallback={<AdrSkeleton />}>
                  <PvAgentConsole
                    existingCases={adrHistoryCases}
                    onSaveCaseToWorkspace={handleSaveAdrAnalysis}
                  />
                </Suspense>
              </div>
            </div>
          )}

          {activeTab === 'history' && (
            <HistoryView onNavigate={handleNavigate} onAskAerix={handleAskAerix} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              user={user}
              onOpenAuth={() => setAuthModalOpen(true)}
              onNavigate={handleNavigate}
            />
          )}
        </main>

        {/* Mobile-First Bottom Navigation Bar (One-Handed Reach, Compact Height) */}
        <nav
          aria-label="Primary mobile navigation"
          className="md:hidden shrink-0 bg-[#0d0d10] border-t border-zinc-800/90 px-1 pt-1 pb-safe grid grid-cols-6"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-medium leading-tight">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      <IntroVideoOverlay />
      <ToastContainer />
    </div>
  );
}

export default App;


