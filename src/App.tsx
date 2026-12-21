import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  BookOpen,
  FileText,
  History,
  Menu,
  MessageSquare,
  Palette,
  Pill,
  Search,
  Settings,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { AuthSession } from './types/auth';
import { SafetyCase } from './types/pv';
import { authService } from './services/authService';
import { userDataService } from './services/userDataService';
import { MainNavTab } from './components/HistoryView';
import { AerixChatView } from './components/AerixChatView';
import { AuthScreen } from './components/AuthScreen';
import { ToastContainer } from './components/ToastContainer';
import { IntroVideoOverlay } from './components/IntroVideoOverlay';
import { VigilyticsSplashScreen } from './components/VigilyticsSplashScreen';
import { StudioProvider, useStudio } from './studio/StudioContext';
import type { BuiltinTabId } from './studio/types';

// Lazy-loaded routes, modals & owner tools for fast initial startup
const DrugsHubView = lazy(() =>
  import('./components/DrugsHubView').then((m) => ({ default: m.DrugsHubView }))
);
const DiseaseOverviewView = lazy(() =>
  import('./components/DiseaseOverviewView').then((m) => ({ default: m.DiseaseOverviewView }))
);
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const AuthModal = lazy(() =>
  import('./components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const DesignStudioPanel = lazy(() =>
  import('./studio/DesignStudioPanel').then((m) => ({ default: m.DesignStudioPanel }))
);
const CustomPageRenderer = lazy(() =>
  import('./studio/CustomPageRenderer').then((m) => ({ default: m.CustomPageRenderer }))
);
const PvAgentConsole = lazy(() =>
  import('./components/PvAgentConsole').then((m) => ({ default: m.PvAgentConsole }))
);

const NAV_ICON_MAP: Record<BuiltinTabId, React.ComponentType<{ className?: string }>> = {
  chat: MessageSquare,
  disease: BookOpen,
  drugs: Pill,
  adr: ShieldAlert,
  history: History,
  settings: Settings,
};

const AdrSkeleton = () => (
  <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-4 animate-pulse">
    <div className="h-12 bg-zinc-900 rounded-xl" />
    <div className="h-44 bg-zinc-900 rounded-xl" />
    <div className="h-32 bg-zinc-900 rounded-xl" />
  </div>
);

function AppInner() {
  const {
    config,
    isOwnerMode,
    previewAsUser,
    setPreviewAsUser,
    setStudioOpen,
    setStudioTab,
    hasUnpublishedChanges,
  } = useStudio();

  const [activeTab, setActiveTab] = useState<MainNavTab>('chat');
  const [activeCustomSlug, setActiveCustomSlug] = useState<string | null>(null);
  const [appliedDefaultTab, setAppliedDefaultTab] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [headerSearch, setHeaderSearch] = useState('');

  const [session, setSession] = useState<AuthSession>(() => authService.getSession());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  const [drugsSubTab, setDrugsSubTab] = useState<'lookup' | 'ddi' | 'errors'>('lookup');
  const [drugsQuery, setDrugsQuery] = useState('');
  const [diseaseSubTab, setDiseaseSubTab] = useState<'disease' | 'casesheet'>('disease');
  const [diseaseQuery, setDiseaseQuery] = useState('');
  const [aerixPrompt, setAerixPrompt] = useState<string | null>(null);
  const [aerixThreadId, setAerixThreadId] = useState<string | null>(null);
  const [adrHistoryCases, setAdrHistoryCases] = useState<SafetyCase[]>([]);

  // Honor owner-configured default landing tab once
  useEffect(() => {
    if (appliedDefaultTab) return;
    const def = config.brand.defaultTab;
    if (def?.startsWith('page:')) {
      setActiveCustomSlug(def.slice(5));
    } else if (def && ['chat', 'disease', 'drugs', 'adr', 'history', 'settings'].includes(def)) {
      setActiveTab(def as MainNavTab);
    }
    setAppliedDefaultTab(true);
  }, [config.brand.defaultTab, appliedDefaultTab]);

  useEffect(() => {
    const unsub = authService.subscribe((nextSession) => {
      setSession(nextSession);
      if (!nextSession.isAuthenticated) {
        setActiveTab('chat');
        setActiveCustomSlug(null);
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

  const handleNavigate = (
    tab: MainNavTab,
    opts?: { subTab?: string; query?: string; threadId?: string }
  ) => {
    setActiveCustomSlug(null);
    if (tab === 'drugs') {
      if (opts?.subTab === 'lookup' || opts?.subTab === 'ddi' || opts?.subTab === 'errors') {
        setDrugsSubTab(opts.subTab);
      }
      if (typeof opts?.query === 'string') setDrugsQuery(opts.query);
    }
    if (tab === 'disease') {
      if (opts?.subTab === 'disease' || opts?.subTab === 'casesheet') {
        setDiseaseSubTab(opts.subTab);
      }
      if (typeof opts?.query === 'string') setDiseaseQuery(opts.query);
    }
    if (tab === 'chat' && opts?.threadId) setAerixThreadId(opts.threadId);
    setActiveTab(tab);
    setSidebarOpen(false);
  };

  const handleNavigateTarget = (target: string) => {
    if (target.startsWith('page:')) {
      setActiveCustomSlug(target.slice(5));
      setSidebarOpen(false);
      return;
    }
    if (target.startsWith('tab:')) {
      const [, tab, subTab] = target.split(':');
      if (['chat', 'disease', 'drugs', 'adr', 'history', 'settings'].includes(tab)) {
        handleNavigate(tab as MainNavTab, subTab ? { subTab } : undefined);
      }
    }
  };

  const handleHeaderSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerSearch.trim();
    if (!q) return;
    if (config.brand.headerSearchTarget === 'disease') {
      handleNavigate('disease', { subTab: 'disease', query: q });
    } else if (config.brand.headerSearchTarget === 'chat') {
      setActiveCustomSlug(null);
      setAerixThreadId(null);
      setAerixPrompt(q);
      setActiveTab('chat');
    } else {
      handleNavigate('drugs', { subTab: 'lookup', query: q });
    }
  };

  const splashOverlay = showSplash ? (
    <VigilyticsSplashScreen
      isReady={!session.isInitializing}
      onFinish={() => setShowSplash(false)}
      minDisplayMs={650}
      maxWaitMs={3500}
    />
  ) : null;

  if (session.isInitializing) {
    return <div className="min-h-dvh w-screen bg-[#09090b]">{splashOverlay}</div>;
  }

  if (!session.isAuthenticated || !session.user) {
    return (
      <>
        <AuthScreen />
        <IntroVideoOverlay />
        <ToastContainer />
        {splashOverlay}
      </>
    );
  }

  const user = session.user;
  const b = config.brand;
  const t = config.theme;

  const handleAskAerix = (prompt: string) => {
    setActiveCustomSlug(null);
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
        title: `${suspectDrug} — ${reaction}`,
        summary: `Naranjo: ${newCase.naranjoCategory || 'Evaluated'} (${newCase.naranjoScore ?? '—'}) · WHO-UMC: ${newCase.whoUmcCategory || '—'}`,
      })
      .catch(() => {});
  };

  const visibleNavItems = config.navItems.filter((n) => n.visible);
  const visibleCustomPages = config.customPages.filter((p) => p.showInNav);
  const activeCustomPage = activeCustomSlug
    ? config.customPages.find((p) => p.slug === activeCustomSlug) || null
    : null;
  const currentNav = config.navItems.find((n) => n.id === activeTab) || config.navItems[0];
  const headerTitle = activeCustomPage ? activeCustomPage.title : currentNav.title;

  const isSidebarLeft = b.navLayout === 'sidebar-left';
  const isSidebarRight = b.navLayout === 'sidebar-right';
  const hasSidebar = isSidebarLeft || isSidebarRight;
  const isTopInline = b.navLayout === 'topbar-inline';
  const isTopBelow = b.navLayout === 'topbar-below';
  const isBottomDock = b.navLayout === 'bottom-dock';
  const isHiddenNav = b.navLayout === 'hidden';

  const sidebarWidthClass = desktopSidebarCollapsed
    ? 'md:w-16'
    : b.sidebarWidth === 'compact'
      ? 'md:w-48'
      : b.sidebarWidth === 'wide'
        ? 'md:w-66'
        : 'md:w-56';

  const navAlignClass =
    b.navAlign === 'center'
      ? 'justify-center'
      : b.navAlign === 'end'
        ? 'justify-end'
        : b.navAlign === 'stretch'
          ? 'justify-between w-full'
          : 'justify-start';

  const tabButtonClasses = (active: boolean) => {
    const base = 'inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition';
    if (b.tabStyle === 'underline') {
      return `${base} px-3 py-2 border-b-2 rounded-none ${
        active ? 'border-white text-white' : 'border-transparent text-zinc-400 hover:text-white'
      }`;
    }
    if (b.tabStyle === 'pills') {
      return `${base} px-3.5 py-1.5 rounded-full ${
        active ? 'bg-zinc-800/95 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
      }`;
    }
    if (b.tabStyle === 'icons') {
      return `${base} p-2 rounded-lg ${
        active ? 'bg-zinc-800/95 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
      }`;
    }
    return `${base} px-3 py-1.5 rounded-lg ${
      active ? 'bg-zinc-800/95 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
    }`;
  };

  const renderHorizontalNav = (extraClass = '') => (
    <nav className={`flex items-center gap-1 overflow-x-auto ${navAlignClass} ${extraClass}`}>
      {visibleNavItems.map((item) => {
        const Icon = NAV_ICON_MAP[item.id] || MessageSquare;
        const active = !activeCustomPage && activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNavigate(item.id)}
            title={item.label}
            className={`${tabButtonClasses(active)} ${b.navAlign === 'stretch' ? 'flex-1 justify-center' : ''}`}
            style={active && b.tabStyle === 'underline' ? { borderColor: t.accent } : undefined}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {b.tabStyle !== 'icons' && <span>{item.label}</span>}
          </button>
        );
      })}
      {visibleCustomPages.map((pg) => {
        const active = activeCustomPage?.id === pg.id;
        return (
          <button
            key={pg.id}
            type="button"
            onClick={() => setActiveCustomSlug(pg.slug)}
            title={pg.title}
            className={`${tabButtonClasses(active)} ${b.navAlign === 'stretch' ? 'flex-1 justify-center' : ''}`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            {b.tabStyle !== 'icons' && <span>{pg.title}</span>}
          </button>
        );
      })}
    </nav>
  );

  const renderHeaderSearch = (
    <form onSubmit={handleHeaderSearchSubmit} className="hidden sm:flex items-center flex-1 max-w-sm">
      <div className="relative w-full">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={headerSearch}
          onChange={(e) => setHeaderSearch(e.target.value)}
          placeholder={b.headerSearchPlaceholder}
          className={`w-full pl-8 pr-3 py-1.5 text-xs mono-input ${
            b.headerSearchShape === 'pill' ? 'rounded-full' : 'rounded-lg'
          }`}
        />
      </div>
    </form>
  );

  const sidebarElement = (hasSidebar || isHiddenNav) && (
    <aside
      className={`fixed ${isHiddenNav ? '' : 'md:static'} inset-y-0 ${
        isSidebarRight ? 'right-0 border-l' : 'left-0 border-r'
      } z-50 flex flex-col bg-[#0d0d10] border-zinc-800/80 transition-all duration-200 ${
        sidebarOpen ? 'translate-x-0 w-64' : `${isSidebarRight ? 'translate-x-full' : '-translate-x-full'} ${isHiddenNav ? '' : 'md:translate-x-0'}`
      } ${sidebarWidthClass}`}
    >
      {(b.showSidebarBrand || b.showSidebarToggle) && (
        <div className="h-12 md:h-14 px-4 flex items-center justify-between border-b border-zinc-800/70 shrink-0">
          {b.showSidebarBrand && !desktopSidebarCollapsed && (
            <button
              type="button"
              onClick={() => handleNavigate('chat')}
              className="text-sm font-semibold tracking-tight text-white hover:text-zinc-200 transition-colors cursor-pointer truncate"
            >
              {b.siteName}
            </button>
          )}
          {b.showSidebarToggle && (
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 768 || isHiddenNav) setSidebarOpen(false);
                else setDesktopSidebarCollapsed((v) => !v);
              }}
              aria-label="Toggle sidebar"
              className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
            >
              <X className={`w-4 h-4 ${isHiddenNav ? '' : 'md:hidden'}`} />
              {!isHiddenNav && <Menu className="w-4 h-4 hidden md:block" />}
            </button>
          )}
        </div>
      )}

      <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
        {visibleNavItems.map((item) => {
          const Icon = NAV_ICON_MAP[item.id] || MessageSquare;
          const active = !activeCustomPage && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              title={desktopSidebarCollapsed ? item.label : undefined}
              className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                active ? 'bg-zinc-800/95 text-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/90'
              } ${desktopSidebarCollapsed || b.tabStyle === 'icons' ? 'md:justify-center md:px-0' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!desktopSidebarCollapsed && b.tabStyle !== 'icons' && (
                <span className="truncate">{item.label}</span>
              )}
            </button>
          );
        })}

        {visibleCustomPages.length > 0 && (
          <div className="pt-2 mt-2 border-t border-zinc-800/70 space-y-1">
            {!desktopSidebarCollapsed && (
              <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Custom Pages
              </div>
            )}
            {visibleCustomPages.map((pg) => {
              const active = activeCustomPage?.id === pg.id;
              return (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => {
                    setActiveCustomSlug(pg.slug);
                    setSidebarOpen(false);
                  }}
                  className={`w-full min-h-[38px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active ? 'bg-zinc-800/95 text-white' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/90'
                  } ${desktopSidebarCollapsed ? 'md:justify-center md:px-0' : ''}`}
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  {!desktopSidebarCollapsed && <span className="truncate">{pg.title}</span>}
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {(isOwnerMode || b.showSidebarProfile) && (
        <div className="p-2.5 border-t border-zinc-800/70 space-y-1 shrink-0">
          {/* Owner-only Design Studio link — completely hidden for regular users */}
          {isOwnerMode && (
            <button
              type="button"
              onClick={() => {
                setStudioTab('layout');
                setStudioOpen(true);
                setSidebarOpen(false);
              }}
              title="Owner Design Studio (Ctrl+Shift+E)"
              className={`w-full min-h-[38px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer ${
                desktopSidebarCollapsed ? 'md:justify-center md:px-0' : ''
              }`}
            >
              <Palette className="w-4 h-4 shrink-0" />
              {!desktopSidebarCollapsed && <span className="truncate flex-1 text-left">Site Editor</span>}
              {!desktopSidebarCollapsed && hasUnpublishedChanges && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}
            </button>
          )}

          {b.showSidebarProfile && (
            <button
              type="button"
              onClick={() => handleNavigate('settings')}
              className={`w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-zinc-900 transition-colors text-left cursor-pointer ${
                desktopSidebarCollapsed ? 'md:justify-center md:px-0' : ''
              }`}
            >
              {user.avatar ? (
                <img src={user.avatar} alt={user.name} referrerPolicy="no-referrer" className="w-7 h-7 rounded-full border border-zinc-700 object-cover shrink-0" />
              ) : (
                <div className="w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-[11px] font-semibold text-white shrink-0">
                  {user.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              {!desktopSidebarCollapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-zinc-100 truncate">{user.name}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{user.email || user.phoneNumber || 'Signed in'}</p>
                </div>
              )}
            </button>
          )}
        </div>
      )}
    </aside>
  );

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[#09090b] text-zinc-100">
      {/* Backdrop for mobile / minimal hidden nav drawer */}
      {sidebarOpen && (hasSidebar || isHiddenNav) && (
        <div
          className={`fixed inset-0 z-40 bg-black/75 ${isHiddenNav ? '' : 'md:hidden'}`}
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {isSidebarLeft && sidebarElement}
      {isHiddenNav && sidebarElement}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {b.bannerEnabled && b.bannerText && (
          <div className="shrink-0 px-4 py-1 bg-[#141417] border-b border-zinc-800 text-center text-[11px] text-zinc-300">
            {b.bannerText}
          </div>
        )}

        {/* Slim Header */}
        <header className="h-12 md:h-14 shrink-0 px-3.5 sm:px-6 border-b border-zinc-900 bg-[#09090b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {(hasSidebar || isHiddenNav) && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open menu"
                className={`${isHiddenNav ? '' : 'md:hidden'} w-9 h-9 -ml-1.5 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 cursor-pointer shrink-0`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            {b.showHeaderTitle && (
              <h1 className="text-sm sm:text-base font-semibold text-white tracking-tight truncate shrink-0">
                {isTopInline || isTopBelow || isBottomDock ? b.siteName : headerTitle}
              </h1>
            )}
            {isTopInline && <div className="hidden md:flex flex-1 min-w-0 ml-2">{renderHorizontalNav('flex-1')}</div>}
            {b.headerSearchPlacement === 'center' && (
              <div className="hidden sm:flex flex-1 justify-center px-2">{renderHeaderSearch}</div>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {b.headerSearchPlacement === 'right' && renderHeaderSearch}

            {/* Owner-only Editor Button — completely hidden from regular users */}
            {isOwnerMode && (
              <button
                type="button"
                onClick={() => setStudioOpen(true)}
                aria-label="Open Owner Site Editor"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Editor</span>
                {hasUnpublishedChanges && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
              </button>
            )}

            {b.showHeaderAvatar && (
              <button
                type="button"
                onClick={() => handleNavigate('settings')}
                aria-label="Account settings"
                className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 hover:border-zinc-500 overflow-hidden flex items-center justify-center text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
              >
                {user.avatar ? (
                  <img src={user.avatar} alt={user.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  user.name.slice(0, 2).toUpperCase()
                )}
              </button>
            )}
          </div>
        </header>

        {/* Row-2 Top Tab Bar when navLayout === 'topbar-below' */}
        {isTopBelow && (
          <div className="hidden md:block shrink-0 px-4 sm:px-6 py-1.5 bg-[#0d0d10] border-b border-zinc-800/80">
            {renderHorizontalNav()}
          </div>
        )}

        {!isOnline && (
          <div className="shrink-0 px-4 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center justify-center gap-2 text-xs text-zinc-300">
            <WifiOff className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>Offline — saved data and local drug search remain available.</span>
          </div>
        )}

        {/* Active View Canvas */}
        <main className="flex-1 min-h-0 overflow-hidden">
          <Suspense fallback={<AdrSkeleton />}>
            {activeCustomPage ? (
              <CustomPageRenderer page={activeCustomPage} onNavigateTarget={handleNavigateTarget} />
            ) : (
              <>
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
                      <PvAgentConsole
                        existingCases={adrHistoryCases}
                        onSaveCaseToWorkspace={handleSaveAdrAnalysis}
                      />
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
              </>
            )}
          </Suspense>
        </main>

        {/* Desktop Bottom Dock when navLayout === 'bottom-dock' */}
        {isBottomDock && (
          <div className="hidden md:flex shrink-0 px-6 py-2.5 bg-[#0d0d10] border-t border-zinc-800/80 justify-center">
            <div className="px-2 py-1 rounded-2xl border border-zinc-800 bg-[#111113]">
              {renderHorizontalNav()}
            </div>
          </div>
        )}

        {b.footerEnabled && (
          <footer className="shrink-0 px-4 py-1.5 border-t border-zinc-900 bg-[#0d0d10] text-center text-[11px] text-zinc-500">
            {b.footerText}
          </footer>
        )}

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Primary mobile navigation"
          className="md:hidden shrink-0 bg-[#0d0d10] border-t border-zinc-800/90 px-1 pt-1 pb-safe flex items-center justify-around"
        >
          {visibleNavItems.map((item) => {
            const Icon = NAV_ICON_MAP[item.id] || MessageSquare;
            const active = !activeCustomPage && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`flex-1 min-h-[46px] flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg transition-colors cursor-pointer ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-medium leading-tight truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {isSidebarRight && sidebarElement}

      {/* Owner-only Exit User Preview pill (only shows when owner clicked "User View") */}
      {previewAsUser && (
        <button
          type="button"
          onClick={() => {
            setPreviewAsUser(false);
            setStudioOpen(true);
          }}
          className="fixed bottom-4 right-4 z-[80] px-3 py-1.5 rounded-full bg-zinc-900/90 border border-zinc-700 text-[11px] font-medium text-zinc-200 hover:text-white shadow-lg opacity-70 hover:opacity-100 transition cursor-pointer"
        >
          Exit User Preview
        </button>
      )}

      {isOwnerMode && (
        <Suspense fallback={null}>
          <DesignStudioPanel onNavigateTarget={handleNavigateTarget} />
        </Suspense>
      )}
      {authModalOpen && (
        <Suspense fallback={null}>
          <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} />
        </Suspense>
      )}
      <IntroVideoOverlay />
      <ToastContainer />
      {splashOverlay}
    </div>
  );
}

export function App() {
  return (
    <StudioProvider>
      <AppInner />
    </StudioProvider>
  );
}

export default App;
