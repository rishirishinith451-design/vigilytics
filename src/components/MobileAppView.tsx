import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  Bot,
  FileText,
  Activity,
  Layers,
  Search,
  Plus,
  ChevronRight,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Download,
  Mail,
  User,
  Pill,
  Filter,
  Camera,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Menu,
  X,
  Laptop,
  Smartphone,
  ChevronDown,
  ChevronUp,
  HeartPulse,
  Stethoscope,
  FlaskConical,
  FileCheck,
  Images,
  Upload,
} from 'lucide-react';
import { SafetyCase, SignalMetric, PvStage } from '../types/pv';
import { PvAgentConsole } from './PvAgentConsole';
import { UserRoleSwitcher } from './UserRoleSwitcher';
import { CIOMSExportModal } from './CIOMSExportModal';
import { FollowUpLetterModal } from './FollowUpLetterModal';
// PWA install banner removed per user requirement
import { SystemConfigModal } from './SystemConfigModal';
import { DrugInteractionChecker } from './DrugInteractionChecker';
import { MedicationErrorChecker } from './MedicationErrorChecker';
import { DailyCasesheetAnalysis } from './DailyCasesheetAnalysis';
import { DEFAULT_USER_PERSONAS, DEFAULT_SYSTEM_CONFIG } from '../data/userPersonas';
import { UserPersona, SystemConfiguration } from '../types/pv';
import { assessDrugDdiAndAdr, evaluateCaseDdiSummary } from '../utils/ddiEngine';
import {
  NARANJO_QUESTIONS,
  calculateNaranjoScore,
  determineWhoUmcCategory,
} from '../utils/pvCalculators';

import { AppUser } from '../types/auth';

interface MobileAppViewProps {
  currentUserProfile?: AppUser | null;
  onOpenAuthModal?: () => void;
  onOpenHistoryModal?: () => void;
  cases: SafetyCase[];
  selectedCaseId: string | null;
  onSelectCase: (caseId: string) => void;
  onUpdateCase: (updatedCase: SafetyCase) => void;
  onAdvanceStage: (nextStage: PvStage, nextStep: string) => void;
  onCaseCreated: (newCase: SafetyCase) => void;
  onDeleteCase: (caseId: string) => void;
  onOpenIntakeModal: () => void;
  signals: SignalMetric[];
  onAddSignal: (signal: SignalMetric) => void;
  onUpdateSignal: (updated: SignalMetric) => void;
  onDeleteSignal: (signalId: string) => void;
  onEscalateSignal: (signalId: string) => void;
  onLoadSampleSignals?: () => void;
  onSwitchToPcView: () => void;
  preferredMode?: 'auto' | 'mobile' | 'pc';
  onSetMode?: (mode: 'auto' | 'mobile' | 'pc') => void;
  isStandalone?: boolean;
}

export const MobileAppView: React.FC<MobileAppViewProps> = ({
  currentUserProfile,
  onOpenAuthModal,
  onOpenHistoryModal,
  cases,
  selectedCaseId,
  onSelectCase,
  onUpdateCase,
  onAdvanceStage,
  onCaseCreated,
  onDeleteCase,
  onOpenIntakeModal,
  signals,
  onAddSignal,
  onUpdateSignal,
  onDeleteSignal,
  onEscalateSignal,
  onLoadSampleSignals,
  onSwitchToPcView,
  preferredMode,
  onSetMode,
  isStandalone,
}) => {
  // Mobile Tab Bar: 'casesheet' | 'ddi' | 'med_errors' | 'cases' | 'agent' | 'menu'
  const [mobileTab, setMobileTab] = useState<'agent' | 'cases' | 'ddi' | 'med_errors' | 'casesheet' | 'menu'>('casesheet');

  // Case Search & Filter in mobile list
  const [mobileSearch, setMobileSearch] = useState('');
  const [filterPriority, setFilterPriority] = useState<string>('ALL');
  const [showSearchInput, setShowSearchInput] = useState(false);

  // Active full-screen case viewer in mobile
  const [viewingCaseDetail, setViewingCaseDetail] = useState(false);
  const [mobileCaseTab, setMobileCaseTab] = useState<'overview' | 'products' | 'ai_outputs' | 'naranjo'>('ai_outputs');

  // Persona & Configuration State
  const [currentUser, setCurrentUser] = useState<UserPersona>(DEFAULT_USER_PERSONAS[0]);
  const [systemConfig, setSystemConfig] = useState<SystemConfiguration>(DEFAULT_SYSTEM_CONFIG);
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Modals
  const [showCIOMS, setShowCIOMS] = useState(false);
  const [showFollowUp, setShowFollowUp] = useState(false);

  const currentCase = useMemo(() => {
    return cases.find((c) => c.id === selectedCaseId) || cases[0] || null;
  }, [cases, selectedCaseId]);

  // Filtered cases for mobile list
  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (mobileSearch.trim()) {
        const q = mobileSearch.toLowerCase();
        const matchesNumber = c.caseNumber.toLowerCase().includes(q);
        const matchesDrug = c.drugs.some((d) => d.drugName.toLowerCase().includes(q) || d.activeSubstance.toLowerCase().includes(q));
        const matchesEvent = c.events.some((e) => e.term.toLowerCase().includes(q));
        const matchesPatient = c.patient.initials.toLowerCase().includes(q);
        if (!matchesNumber && !matchesDrug && !matchesEvent && !matchesPatient) return false;
      }

      if (filterPriority !== 'ALL') {
        if (!c.priority.startsWith(filterPriority)) return false;
      }

      return true;
    });
  }, [cases, mobileSearch, filterPriority]);

  return (
    <div className="min-h-screen w-full max-w-3xl mx-auto bg-slate-900 text-slate-100 flex flex-col font-sans select-none antialiased pb-24 shadow-2xl relative border-x border-slate-800/80">
      {/* Top Mobile App Header */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3.5 sm:px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 sm:gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 via-indigo-600 to-violet-500 text-white flex items-center justify-center font-extrabold text-sm shadow-md">
            PV
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-extrabold text-white tracking-tight">Vigilytics</h1>
              <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded-full border bg-emerald-500/20 text-emerald-300 border-emerald-500/30 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                <span>Android App</span>
              </span>
            </div>
            <p className="text-[10px] text-slate-400">Clinical Pharmacovigilance & Case Sheet AI</p>
          </div>
        </div>

        {/* Header Right Actions */}
        <div className="flex items-center gap-1.5">
          {/* User Account / History Button */}
          {currentUserProfile ? (
            <button
              onClick={onOpenHistoryModal}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-300 text-[11px] font-bold border border-emerald-600/40 transition-colors cursor-pointer"
              title="My Account & Saved History"
            >
              <User className="w-3.5 h-3.5 text-emerald-400" />
              <span className="max-w-[70px] truncate">
                {(currentUserProfile.displayName || currentUserProfile.name || 'User').split(' ')[0]}
              </span>
            </button>
          ) : (
            <button
              onClick={onOpenAuthModal}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 text-[11px] font-bold border border-indigo-500/40 transition-colors cursor-pointer"
              title="Sign in with Mobile OTP, Google, Facebook, or Email"
            >
              <User className="w-3.5 h-3.5 text-indigo-400" />
              <span>Sign In</span>
            </button>
          )}

          {/* AERIX AI Assistant Button */}
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('open-pharmdbot'))}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-600/30 hover:bg-purple-600/50 text-purple-200 text-[11px] font-bold border border-purple-500/40 transition-colors cursor-pointer"
            title="Open AERIX AI Safety & Clinical Assistant"
          >
            <Bot className="w-3.5 h-3.5 text-purple-400" />
            <span>AERIX</span>
          </button>

          {/* Switch to PC/Desktop Interface */}
          <button
            onClick={onSwitchToPcView}
            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 transition-colors"
            title="Switch to PC Desktop Workstation View"
          >
            <Laptop className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden xs:inline">PC</span>
          </button>

          {/* Quick Intake Button */}
          <button
            onClick={onOpenIntakeModal}
            className="w-7 h-7 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-xs transition-colors"
            title="Create New Case"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area Based on Active Mobile Tab */}
      <main className="flex-1 p-3.5">
        {/* TAB 1: ADR ANALYSIS & NARANJO / WHO-UMC CONSOLE */}
        {mobileTab === 'agent' && (
          <div className="space-y-4">
            <div className="bg-slate-800/80 rounded-2xl p-3.5 border border-slate-700/80 flex items-center justify-between shadow-xs">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <div>
                  <span className="text-xs font-bold text-white block">ADR Analysis · Naranjo &amp; WHO-UMC</span>
                  <span className="text-[10px] text-slate-400">Suspected drug causality, dechallenge/rechallenge, severity &amp; preventability</span>
                </div>
              </div>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 font-semibold px-2 py-0.5 rounded-full border border-emerald-500/30">
                Active
              </span>
            </div>

            <PvAgentConsole
              onSaveCaseToWorkspace={(newCase) => {
                onCaseCreated(newCase);
                onSelectCase(newCase.id);
              }}
              existingCases={cases}
            />
          </div>
        )}

        {/* TAB 2: CASES LIST & MOBILE INSPECTOR */}
        {mobileTab === 'cases' && (
          <div className="space-y-3.5">
            {/* Search and Filters Bar */}
            <div className="bg-slate-800/90 rounded-2xl p-3 border border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-indigo-400" />
                  <span>Cases Registry ({filteredCases.length})</span>
                </span>

                <button
                  onClick={() => setShowSearchInput(!showSearchInput)}
                  className="p-1.5 rounded-lg bg-slate-700/60 hover:bg-slate-700 text-slate-300"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </div>

              {showSearchInput && (
                <div className="relative">
                  <input
                    type="text"
                    value={mobileSearch}
                    onChange={(e) => setMobileSearch(e.target.value)}
                    placeholder="Search by drug, event, patient..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-hidden focus:border-indigo-500"
                  />
                  {mobileSearch && (
                    <button
                      onClick={() => setMobileSearch('')}
                      className="absolute right-2.5 top-2.5 text-slate-400"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Priority Filter Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px]">
                {['ALL', 'P1', 'P2', 'P3', 'P4'].map((p) => (
                  <button
                    key={p}
                    onClick={() => setFilterPriority(p)}
                    className={`px-2.5 py-1 rounded-full font-bold transition-colors shrink-0 ${
                      filterPriority === p
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {p === 'ALL' ? 'All Priorities' : p}
                  </button>
                ))}
              </div>
            </div>

            {/* Cases Card Feed */}
            {filteredCases.length === 0 ? (
              <div className="p-8 text-center bg-slate-800/50 rounded-2xl border border-slate-700 text-slate-400 space-y-2">
                <FileText className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-xs font-medium">No safety cases match your filter</p>
                <button
                  onClick={onOpenIntakeModal}
                  className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold mt-2"
                >
                  + Add First Case
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredCases.map((c) => {
                  const isSelected = c.id === currentCase?.id;
                  const isUrgent = c.priority.startsWith('P1');

                  return (
                    <div
                      key={c.id}
                      onClick={() => {
                        onSelectCase(c.id);
                        setViewingCaseDetail(true);
                      }}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer bg-slate-800/80 active:scale-[0.99] ${
                        isSelected
                          ? 'border-indigo-500 shadow-md ring-1 ring-indigo-500/50'
                          : 'border-slate-700/80 hover:border-slate-600'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-white text-xs">
                              {c.caseNumber}
                            </span>
                            <span
                              className={`text-[9px] font-extrabold px-2 py-0.2 rounded-full ${
                                isUrgent
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : c.priority.startsWith('P2')
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                  : 'bg-indigo-500/20 text-indigo-300'
                              }`}
                            >
                              {c.priority}
                            </span>
                          </div>

                          <div className="text-xs font-bold text-slate-200 mt-1">
                            {c.drugs[0]?.drugName || 'Suspect Product'}
                          </div>

                          <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                            Reaction: <strong className="text-slate-300">{c.events[0]?.term || 'Adverse Event'}</strong>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[10px] text-indigo-300 bg-indigo-950/80 px-2 py-0.5 rounded border border-indigo-800 block">
                            Stage: {c.pegaStage}
                          </span>
                          <span className="text-[9px] text-slate-400 mt-1 block">
                            {c.pegaSLA?.hoursRemaining ?? 24}h window
                          </span>
                        </div>
                      </div>

                      {/* Footer tags */}
                      <div className="mt-3 pt-2.5 border-t border-slate-700/60 flex items-center justify-between text-[10px] text-slate-400">
                        <span>Patient: <strong className="text-slate-300">{c.patient.initials}</strong> ({c.patient.age || 'Unknown'}yo {c.patient.sex})</span>
                        <span className="text-indigo-400 font-bold flex items-center gap-0.5">
                          <span>View Detail</span>
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: DDI CHECKER */}
        {mobileTab === 'ddi' && (
          <div className="space-y-4">
            <DrugInteractionChecker onSaveAsCase={onCaseCreated} />
          </div>
        )}

        {/* TAB 4: MEDICATION ERROR & PRESCRIBING SAFETY CHECKER */}
        {mobileTab === 'med_errors' && (
          <div className="space-y-4">
            <MedicationErrorChecker onSaveAsCase={onCaseCreated} />
          </div>
        )}

        {/* TAB 5: DAILY CASESHEET ANALYSIS */}
        {mobileTab === 'casesheet' && (
          <div className="space-y-4">
            <DailyCasesheetAnalysis onSaveAsCase={onCaseCreated} />
          </div>
        )}

        {/* TAB 6: MENU & ROLE SETTINGS */}
        {mobileTab === 'menu' && (
          <div className="space-y-4">
            {/* Quick Access to AERIX AI */}
            <div className="bg-gradient-to-r from-indigo-950 via-slate-800 to-purple-950 rounded-2xl p-4 border border-indigo-700/60 shadow-lg space-y-3">
              <div className="flex items-center justify-between border-b border-indigo-800/60 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-purple-600 flex items-center justify-center text-white shadow-xs">
                    <Bot className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-white">AERIX AI Safety & Clinical Assistant</h3>
                    <p className="text-[10px] text-purple-300">Pharmacology, Therapeutics & Universal Query Intelligence</p>
                  </div>
                </div>
                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 rounded-full text-[9px] font-black uppercase border border-emerald-500/30">
                  Online
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Consult AERIX for drug mechanisms, adverse reaction causality, renal dosing (CrCl), drug interactions, clinical cases, or general scientific inquiries.
              </p>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('open-pharmdbot'))}
                className="w-full py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <Bot className="w-4 h-4" />
                <span>Launch AERIX AI Assistant</span>
              </button>
            </div>

            <div className="bg-slate-800 rounded-2xl p-4 border border-slate-700 space-y-3">
              <div className="flex items-center gap-2 text-white font-bold text-xs uppercase tracking-wider border-b border-slate-700 pb-2">
                <User className="w-4 h-4 text-indigo-400" />
                <span>User Persona & Role Access</span>
              </div>
              <UserRoleSwitcher
                currentUser={currentUser}
                onSwitchUser={setCurrentUser}
                systemConfig={systemConfig}
                onOpenConfig={() => setShowConfigModal(true)}
              />
            </div>

            <div className="bg-slate-800 rounded-2xl p-4 border border-slate-700 space-y-3">
              <div className="flex items-center gap-2 text-white font-bold text-xs uppercase tracking-wider border-b border-slate-700 pb-2">
                <Smartphone className="w-4 h-4 text-indigo-400" />
                <span>App Mode & Cross-Platform Settings</span>
              </div>

              <div className="space-y-2.5 text-xs text-slate-300">
                <div className="flex items-center justify-between">
                  <span>Current View Mode:</span>
                  <span className="font-bold text-indigo-400 bg-indigo-950/80 px-2 py-0.5 rounded border border-indigo-500/30">
                    Mobile App View
                  </span>
                </div>

                {isStandalone && (
                  <div className="flex items-center gap-2 text-[11px] text-emerald-300 bg-emerald-950/60 p-2.5 rounded-xl border border-emerald-500/30 font-medium">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                    <span>Running as Installed Mobile PWA App (Standalone)</span>
                  </div>
                )}

                <div className="pt-2 flex flex-col gap-2">
                  <button
                    onClick={onSwitchToPcView}
                    className="w-full px-3 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
                  >
                    <Laptop className="w-4 h-4" />
                    <span>Switch to PC Desktop Workstation</span>
                  </button>

                  {onSetMode && (
                    <button
                      onClick={() => onSetMode('auto')}
                      className={`w-full px-3 py-2 rounded-xl font-semibold text-xs border transition-colors cursor-pointer ${
                        preferredMode === 'auto'
                          ? 'bg-slate-700/80 text-slate-200 border-slate-600'
                          : 'bg-slate-800 text-slate-400 hover:text-white border-slate-700'
                      }`}
                    >
                      {preferredMode === 'auto'
                        ? '✓ Auto-Detect Active (PC / Mobile)'
                        : 'Reset to Auto-Detect Device Mode'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* FULL-SCREEN MOBILE CASE DETAIL MODAL / DRAWER */}
      {viewingCaseDetail && currentCase && (
        <div className="fixed inset-0 z-50 bg-slate-900 text-slate-100 flex flex-col animate-in slide-in-from-bottom duration-200 overflow-y-auto pb-24">
          {/* Detail Header */}
          <div className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <button
              onClick={() => setViewingCaseDetail(false)}
              className="flex items-center gap-1 text-xs text-indigo-400 font-bold p-1 rounded-lg hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>

            <div className="text-center">
              <div className="font-mono font-bold text-xs text-white">{currentCase.caseNumber}</div>
              <div className="text-[10px] text-slate-400">{currentCase.drugs[0]?.drugName}</div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setShowCIOMS(true)}
                className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[10px] font-bold border border-slate-700"
              >
                CIOMS
              </button>
            </div>
          </div>

          {/* Sub Navigation Bar for Case Detail */}
          <div className="flex items-center gap-1 bg-slate-800/80 px-3 py-2 border-b border-slate-800 overflow-x-auto text-[11px] font-bold">
            <button
              onClick={() => setMobileCaseTab('ai_outputs')}
              className={`px-2.5 py-1 rounded-lg shrink-0 ${
                mobileCaseTab === 'ai_outputs' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              10 AI Outputs
            </button>
            <button
              onClick={() => setMobileCaseTab('overview')}
              className={`px-2.5 py-1 rounded-lg shrink-0 ${
                mobileCaseTab === 'overview' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Overview & Patient
            </button>
            <button
              onClick={() => setMobileCaseTab('products')}
              className={`px-2.5 py-1 rounded-lg shrink-0 ${
                mobileCaseTab === 'products' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Drugs & Reactions
            </button>
            <button
              onClick={() => setMobileCaseTab('naranjo')}
              className={`px-2.5 py-1 rounded-lg shrink-0 ${
                mobileCaseTab === 'naranjo' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Naranjo Scale
            </button>
          </div>

          {/* Mobile Case Content */}
          <div className="p-4 space-y-4">
            {/* SUB-TAB: 10 AI OUTPUTS */}
            {mobileCaseTab === 'ai_outputs' && (
              <div className="space-y-3.5 text-xs">
                {/* Action Flag Card */}
                {(() => {
                  const flag =
                    currentCase.aiAssessmentOutputs?.actionFlag ||
                    currentCase.actionFlag ||
                    (currentCase.priority.startsWith('P1')
                      ? 'Urgent clinical attention'
                      : 'Pharmacovigilance professional review');

                  return (
                    <div className="p-3.5 rounded-2xl bg-indigo-950/60 border border-indigo-700/60 text-white space-y-1">
                      <div className="text-[10px] uppercase font-bold text-amber-300">
                        9. Action Flag (Workflow Directive)
                      </div>
                      <div className="text-sm font-extrabold text-white">{flag}</div>
                      <div className="text-[11px] text-slate-300">
                        Priority: {currentCase.priority} · Expedited Filing: {currentCase.pegaSLA?.hoursRemaining ?? 24}h window
                      </div>
                    </div>
                  );
                })()}

                {/* 1. Extraction */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">1. Drug & ADR Extraction</div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Suspected Drug(s):</span>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {currentCase.drugs.filter((d) => d.role === 'Suspect').map((d, i) => (
                        <span key={i} className="px-2 py-0.5 bg-rose-500/20 text-rose-300 rounded font-bold">
                          {d.drugName} ({d.dose})
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Adverse Event(s):</span>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {currentCase.events.map((e, i) => (
                        <span key={i} className="px-2 py-0.5 bg-indigo-500/20 text-indigo-300 rounded font-bold">
                          {e.term} (SOC: {e.socTerm})
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 2. ADR Classification */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-1.5">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">2. ADR Classification</div>
                  <div className="font-bold text-white text-xs">
                    {currentCase.aiAssessmentOutputs?.adrClassification?.category || 'Type B - Idiosyncratic / Immune-mediated'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    SOC: {currentCase.events[0]?.socTerm}
                  </div>
                </div>

                {/* 3 & 4. Severity & Seriousness */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-800 border border-slate-700 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-rose-400">3. Severity</div>
                    <div className="text-sm font-bold text-white">
                      {currentCase.events[0]?.severityGrade || 'Severe'}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-800 border border-slate-700 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-indigo-400">4. Seriousness</div>
                    <div className="text-xs font-bold text-rose-400">
                      {currentCase.events.some((e) => e.isSerious) ? 'SERIOUS' : 'NON-SERIOUS'}
                    </div>
                  </div>
                </div>

                {/* 5. Causality */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-1.5">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">5. Causality Assessment</div>
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-white">WHO-UMC: {currentCase.whoUmcCategory}</span>
                    <span className="text-amber-300">Naranjo: {currentCase.naranjoScore} ({currentCase.naranjoCategory})</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {currentCase.aiAssessmentOutputs?.causalityAssessment?.rationale || 'Confirmed temporal sequence and dechallenge correlation.'}
                  </div>
                </div>

                {/* 6. Interaction */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-1.5">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">6. Drug-Drug Interaction</div>
                  <div className="font-bold text-white">
                    Status: {currentCase.aiAssessmentOutputs?.drugDrugInteraction?.status || 'Safe'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {currentCase.aiAssessmentOutputs?.drugDrugInteraction?.details || 'Screened for hepatic CYP450 competition and pharmacodynamic antagonism.'}
                  </div>
                </div>

                {/* 7 & 8. Duplicate & Recommendation */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">8. Clinical Recommendation</div>
                  <div className="text-slate-200 font-medium text-[11px]">
                    {currentCase.aiAssessmentOutputs?.clinicalRecommendation?.primaryRecommendation || 'Immediate discontinuation of suspect agent. Monitor biomarker recovery.'}
                  </div>
                </div>

                {/* 10. Summary */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">10. PV Report Summary</div>
                  <div className="p-2.5 bg-slate-900 rounded-xl font-mono text-[10px] text-slate-300 max-h-36 overflow-y-auto whitespace-pre-wrap">
                    {currentCase.aiAssessmentOutputs?.pvReportSummary || currentCase.clinicalSummary || currentCase.narrativeText}
                  </div>
                </div>
              </div>
            )}

            {/* SUB-TAB: OVERVIEW & PATIENT */}
            {mobileCaseTab === 'overview' && (
              <div className="space-y-3.5 text-xs">
                {/* Patient Card */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-indigo-400 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" />
                    <span>Patient Information</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div>Initials: <strong className="text-white">{currentCase.patient.initials}</strong></div>
                    <div>Age: <strong className="text-white">{currentCase.patient.age || 'Unreported'}</strong></div>
                    <div>Sex: <strong className="text-white">{currentCase.patient.sex}</strong></div>
                    <div>Weight: <strong className="text-white">{currentCase.patient.weightKg ? `${currentCase.patient.weightKg} kg` : 'Unreported'}</strong></div>
                  </div>
                </div>

                {/* Narrative Summary */}
                <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-indigo-400">Clinical Summary</div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{currentCase.clinicalSummary}</p>
                </div>

                {/* Vital Signs (if any) */}
                {currentCase.vitalSigns && Object.values(currentCase.vitalSigns).some(Boolean) && (
                  <div className="p-3.5 rounded-2xl bg-slate-800 border border-slate-700 space-y-2">
                    <div className="text-[10px] uppercase font-bold text-rose-400 flex items-center gap-1">
                      <HeartPulse className="w-3.5 h-3.5" />
                      <span>Vital Signs</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>BP: <strong className="text-white">{currentCase.vitalSigns.bloodPressure || 'N/A'}</strong></div>
                      <div>HR: <strong className="text-white">{currentCase.vitalSigns.heartRate || 'N/A'}</strong></div>
                      <div>Temp: <strong className="text-white">{currentCase.vitalSigns.temperature || 'N/A'}</strong></div>
                      <div>SpO2: <strong className="text-white">{currentCase.vitalSigns.oxygenSaturation || 'N/A'}</strong></div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SUB-TAB: PRODUCTS & REACTIONS */}
            {mobileCaseTab === 'products' && (
              <div className="space-y-3.5 text-xs">
                <div className="text-[10px] uppercase font-bold text-slate-400">Medications ({currentCase.drugs.length})</div>
                {currentCase.drugs.map((d, i) => {
                  const ddi = assessDrugDdiAndAdr(d, currentCase.drugs, currentCase.events);

                  return (
                    <div key={i} className="p-3 bg-slate-800 rounded-2xl border border-slate-700 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-xs">{d.drugName}</span>
                        <div className="flex items-center gap-1.5">
                          {ddi.hasInteraction && (
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-black uppercase ${
                                ddi.adrCausalityRole === 'Likely ADR Cause / Primary Driver'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {ddi.adrCausalityRole === 'Likely ADR Cause / Primary Driver'
                                ? '🚨 DDI ADR Cause'
                                : '⚠️ DDI Cofactor'}
                            </span>
                          )}
                          <span className="text-[10px] px-2 py-0.2 rounded font-bold bg-indigo-500/20 text-indigo-300">
                            {d.role}
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-300">
                        Dose: {d.dose} · {d.route} · {d.frequency}
                      </div>
                      {d.durationOfTherapy && (
                        <div className="text-[11px] text-slate-400">Duration: {d.durationOfTherapy}</div>
                      )}
                      {ddi.hasInteraction && (
                        <div className="p-2 rounded-lg bg-slate-900/60 border border-slate-700/60 text-[10px] text-slate-300 space-y-0.5">
                          <div className="text-amber-400 font-bold">
                            DDI: Interacts with {ddi.interactingDrugs.join(', ')}
                          </div>
                          <div className="text-slate-300">{ddi.adrMatchExplanation}</div>
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="text-[10px] uppercase font-bold text-slate-400 pt-2">Adverse Events ({currentCase.events.length})</div>
                {currentCase.events.map((e, i) => (
                  <div key={i} className="p-3 bg-slate-800 rounded-2xl border border-slate-700 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-xs">{e.term}</span>
                      <span className="text-[10px] font-bold text-rose-400">Severity: {e.severityGrade}</span>
                    </div>
                    <div className="text-[11px] text-slate-300">SOC: {e.socTerm} · Onset: {e.onsetDate}</div>
                    {e.signsAndSymptoms && (
                      <div className="text-[11px] text-slate-400 bg-slate-900/60 p-2 rounded-lg mt-1">
                        Signs: {e.signsAndSymptoms}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* SUB-TAB: INTERACTIVE NARANJO SCALE & ADR CAUSALITY */}
            {mobileCaseTab === 'naranjo' && (() => {
              const primaryDrug = currentCase.drugs.find((d) => d.role === 'Suspect') || currentCase.drugs[0];
              const primaryEvent = currentCase.events[0];
              const answers = currentCase.naranjoAnswers || {};

              const handleMobileNaranjoAnswer = (questionId: string, score: number) => {
                const updatedAnswers = { ...answers, [questionId]: score };
                const { totalScore, category } = calculateNaranjoScore(updatedAnswers);
                const hasAltCause = updatedAnswers.q5 === -1;
                const hasObjective = updatedAnswers.q10 === 1;
                const whoUmc = determineWhoUmcCategory(
                  totalScore,
                  primaryDrug?.dechallenge || 'Unknown',
                  primaryDrug?.rechallenge || 'Not Performed',
                  hasAltCause,
                  hasObjective
                );
                onUpdateCase({
                  ...currentCase,
                  naranjoAnswers: updatedAnswers,
                  naranjoScore: totalScore,
                  naranjoCategory: category,
                  whoUmcCategory: whoUmc,
                  workflowHistory: [
                    ...(currentCase.workflowHistory || []),
                    {
                      timestamp: new Date().toISOString(),
                      fromStage: currentCase.pegaStage,
                      toStage: currentCase.pegaStage,
                      step: 'Naranjo Scale Updated',
                      operator: currentUser?.name || 'Clinical Reviewer',
                      actionTaken: `Updated ${questionId} -> Score ${totalScore} (${category}), WHO-UMC: ${whoUmc}.`,
                      rationale: 'Interactive 10-item Naranjo causality recalculation.',
                    },
                  ],
                });
              };

              return (
                <div className="space-y-3 text-xs">
                  {/* Live Score & WHO-UMC Summary Banner */}
                  <div className="p-3.5 bg-indigo-950/70 rounded-2xl border border-indigo-700/60 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] text-indigo-300 uppercase font-bold block">Naranjo ADR Score</span>
                        <div className="text-xl font-black text-white">
                          {currentCase.naranjoScore}{' '}
                          <span className="text-xs font-semibold text-indigo-300">/ 13</span>
                        </div>
                      </div>
                      <div className="text-right space-y-1">
                        <span className="inline-block px-3 py-1 rounded-full font-bold bg-indigo-600 text-white text-xs">
                          {currentCase.naranjoCategory}
                        </span>
                        <div className="text-[10px] text-emerald-300 font-bold">
                          WHO-UMC: {currentCase.whoUmcCategory}
                        </div>
                      </div>
                    </div>

                    {/* Key ADR Parameters Grid */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-indigo-800/60 text-[11px]">
                      <div className="bg-slate-900/60 p-2 rounded-xl border border-slate-800">
                        <span className="text-[9px] uppercase text-slate-400 font-bold block">Suspected Drug</span>
                        <span className="font-bold text-white">{primaryDrug?.drugName || 'Not documented'}</span>
                      </div>
                      <div className="bg-slate-900/60 p-2 rounded-xl border border-slate-800">
                        <span className="text-[9px] uppercase text-slate-400 font-bold block">Reaction &amp; Severity</span>
                        <span className="font-bold text-rose-300">
                          {primaryEvent?.term || 'Not documented'} ({primaryEvent?.severityGrade || 'Not documented'})
                        </span>
                      </div>
                      <div className="bg-slate-900/60 p-2 rounded-xl border border-slate-800">
                        <span className="text-[9px] uppercase text-slate-400 font-bold block">Dechallenge / Rechallenge</span>
                        <span className="font-semibold text-slate-200">
                          {primaryDrug?.dechallenge || 'Not documented'} / {primaryDrug?.rechallenge || 'Not documented'}
                        </span>
                      </div>
                      <div className="bg-slate-900/60 p-2 rounded-xl border border-slate-800">
                        <span className="text-[9px] uppercase text-slate-400 font-bold block">Preventability / Serious</span>
                        <span className="font-semibold text-amber-300">
                          {currentCase.schumockCategory || (currentCase.events.some((e) => e.isSerious) ? 'Serious · Assess' : 'Non-serious')}
                        </span>
                      </div>
                    </div>

                    {currentCase.aiAssessmentOutputs?.clinicalRecommendation?.primaryRecommendation && (
                      <div className="bg-slate-900/70 p-2.5 rounded-xl border border-indigo-800/50 text-[11px] text-slate-200">
                        <span className="text-[9px] uppercase font-bold text-indigo-300 block mb-0.5">Management</span>
                        {currentCase.aiAssessmentOutputs.clinicalRecommendation.primaryRecommendation}
                      </div>
                    )}
                  </div>

                  {/* Interactive 10-Question Naranjo Algorithm */}
                  <div className="space-y-2">
                    <div className="text-[10px] uppercase font-bold text-slate-400 px-1">
                      10-Item Naranjo Probability Algorithm (Tap to Score)
                    </div>
                    {NARANJO_QUESTIONS.map((q, idx) => {
                      const currentVal = answers[q.id];
                      const isYes = currentVal === q.yesScore && q.yesScore !== q.unknownScore;
                      const isNo = currentVal === q.noScore && q.noScore !== q.unknownScore;
                      const isUnknown = currentVal === undefined || (!isYes && !isNo);

                      return (
                        <div key={q.id} className="p-3 bg-slate-800 rounded-2xl border border-slate-700 space-y-2">
                          <div className="text-xs font-semibold text-white leading-snug">
                            <span className="text-indigo-400 font-black mr-1">Q{idx + 1}.</span>
                            {q.question}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleMobileNaranjoAnswer(q.id, q.yesScore)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                isYes
                                  ? 'bg-emerald-600 text-white border-emerald-500'
                                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                              }`}
                            >
                              Yes ({q.yesScore >= 0 ? `+${q.yesScore}` : q.yesScore})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMobileNaranjoAnswer(q.id, q.noScore)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                isNo
                                  ? 'bg-rose-600 text-white border-rose-500'
                                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                              }`}
                            >
                              No ({q.noScore >= 0 ? `+${q.noScore}` : q.noScore})
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMobileNaranjoAnswer(q.id, q.unknownScore)}
                              className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                isUnknown
                                  ? 'bg-indigo-600/80 text-white border-indigo-500'
                                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:border-slate-500'
                              }`}
                            >
                              Unknown ({q.unknownScore})
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Sticky Bottom Actions in Detail Drawer */}
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-slate-900/95 backdrop-blur-md p-3 border-t border-slate-800 flex items-center gap-2">
            <button
              onClick={() => setShowCIOMS(true)}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-md"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CIOMS I Form</span>
            </button>

            <button
              onClick={() => setShowFollowUp(true)}
              className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border border-slate-700"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Follow-up Query</span>
            </button>
          </div>
        </div>
      )}

      {/* MOBILE BOTTOM NAVIGATION BAR (Ergonomic Android Bottom Nav) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 flex items-center justify-around py-2 px-1 safe-area-inset-bottom max-w-3xl mx-auto">
        <button
          onClick={() => setMobileTab('casesheet')}
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-colors cursor-pointer ${
            mobileTab === 'casesheet' ? 'text-emerald-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <div className="relative">
            <FileCheck className="w-5 h-5 mb-0.5" />
            <span className="absolute -top-1 -right-1 px-1 bg-emerald-500 text-white font-black text-[7px] rounded-full">OCR</span>
          </div>
          <span className="text-[10px]">Casesheet</span>
        </button>

        <button
          onClick={() => setMobileTab('ddi')}
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-colors cursor-pointer ${
            mobileTab === 'ddi' ? 'text-indigo-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-5 h-5 mb-0.5" />
          <span className="text-[10px]">DDI</span>
        </button>

        <button
          onClick={() => setMobileTab('agent')}
          className={`flex flex-col items-center justify-center py-1 px-1.5 rounded-xl transition-colors cursor-pointer ${
            mobileTab === 'agent' ? 'text-rose-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
          title="ADR Analysis with Naranjo Scale & WHO-UMC Causality"
        >
          <ShieldAlert className="w-5 h-5 mb-0.5" />
          <span className="text-[10px]">ADR</span>
        </button>

        <button
          onClick={() => setMobileTab('med_errors')}
          className={`flex flex-col items-center justify-center py-1 px-1.5 rounded-xl transition-colors cursor-pointer ${
            mobileTab === 'med_errors' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <AlertTriangle className="w-5 h-5 mb-0.5" />
          <span className="text-[10px]">Errors</span>
        </button>

        <button
          onClick={() => setMobileTab('cases')}
          className={`flex flex-col items-center justify-center py-1 px-2 rounded-xl transition-colors cursor-pointer relative ${
            mobileTab === 'cases' ? 'text-indigo-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FileText className="w-5 h-5 mb-0.5" />
          <span className="text-[10px]">Cases</span>
          {cases.length > 0 && (
            <span className="absolute top-0 right-2 w-2 h-2 rounded-full bg-indigo-500"></span>
          )}
        </button>

        <button
          onClick={() => setMobileTab('menu')}
          className={`flex flex-col items-center justify-center py-1 px-1.5 rounded-xl transition-colors cursor-pointer ${
            mobileTab === 'menu' ? 'text-indigo-400 font-bold' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Menu className="w-5 h-5 mb-0.5" />
          <span className="text-[10px]">Menu</span>
        </button>
      </nav>

      {/* CIOMS EXPORT MODAL */}
      {showCIOMS && currentCase && (
        <CIOMSExportModal
          currentCase={currentCase}
          onClose={() => setShowCIOMS(false)}
        />
      )}

      {/* FOLLOW UP QUERY MODAL */}
      {showFollowUp && currentCase && (
        <FollowUpLetterModal
          currentCase={currentCase}
          onClose={() => setShowFollowUp(false)}
          onSendQuery={(queryFieldId) => {
            const updatedAudit = currentCase.missingDataAudit.map((m) =>
              m.id === queryFieldId ? { ...m, resolved: true } : m
            );
            const updatedCase = {
              ...currentCase,
              missingDataAudit: updatedAudit,
            };
            onUpdateCase(updatedCase);
          }}
        />
      )}
      {/* SYSTEM CONFIGURATION MODAL */}
      {showConfigModal && (
        <SystemConfigModal
          config={systemConfig}
          onClose={() => setShowConfigModal(false)}
          onSaveConfig={setSystemConfig}
        />
      )}
    </div>
  );
};
