import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUp,
  BookOpen,
  FileText,
  MessageSquare,
  Pill,
  ShieldAlert,
} from 'lucide-react';
import { AppUser, ChatThreadRecord, MainNavTab, SavedDiseaseNote, SavedDrugSearch } from '../types/auth';
import { userDataService } from '../services/userDataService';

export type { MainNavTab };

interface HomeViewProps {
  user: AppUser | null;
  onNavigate: (tab: MainNavTab, opts?: { subTab?: string; query?: string; threadId?: string }) => void;
  onAskAerix: (prompt: string) => void;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export const HomeView: React.FC<HomeViewProps> = ({ user, onNavigate, onAskAerix }) => {
  const [prompt, setPrompt] = useState('');
  const [recentChats, setRecentChats] = useState<ChatThreadRecord[]>(
    () => userDataService.getSnapshot().chats
  );
  const [savedDiseases, setSavedDiseases] = useState<SavedDiseaseNote[]>(
    () => userDataService.getSnapshot().savedDiseases
  );
  const [recentDrugs, setRecentDrugs] = useState<SavedDrugSearch[]>(
    () => userDataService.getSnapshot().drugSearches
  );

  useEffect(() => {
    return userDataService.subscribe((data) => {
      setRecentChats(data.chats || []);
      setSavedDiseases(data.savedDiseases || []);
      setRecentDrugs(data.drugSearches || []);
    });
  }, []);

  const firstName = user?.name?.trim().split(/\s+/)[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    onAskAerix(prompt.trim());
    setPrompt('');
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12">
      <div className="max-w-3xl mx-auto space-y-10">
        {/* Clean Minimal Greeting & Primary ChatGPT-Style Search/Prompt Bar */}
        <section className="pt-4 sm:pt-10 space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
              {getGreeting()}
              {firstName ? `, ${firstName}` : ''}
            </h1>
            <p className="text-sm text-zinc-400">
              Ask AERIX anything, check drug interactions, review ADR causality, or generate a 15-section disease overview.
            </p>
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-2 rounded-2xl bg-[#141417] border border-zinc-800 focus-within:border-zinc-600 px-4 py-2.5 transition-colors"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask AERIX about any drug, disease, interaction, or clinical case..."
              className="flex-1 bg-transparent text-sm sm:text-[15px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none py-1.5"
            />
            <button
              type="submit"
              disabled={!prompt.trim()}
              aria-label="Ask AERIX"
              className="shrink-0 p-2 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-600 transition-colors cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          </form>
        </section>

        {/* Quiet 4-Item Core Workflow Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('drugs', { subTab: 'lookup' })}
            className="mono-card p-4 text-left hover:border-zinc-700 hover:bg-[#141417] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-zinc-100 font-medium text-sm">
              <Pill className="w-4 h-4 text-zinc-400" />
              <span>Drug Lookup & Interactions</span>
            </div>
            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
              Full medicine search, clinical monographs, DDI screening, and medication error audits.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('disease', { subTab: 'disease' })}
            className="mono-card p-4 text-left hover:border-zinc-700 hover:bg-[#141417] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-zinc-100 font-medium text-sm">
              <BookOpen className="w-4 h-4 text-zinc-400" />
              <span>Disease Information</span>
            </div>
            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
              15-section clinical overviews with pathophysiology flowcharts and drug dosing tables.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('adr')}
            className="mono-card p-4 text-left hover:border-zinc-700 hover:bg-[#141417] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-zinc-100 font-medium text-sm">
              <ShieldAlert className="w-4 h-4 text-zinc-400" />
              <span>ADR Analysis</span>
            </div>
            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
              Adverse drug reaction assessment with Naranjo probability scale and WHO-UMC causality.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('disease', { subTab: 'casesheet' })}
            className="mono-card p-4 text-left hover:border-zinc-700 hover:bg-[#141417] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-zinc-100 font-medium text-sm">
              <FileText className="w-4 h-4 text-zinc-400" />
              <span>Case-Sheet Analysis</span>
            </div>
            <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
              Upload ward notes, prescriptions, or lab PDFs for structured clinical pharmacy review.
            </p>
          </button>
        </section>

        {/* Recent Activity (Only renders when user has real saved items) */}
        {(recentChats.length > 0 || savedDiseases.length > 0 || recentDrugs.length > 0) && (
          <section className="space-y-5 pt-2 border-t border-zinc-900">
            {recentChats.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Recent Chats
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('aerix')}
                    className="text-xs text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  >
                    Open AERIX
                  </button>
                </div>
                <div className="divide-y divide-zinc-800/80 mono-card overflow-hidden">
                  {recentChats.slice(0, 4).map((chat) => (
                    <button
                      key={chat.id}
                      type="button"
                      onClick={() => onNavigate('aerix', { threadId: chat.id })}
                      className="w-full px-4 py-3 text-left hover:bg-[#16161a] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <MessageSquare className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        <span className="text-sm text-zinc-200 truncate">{chat.title}</span>
                      </span>
                      <span className="text-[11px] font-mono text-zinc-500 shrink-0">
                        {new Date(chat.updatedAt).toLocaleDateString()}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {savedDiseases.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Saved Disease Notes
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {savedDiseases.slice(0, 4).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onNavigate('disease', { subTab: 'disease', query: d.diseaseName })}
                      className="mono-card px-3.5 py-2.5 text-left hover:border-zinc-700 transition-colors cursor-pointer"
                    >
                      <p className="text-sm font-medium text-zinc-100 truncate">{d.diseaseName}</p>
                      {d.summary && (
                        <p className="text-xs text-zinc-500 truncate mt-0.5">{d.summary}</p>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {recentDrugs.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Recent Drug Searches
                </h2>
                <div className="flex flex-wrap gap-2">
                  {recentDrugs.slice(0, 8).map((drug) => (
                    <button
                      key={drug.id}
                      type="button"
                      onClick={() => onNavigate('drugs', { subTab: 'lookup', query: drug.drugName })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111113] border border-zinc-800 hover:border-zinc-700 text-xs text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    >
                      <Activity className="w-3 h-3 text-zinc-500" />
                      <span>{drug.drugName}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default HomeView;
