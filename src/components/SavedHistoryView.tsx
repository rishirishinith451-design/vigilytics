import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Clock,
  Loader2,
  MessageSquare,
  Pill,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { MainNavTab, UserDataStore } from '../types/auth';
import { userDataService } from '../services/userDataService';

interface SavedHistoryViewProps {
  onNavigate: (tab: MainNavTab, opts?: { subTab?: string; query?: string; threadId?: string }) => void;
  onAskAerix: (prompt: string) => void;
}

type HistoryFilter = 'all' | 'chats' | 'diseases' | 'drugs' | 'analyses' | 'searches';

interface UnifiedHistoryEntry {
  id: string;
  kind: Exclude<HistoryFilter, 'all'>;
  title: string;
  subtitle: string;
  timestamp: string;
  meta?: string;
  onOpen: () => void;
  onDelete: () => Promise<void>;
}

const PAGE_SIZE = 15;

export const SavedHistoryView: React.FC<SavedHistoryViewProps> = ({
  onNavigate,
  onAskAerix,
}) => {
  const [data, setData] = useState<UserDataStore>(() => userDataService.getSnapshot());
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  useEffect(() => {
    return userDataService.subscribe(setData);
  }, []);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filter, searchQuery]);

  const entries = useMemo<UnifiedHistoryEntry[]>(() => {
    const list: UnifiedHistoryEntry[] = [];

    for (const chat of data.chats || []) {
      const lastMsg = chat.messages?.[chat.messages.length - 1]?.content || '';
      list.push({
        id: `chat:${chat.id}`,
        kind: 'chats',
        title: chat.title || 'Untitled Chat',
        subtitle: lastMsg.replace(/[#*_`]/g, '').slice(0, 140),
        timestamp: chat.updatedAt || chat.createdAt,
        meta: `${chat.messages?.length || 0} messages`,
        onOpen: () => onNavigate('aerix', { threadId: chat.id }),
        onDelete: () => userDataService.deleteChatThread(chat.id),
      });
    }

    for (const note of data.savedDiseases || []) {
      list.push({
        id: `disease:${note.id}`,
        kind: 'diseases',
        title: note.diseaseName,
        subtitle: note.summary || 'Saved clinical disease reference',
        timestamp: note.savedAt,
        meta: 'Disease Reference',
        onOpen: () => onNavigate('disease', { subTab: 'disease', query: note.diseaseName }),
        onDelete: () => userDataService.deleteDiseaseNote(note.id),
      });
    }

    for (const drug of data.savedDrugs || []) {
      list.push({
        id: `drug:${drug.id}`,
        kind: 'drugs',
        title: drug.drugName,
        subtitle: drug.summary || 'Saved clinical drug profile',
        timestamp: drug.savedAt,
        meta: 'Saved Drug Profile',
        onOpen: () => onNavigate('drugs', { subTab: 'lookup', query: drug.drugName }),
        onDelete: () => userDataService.deleteDrugNote(drug.id),
      });
    }

    for (const analysis of data.clinicalAnalyses || []) {
      list.push({
        id: `analysis:${analysis.id}`,
        kind: 'analyses',
        title: analysis.title,
        subtitle: analysis.summary,
        timestamp: analysis.savedAt,
        meta:
          analysis.kind === 'adr'
            ? 'ADR Analysis'
            : analysis.kind === 'ddi'
              ? 'Drug Interaction'
              : analysis.kind === 'med_error'
                ? 'Medication Error'
                : 'Case-Sheet Analysis',
        onOpen: () =>
          onAskAerix(
            `Review my saved ${analysis.kind.toUpperCase()} clinical summary and advise next steps:\n\nTitle: ${analysis.title}\nSummary: ${analysis.summary}`
          ),
        onDelete: () => userDataService.deleteClinicalAnalysis(analysis.id),
      });
    }

    for (const search of data.drugSearches || []) {
      list.push({
        id: `search:${search.id}`,
        kind: 'searches',
        title: search.drugName,
        subtitle: [search.drugClass, search.route, search.brandExamples]
          .filter(Boolean)
          .join(' · ') || 'Recent medication lookup',
        timestamp: search.searchedAt,
        meta: 'Drug Search',
        onOpen: () => onNavigate('drugs', { subTab: 'lookup', query: search.drugName }),
        onDelete: () => userDataService.deleteDrugSearch(search.id),
      });
    }

    list.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
    return list;
  }, [data, onAskAerix, onNavigate]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter !== 'all' && entry.kind !== filter) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        (entry.meta || '').toLowerCase().includes(q)
      );
    });
  }, [entries, filter, searchQuery]);

  const visibleEntries = filteredEntries.slice(0, visibleCount);
  const hasMore = filteredEntries.length > visibleCount;

  const counts = useMemo(
    () => ({
      all: entries.length,
      chats: (data.chats || []).length,
      diseases: (data.savedDiseases || []).length,
      drugs: (data.savedDrugs || []).length,
      analyses: (data.clinicalAnalyses || []).length,
      searches: (data.drugSearches || []).length,
    }),
    [data, entries.length]
  );

  const renderIcon = (kind: UnifiedHistoryEntry['kind']) => {
    switch (kind) {
      case 'chats':
        return <MessageSquare className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'diseases':
        return <BookOpen className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'drugs':
        return <Pill className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'analyses':
        return <ShieldAlert className="w-4 h-4 text-zinc-400 shrink-0" />;
      case 'searches':
        return <Clock className="w-4 h-4 text-zinc-400 shrink-0" />;
    }
  };

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 md:pb-10">
      <div className="max-w-4xl mx-auto space-y-5">
        {/* Search & Filter Header */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter saved chats, diseases, drugs, and ADR analyses..."
              className="w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#111113] text-zinc-100 placeholder:text-zinc-500 border border-zinc-800 focus:border-zinc-500 focus:outline-none text-base sm:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Horizontal Scrollable Filter Bar on Mobile */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-0.5 px-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'chats', label: 'Chats' },
                { id: 'diseases', label: 'Diseases' },
                { id: 'drugs', label: 'Drugs' },
                { id: 'analyses', label: 'ADR & Clinical' },
                { id: 'searches', label: 'Searches' },
              ] as const
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-zinc-950'
                      : 'bg-[#111113] border border-zinc-800 text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {tab.label}
                  <span className={`ml-1.5 font-mono tabular-nums ${active ? 'text-zinc-600' : 'text-zinc-500'}`}>
                    {counts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {data.isLoading ? (
          <div className="mono-card py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading saved Cloud Firestore history...</span>
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="mono-card p-8 text-center space-y-2">
            <p className="text-sm font-medium text-zinc-200">
              {searchQuery.trim() ? 'No matching history items' : 'No saved items yet'}
            </p>
            <p className="text-xs text-zinc-500 max-w-sm mx-auto leading-relaxed">
              {searchQuery.trim()
                ? 'Try a different keyword or switch category filters.'
                : 'Your AI chats, saved disease references, drug profiles, drug searches, and ADR reports sync here automatically.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/90 bg-[#111113] overflow-hidden">
              {visibleEntries.map((entry) => {
                const isDeleting = deletingKey === entry.id;
                return (
                  <div
                    key={entry.id}
                    onClick={entry.onOpen}
                    className="group flex items-start justify-between gap-3 px-4 py-3.5 hover:bg-zinc-900/90 active:bg-zinc-800/80 transition-colors cursor-pointer"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="mt-0.5">{renderIcon(entry.kind)}</div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-zinc-100 break-words leading-snug">
                          {entry.title}
                        </p>
                        {entry.subtitle && (
                          <p className="text-xs text-zinc-400 line-clamp-2 mt-1 leading-relaxed">
                            {entry.subtitle}
                          </p>
                        )}
                        <p className="text-[11px] text-zinc-500 mt-1.5 font-mono tabular-nums">
                          {entry.meta} · {new Date(entry.timestamp).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={async (e) => {
                        e.stopPropagation();
                        setDeletingKey(entry.id);
                        try {
                          await entry.onDelete();
                        } catch {} finally {
                          setDeletingKey(null);
                        }
                      }}
                      aria-label={`Delete ${entry.title}`}
                      className="shrink-0 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40"
                    >
                      {isDeleting ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {hasMore && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  className="min-h-[44px] px-5 py-2 rounded-xl border border-zinc-800 bg-[#111113] hover:bg-zinc-900 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
                >
                  Load more ({filteredEntries.length - visibleCount} remaining)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SavedHistoryView;
