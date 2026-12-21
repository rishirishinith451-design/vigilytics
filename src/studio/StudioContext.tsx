import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_STUDIO_CONFIG, createBlockId, createStarterCustomPage } from './defaults';
import type {
  BuiltinTabId,
  CustomPage,
  NavItemConfig,
  StudioBlock,
  StudioBrand,
  StudioConfig,
  StudioCopy,
  StudioNavLayout,
  StudioTheme,
} from './types';

const STORAGE_KEY_DRAFT = 'vigilytics_studio_draft_v2';
const STORAGE_KEY_PUB = 'vigilytics_studio_published_v2';
const STORAGE_KEY_OWNER = 'vigilytics_owner_studio_unlocked';

function isLocalHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
}

function normalizeNavLayout(raw: unknown): StudioNavLayout {
  if (raw === 'sidebar') return 'sidebar-left';
  if (raw === 'topbar') return 'topbar-inline';
  if (
    raw === 'sidebar-left' ||
    raw === 'sidebar-right' ||
    raw === 'topbar-inline' ||
    raw === 'topbar-below' ||
    raw === 'bottom-dock' ||
    raw === 'hidden'
  ) {
    return raw;
  }
  return 'sidebar-left';
}

function mergeConfig(raw: unknown): StudioConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<StudioConfig>;
  if (!p.theme || !p.brand) return null;
  return {
    version: typeof p.version === 'number' ? p.version : 1,
    updatedAt: p.updatedAt || new Date().toISOString(),
    theme: {
      ...DEFAULT_STUDIO_CONFIG.theme,
      ...p.theme,
    },
    brand: {
      ...DEFAULT_STUDIO_CONFIG.brand,
      ...p.brand,
      navLayout: normalizeNavLayout((p.brand as any).navLayout),
    },
    copy: {
      ...DEFAULT_STUDIO_CONFIG.copy,
      ...(p.copy || {}),
      chatStarters:
        Array.isArray(p.copy?.chatStarters) && p.copy.chatStarters.length > 0
          ? p.copy.chatStarters
          : DEFAULT_STUDIO_CONFIG.copy.chatStarters,
      drugsSubTabs: {
        lookup: { ...DEFAULT_STUDIO_CONFIG.copy.drugsSubTabs.lookup, ...(p.copy?.drugsSubTabs?.lookup || {}) },
        ddi: { ...DEFAULT_STUDIO_CONFIG.copy.drugsSubTabs.ddi, ...(p.copy?.drugsSubTabs?.ddi || {}) },
        errors: { ...DEFAULT_STUDIO_CONFIG.copy.drugsSubTabs.errors, ...(p.copy?.drugsSubTabs?.errors || {}) },
      },
      diseaseSubTabs: {
        disease: { ...DEFAULT_STUDIO_CONFIG.copy.diseaseSubTabs.disease, ...(p.copy?.diseaseSubTabs?.disease || {}) },
        casesheet: { ...DEFAULT_STUDIO_CONFIG.copy.diseaseSubTabs.casesheet, ...(p.copy?.diseaseSubTabs?.casesheet || {}) },
      },
    },
    navItems:
      Array.isArray(p.navItems) && p.navItems.length > 0
        ? p.navItems
        : DEFAULT_STUDIO_CONFIG.navItems,
    customPages: Array.isArray(p.customPages) ? p.customPages : [],
  };
}

function safeLoad(key: string): StudioConfig | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return mergeConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

function detectInitialOwnerMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('studio') === '0' || params.get('preview') === 'user') {
      sessionStorage.removeItem(STORAGE_KEY_OWNER);
      return false;
    }
    if (params.get('studio') === '1' || params.get('edit') === '1') {
      sessionStorage.setItem(STORAGE_KEY_OWNER, '1');
      return true;
    }
    if (sessionStorage.getItem(STORAGE_KEY_OWNER) === '1') return true;
    // Automatically enabled ONLY on localhost / Antigravity workspace
    if (isLocalHost() || import.meta.env.DEV || import.meta.env.VITE_ENABLE_STUDIO === 'true') {
      return true;
    }
  } catch {}
  return false;
}

function buildDynamicThemeCss(config: StudioConfig): string {
  const t = config.theme;
  const isDefaultObsidian =
    t.mode === 'dark' &&
    t.bg.toLowerCase() === '#09090b' &&
    t.bgElevated.toLowerCase() === '#0d0d10' &&
    t.surface.toLowerCase() === '#111113' &&
    t.surfaceHover.toLowerCase() === '#18181b' &&
    t.border.toLowerCase() === '#27272a' &&
    t.ink.toLowerCase() === '#fafafa' &&
    t.inkMuted.toLowerCase() === '#a1a1aa' &&
    t.inkFaint.toLowerCase() === '#71717a' &&
    t.accent.toLowerCase() === '#ffffff' &&
    t.accentInk.toLowerCase() === '#09090b';

  const densityPad =
    t.density === 'compact' ? '0.65rem' : t.density === 'spacious' ? '1.35rem' : '';

  const maxW =
    t.contentWidth === 'compact'
      ? '48rem'
      : t.contentWidth === 'wide'
        ? '80rem'
        : t.contentWidth === 'full'
          ? '100%'
          : '';

  const baseVars = `
:root {
  --bg: ${t.bg};
  --bg-elevated: ${t.bgElevated};
  --surface: ${t.surface};
  --surface-hover: ${t.surfaceHover};
  --border: ${t.border};
  --ink: ${t.ink};
  --ink-secondary: ${t.ink};
  --ink-muted: ${t.inkMuted};
  --ink-faint: ${t.inkFaint};
  --accent: ${t.accent};
  --accent-ink: ${t.accentInk};
  --font-sans: ${t.fontFamily};
  --studio-radius: ${t.radius}px;
}
html {
  font-size: ${t.fontScale}%;
  color-scheme: ${t.mode};
}
html, body, #root {
  background-color: ${t.bg} !important;
  color: ${t.ink} !important;
  font-family: ${t.fontFamily} !important;
}
`;

  const radiusRule =
    t.radius !== 12
      ? `
.mono-card, .mono-card-elevated, [class*="rounded-xl"], [class*="rounded-2xl"] {
  border-radius: ${t.radius}px !important;
}
`
      : '';

  const densityRule = densityPad
    ? `
.mono-card, .mono-card-elevated {
  padding: ${densityPad} !important;
}
`
    : '';

  const widthRule = maxW
    ? `
main .max-w-3xl, main .max-w-5xl, main .max-w-6xl, main .max-w-7xl {
  max-width: ${maxW} !important;
}
`
    : '';

  const colorOverrides = isDefaultObsidian
    ? ''
    : `
/* Custom Studio Theme Overrides */
.bg-\\[\\#09090b\\] { background-color: ${t.bg} !important; }
.bg-\\[\\#0d0d10\\] { background-color: ${t.bgElevated} !important; }
.bg-\\[\\#111113\\], .mono-card { background-color: ${t.surface} !important; border-color: ${t.border} !important; }
.bg-\\[\\#141417\\], .bg-\\[\\#18181b\\], .mono-card-elevated { background-color: ${t.surfaceHover} !important; border-color: ${t.border} !important; }
.border-zinc-900, .border-zinc-800, .border-zinc-800\\/90, .border-zinc-800\\/80, .border-zinc-800\\/70, .border-zinc-700, .divide-zinc-800\\/80 > :not(:first-child) {
  border-color: ${t.border} !important;
}
.text-white, .text-zinc-100, .text-zinc-200 { color: ${t.ink} !important; }
.text-zinc-300, .text-zinc-400 { color: ${t.inkMuted} !important; }
.text-zinc-500, .text-zinc-600 { color: ${t.inkFaint} !important; }
.bg-zinc-900, .bg-zinc-900\\/90, .bg-zinc-800, .bg-zinc-800\\/95 {
  background-color: ${t.surfaceHover} !important;
}
.hover\\:bg-zinc-900:hover, .hover\\:bg-zinc-900\\/90:hover, .hover\\:bg-zinc-800:hover {
  background-color: ${t.surfaceHover} !important;
}
.mono-input {
  background-color: ${t.bg} !important;
  color: ${t.ink} !important;
  border-color: ${t.border} !important;
}
.mono-input::placeholder { color: ${t.inkFaint} !important; }
button.bg-white, a.bg-white, .studio-btn-accent {
  background-color: ${t.accent} !important;
  color: ${t.accentInk} !important;
  border-color: transparent !important;
}
button.bg-white *, a.bg-white *, .studio-btn-accent * {
  color: ${t.accentInk} !important;
}
.aerix-prose { color: ${t.ink} !important; }
.aerix-prose h1, .aerix-prose h2, .aerix-prose h3, .aerix-prose h4, .aerix-prose strong { color: ${t.ink} !important; }
.aerix-prose blockquote, .aerix-prose thead { background-color: ${t.surfaceHover} !important; border-color: ${t.border} !important; }
.aerix-prose td, .aerix-prose th, .aerix-prose .table-wrap, .aerix-prose hr, .aerix-prose code, .aerix-prose pre { border-color: ${t.border} !important; }
.aerix-prose td { color: ${t.inkMuted} !important; }
.aerix-prose pre { background-color: ${t.bgElevated} !important; }

/* Sync Legacy Modules (DDI, Med Errors, ADR, Casesheet) */
.monochrome-legacy-host { color: ${t.ink} !important; }
.monochrome-legacy-host .bg-white,
.monochrome-legacy-host [class*="bg-white/"],
.monochrome-legacy-host .aesthetic-card,
.monochrome-legacy-host .bg-slate-50,
.monochrome-legacy-host .bg-gray-50,
.monochrome-legacy-host .bg-zinc-50 {
  background-color: ${t.surface} !important;
  color: ${t.ink} !important;
}
.monochrome-legacy-host [class*="bg-gradient-to-"],
.monochrome-legacy-host .bg-slate-100,
.monochrome-legacy-host .bg-gray-100,
.monochrome-legacy-host .bg-slate-200,
.monochrome-legacy-host .bg-indigo-50,
.monochrome-legacy-host [class*="bg-indigo-50/"],
.monochrome-legacy-host .bg-blue-50,
.monochrome-legacy-host [class*="bg-blue-50/"],
.monochrome-legacy-host .bg-purple-50,
.monochrome-legacy-host .bg-emerald-50,
.monochrome-legacy-host .bg-teal-50,
.monochrome-legacy-host .bg-amber-50,
.monochrome-legacy-host .bg-rose-50,
.monochrome-legacy-host .bg-red-50,
.monochrome-legacy-host .bg-indigo-100,
.monochrome-legacy-host .bg-blue-100,
.monochrome-legacy-host .bg-emerald-100,
.monochrome-legacy-host .bg-amber-100,
.monochrome-legacy-host .bg-rose-100 {
  background-color: ${t.surfaceHover} !important;
  color: ${t.ink} !important;
}
.monochrome-legacy-host [class*="border-slate-"],
.monochrome-legacy-host [class*="border-gray-"],
.monochrome-legacy-host [class*="border-indigo-"],
.monochrome-legacy-host [class*="border-blue-"],
.monochrome-legacy-host [class*="border-emerald-"],
.monochrome-legacy-host [class*="border-amber-"],
.monochrome-legacy-host [class*="border-rose-"],
.monochrome-legacy-host [class*="border-red-"] {
  border-color: ${t.border} !important;
}
.monochrome-legacy-host .text-slate-900,
.monochrome-legacy-host .text-slate-800,
.monochrome-legacy-host .text-gray-900,
.monochrome-legacy-host .text-black,
.monochrome-legacy-host .text-white,
.monochrome-legacy-host [class*="text-indigo-"],
.monochrome-legacy-host [class*="text-blue-"],
.monochrome-legacy-host [class*="text-emerald-"],
.monochrome-legacy-host [class*="text-rose-"],
.monochrome-legacy-host [class*="text-amber-"] {
  color: ${t.ink} !important;
}
.monochrome-legacy-host .text-slate-700,
.monochrome-legacy-host .text-slate-600,
.monochrome-legacy-host .text-slate-500,
.monochrome-legacy-host .text-gray-600,
.monochrome-legacy-host .text-gray-500 {
  color: ${t.inkMuted} !important;
}
.monochrome-legacy-host input:not([type="checkbox"]):not([type="radio"]),
.monochrome-legacy-host textarea,
.monochrome-legacy-host select {
  background-color: ${t.bg} !important;
  color: ${t.ink} !important;
  -webkit-text-fill-color: ${t.ink} !important;
  border-color: ${t.border} !important;
}
.monochrome-legacy-host button.bg-indigo-600,
.monochrome-legacy-host button.bg-indigo-700,
.monochrome-legacy-host button.bg-blue-600,
.monochrome-legacy-host button.bg-emerald-600,
.monochrome-legacy-host button.bg-teal-600,
.monochrome-legacy-host button.bg-rose-600,
.monochrome-legacy-host button.bg-slate-900,
.monochrome-legacy-host button[class*="bg-gradient-to-"] {
  background-color: ${t.accent} !important;
  color: ${t.accentInk} !important;
  border-color: transparent !important;
}
.monochrome-legacy-host button.bg-indigo-600 *,
.monochrome-legacy-host button.bg-indigo-700 *,
.monochrome-legacy-host button.bg-blue-600 *,
.monochrome-legacy-host button.bg-emerald-600 *,
.monochrome-legacy-host button.bg-teal-600 *,
.monochrome-legacy-host button.bg-rose-600 *,
.monochrome-legacy-host button.bg-slate-900 *,
.monochrome-legacy-host button[class*="bg-gradient-to-"] * {
  color: ${t.accentInk} !important;
}
.studio-panel-root {
  background-color: ${t.bgElevated} !important;
  color: ${t.ink} !important;
  border-color: ${t.border} !important;
}
`;

  const customCssRule = t.customCss?.trim() ? `\n/* User Custom CSS */\n${t.customCss}\n` : '';
  return `${baseVars}${radiusRule}${densityRule}${widthRule}${colorOverrides}${customCssRule}`;
}

export type StudioPanelTab = 'layout' | 'tabs' | 'content' | 'theme' | 'pages' | 'publish';

interface StudioContextValue {
  config: StudioConfig;
  publishedVersion: number;
  hasUnpublishedChanges: boolean;
  isOwnerMode: boolean;
  isLocalWorkspace: boolean;
  previewAsUser: boolean;
  setPreviewAsUser: (val: boolean) => void;
  studioOpen: boolean;
  setStudioOpen: (open: boolean) => void;
  studioTab: StudioPanelTab;
  setStudioTab: (tab: StudioPanelTab) => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  updateTheme: (patch: Partial<StudioTheme>) => void;
  updateBrand: (patch: Partial<StudioBrand>) => void;
  updateCopy: (patch: Partial<StudioCopy>) => void;
  updateDrugsSubTab: (key: 'lookup' | 'ddi' | 'errors', patch: { label?: string; visible?: boolean }) => void;
  updateDiseaseSubTab: (key: 'disease' | 'casesheet', patch: { label?: string; visible?: boolean }) => void;
  updateNavItem: (id: BuiltinTabId, patch: Partial<NavItemConfig>) => void;
  moveNavItem: (id: BuiltinTabId, dir: -1 | 1) => void;
  addCustomPage: (title: string) => CustomPage;
  updateCustomPage: (pageId: string, patch: Partial<Omit<CustomPage, 'blocks'>>) => void;
  deleteCustomPage: (pageId: string) => void;
  addBlock: (pageId: string, type: StudioBlock['type']) => void;
  updateBlock: (pageId: string, blockId: string, patch: Partial<StudioBlock>) => void;
  deleteBlock: (pageId: string, blockId: string) => void;
  duplicateBlock: (pageId: string, blockId: string) => void;
  moveBlock: (pageId: string, blockId: string, dir: -1 | 1) => void;
  publishChanges: () => Promise<{ ok: boolean; savedToServer: boolean; message: string }>;
  resetToDefault: () => void;
  exportJson: () => string;
  importJson: (json: string) => { ok: boolean; error?: string };
  hideEditorForSession: () => void;
  toast: string | null;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export const StudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ownerUnlocked, setOwnerUnlocked] = useState<boolean>(() => detectInitialOwnerMode());
  const [previewAsUser, setPreviewAsUser] = useState(false);
  const [config, setConfig] = useState<StudioConfig>(
    () => safeLoad(STORAGE_KEY_DRAFT) || safeLoad(STORAGE_KEY_PUB) || DEFAULT_STUDIO_CONFIG
  );
  const [published, setPublished] = useState<StudioConfig>(
    () => safeLoad(STORAGE_KEY_PUB) || DEFAULT_STUDIO_CONFIG
  );
  const [past, setPast] = useState<StudioConfig[]>([]);
  const [future, setFuture] = useState<StudioConfig[]>([]);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioPanelTab>('layout');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const isLocalWorkspace = isLocalHost();

  const isOwnerMode = ownerUnlocked && !previewAsUser;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Load published site design from server once on mount (prevents duplicate fetches)
  const fetchedRemoteRef = useRef(false);
  useEffect(() => {
    if (fetchedRemoteRef.current) return;
    fetchedRemoteRef.current = true;
    let cancelled = false;
    fetch('/api/studio/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.config) return;
        const remote = mergeConfig(data.config);
        if (!remote) return;
        setPublished(remote);
        // Non-owners always see the published server design; owners keep newer local draft if present
        if (!ownerUnlocked || !safeLoad(STORAGE_KEY_DRAFT)) {
          setConfig(remote);
        } else {
          const localPub = safeLoad(STORAGE_KEY_PUB);
          if (!localPub || remote.version > localPub.version) {
            setConfig(remote);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Secret keyboard shortcut Ctrl+Shift+E / Cmd+Shift+E to toggle Owner Design Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        if (!ownerUnlocked) {
          const pin = config.brand.adminPin?.trim();
          if (pin) {
            const entered = window.prompt('Enter Owner Design Studio PIN:');
            if (entered !== pin) {
              notify('Incorrect PIN.');
              return;
            }
          }
          try {
            sessionStorage.setItem(STORAGE_KEY_OWNER, '1');
          } catch {}
          setOwnerUnlocked(true);
          setPreviewAsUser(false);
          setStudioOpen(true);
          return;
        }
        if (previewAsUser) {
          setPreviewAsUser(false);
          setStudioOpen(true);
          return;
        }
        setStudioOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ownerUnlocked, previewAsUser, config.brand.adminPin, notify]);

  const commit = useCallback((updater: (prev: StudioConfig) => StudioConfig) => {
    setConfig((prev) => {
      const next = { ...updater(prev), updatedAt: new Date().toISOString() };
      setPast((p) => [...p.slice(-24), prev]);
      setFuture([]);
      return next;
    });
  }, []);

  // Persist draft locally only for owner
  useEffect(() => {
    if (!ownerUnlocked) return;
    try {
      localStorage.setItem(STORAGE_KEY_DRAFT, JSON.stringify(config));
    } catch {}
  }, [config, ownerUnlocked]);

  // Inject live CSS variables & theme rules for everyone
  useEffect(() => {
    let styleEl = document.getElementById('vigilytics-studio-theme') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'vigilytics-studio-theme';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDynamicThemeCss(config);
    document.documentElement.setAttribute('data-studio-theme', config.theme.mode);
    document.title = `${config.brand.siteName} — ${config.brand.tagline}`;
  }, [config]);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [config, ...f.slice(0, 24)]);
      setConfig(previous);
      return p.slice(0, -1);
    });
  }, [config]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-24), config]);
      setConfig(next);
      return f.slice(1);
    });
  }, [config]);

  const updateTheme = useCallback(
    (patch: Partial<StudioTheme>) => commit((prev) => ({ ...prev, theme: { ...prev.theme, ...patch } })),
    [commit]
  );

  const updateBrand = useCallback(
    (patch: Partial<StudioBrand>) => commit((prev) => ({ ...prev, brand: { ...prev.brand, ...patch } })),
    [commit]
  );

  const updateCopy = useCallback(
    (patch: Partial<StudioCopy>) => commit((prev) => ({ ...prev, copy: { ...prev.copy, ...patch } })),
    [commit]
  );

  const updateDrugsSubTab = useCallback(
    (key: 'lookup' | 'ddi' | 'errors', patch: { label?: string; visible?: boolean }) =>
      commit((prev) => ({
        ...prev,
        copy: {
          ...prev.copy,
          drugsSubTabs: {
            ...prev.copy.drugsSubTabs,
            [key]: { ...prev.copy.drugsSubTabs[key], ...patch },
          },
        },
      })),
    [commit]
  );

  const updateDiseaseSubTab = useCallback(
    (key: 'disease' | 'casesheet', patch: { label?: string; visible?: boolean }) =>
      commit((prev) => ({
        ...prev,
        copy: {
          ...prev.copy,
          diseaseSubTabs: {
            ...prev.copy.diseaseSubTabs,
            [key]: { ...prev.copy.diseaseSubTabs[key], ...patch },
          },
        },
      })),
    [commit]
  );

  const updateNavItem = useCallback(
    (id: BuiltinTabId, patch: Partial<NavItemConfig>) =>
      commit((prev) => ({
        ...prev,
        navItems: prev.navItems.map((n) => (n.id === id ? { ...n, ...patch } : n)),
      })),
    [commit]
  );

  const moveNavItem = useCallback(
    (id: BuiltinTabId, dir: -1 | 1) =>
      commit((prev) => {
        const idx = prev.navItems.findIndex((n) => n.id === id);
        if (idx === -1) return prev;
        const swap = idx + dir;
        if (swap < 0 || swap >= prev.navItems.length) return prev;
        const next = [...prev.navItems];
        [next[idx], next[swap]] = [next[swap], next[idx]];
        return { ...prev, navItems: next };
      }),
    [commit]
  );

  const addCustomPage = useCallback(
    (title: string) => {
      const clean = title.trim() || 'Custom Page';
      const baseSlug = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
      const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 5)}`;
      const page = createStarterCustomPage(clean, slug);
      commit((prev) => ({ ...prev, customPages: [...prev.customPages, page] }));
      notify(`Created page "${clean}"`);
      return page;
    },
    [commit, notify]
  );

  const updateCustomPage = useCallback(
    (pageId: string, patch: Partial<Omit<CustomPage, 'blocks'>>) =>
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
      })),
    [commit]
  );

  const deleteCustomPage = useCallback(
    (pageId: string) => {
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.filter((p) => p.id !== pageId),
      }));
      notify('Page deleted');
    },
    [commit, notify]
  );

  const addBlock = useCallback(
    (pageId: string, type: StudioBlock['type']) => {
      const newBlock: StudioBlock = (() => {
        switch (type) {
          case 'hero':
            return {
              id: createBlockId('hero'),
              type,
              visible: true,
              heading: 'Hero Headline',
              subheading: 'Describe your clinical workspace, department, or quick workflow.',
              ctaLabel: 'Explore',
              ctaTarget: 'tab:drugs',
            };
          case 'cards':
            return {
              id: createBlockId('cards'),
              type,
              visible: true,
              heading: 'Quick Access Cards',
              columns: 3,
              cards: [
                { id: createBlockId('c'), title: 'Card 1', description: 'Short clinical summary', target: 'tab:drugs' },
                { id: createBlockId('c'), title: 'Card 2', description: 'Short clinical summary', target: 'tab:adr' },
              ],
            };
          case 'richtext':
            return {
              id: createBlockId('txt'),
              type,
              visible: true,
              heading: 'Clinical Notes / Section',
              body: 'Write ward protocols, department reminders, contact details, or SOP instructions here.',
            };
          case 'callout':
            return {
              id: createBlockId('cal'),
              type,
              visible: true,
              tone: 'warning',
              heading: 'Important Safety Alert',
              body: 'Highlight urgent formulary notices, LASA pairs, or reporting deadlines.',
            };
          case 'faq':
            return {
              id: createBlockId('faq'),
              type,
              visible: true,
              heading: 'Frequently Asked Questions',
              faqs: [
                {
                  id: createBlockId('q'),
                  question: 'How do I report an ADR?',
                  answer: 'Open the ADR tab and complete the Naranjo & WHO-UMC assessment.',
                },
              ],
            };
          case 'links':
            return {
              id: createBlockId('lnk'),
              type,
              visible: true,
              heading: 'Helpful Resources',
              links: [
                { id: createBlockId('l'), label: 'WHO VigiAccess', subtitle: 'Global ADR database', target: 'https://www.vigiaccess.org' },
                { id: createBlockId('l'), label: 'PvPI IPC India', subtitle: 'National pharmacovigilance', target: 'https://www.ipc.gov.in' },
              ],
            };
          case 'spacer':
          default:
            return { id: createBlockId('spc'), type: 'spacer', visible: true, heightPx: 32 };
        }
      })();
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) =>
          p.id === pageId ? { ...p, blocks: [...p.blocks, newBlock] } : p
        ),
      }));
    },
    [commit]
  );

  const updateBlock = useCallback(
    (pageId: string, blockId: string, patch: Partial<StudioBlock>) =>
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) =>
          p.id === pageId
            ? { ...p, blocks: p.blocks.map((b) => (b.id === blockId ? { ...b, ...patch } : b)) }
            : p
        ),
      })),
    [commit]
  );

  const deleteBlock = useCallback(
    (pageId: string, blockId: string) =>
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) =>
          p.id === pageId ? { ...p, blocks: p.blocks.filter((b) => b.id !== blockId) } : p
        ),
      })),
    [commit]
  );

  const duplicateBlock = useCallback(
    (pageId: string, blockId: string) =>
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) => {
          if (p.id !== pageId) return p;
          const idx = p.blocks.findIndex((b) => b.id === blockId);
          if (idx === -1) return p;
          const clone: StudioBlock = JSON.parse(JSON.stringify(p.blocks[idx]));
          clone.id = createBlockId(clone.type);
          const next = [...p.blocks];
          next.splice(idx + 1, 0, clone);
          return { ...p, blocks: next };
        }),
      })),
    [commit]
  );

  const moveBlock = useCallback(
    (pageId: string, blockId: string, dir: -1 | 1) =>
      commit((prev) => ({
        ...prev,
        customPages: prev.customPages.map((p) => {
          if (p.id !== pageId) return p;
          const idx = p.blocks.findIndex((b) => b.id === blockId);
          const swap = idx + dir;
          if (idx === -1 || swap < 0 || swap >= p.blocks.length) return p;
          const next = [...p.blocks];
          [next[idx], next[swap]] = [next[swap], next[idx]];
          return { ...p, blocks: next };
        }),
      })),
    [commit]
  );

  const publishChanges = useCallback(async (): Promise<{
    ok: boolean;
    savedToServer: boolean;
    message: string;
  }> => {
    const next: StudioConfig = {
      ...config,
      version: published.version + 1,
      updatedAt: new Date().toISOString(),
    };
    setConfig(next);
    setPublished(next);
    try {
      localStorage.setItem(STORAGE_KEY_PUB, JSON.stringify(next));
      localStorage.setItem(STORAGE_KEY_DRAFT, JSON.stringify(next));
    } catch {}

    try {
      const res = await fetch('/api/studio/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: next }),
      });
      if (res.ok) {
        const msg = `Published v${next.version} to live site (data/site-design.json)`;
        notify(msg);
        return { ok: true, savedToServer: true, message: msg };
      }
    } catch {}
    const msg = `Saved v${next.version} locally in this browser`;
    notify(msg);
    return { ok: true, savedToServer: false, message: msg };
  }, [config, published.version, notify]);

  const resetToDefault = useCallback(() => {
    const reset = {
      ...DEFAULT_STUDIO_CONFIG,
      version: published.version + 1,
      updatedAt: new Date().toISOString(),
    };
    commit(() => reset);
    setPublished(reset);
    try {
      localStorage.setItem(STORAGE_KEY_PUB, JSON.stringify(reset));
    } catch {}
    notify('Reset to default Obsidian monochrome design');
  }, [commit, published.version, notify]);

  const exportJson = useCallback(() => JSON.stringify(config, null, 2), [config]);

  const importJson = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      try {
        const merged = mergeConfig(JSON.parse(raw));
        if (!merged) return { ok: false, error: 'Invalid design JSON (missing theme or brand).' };
        commit(() => ({ ...merged, updatedAt: new Date().toISOString() }));
        notify('Imported design successfully');
        return { ok: true };
      } catch (e: any) {
        return { ok: false, error: e?.message || 'Could not parse JSON.' };
      }
    },
    [commit, notify]
  );

  const hideEditorForSession = useCallback(() => {
    setStudioOpen(false);
    setPreviewAsUser(true);
    notify('Previewing exact user view (press Ctrl+Shift+E to reopen editor)');
  }, [notify]);

  const hasUnpublishedChanges = useMemo(
    () =>
      JSON.stringify({ ...config, updatedAt: '' }) !==
      JSON.stringify({ ...published, updatedAt: '' }),
    [config, published]
  );

  const value = useMemo<StudioContextValue>(
    () => ({
      config,
      publishedVersion: published.version,
      hasUnpublishedChanges,
      isOwnerMode,
      isLocalWorkspace,
      previewAsUser,
      setPreviewAsUser,
      studioOpen,
      setStudioOpen,
      studioTab,
      setStudioTab,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      undo,
      redo,
      updateTheme,
      updateBrand,
      updateCopy,
      updateDrugsSubTab,
      updateDiseaseSubTab,
      updateNavItem,
      moveNavItem,
      addCustomPage,
      updateCustomPage,
      deleteCustomPage,
      addBlock,
      updateBlock,
      deleteBlock,
      duplicateBlock,
      moveBlock,
      publishChanges,
      resetToDefault,
      exportJson,
      importJson,
      hideEditorForSession,
      toast,
    }),
    [
      config,
      published.version,
      hasUnpublishedChanges,
      isOwnerMode,
      isLocalWorkspace,
      previewAsUser,
      studioOpen,
      studioTab,
      past.length,
      future.length,
      undo,
      redo,
      updateTheme,
      updateBrand,
      updateCopy,
      updateDrugsSubTab,
      updateDiseaseSubTab,
      updateNavItem,
      moveNavItem,
      addCustomPage,
      updateCustomPage,
      deleteCustomPage,
      addBlock,
      updateBlock,
      deleteBlock,
      duplicateBlock,
      moveBlock,
      publishChanges,
      resetToDefault,
      exportJson,
      importJson,
      hideEditorForSession,
      toast,
    ]
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
};

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used inside StudioProvider');
  return ctx;
}
