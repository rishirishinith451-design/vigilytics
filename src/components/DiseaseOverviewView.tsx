import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { userDataService } from '../services/userDataService';
import { SavedDiseaseNote } from '../types/auth';
import { fetchJsonWithRetry } from '../utils/networkClient';
import { useStudio } from '../studio/StudioContext';

const DailyCasesheetAnalysis = lazy(() =>
  import('./DailyCasesheetAnalysis').then((m) => ({ default: m.DailyCasesheetAnalysis }))
);

interface DrugTreatmentRow {
  drugName: string;
  classOrLine: string;
  indication?: string;
  adultDose: string;
  pediatricDose?: string;
  route: string;
  frequency: string;
  duration: string;
  mechanismOfAction?: string;
  contraindications?: string;
  monitoring?: string;
  adjustments?: string;
}

interface ImportantDrugMechanism {
  drugOrClass: string;
  mechanism: string;
}

interface DiseaseDossier {
  diagnosis: string;
  isEmergency?: boolean;
  timeCriticalWarnings?: string[];
  summaryCard?: string;
  definition: string;
  classification?: string[];
  etiology?:
    | string
    | {
        primaryCauses?: string[];
        riskFactors?: string[];
        triggers?: string[];
      };
  clinicalManifestations?: {
    symptoms?: string[];
    signs?: string[];
    redFlags?: string[];
  };
  clinicalPresentation?: string;
  pathophysiology: string;
  pathophysiologyFlowchart?: string[] | string;
  diagnosisAndInvestigations?: {
    diagnosticCriteria?: string;
    laboratoryTests?: string[];
    imagingAndProcedures?: string[];
    differentialDiagnosis?: string[];
  };
  diagnosticCriteria?: string;
  standardTreatmentOverview?: string;
  emergencyTreatment?: string[];
  definitiveTreatment?: string[];
  drugTreatmentTable?: DrugTreatmentRow[];
  importantDrugMechanisms?: ImportantDrugMechanism[];
  firstLineTreatment?: string[] | string;
  secondLineTreatment?: string[] | string;
  supportiveManagement?: string[] | string;
  nonPharmacologicalManagement?: string[] | string;
  monitoringParameters?: string[] | string;
  complications?: string[] | string;
  patientCounselling?: string[] | string;
  prognosis?: string;
  patientSpecificCaveats?: string;
  guidelineVariations?: string;
  clinicalGuidelines?: string[];
}

interface DiseaseOverviewViewProps {
  initialTab?: 'disease' | 'casesheet';
  initialQuery?: string;
  onAskAerix?: (prompt: string) => void;
  isOnline?: boolean;
}

const QUICK_CONDITIONS = [
  'Ischemic Stroke',
  'Acute Pancreatitis',
  'Heart Failure (HFrEF)',
  'Diabetic Ketoacidosis',
  'Sepsis & Septic Shock',
  'Community-Acquired Pneumonia',
];

const diseaseCache = new Map<string, DiseaseDossier>();

function toList(val: string[] | string | undefined): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((v) => String(v || '').trim()).filter(Boolean);
  return String(val)
    .split(/\n|;/)
    .map((s) => s.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

const DiseaseSkeleton = () => (
  <div className="mono-card p-5 space-y-4 animate-pulse">
    <div className="h-7 bg-zinc-800 rounded-lg w-1/2" />
    <div className="h-4 bg-zinc-900 rounded w-5/6" />
    <div className="h-24 bg-zinc-900 rounded-xl w-full" />
    <div className="h-32 bg-zinc-900 rounded-xl w-full" />
  </div>
);

export const DiseaseOverviewView: React.FC<DiseaseOverviewViewProps> = ({
  initialTab = 'disease',
  initialQuery = '',
  onAskAerix,
  isOnline = true,
}) => {
  const { config } = useStudio();
  const disCopy = config.copy;
  const visibleDiseaseTabs = (
    [
      { id: 'disease' as const, ...disCopy.diseaseSubTabs.disease },
      { id: 'casesheet' as const, ...disCopy.diseaseSubTabs.casesheet },
    ]
  ).filter((t) => t.visible);
  const disAlignClass =
    disCopy.diseaseSubTabAlign === 'center'
      ? 'flex justify-center'
      : disCopy.diseaseSubTabAlign === 'stretch'
        ? 'w-full'
        : 'flex justify-start';

  const [subTab, setSubTab] = useState<'disease' | 'casesheet'>(initialTab);
  const [query, setQuery] = useState(initialQuery);
  const [dossier, setDossier] = useState<DiseaseDossier | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedNotes, setSavedNotes] = useState<SavedDiseaseNote[]>(
    () => userDataService.getSnapshot().savedDiseases
  );

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return userDataService.subscribe((data) => {
      setSavedNotes(data.savedDiseases || []);
    });
  }, []);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  const lookupDisease = async (diseaseName: string) => {
    const clean = diseaseName.trim();
    if (!clean) return;

    setQuery(clean);
    setErrorMsg(null);
    const cacheKey = clean.toLowerCase();

    const cached = diseaseCache.get(cacheKey);
    if (cached) {
      setDossier(cached);
      return;
    }

    const savedMatch = userDataService
      .getSnapshot()
      .savedDiseases.find((n) => n.diseaseName.toLowerCase() === cacheKey);
    if (savedMatch?.dossier && Object.keys(savedMatch.dossier).length > 3) {
      diseaseCache.set(cacheKey, savedMatch.dossier);
      setDossier(savedMatch.dossier);
      return;
    }

    if (!isOnline) {
      if (!savedMatch) {
        setErrorMsg('You are offline. Reconnect to generate a structured clinical disease reference.');
      }
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setDossier(null);

    try {
      const { ok, data } = await fetchJsonWithRetry<any>('/api/ai/disease-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        timeoutMs: 36000,
        maxRetries: 0,
        operationName: 'disease_lookup',
        body: JSON.stringify({ diseaseName: clean }),
      });

      if (!ok || !data.success || !data.result) {
        throw new Error(data.error || data.message || 'Could not generate disease overview.');
      }

      diseaseCache.set(cacheKey, data.result);
      setDossier(data.result);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'Unable to load disease overview. Please retry.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      lookupDisease(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const isSaved = Boolean(
    dossier &&
      savedNotes.some((n) => n.diseaseName.toLowerCase() === dossier.diagnosis.toLowerCase())
  );

  const handleSaveNote = async () => {
    if (!dossier) return;
    try {
      await userDataService.saveDiseaseNote({
        diseaseName: dossier.diagnosis,
        summary: dossier.summaryCard || dossier.definition?.slice(0, 220) || '',
        dossier,
      });
    } catch {}
  };

  const handleCopyDossier = () => {
    if (!dossier) return;
    const lines = [
      `${dossier.diagnosis}`,
      dossier.summaryCard ? `\nSummary: ${dossier.summaryCard}` : '',
      `\nDefinition:\n${dossier.definition}`,
      dossier.classification?.length ? `\nClassification:\n- ${dossier.classification.join('\n- ')}` : '',
      `\nPathophysiology:\n${dossier.pathophysiology}`,
      dossier.standardTreatmentOverview ? `\nStandard Treatment:\n${dossier.standardTreatmentOverview}` : '',
      toList(dossier.firstLineTreatment).length
        ? `\nFirst-Line Treatment:\n- ${toList(dossier.firstLineTreatment).join('\n- ')}`
        : '',
      dossier.prognosis ? `\nPrognosis:\n${dossier.prognosis}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(lines).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const flowchartSteps = Array.isArray(dossier?.pathophysiologyFlowchart)
    ? dossier.pathophysiologyFlowchart
    : typeof dossier?.pathophysiologyFlowchart === 'string'
      ? dossier.pathophysiologyFlowchart
          .split(/→|->|\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const emergencyWarnings = toList(dossier?.timeCriticalWarnings);
  const emergencyTx = toList(dossier?.emergencyTreatment);
  const definitiveTx = toList(dossier?.definitiveTreatment);
  const firstLineTx = toList(dossier?.firstLineTreatment);
  const secondLineTx = toList(dossier?.secondLineTreatment);
  const supportiveTx = toList(dossier?.supportiveManagement);
  const nonPharmTx = toList(dossier?.nonPharmacologicalManagement);

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-5 pb-20 md:pb-10">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Clean Monochrome Segmented Tabs */}
        <div className={disAlignClass}>
          <div
            className={`p-1 rounded-xl bg-[#111113] border border-zinc-800/90 gap-1 ${
              disCopy.diseaseSubTabAlign === 'stretch'
                ? 'grid w-full'
                : 'inline-flex flex-wrap'
            }`}
            style={
              disCopy.diseaseSubTabAlign === 'stretch'
                ? { gridTemplateColumns: `repeat(${Math.max(1, visibleDiseaseTabs.length)}, minmax(0, 1fr))` }
                : undefined
            }
          >
            {visibleDiseaseTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  subTab === t.id
                    ? 'bg-white text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {subTab === 'disease' && (
          <div className="space-y-5">
            {/* Search Box */}
            <div className="mono-card p-4 sm:p-5 space-y-3.5">
              <div>
                <h2 className="text-base font-semibold text-white">{disCopy.diseaseHeading}</h2>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                  {disCopy.diseaseSubtitle}
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  lookupDisease(query);
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    enterKeyHint="search"
                    placeholder={disCopy.diseasePlaceholder}
                    className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl bg-[#09090b] text-zinc-100 placeholder:text-zinc-500 border border-zinc-800 focus:border-zinc-500 focus:outline-none text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!query.trim() || isLoading}
                  className="shrink-0 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors cursor-pointer"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                  <span>Generate</span>
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {QUICK_CONDITIONS.map((cond) => (
                  <button
                    key={cond}
                    type="button"
                    onClick={() => lookupDisease(cond)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 border border-zinc-800/80 transition-colors cursor-pointer"
                  >
                    {cond}
                  </button>
                ))}
              </div>
            </div>

            {errorMsg && (
              <div className="mono-card p-4 flex items-center justify-between gap-3 border-zinc-700 text-sm text-zinc-200">
                <span className="leading-snug">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => lookupDisease(query)}
                  className="shrink-0 min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            )}

            {isLoading && <DiseaseSkeleton />}

            {/* Full 23-Section Structured Clinical Disease Reference */}
            {dossier && !isLoading && (
              <article className="mono-card p-4 sm:p-7 space-y-7">
                {/* Header */}
                <header className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-zinc-800">
                  <div className="space-y-1.5 min-w-0">
                    <h1 className="text-xl sm:text-3xl font-semibold text-white tracking-tight break-words">
                      {dossier.diagnosis}
                    </h1>
                    {dossier.summaryCard && (
                      <p className="text-sm text-zinc-300 leading-relaxed max-w-3xl">
                        {dossier.summaryCard}
                      </p>
                    )}
                    {dossier.clinicalGuidelines && dossier.clinicalGuidelines.length > 0 && (
                      <p className="text-xs text-zinc-500 font-mono pt-1 break-words">
                        Guidelines: {dossier.clinicalGuidelines.join(' · ')}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleSaveNote}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
                    >
                      {isSaved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                      <span>{isSaved ? 'Saved' : 'Save'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyDossier}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Copied' : 'Copy'}</span>
                    </button>
                    {onAskAerix && (
                      <button
                        type="button"
                        onClick={() =>
                          onAskAerix(`Let's discuss clinical pearls and patient-specific dosing cases for ${dossier.diagnosis}`)
                        }
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Ask AI</span>
                      </button>
                    )}
                  </div>
                </header>

                {/* Time-Critical Emergency Warnings (Shown prominently when applicable) */}
                {(dossier.isEmergency || emergencyWarnings.length > 0) && (
                  <div className="p-4 rounded-xl bg-[#16161a] border border-zinc-600 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>Time-Critical Emergency Considerations</span>
                    </div>
                    {emergencyWarnings.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1 text-sm text-zinc-200 leading-relaxed">
                        {emergencyWarnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* 1. Definition */}
                <section className="space-y-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Definition
                  </h2>
                  <p className="text-sm sm:text-[15px] text-zinc-200 leading-relaxed">
                    {dossier.definition}
                  </p>
                </section>

                {/* 2. Classification */}
                {dossier.classification && dossier.classification.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Classification & Staging
                    </h2>
                    <ul className="list-disc pl-5 space-y-1.5 text-sm text-zinc-200 leading-relaxed">
                      {dossier.classification.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* 3. Etiology & Risk Factors */}
                <section className="space-y-2.5">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Etiology & Risk Factors
                  </h2>
                  {typeof dossier.etiology === 'string' ? (
                    <p className="text-sm text-zinc-200 leading-relaxed">{dossier.etiology}</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-sm">
                      {dossier.etiology?.primaryCauses && dossier.etiology.primaryCauses.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Primary Causes</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {dossier.etiology.primaryCauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {dossier.etiology?.riskFactors && dossier.etiology.riskFactors.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Risk Factors</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {dossier.etiology.riskFactors.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {dossier.etiology?.triggers && dossier.etiology.triggers.length > 0 && (
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Precipitants / Triggers</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {dossier.etiology.triggers.map((t, i) => (
                              <li key={i}>{t}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* 4. Pathophysiology */}
                <section className="space-y-2">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Pathophysiology
                  </h2>
                  <p className="text-sm sm:text-[15px] text-zinc-200 leading-relaxed">
                    {dossier.pathophysiology}
                  </p>
                </section>

                {/* 5. Pathophysiology Flowchart */}
                {flowchartSteps.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Pathophysiology Flowchart
                    </h2>
                    <div className="flex flex-col items-stretch max-w-2xl">
                      {flowchartSteps.map((step, i) => (
                        <React.Fragment key={i}>
                          <div className="px-3.5 py-2.5 rounded-xl bg-[#0d0d10] border border-zinc-800 text-sm text-zinc-200 leading-snug flex items-start gap-3">
                            <span className="font-mono text-xs text-zinc-500 pt-0.5 shrink-0">
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <span className="break-words">{step.replace(/^Step\s*\d+\s*:\s*/i, '')}</span>
                          </div>
                          {i < flowchartSteps.length - 1 && (
                            <div className="flex justify-center py-1 text-zinc-600">
                              <ArrowDown className="w-4 h-4" />
                            </div>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </section>
                )}

                {/* 6 & 7. Signs, Symptoms & Clinical Presentation */}
                <section className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Signs, Symptoms & Clinical Presentation
                  </h2>
                  {dossier.clinicalPresentation && (
                    <p className="text-sm text-zinc-200 leading-relaxed">
                      {dossier.clinicalPresentation}
                    </p>
                  )}
                  {dossier.clinicalManifestations && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-sm">
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold text-zinc-300 mb-2">Symptoms</h3>
                        <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                          {(dossier.clinicalManifestations.symptoms || []).map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold text-zinc-300 mb-2">Physical Signs</h3>
                        <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                          {(dossier.clinicalManifestations.signs || []).map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3.5 rounded-xl bg-[#141417] border border-zinc-700/90">
                        <h3 className="text-xs font-semibold text-white mb-2">Red Flags / Severity</h3>
                        <ul className="list-disc pl-4 space-y-1 text-zinc-200">
                          {(dossier.clinicalManifestations.redFlags || []).map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}
                </section>

                {/* 8, 9 & 10. Diagnostic Criteria, Investigations & Differential Diagnosis */}
                <section className="space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Diagnostic Criteria, Investigations & Differential Diagnosis
                  </h2>
                  {dossier.diagnosisAndInvestigations ? (
                    <div className="space-y-3 text-sm">
                      {dossier.diagnosisAndInvestigations.diagnosticCriteria && (
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-1">Diagnostic Criteria</h3>
                          <p className="text-zinc-200 leading-relaxed">
                            {dossier.diagnosisAndInvestigations.diagnosticCriteria}
                          </p>
                        </div>
                      )}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Laboratory Investigations</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {(dossier.diagnosisAndInvestigations.laboratoryTests || []).map((l, i) => (
                              <li key={i}>{l}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Imaging & Procedures</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {(dossier.diagnosisAndInvestigations.imagingAndProcedures || []).map((im, i) => (
                              <li key={i}>{im}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <h3 className="text-xs font-semibold text-zinc-300 mb-2">Differential Diagnosis</h3>
                          <ul className="list-disc pl-4 space-y-1 text-zinc-300">
                            {(dossier.diagnosisAndInvestigations.differentialDiagnosis || []).map((d, i) => (
                              <li key={i}>{d}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-zinc-200 leading-relaxed">{dossier.diagnosticCriteria}</p>
                  )}
                </section>

                {/* 11. Standard Treatment (Emergency, Definitive, First-Line, Alternative, Supportive) */}
                <section className="space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Standard Treatment Strategy
                    </h2>
                    {dossier.standardTreatmentOverview && (
                      <p className="text-sm sm:text-[15px] text-zinc-200 leading-relaxed">
                        {dossier.standardTreatmentOverview}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    {emergencyTx.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#141417] border border-zinc-700">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-white mb-2">
                          Emergency Stabilization
                        </h3>
                        <ul className="list-disc pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                          {emergencyTx.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {firstLineTx.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-2">
                          First-Line Treatment
                        </h3>
                        <ul className="list-disc pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                          {firstLineTx.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {secondLineTx.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-2">
                          Alternative / Second-Line Treatment
                        </h3>
                        <ul className="list-disc pl-4 space-y-1.5 text-zinc-300 leading-relaxed">
                          {secondLineTx.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {definitiveTx.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-2">
                          Definitive Therapy
                        </h3>
                        <ul className="list-disc pl-4 space-y-1.5 text-zinc-300 leading-relaxed">
                          {definitiveTx.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {supportiveTx.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-2">
                          Supportive Care
                        </h3>
                        <ul className="list-disc pl-4 space-y-1.5 text-zinc-300 leading-relaxed">
                          {supportiveTx.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </section>

                {/* 12–16. Drug Treatment Table (Horizontally Scrollable on Mobile) */}
                {Array.isArray(dossier.drugTreatmentTable) && dossier.drugTreatmentTable.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Drug Treatment, Doses, Route, Frequency & Duration
                      </h2>
                      <span className="text-[11px] text-zinc-500 sm:hidden">Swipe table →</span>
                    </div>
                    <div className="overflow-x-auto -mx-1 px-1">
                      <div className="rounded-xl border border-zinc-800 overflow-hidden min-w-[680px]">
                        <table className="w-full text-left border-collapse text-xs sm:text-sm">
                          <thead className="bg-[#141417] border-b border-zinc-800 text-zinc-300">
                            <tr>
                              <th className="py-2.5 px-3 font-semibold">Generic Drug & Line</th>
                              <th className="py-2.5 px-3 font-semibold">Dose & Indication</th>
                              <th className="py-2.5 px-3 font-semibold">Route / Freq / Duration</th>
                              <th className="py-2.5 px-3 font-semibold">Contraindications, Monitoring & Adjustments</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/80">
                            {dossier.drugTreatmentTable.map((row, idx) => (
                              <tr key={idx} className="hover:bg-zinc-900/50">
                                <td className="py-3 px-3 align-top">
                                  <div className="font-semibold text-white">{row.drugName}</div>
                                  <div className="text-xs text-zinc-400 mt-0.5">{row.classOrLine}</div>
                                  {row.mechanismOfAction && (
                                    <div className="text-[11px] text-zinc-500 mt-1 leading-snug">
                                      MOA: {row.mechanismOfAction}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-3 align-top text-zinc-200">
                                  <div className="font-medium">{row.adultDose}</div>
                                  {row.indication && (
                                    <div className="text-xs text-zinc-400 mt-1">{row.indication}</div>
                                  )}
                                  {row.pediatricDose &&
                                    !/adult-focused|not applicable|verify weight/i.test(row.pediatricDose) && (
                                      <div className="text-xs text-zinc-400 mt-1">
                                        Peds: {row.pediatricDose}
                                      </div>
                                    )}
                                </td>
                                <td className="py-3 px-3 align-top font-mono text-xs text-zinc-300">
                                  <div>{row.route} · {row.frequency}</div>
                                  <div className="text-zinc-500 mt-1">{row.duration}</div>
                                </td>
                                <td className="py-3 px-3 align-top text-zinc-300 text-xs leading-relaxed space-y-1">
                                  {row.contraindications && (
                                    <div>
                                      <span className="text-zinc-500">CI:</span> {row.contraindications}
                                    </div>
                                  )}
                                  {row.monitoring && (
                                    <div>
                                      <span className="text-zinc-500">Monitor:</span> {row.monitoring}
                                    </div>
                                  )}
                                  {row.adjustments && (
                                    <div>
                                      <span className="text-zinc-500">Adjust:</span> {row.adjustments}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </section>
                )}

                {/* 17. Mechanism of Action of Important Drugs */}
                {dossier.importantDrugMechanisms && dossier.importantDrugMechanisms.length > 0 && (
                  <section className="space-y-2.5">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Mechanism of Action of Key Drugs
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                      {dossier.importantDrugMechanisms.map((item, i) => (
                        <div key={i} className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80">
                          <p className="text-xs font-semibold text-white">{item.drugOrClass}</p>
                          <p className="text-xs sm:text-sm text-zinc-300 mt-1 leading-relaxed">
                            {item.mechanism}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 18 & 19. Non-Pharmacological Management & Complications */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {nonPharmTx.length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Non-Pharmacological Management
                      </h2>
                      <ul className="list-disc pl-5 space-y-1.5 text-sm text-zinc-300 leading-relaxed">
                        {nonPharmTx.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {toList(dossier.complications).length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Complications
                      </h2>
                      <ul className="list-disc pl-5 space-y-1.5 text-sm text-zinc-300 leading-relaxed">
                        {toList(dossier.complications).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>

                {/* 20 & 21. Monitoring Parameters & Patient Counselling */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {toList(dossier.monitoringParameters).length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Monitoring Parameters
                      </h2>
                      <ul className="list-disc pl-5 space-y-1.5 text-sm text-zinc-300 leading-relaxed">
                        {toList(dossier.monitoringParameters).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {toList(dossier.patientCounselling).length > 0 && (
                    <section className="space-y-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Patient Counselling
                      </h2>
                      <ul className="list-disc pl-5 space-y-1.5 text-sm text-zinc-300 leading-relaxed">
                        {toList(dossier.patientCounselling).map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>

                {/* 22 & 23. Prognosis, Caveats & Guideline References */}
                <section className="space-y-2.5 pt-4 border-t border-zinc-800">
                  {dossier.prognosis && (
                    <div className="space-y-1">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        Prognosis
                      </h2>
                      <p className="text-sm sm:text-[15px] text-zinc-200 leading-relaxed">
                        {dossier.prognosis}
                      </p>
                    </div>
                  )}

                  {dossier.patientSpecificCaveats && (
                    <p className="text-xs text-zinc-400 leading-relaxed pt-1">
                      <span className="text-zinc-300 font-medium">Dosing & patient caveats:</span>{' '}
                      {dossier.patientSpecificCaveats}
                    </p>
                  )}

                  {dossier.guidelineVariations && (
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      <span className="text-zinc-300 font-medium">Guideline variations:</span>{' '}
                      {dossier.guidelineVariations}
                    </p>
                  )}

                  {dossier.clinicalGuidelines && dossier.clinicalGuidelines.length > 0 && (
                    <p className="text-xs text-zinc-500 font-mono pt-1">
                      References / Guidelines: {dossier.clinicalGuidelines.join(' · ')}
                    </p>
                  )}
                </section>
              </article>
            )}

            {/* Saved Disease Notes */}
            {savedNotes.length > 0 && !isLoading && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Saved Disease References ({savedNotes.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedNotes.map((note) => (
                    <div
                      key={note.id}
                      onClick={() => {
                        if (note.dossier) {
                          setDossier(note.dossier);
                          setQuery(note.diseaseName);
                        } else {
                          lookupDisease(note.diseaseName);
                        }
                      }}
                      className="group mono-card p-3.5 hover:border-zinc-700 transition-colors cursor-pointer flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white break-words">{note.diseaseName}</p>
                        {note.summary && (
                          <p className="text-xs text-zinc-400 line-clamp-2 mt-1">{note.summary}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          userDataService.deleteDiseaseNote(note.id).catch(() => {});
                        }}
                        aria-label="Delete saved disease note"
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CASE-SHEET ANALYSIS */}
        {subTab === 'casesheet' && (
          <Suspense fallback={<DiseaseSkeleton />}>
            <div className="monochrome-legacy-host">
              <DailyCasesheetAnalysis />
            </div>
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default DiseaseOverviewView;
