import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  LayoutTemplate,
  ListChecks,
  Lock,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { useStudio, type StudioPanelTab } from './StudioContext';
import { FONT_OPTIONS, THEME_PRESETS, createBlockId } from './defaults';
import type {
  BlockType,
  StudioBlock,
  StudioChatBarPlacement,
  StudioNavAlign,
  StudioNavLayout,
  StudioSearchPlacement,
  StudioSearchTarget,
  StudioSidebarWidth,
  StudioSubTabAlign,
  StudioTabStyle,
} from './types';

interface DesignStudioPanelProps {
  onNavigateTarget: (target: string) => void;
}

const BLOCK_TYPES: Array<{ type: BlockType; label: string }> = [
  { type: 'hero', label: 'Hero Banner' },
  { type: 'cards', label: 'Cards Grid' },
  { type: 'richtext', label: 'Text / Notes' },
  { type: 'callout', label: 'Safety Callout' },
  { type: 'faq', label: 'FAQ Accordion' },
  { type: 'links', label: 'Quick Links' },
  { type: 'spacer', label: 'Spacer' },
];

const TARGET_PRESETS = [
  { label: 'Chat (AI)', value: 'tab:chat' },
  { label: 'Disease Ref', value: 'tab:disease' },
  { label: 'Case-Sheet', value: 'tab:disease:casesheet' },
  { label: 'Drug Lookup', value: 'tab:drugs:lookup' },
  { label: 'DDI Checker', value: 'tab:drugs:ddi' },
  { label: 'Med Errors', value: 'tab:drugs:errors' },
  { label: 'ADR Studio', value: 'tab:adr' },
  { label: 'History', value: 'tab:history' },
  { label: 'Settings', value: 'tab:settings' },
];

const NAV_LAYOUT_OPTIONS: Array<{ id: StudioNavLayout; label: string; desc: string }> = [
  { id: 'sidebar-left', label: 'Left Sidebar', desc: 'Original zip layout' },
  { id: 'sidebar-right', label: 'Right Sidebar', desc: 'Tabs on right side' },
  { id: 'topbar-inline', label: 'Top Inline', desc: 'Inside header bar' },
  { id: 'topbar-below', label: 'Top Row 2', desc: 'Dedicated tab bar below header' },
  { id: 'bottom-dock', label: 'Bottom Dock', desc: 'Floating dock at bottom' },
  { id: 'hidden', label: 'Minimal / Hidden', desc: 'Hide nav bar (use menu)' },
];

export const DesignStudioPanel: React.FC<DesignStudioPanelProps> = ({ onNavigateTarget }) => {
  const {
    config,
    publishedVersion,
    hasUnpublishedChanges,
    isOwnerMode,
    isLocalWorkspace,
    studioOpen,
    setStudioOpen,
    studioTab,
    setStudioTab,
    canUndo,
    canRedo,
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
  } = useStudio();

  const [newPageTitle, setNewPageTitle] = useState('');
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [newStarter, setNewStarter] = useState('');
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  if (!isOwnerMode || !studioOpen) return null;

  const activePage =
    config.customPages.find((p) => p.id === selectedPageId) || config.customPages[0] || null;
  const t = config.theme;
  const b = config.brand;
  const c = config.copy;

  const handlePublish = async () => {
    setPublishing(true);
    await publishChanges();
    setPublishing(false);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vigilytics-design-v${config.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = () => {
    const res = importJson(importText);
    setImportStatus(res.ok ? 'Imported design successfully.' : res.error || 'Import failed.');
    if (res.ok) setImportText('');
  };

  const renderBlockEditor = (pageId: string, block: StudioBlock) => (
    <div className="space-y-2.5 pt-2.5 border-t border-zinc-800">
      {(block.type === 'hero' ||
        block.type === 'cards' ||
        block.type === 'richtext' ||
        block.type === 'callout' ||
        block.type === 'faq' ||
        block.type === 'links') && (
        <label className="block space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">Heading</span>
          <input
            type="text"
            value={block.heading || ''}
            onChange={(e) => updateBlock(pageId, block.id, { heading: e.target.value })}
            className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
          />
        </label>
      )}

      {block.type === 'hero' && (
        <>
          <label className="block space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500">Subheading</span>
            <textarea
              rows={2}
              value={block.subheading || ''}
              onChange={(e) => updateBlock(pageId, block.id, { subheading: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs resize-y"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">Button Label</span>
              <input
                type="text"
                value={block.ctaLabel || ''}
                onChange={(e) => updateBlock(pageId, block.id, { ctaLabel: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">Button Target</span>
              <select
                value={block.ctaTarget || 'tab:drugs'}
                onChange={(e) => updateBlock(pageId, block.id, { ctaTarget: e.target.value })}
                className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
              >
                {TARGET_PRESETS.map((tp) => (
                  <option key={tp.value} value={tp.value}>{tp.label}</option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {(block.type === 'richtext' || block.type === 'callout') && (
        <label className="block space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">Body Text</span>
          <textarea
            rows={3}
            value={block.body || ''}
            onChange={(e) => updateBlock(pageId, block.id, { body: e.target.value })}
            className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs resize-y"
          />
        </label>
      )}

      {block.type === 'cards' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500">Columns</span>
            <div className="flex gap-1">
              {([2, 3, 4] as const).map((col) => (
                <button
                  key={col}
                  type="button"
                  onClick={() => updateBlock(pageId, block.id, { columns: col })}
                  className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                    (block.columns || 3) === col ? 'studio-btn-accent font-semibold' : 'border-zinc-700 text-zinc-400'
                  }`}
                >
                  {col}
                </button>
              ))}
            </div>
          </div>
          {(block.cards || []).map((crd, idx) => (
            <div key={crd.id} className="p-2 rounded-lg border border-zinc-800 space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  value={crd.title}
                  onChange={(e) => {
                    const next = [...(block.cards || [])];
                    next[idx] = { ...crd, title: e.target.value };
                    updateBlock(pageId, block.id, { cards: next });
                  }}
                  placeholder="Card title"
                  className="flex-1 px-2 py-1 rounded mono-input text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateBlock(pageId, block.id, {
                      cards: (block.cards || []).filter((x) => x.id !== crd.id),
                    })
                  }
                  className="p-1 text-zinc-500 hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={crd.description}
                onChange={(e) => {
                  const next = [...(block.cards || [])];
                  next[idx] = { ...crd, description: e.target.value };
                  updateBlock(pageId, block.id, { cards: next });
                }}
                placeholder="Description"
                className="w-full px-2 py-1 rounded mono-input text-xs"
              />
              <select
                value={crd.target || 'tab:drugs'}
                onChange={(e) => {
                  const next = [...(block.cards || [])];
                  next[idx] = { ...crd, target: e.target.value };
                  updateBlock(pageId, block.id, { cards: next });
                }}
                className="w-full px-2 py-1 rounded mono-input text-xs"
              >
                {TARGET_PRESETS.map((tp) => (
                  <option key={tp.value} value={tp.value}>Link: {tp.label}</option>
                ))}
              </select>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              updateBlock(pageId, block.id, {
                cards: [
                  ...(block.cards || []),
                  { id: createBlockId('c'), title: 'New Card', description: 'Short summary', target: 'tab:drugs' },
                ],
              })
            }
            className="w-full py-1.5 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            + Add Card
          </button>
        </div>
      )}

      {block.type === 'faq' && (
        <div className="space-y-2">
          {(block.faqs || []).map((f, idx) => (
            <div key={f.id} className="p-2 rounded-lg border border-zinc-800 space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  value={f.question}
                  onChange={(e) => {
                    const next = [...(block.faqs || [])];
                    next[idx] = { ...f, question: e.target.value };
                    updateBlock(pageId, block.id, { faqs: next });
                  }}
                  placeholder="Question"
                  className="flex-1 px-2 py-1 rounded mono-input text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateBlock(pageId, block.id, {
                      faqs: (block.faqs || []).filter((x) => x.id !== f.id),
                    })
                  }
                  className="p-1 text-zinc-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <textarea
                rows={2}
                value={f.answer}
                onChange={(e) => {
                  const next = [...(block.faqs || [])];
                  next[idx] = { ...f, answer: e.target.value };
                  updateBlock(pageId, block.id, { faqs: next });
                }}
                className="w-full px-2 py-1 rounded mono-input text-xs"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              updateBlock(pageId, block.id, {
                faqs: [...(block.faqs || []), { id: createBlockId('q'), question: 'New question?', answer: 'Answer.' }],
              })
            }
            className="w-full py-1.5 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            + Add FAQ
          </button>
        </div>
      )}

      {block.type === 'links' && (
        <div className="space-y-2">
          {(block.links || []).map((l, idx) => (
            <div key={l.id} className="p-2 rounded-lg border border-zinc-800 space-y-1.5">
              <div className="flex gap-1">
                <input
                  type="text"
                  value={l.label}
                  onChange={(e) => {
                    const next = [...(block.links || [])];
                    next[idx] = { ...l, label: e.target.value };
                    updateBlock(pageId, block.id, { links: next });
                  }}
                  className="flex-1 px-2 py-1 rounded mono-input text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateBlock(pageId, block.id, {
                      links: (block.links || []).filter((x) => x.id !== l.id),
                    })
                  }
                  className="p-1 text-zinc-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                value={l.target}
                onChange={(e) => {
                  const next = [...(block.links || [])];
                  next[idx] = { ...l, target: e.target.value };
                  updateBlock(pageId, block.id, { links: next });
                }}
                className="w-full px-2 py-1 rounded mono-input text-xs"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              updateBlock(pageId, block.id, {
                links: [...(block.links || []), { id: createBlockId('l'), label: 'New Link', target: 'https://' }],
              })
            }
            className="w-full py-1.5 rounded-lg border border-dashed border-zinc-700 text-xs text-zinc-400 hover:text-white cursor-pointer"
          >
            + Add Link
          </button>
        </div>
      )}

      {block.type === 'spacer' && (
        <label className="block space-y-1">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">Height ({block.heightPx || 32}px)</span>
          <input
            type="range"
            min={12}
            max={120}
            value={block.heightPx || 32}
            onChange={(e) => updateBlock(pageId, block.id, { heightPx: Number(e.target.value) })}
            className="w-full"
          />
        </label>
      )}
    </div>
  );

  const PANEL_TABS: Array<{ id: StudioPanelTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'layout', label: 'Layout', icon: SlidersHorizontal },
    { id: 'tabs', label: 'Tabs', icon: ListChecks },
    { id: 'content', label: 'Copy', icon: Type },
    { id: 'theme', label: 'Theme', icon: Palette },
    { id: 'pages', label: 'Pages', icon: LayoutTemplate },
    { id: 'publish', label: 'Save', icon: Save },
  ];

  return (
    <aside
      aria-label="Owner Design Studio"
      className="studio-panel-root fixed inset-y-0 right-0 z-[70] w-full sm:w-[410px] flex flex-col bg-[#0d0d10] border-l border-zinc-800 shadow-2xl"
    >
      {/* Top Bar */}
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Lock className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white truncate">Owner Site Editor</div>
            <div className="text-[10px] text-zinc-500">
              {isLocalWorkspace ? 'Antigravity only · Hidden from users' : 'Owner session'} · v{publishedVersion}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={hideEditorForSession}
            title="Preview exact user view (Ctrl+Shift+E to return)"
            className="px-2 py-1 rounded-lg border border-zinc-700 text-[10px] font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            User View
          </button>
          <button type="button" onClick={undo} disabled={!canUndo} title="Undo" className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer">
            <Undo2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={redo} disabled={!canRedo} title="Redo" className="p-1.5 rounded-lg text-zinc-400 hover:text-white disabled:opacity-30 cursor-pointer">
            <Redo2 className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => setStudioOpen(false)} title="Close Editor" className="p-1.5 rounded-lg text-zinc-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 6 Studio Tabs */}
      <div className="grid grid-cols-6 border-b border-zinc-800 shrink-0 text-[10px] font-medium">
        {PANEL_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = studioTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStudioTab(tab.id)}
              className={`py-2 flex flex-col items-center gap-1 border-b-2 transition cursor-pointer ${
                active ? 'border-zinc-100 text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
              style={active ? { borderColor: t.accent } : undefined}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 text-xs">
        {/* TAB 1: FULL INTERFACE LAYOUT, TABS BAR & SEARCH BAR PLACEMENT */}
        {studioTab === 'layout' && (
          <>
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Tabs Bar Placement
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {NAV_LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateBrand({ navLayout: opt.id })}
                    className={`p-2.5 rounded-xl border text-left cursor-pointer transition ${
                      b.navLayout === opt.id ? 'studio-btn-accent font-semibold' : 'border-zinc-800 text-zinc-300 hover:border-zinc-600'
                    }`}
                    style={b.navLayout === opt.id ? { backgroundColor: t.accent, color: t.accentInk } : undefined}
                  >
                    <div className="text-[11px] font-semibold">{opt.label}</div>
                    <div className="text-[10px] opacity-75">{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-zinc-800">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Tab Alignment</span>
                <select
                  value={b.navAlign}
                  onChange={(e) => updateBrand({ navAlign: e.target.value as StudioNavAlign })}
                  className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                >
                  <option value="start">Start / Left</option>
                  <option value="center">Center</option>
                  <option value="end">End / Right</option>
                  <option value="stretch">Stretch Full</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Tab Style</span>
                <select
                  value={b.tabStyle}
                  onChange={(e) => updateBrand({ tabStyle: e.target.value as StudioTabStyle })}
                  className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                >
                  <option value="filled">Filled Highlight</option>
                  <option value="pills">Rounded Pills</option>
                  <option value="underline">Underline Bar</option>
                  <option value="icons">Icons Only</option>
                  <option value="icon-label">Icons + Labels</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Sidebar Width</span>
                <select
                  value={b.sidebarWidth}
                  onChange={(e) => updateBrand({ sidebarWidth: e.target.value as StudioSidebarWidth })}
                  className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                >
                  <option value="compact">Compact (192px)</option>
                  <option value="normal">Normal (224px)</option>
                  <option value="wide">Wide (264px)</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">Content Width</span>
                <select
                  value={t.contentWidth}
                  onChange={(e) => updateTheme({ contentWidth: e.target.value as typeof t.contentWidth })}
                  className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                >
                  <option value="compact">Narrow (768px)</option>
                  <option value="standard">Standard (1024px)</option>
                  <option value="wide">Wide (1280px)</option>
                  <option value="full">Full Width</option>
                </select>
              </label>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-zinc-800">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Search Bar Placement
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] text-zinc-400">Global Header Search</span>
                  <select
                    value={b.headerSearchPlacement}
                    onChange={(e) => updateBrand({ headerSearchPlacement: e.target.value as StudioSearchPlacement })}
                    className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                  >
                    <option value="hidden">Hidden</option>
                    <option value="center">Header Center</option>
                    <option value="right">Header Right</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] text-zinc-400">Search Action</span>
                  <select
                    value={b.headerSearchTarget}
                    onChange={(e) => updateBrand({ headerSearchTarget: e.target.value as StudioSearchTarget })}
                    className="w-full px-2 py-1.5 rounded-lg mono-input text-xs"
                  >
                    <option value="drugs">Drug Lookup</option>
                    <option value="disease">Disease Search</option>
                    <option value="chat">Ask AI Chat</option>
                  </select>
                </label>
              </div>

              {b.headerSearchPlacement !== 'hidden' && (
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={b.headerSearchPlaceholder}
                    onChange={(e) => updateBrand({ headerSearchPlaceholder: e.target.value })}
                    placeholder="Placeholder..."
                    className="col-span-2 px-2.5 py-1.5 rounded-lg mono-input text-xs"
                  />
                  <select
                    value={b.headerSearchShape}
                    onChange={(e) => updateBrand({ headerSearchShape: e.target.value as 'rounded' | 'pill' })}
                    className="px-2 py-1.5 rounded-lg mono-input text-xs"
                  >
                    <option value="pill">Pill</option>
                    <option value="rounded">Box</option>
                  </select>
                </div>
              )}

              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] text-zinc-400">Chat Prompt Bar Position</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['bottom', 'center', 'top'] as StudioChatBarPlacement[]).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => updateBrand({ chatBarPlacement: pos })}
                      className={`py-1.5 rounded-lg border text-xs capitalize cursor-pointer ${
                        b.chatBarPlacement === pos ? 'studio-btn-accent font-semibold' : 'border-zinc-800 text-zinc-400'
                      }`}
                      style={b.chatBarPlacement === pos ? { backgroundColor: t.accent, color: t.accentInk } : undefined}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Show / Hide Interface Parts
              </div>
              {(
                [
                  ['showHeaderTitle', 'Header Page Title'],
                  ['showHeaderAvatar', 'Header User Avatar'],
                  ['showSidebarBrand', 'Sidebar Brand Name'],
                  ['showSidebarToggle', 'Sidebar Collapse Button'],
                  ['showSidebarProfile', 'Sidebar User Profile Card'],
                  ['bannerEnabled', 'Top Disclaimer Banner'],
                  ['footerEnabled', 'Bottom Footer Bar'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between py-0.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-300">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(b[key])}
                    onChange={(e) => updateBrand({ [key]: e.target.checked })}
                  />
                </label>
              ))}
            </div>
          </>
        )}

        {/* TAB 2: MANAGE MAIN TABS & SUB-TABS */}
        {studioTab === 'tabs' && (
          <>
            <div className="space-y-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Default Landing Tab (First Open)
              </span>
              <select
                value={b.defaultTab}
                onChange={(e) => updateBrand({ defaultTab: e.target.value })}
                className="w-full px-2.5 py-2 rounded-lg mono-input text-xs"
              >
                {config.navItems.map((n) => (
                  <option key={n.id} value={n.id}>{n.label} ({n.title})</option>
                ))}
                {config.customPages.map((pg) => (
                  <option key={pg.id} value={`page:${pg.slug}`}>Custom Page: {pg.title}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Main Navigation Tabs (Rename · Reorder · Hide)
              </span>
              {config.navItems.map((item, idx) => (
                <div key={item.id} className="p-2.5 rounded-xl border border-zinc-800 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono text-zinc-500 w-12 shrink-0 uppercase">{item.id}</span>
                    <input
                      type="text"
                      value={item.label}
                      onChange={(e) => updateNavItem(item.id, { label: e.target.value })}
                      placeholder="Tab label"
                      className="flex-1 min-w-0 px-2 py-1 rounded mono-input text-xs"
                    />
                    <button type="button" onClick={() => moveNavItem(item.id, -1)} disabled={idx === 0} className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => moveNavItem(item.id, 1)} disabled={idx === config.navItems.length - 1} className="p-1 text-zinc-400 hover:text-white disabled:opacity-25 cursor-pointer">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => updateNavItem(item.id, { visible: !item.visible })} className="p-1 text-zinc-400 hover:text-white cursor-pointer" title={item.visible ? 'Hide/Remove Tab' : 'Show Tab'}>
                      {item.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-rose-400" />}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => updateNavItem(item.id, { title: e.target.value })}
                    placeholder="Header page title"
                    className="w-full px-2 py-1 rounded mono-input text-[11px]"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Drugs Sub-Tabs
                </span>
                <select
                  value={c.drugsSubTabAlign}
                  onChange={(e) => updateCopy({ drugsSubTabAlign: e.target.value as StudioSubTabAlign })}
                  className="px-2 py-0.5 rounded mono-input text-[10px]"
                >
                  <option value="start">Left</option>
                  <option value="center">Center</option>
                  <option value="stretch">Stretch</option>
                </select>
              </div>
              {(['lookup', 'ddi', 'errors'] as const).map((k) => (
                <div key={k} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={c.drugsSubTabs[k].label}
                    onChange={(e) => updateDrugsSubTab(k, { label: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded-lg mono-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => updateDrugsSubTab(k, { visible: !c.drugsSubTabs[k].visible })}
                    className="p-1.5 rounded border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {c.drugsSubTabs[k].visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-rose-400" />}
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Disease Sub-Tabs
                </span>
                <select
                  value={c.diseaseSubTabAlign}
                  onChange={(e) => updateCopy({ diseaseSubTabAlign: e.target.value as StudioSubTabAlign })}
                  className="px-2 py-0.5 rounded mono-input text-[10px]"
                >
                  <option value="start">Left</option>
                  <option value="center">Center</option>
                  <option value="stretch">Stretch</option>
                </select>
              </div>
              {(['disease', 'casesheet'] as const).map((k) => (
                <div key={k} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={c.diseaseSubTabs[k].label}
                    onChange={(e) => updateDiseaseSubTab(k, { label: e.target.value })}
                    className="flex-1 px-2.5 py-1.5 rounded-lg mono-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => updateDiseaseSubTab(k, { visible: !c.diseaseSubTabs[k].visible })}
                    className="p-1.5 rounded border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {c.diseaseSubTabs[k].visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-rose-400" />}
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {/* TAB 3: EDIT ALL INTERFACE TEXT / MATTER LIVE */}
        {studioTab === 'content' && (
          <>
            <div className="space-y-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Brand, Banner &amp; Footer
              </span>
              <input
                type="text"
                value={b.siteName}
                onChange={(e) => updateBrand({ siteName: e.target.value })}
                placeholder="Site Name"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <input
                type="text"
                value={b.tagline}
                onChange={(e) => updateBrand({ tagline: e.target.value })}
                placeholder="Tagline"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <textarea
                rows={2}
                value={b.bannerText}
                onChange={(e) => updateBrand({ bannerText: e.target.value })}
                placeholder="Top disclaimer banner text..."
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <input
                type="text"
                value={b.footerText}
                onChange={(e) => updateBrand({ footerText: e.target.value })}
                placeholder="Footer text..."
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Chat Screen Matter
              </span>
              <input
                type="text"
                value={c.chatHeadline}
                onChange={(e) => updateCopy({ chatHeadline: e.target.value })}
                placeholder="Main greeting headline"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <textarea
                rows={2}
                value={c.chatSubtitle}
                onChange={(e) => updateCopy({ chatSubtitle: e.target.value })}
                placeholder="Chat subtitle"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <input
                type="text"
                value={c.chatPlaceholder}
                onChange={(e) => updateCopy({ chatPlaceholder: e.target.value })}
                placeholder="Chat input placeholder"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <div className="space-y-1.5 pt-1">
                <span className="text-[10px] text-zinc-400">Quick Starter Prompts</span>
                {c.chatStarters.map((sp, i) => (
                  <div key={i} className="flex gap-1">
                    <input
                      type="text"
                      value={sp}
                      onChange={(e) => {
                        const next = [...c.chatStarters];
                        next[i] = e.target.value;
                        updateCopy({ chatStarters: next });
                      }}
                      className="flex-1 px-2 py-1 rounded mono-input text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => updateCopy({ chatStarters: c.chatStarters.filter((_, idx) => idx !== i) })}
                      className="p-1 text-zinc-500 hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={newStarter}
                    onChange={(e) => setNewStarter(e.target.value)}
                    placeholder="Add new starter prompt..."
                    className="flex-1 px-2 py-1 rounded mono-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newStarter.trim()) return;
                      updateCopy({ chatStarters: [...c.chatStarters, newStarter.trim()] });
                      setNewStarter('');
                    }}
                    className="px-2.5 py-1 rounded border border-zinc-700 text-xs text-zinc-200 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Drugs Screen Matter
              </span>
              <input
                type="text"
                value={c.drugsHeading}
                onChange={(e) => updateCopy({ drugsHeading: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <textarea
                rows={2}
                value={c.drugsSubtitle}
                onChange={(e) => updateCopy({ drugsSubtitle: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <input
                type="text"
                value={c.drugsPlaceholder}
                onChange={(e) => updateCopy({ drugsPlaceholder: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Disease Screen Matter
              </span>
              <input
                type="text"
                value={c.diseaseHeading}
                onChange={(e) => updateCopy({ diseaseHeading: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <textarea
                rows={2}
                value={c.diseaseSubtitle}
                onChange={(e) => updateCopy({ diseaseSubtitle: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <input
                type="text"
                value={c.diseasePlaceholder}
                onChange={(e) => updateCopy({ diseasePlaceholder: e.target.value })}
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
            </div>
          </>
        )}

        {/* TAB 4: THEME, COLORS, TYPOGRAPHY & CUSTOM CSS */}
        {studioTab === 'theme' && (
          <>
            <div className="grid grid-cols-2 gap-2">
              {THEME_PRESETS.map((preset) => {
                const selected = t.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateTheme({ ...preset.theme })}
                    className={`p-2 rounded-xl border text-left cursor-pointer ${
                      selected ? 'border-zinc-200 ring-1 ring-zinc-400' : 'border-zinc-800 hover:border-zinc-600'
                    }`}
                    style={selected ? { borderColor: t.accent } : undefined}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-500/40" style={{ backgroundColor: preset.theme.bg }} />
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-500/40" style={{ backgroundColor: preset.theme.surface }} />
                      <span className="w-3.5 h-3.5 rounded-full border border-zinc-500/40" style={{ backgroundColor: preset.theme.accent }} />
                    </div>
                    <div className="text-[11px] font-semibold text-white">{preset.name}</div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Colors</span>
                <button
                  type="button"
                  onClick={() => updateTheme({ mode: t.mode === 'dark' ? 'light' : 'dark', id: 'custom' })}
                  className="text-[10px] px-2 py-0.5 rounded border border-zinc-700 text-zinc-300 cursor-pointer"
                >
                  Mode: {t.mode === 'dark' ? 'Dark' : 'Light'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['bg', 'Background'],
                    ['bgElevated', 'Sidebar / Header'],
                    ['surface', 'Card Surface'],
                    ['surfaceHover', 'Hover / Panel'],
                    ['border', 'Borders'],
                    ['ink', 'Primary Text'],
                    ['inkMuted', 'Secondary Text'],
                    ['accent', 'Accent / Button'],
                    ['accentInk', 'Button Text'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 p-1.5 rounded-lg border border-zinc-800">
                    <span className="text-[10px] text-zinc-300 truncate">{label}</span>
                    <input
                      type="color"
                      value={t[key]}
                      onChange={(e) => updateTheme({ [key]: e.target.value, id: 'custom' })}
                      className="w-6 h-5 rounded border-0 bg-transparent cursor-pointer shrink-0"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-zinc-800">
              <select
                value={t.fontFamily}
                onChange={(e) => updateTheme({ fontFamily: e.target.value })}
                className="w-full px-2.5 py-2 rounded-lg mono-input text-xs"
              >
                {FONT_OPTIONS.map((f) => (
                  <option key={f.label} value={f.value}>{f.label}</option>
                ))}
              </select>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Corner Radius</span>
                  <span className="font-mono text-zinc-300">{t.radius}px</span>
                </div>
                <input type="range" min={0} max={24} value={t.radius} onChange={(e) => updateTheme({ radius: Number(e.target.value) })} className="w-full" />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Text Scale</span>
                  <span className="font-mono text-zinc-300">{t.fontScale}%</span>
                </div>
                <input type="range" min={90} max={115} value={t.fontScale} onChange={(e) => updateTheme({ fontScale: Number(e.target.value) })} className="w-full" />
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['compact', 'comfortable', 'spacious'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => updateTheme({ density: d })}
                    className={`py-1.5 rounded-lg border text-xs capitalize cursor-pointer ${
                      t.density === d ? 'studio-btn-accent font-semibold' : 'border-zinc-800 text-zinc-400'
                    }`}
                    style={t.density === d ? { backgroundColor: t.accent, color: t.accentInk } : undefined}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <label className="block space-y-1 pt-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Custom CSS (Advanced Full Control)
                </span>
                <textarea
                  rows={4}
                  value={t.customCss || ''}
                  onChange={(e) => updateTheme({ customCss: e.target.value })}
                  placeholder="/* e.g. header { border-bottom-width: 2px; } */"
                  className="w-full px-2.5 py-1.5 rounded-lg mono-input text-[11px] font-mono resize-y"
                />
              </label>
            </div>
          </>
        )}

        {/* TAB 5: CUSTOM PAGES & BLOCKS */}
        {studioTab === 'pages' && (
          <>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newPageTitle}
                onChange={(e) => setNewPageTitle(e.target.value)}
                placeholder="New page (e.g., Home, Protocols)"
                className="flex-1 px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const pg = addCustomPage(newPageTitle || 'Custom Page');
                  setNewPageTitle('');
                  setSelectedPageId(pg.id);
                  onNavigateTarget(`page:${pg.slug}`);
                }}
                className="studio-btn-accent px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                style={{ backgroundColor: t.accent, color: t.accentInk }}
              >
                <FilePlus2 className="w-3.5 h-3.5" /> Add
              </button>
            </div>

            {config.customPages.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-zinc-800 text-center text-zinc-500 text-xs">
                Add a custom page above to build Squarespace-style pages with blocks.
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  {config.customPages.map((pg) => (
                    <div
                      key={pg.id}
                      onClick={() => {
                        setSelectedPageId(pg.id);
                        onNavigateTarget(`page:${pg.slug}`);
                      }}
                      className={`p-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer ${
                        activePage?.id === pg.id ? 'border-zinc-200' : 'border-zinc-800'
                      }`}
                    >
                      <span className="text-xs font-medium text-white truncate">{pg.title}</span>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={(e) => { e.stopPropagation(); updateCustomPage(pg.id, { showInNav: !pg.showInNav }); }} className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                          {pg.showInNav ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); deleteCustomPage(pg.id); if (selectedPageId === pg.id) setSelectedPageId(''); }} className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {activePage && (
                  <div className="space-y-3 pt-2 border-t border-zinc-800">
                    <input
                      type="text"
                      value={activePage.title}
                      onChange={(e) => updateCustomPage(activePage.id, { title: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
                    />
                    <div className="space-y-2">
                      {activePage.blocks.map((blk, idx) => {
                        const isOpen = expandedBlockId === blk.id;
                        return (
                          <div key={blk.id} className="p-2.5 rounded-xl border border-zinc-800 space-y-1.5">
                            <div className="flex items-center justify-between gap-1">
                              <button type="button" onClick={() => setExpandedBlockId(isOpen ? null : blk.id)} className="flex-1 text-left text-xs font-semibold text-white truncate cursor-pointer">
                                {blk.heading || blk.type.toUpperCase()} <span className="text-[10px] font-normal text-zinc-500">({blk.type})</span>
                              </button>
                              <button type="button" onClick={() => moveBlock(activePage.id, blk.id, -1)} disabled={idx === 0} className="p-1 text-zinc-400 disabled:opacity-25 cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                              <button type="button" onClick={() => moveBlock(activePage.id, blk.id, 1)} disabled={idx === activePage.blocks.length - 1} className="p-1 text-zinc-400 disabled:opacity-25 cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                              <button type="button" onClick={() => duplicateBlock(activePage.id, blk.id)} className="p-1 text-zinc-400 hover:text-white cursor-pointer"><Copy className="w-3 h-3" /></button>
                              <button type="button" onClick={() => updateBlock(activePage.id, blk.id, { visible: !blk.visible })} className="p-1 text-zinc-400 hover:text-white cursor-pointer">
                                {blk.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                              </button>
                              <button type="button" onClick={() => deleteBlock(activePage.id, blk.id)} className="p-1 text-zinc-400 hover:text-white cursor-pointer"><Trash2 className="w-3 h-3" /></button>
                            </div>
                            {isOpen && renderBlockEditor(activePage.id, blk)}
                          </div>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {BLOCK_TYPES.map((bt) => (
                        <button
                          key={bt.type}
                          type="button"
                          onClick={() => addBlock(activePage.id, bt.type)}
                          className="px-2.5 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-600 text-[11px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" /> {bt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* TAB 6: PUBLISH, PIN LOCK & BACKUP */}
        {studioTab === 'publish' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl border border-zinc-800 space-y-2">
              <div className="text-xs font-semibold text-white">Publish Live to All Users</div>
              <p className="text-[11px] text-zinc-400">
                Saves your edited layout, tab placement, search bar, copy, theme, and pages to <code className="font-mono text-zinc-200">data/site-design.json</code>. Users automatically get this exact site with zero editor UI visible.
              </p>
              <button
                type="button"
                disabled={publishing}
                onClick={handlePublish}
                className="studio-btn-accent w-full py-2 rounded-lg text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: t.accent, color: t.accentInk }}
              >
                {publishing ? 'Publishing...' : `Publish v${publishedVersion + (hasUnpublishedChanges ? 1 : 0)} to Site`}
              </button>
            </div>

            <div className="p-3 rounded-xl border border-zinc-800 space-y-2">
              <div className="text-xs font-semibold text-white">Optional Owner PIN Lock</div>
              <p className="text-[11px] text-zinc-400">
                Protects <code className="font-mono">Ctrl+Shift+E</code> if unlocked on a public domain. Leave empty for local Antigravity use only.
              </p>
              <input
                type="password"
                value={b.adminPin || ''}
                onChange={(e) => updateBrand({ adminPin: e.target.value })}
                placeholder="Set optional 4-8 digit PIN"
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-xs"
              />
            </div>

            <div className="p-3 rounded-xl border border-zinc-800 space-y-2">
              <div className="text-xs font-semibold text-white">Backup / Restore JSON</div>
              <button type="button" onClick={handleDownloadJson} className="w-full py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <Download className="w-3.5 h-3.5" /> Download JSON
              </button>
              <textarea
                rows={3}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="Paste design JSON here..."
                className="w-full px-2.5 py-1.5 rounded-lg mono-input text-[11px] font-mono"
              />
              <button type="button" onClick={handleImport} disabled={!importText.trim()} className="w-full py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 disabled:opacity-40 text-xs font-medium text-white inline-flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> Apply JSON
              </button>
              {importStatus && <div className="text-[11px] text-zinc-300">{importStatus}</div>}
            </div>

            <button type="button" onClick={resetToDefault} className="w-full py-2 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-medium text-zinc-300 inline-flex items-center justify-center gap-1.5 cursor-pointer">
              <RotateCcw className="w-3.5 h-3.5" /> Reset Everything to Default Zip
            </button>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-zinc-800 flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] text-zinc-500 truncate">
          {toast || (hasUnpublishedChanges ? 'Unsaved draft changes' : `Live snapshot v${publishedVersion}`)}
        </span>
        <button
          type="button"
          disabled={publishing}
          onClick={handlePublish}
          className="studio-btn-accent px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
          style={{ backgroundColor: t.accent, color: t.accentInk }}
        >
          {publishing ? 'Saving...' : 'Publish'}
        </button>
      </div>
    </aside>
  );
};
