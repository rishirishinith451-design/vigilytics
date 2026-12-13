import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  MessageSquare,
  Pill,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { userDataService } from '../services/userDataService';
import { MainNavTab, UserDataStore } from '../types/auth';
import { CleanAiMessage } from './CleanAiMessage';

export type { MainNavTab };

interface HistoryViewProps {
  onNavigate: (tab: MainNavTab, opts?: { subTab?: string; query?: string; threadId?: string }) => void;
  onAskAerix: (prompt: string) => void;
}

type HistoryCategory = 'all' | 'chats' | 'answers' | 'diseases' | 'drugs' | 'searches' | 'adr';

interface UnifiedHistoryItem {
  id: string;
  category: Exclude<HistoryCategory, 'all'>;
  title: string;
  subtitle: string;
  timestamp: string;
  rawContent?: string;
  threadId?: string;
  queryName?: string;
  onDelete: () => Promise<void>;
}

const PAGE_SIZE = 15;

const CATEGORIES: Array<{ id: HistoryCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'chats', label: 'Chats' },
  { id: 'answers', label: 'Saved Answers' },
  { id: 'diseases', label: 'Diseases' },
  { id: 'drugs', label: 'Drugs' },
  { id: 'searches', label: 'Searches' },
  { id: 'adr', label: 'ADR & Clinical' },
];

function formatRelativeDate(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!ts) return '';
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString();
}

export const HistoryView: React.FC<HistoryViewProps> = ({ onNavigate, onAskAerix }) => {
  const [data, setData] = useState<UserDataStore>(() => userDataService.getSnapshot());
  const [category, setCategory] = useState<HistoryCategory>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    return userDataService.subscribe(setData);
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [category, searchTerm]);

  const allItems = useMemo<UnifiedHistoryItem[]>(() => {
    const items: UnifiedHistoryItem[] = [];

    for (const chat of data.chats) {
      const msgCount = chat.messages?.length || 0;
      items.push({
        id: `chat_${chat.id}`,
        category: 'chats',
        title: chat.title || 'Clinical consultation',
        subtitle: `${msgCount} ${msgCount === 1 ? 'message' : 'messages'}`,
        timestamp: chat.updatedAt,
        threadId: chat.id,
        onDelete: () => userDataService.deleteChatThread(chat.id),
      });
    }

    for (const ans of data.savedAnswers || []) {
      items.push({
        id: `ans_${ans.id}`,
        category: 'answers',
        title: ans.title || 'Saved AI Answer',
        subtitle: ans.summary || 'Saved AI response',
        timestamp: ans.savedAt,
        rawContent: ans.content,
        threadId: ans.threadId,
        onDelete: () => userDataService.deleteAiAnswer(ans.id),
      });
    }

    for (const dis of data.savedDiseases) {
      items.push({
        id: `dis_${dis.id}`,
        category: 'diseases',
        title: dis.diseaseName,
        subtitle: dis.summary || 'Saved clinical disease reference',
        timestamp: dis.savedAt,
        queryName: dis.diseaseName,
        onDelete: () => userDataService.deleteDiseaseNote(dis.id),
      });
    }

    for (const drug of data.savedDrugs) {
      items.push({
        id: `drug_${drug.id}`,
        category: 'drugs',
        title: drug.drugName,
        subtitle: drug.summary || 'Saved clinical drug profile',
        timestamp: drug.savedAt,
        queryName: drug.drugName,
        onDelete: () => userDataService.deleteDrugNote(drug.id),
      });
    }

    for (const srch of data.drugSearches) {
      items.push({
        id: `srch_${srch.id}`,
        category: 'searches',
        title: srch.drugName,
        subtitle: [srch.drugClass, srch.route].filter(Boolean).join(' · ') || 'Recent medication lookup',
        timestamp: srch.searchedAt,
        queryName: srch.drugName,
        onDelete: () => userDataService.deleteDrugSearch(srch.id),
      });
    }

    for (const ana of data.clinicalAnalyses) {
      items.push({
        id: `ana_${ana.id}`,
        category: 'adr',
        title: ana.title,
        subtitle: ana.summary || `${ana.kind.toUpperCase()} analysis`,
        timestamp: ana.savedAt,
        onDelete: () => userDataService.deleteClinicalAnalysis(ana.id),
      });
    }

    return items.sort(
      (a, b) => (new Date(b.timestamp).getTime() || 0) - (new Date(a.timestamp).getTime() || 0)
    );
  }, [data]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allItems.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.rawContent && item.rawContent.toLowerCase().includes(q))
      );
    });
  }, [allItems, category, searchTerm]);

  const visibleItems = filteredItems.slice(0, visibleCount);

  const handleOpenItem = (item: UnifiedHistoryItem) => {
    if (item.category === 'chats' && item.threadId) {
      onNavigate('chat', { threadId: item.threadId });
    } else if (item.category === 'answers') {
      setExpandedAnswerId((prev) => (prev === item.id ? null : item.id));
    } else if (item.category === 'diseases' && item.queryName) {
      onNavigate('disease', { subTab: 'disease', query: item.queryName });
    } else if ((item.category === 'drugs' || item.category === 'searches') && item.queryName) {
      onNavigate('drugs', { subTab: 'lookup', query: item.queryName });
    } else if (item.category === 'adr') {
      onNavigate('adr');
    }
  };

  const renderCategoryIcon = (cat: UnifiedHistoryItem['category']) => {
    switch (cat) {
      case 'chats':
        return <MessageSquare className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'answers':
        return <Bookmark className="w-4 h-4 text-zinc-300 shrink-0" />;
      case 'diseases':
        return <BookOpen className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'drugs':
      case 'searches':
        return <Pill className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'adr':
        return <ShieldAlert className="w-4 h-4 text-zinc-400 shrink-0" />;
    }
  };

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-20 md:pb-10">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Search Input */}
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search saved chats, answers, diseases, drugs..."
            className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#111113] text-zinc-100 placeholder:text-zinc-500 border border-zinc-800 focus:border-zinc-500 focus:outline-none text-sm"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear filter"
              className="absolute right-2 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Filter Strip (Horizontally Scrollable on Mobile) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-zinc-950'
                    : 'bg-[#111113] text-zinc-400 hover:text-zinc-100 border border-zinc-800/90'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {data.syncError && (
          <div className="mono-card p-3.5 flex items-center gap-2.5 text-xs text-zinc-300 border-zinc-700">
            <AlertCircle className="w-4 h-4 shrink-0 text-zinc-400" />
            <span>{data.syncError}</span>
          </div>
        )}

        {data.isLoading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading saved history from Cloud Firestore...</span>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="mono-card p-8 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-200">
              {searchTerm ? 'No matching saved items' : 'No saved history yet'}
            </p>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto leading-relaxed">
              {searchTerm
                ? 'Try a different keyword or switch category filters.'
                : 'Your AI chats, saved answers, disease overviews, drug lookups, and ADR analyses sync automatically to your account.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleItems.map((item) => {
              const isExpanded = item.category === 'answers' && expandedAnswerId === item.id;
              return (
                <div
                  key={item.id}
                  className="mono-card overflow-hidden hover:border-zinc-700/90 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2 p-3.5">
                    <button
                      type="button"
                      onClick={() => handleOpenItem(item)}
                      className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="mt-0.5">{renderCategoryIcon(item.category)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white leading-snug break-words">
                          {item.title}
                        </p>
                        <p className="text-xs text-zinc-400 line-clamp-2 mt-0.5 leading-relaxed">
                          {item.subtitle}
                        </p>
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-500 font-mono">
                          <span className="uppercase">{item.category}</span>
                          <span>·</span>
                          <span>{formatRelativeDate(item.timestamp)}</span>
                        </div>
                      </div>
                      <div className="mt-0.5 text-zinc-500 shrink-0">
                        {item.category === 'answers' ? (
                          isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => item.onDelete().catch(() => {})}
                      aria-label="Delete item"
                      className="w-9 h-9 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-100 hover:bg-zinc-900 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {isExpanded && item.rawContent && (
                    <div className="px-4 pb-4 pt-3 border-t border-zinc-800/80 bg-[#0d0d10] space-y-3">
                      <CleanAiMessage text={item.rawContent} compact />
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-800/70">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(item.rawContent || '').catch(() => {});
                            setCopiedId(item.id);
                            setTimeout(() => setCopiedId(null), 1600);
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs text-zinc-300 cursor-pointer"
                        >
                          {copiedId === item.id ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === item.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAskAerix(`Follow up on: ${item.title}`)
                          }
                          className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Ask follow-up</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {visibleCount < filteredItems.length && (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                className="w-full min-h-[44px] py-2.5 rounded-xl border border-zinc-800 bg-[#111113] hover:bg-zinc-900 text-xs font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
              >
                Load more ({filteredItems.length - visibleCount} remaining)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default HistoryView;
