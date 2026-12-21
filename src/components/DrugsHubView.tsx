import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ClinicalDrugInfo } from '../data/clinicalDrugDb';
import { DrugAutocompleteInput } from './DrugAutocompleteInput';
import { DrugProfileView } from './DrugProfileView';
import { userDataService } from '../services/userDataService';
import { SavedDrugSearch } from '../types/auth';
import type { DrugMonograph } from '../types/drugProfile';
import { fetchJsonWithRetry } from '../utils/networkClient';
import { recordClientPerf } from '../utils/perfMonitor';
import { useStudio } from '../studio/StudioContext';

const DrugInteractionChecker = lazy(() =>
  import('./DrugInteractionChecker').then((m) => ({ default: m.DrugInteractionChecker }))
);
const MedicationErrorChecker = lazy(() =>
  import('./MedicationErrorChecker').then((m) => ({ default: m.MedicationErrorChecker }))
);

const REGION_OPTIONS = [
  'United States',
  'India',
  'United Kingdom',
  'European Union',
  'Global / Other',
] as const;

interface DrugsHubViewProps {
  initialTab?: 'lookup' | 'ddi' | 'errors';
  initialQuery?: string;
  onAskAerix?: (prompt: string) => void;
  isOnline?: boolean;
}

const monographCache = new Map<string, DrugMonograph>();

const ModuleSkeleton = () => (
  <div className="space-y-4 animate-pulse">
    <div className="h-11 bg-zinc-900 rounded-xl w-full" />
    <div className="h-32 bg-zinc-900 rounded-xl w-full" />
    <div className="h-32 bg-zinc-900 rounded-xl w-full" />
  </div>
);

function formatPkField(pk?: DrugMonograph['pharmacokinetics']): string[] {
  if (!pk) return [];
  if (typeof pk === 'string') return pk.trim() ? [pk.trim()] : [];
  const lines: string[] = [];
  if (pk.absorption) lines.push(`Absorption: ${pk.absorption}`);
  if (pk.distribution) lines.push(`Distribution: ${pk.distribution}`);
  if (pk.metabolism) lines.push(`Metabolism: ${pk.metabolism}`);
  if (pk.elimination) lines.push(`Elimination: ${pk.elimination}`);
  return lines;
}

export const DrugsHubView: React.FC<DrugsHubViewProps> = ({
  initialTab = 'lookup',
  initialQuery = '',
  onAskAerix,
  isOnline = true,
}) => {
  const { config } = useStudio();
  const drugsCopy = config.copy;
  const visibleDrugTabs = (
    [
      { id: 'lookup' as const, ...drugsCopy.drugsSubTabs.lookup },
      { id: 'ddi' as const, ...drugsCopy.drugsSubTabs.ddi },
      { id: 'errors' as const, ...drugsCopy.drugsSubTabs.errors },
    ]
  ).filter((t) => t.visible);
  const drugsAlignClass =
    drugsCopy.drugsSubTabAlign === 'center'
      ? 'flex justify-center'
      : drugsCopy.drugsSubTabAlign === 'stretch'
        ? 'w-full'
        : 'flex justify-start';

  const [subTab, setSubTab] = useState<'lookup' | 'ddi' | 'errors'>(initialTab);
  const [searchValue, setSearchValue] = useState(initialQuery);
  const [selectedRegion, setSelectedRegion] = useState<string>('United States');
  const [selectedLocal, setSelectedLocal] = useState<ClinicalDrugInfo | null>(null);
  const [monograph, setMonograph] = useState<DrugMonograph | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingSeconds, setLoadingSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [recentSearches, setRecentSearches] = useState<SavedDrugSearch[]>(
    () => userDataService.getSnapshot().drugSearches
  );
  const [savedDrugNames, setSavedDrugNames] = useState<Set<string>>(
    () => new Set(userDataService.getSnapshot().savedDrugs.map((d) => d.drugName.toLowerCase()))
  );
  const [savingDrug, setSavingDrug] = useState(false);

  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return userDataService.subscribe((data) => {
      setRecentSearches(data.drugSearches || []);
      setSavedDrugNames(new Set((data.savedDrugs || []).map((d) => d.drugName.toLowerCase())));
    });
  }, []);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  // Elapsed timer for honest "still checking" UX when a cold request exceeds 3 seconds
  useEffect(() => {
    if (!isLoading) {
      setLoadingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setLoadingSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isLoading]);

  const fetchMonograph = async (
    drugName: string,
    localMeta?: ClinicalDrugInfo,
    options?: { regionOverride?: string; forceRefresh?: boolean }
  ) => {
    const clean = drugName.trim();
    if (!clean) return;

    const regionToUse = options?.regionOverride || selectedRegion;
    const forceRefresh = Boolean(options?.forceRefresh);
    const tE2eStart = performance.now();

    setSearchValue(clean);
    if (localMeta) setSelectedLocal(localMeta);
    setErrorMsg(null);

    userDataService
      .saveDrugSearch({
        drugName: clean,
        genericName: localMeta?.genericName,
        drugClass: localMeta?.drugClass,
        route: localMeta?.defaultRoute,
        brandExamples: localMeta?.brandExamples,
      })
      .catch(() => {});

    const cacheKey = `${regionToUse.toLowerCase()}::${clean.toLowerCase()}`;
    if (!forceRefresh) {
      const cached = monographCache.get(cacheKey);
      if (cached && cached.verificationStatus !== 'regulatory_label_only') {
        setMonograph(cached);
        recordClientPerf({
          timestamp: new Date().toISOString(),
          operation: 'drug_profile_e2e',
          url: '/api/ai/drug-monograph',
          status: 200,
          clientTotalMs: Math.round((performance.now() - tE2eStart) * 10) / 10,
          serverTotalMs: 0,
          cacheStatus: 'client-cache',
          serverStages: {},
        });
        return;
      }

      // Check saved Firestore monographs — only serve directly if it already includes upgraded toxicity & availability data
      const savedMatch = userDataService
        .getSnapshot()
        .savedDrugs.find((d) => d.drugName.toLowerCase() === clean.toLowerCase());
      const savedMono = savedMatch?.monograph as DrugMonograph | undefined;
      if (
        savedMono &&
        Object.keys(savedMono).length > 3 &&
        (savedMono.toxicityAndOverdose && savedMono.availability || !isOnline)
      ) {
        monographCache.set(cacheKey, savedMono);
        setMonograph(savedMono);
        recordClientPerf({
          timestamp: new Date().toISOString(),
          operation: 'drug_profile_e2e',
          url: '/api/ai/drug-monograph',
          status: 200,
          clientTotalMs: Math.round((performance.now() - tE2eStart) * 10) / 10,
          serverTotalMs: 0,
          cacheStatus: 'client-cache',
          serverStages: {},
        });
        return;
      }
    }

    if (!isOnline) {
      setErrorMsg('You are offline. Reconnect to load the verified clinical drug profile and overdose data.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsLoading(true);
    setMonograph(null);

    try {
      const { ok, data, status } = await fetchJsonWithRetry<any>('/api/ai/drug-monograph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        timeoutMs: 34000,
        maxRetries: 0,
        operationName: 'drug_monograph',
        body: JSON.stringify({ drugName: clean, region: regionToUse, forceRefresh }),
      });
      if (!ok || !data.success || !data.monograph) {
        throw new Error(data.error || data.message || 'Could not load drug monograph.');
      }
      const loaded: DrugMonograph = data.monograph;
      // Only cache complete profiles client-side (never freeze a temporary regulatory-only fallback)
      if (loaded.verificationStatus !== 'regulatory_label_only') {
        monographCache.set(cacheKey, loaded);
      }
      setMonograph(loaded);
      recordClientPerf({
        timestamp: new Date().toISOString(),
        operation: 'drug_profile_e2e',
        url: '/api/ai/drug-monograph',
        status,
        clientTotalMs: Math.round((performance.now() - tE2eStart) * 10) / 10,
        serverTotalMs: null,
        cacheStatus: data.cached ? 'hit-memory' : 'miss',
        serverStages: {},
      });
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(err?.message || 'Unable to load drug monograph. Please retry.');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      fetchMonograph(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery]);

  const handleCancelLookup = () => {
    abortRef.current?.abort();
    setIsLoading(false);
  };

  const handleCopyMonograph = () => {
    if (!monograph) return;
    const tox = monograph.toxicityAndOverdose;
    const lines = [
      `${monograph.genericName || monograph.drugName} (${monograph.drugClass})`,
      monograph.innAndUsanNote || '',
      monograph.brandNames?.length ? `Brands: ${monograph.brandNames.join(', ')}` : '',
      monograph.quickSummary ? `Summary: ${monograph.quickSummary}` : '',
      monograph.indications?.length ? `Uses: ${monograph.indications.join('; ')}` : '',
      `MOA: ${monograph.mechanismOfAction}`,
      formatPkField(monograph.pharmacokinetics).length
        ? `Pharmacokinetics: ${formatPkField(monograph.pharmacokinetics).join(' | ')}`
        : '',
      `Adult Dose: ${monograph.adultDosing}`,
      monograph.pediatricDosing ? `Pediatric Dose: ${monograph.pediatricDosing}` : '',
      monograph.availability?.region
        ? `Strengths Region (${monograph.availability.region} — ${monograph.availability.source}): ${monograph.availability.formulations
            .map((f) => `${f.dosageForm} [${f.route}]: ${f.strengths.join(', ')}`)
            .join(' | ')}`
        : '',
      monograph.renalDoseAdjustment ? `Renal Adjustment: ${monograph.renalDoseAdjustment}` : '',
      monograph.hepaticDoseAdjustment ? `Hepatic Adjustment: ${monograph.hepaticDoseAdjustment}` : '',
      monograph.pregnancyAndLactation ? `Pregnancy & Lactation: ${monograph.pregnancyAndLactation}` : '',
      tox
        ? `Toxic Threshold: ${tox.toxicDoseThresholds.summary}`
        : '',
      tox
        ? `Antidote: ${
            tox.antidote.hasSpecificAntidote
              ? `${tox.antidote.antidoteName} — ${tox.antidote.adultDosing || tox.antidote.statusNote}`
              : 'No specific antidote established'
          }`
        : '',
    ]
      .filter(Boolean)
      .join('\n');
    navigator.clipboard?.writeText(lines).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const primaryDisplayName = monograph?.genericName?.trim() || monograph?.drugName || '';

  return (
    <div className="h-full overflow-y-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-5 pb-20 md:pb-10">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* Clean Monochrome Segmented Tabs (Owner-customizable alignment/labels/visibility) */}
        <div className={drugsAlignClass}>
          <div
            className={`p-1 rounded-xl bg-[#111113] border border-zinc-800/90 gap-1 ${
              drugsCopy.drugsSubTabAlign === 'stretch'
                ? 'grid w-full'
                : 'inline-flex flex-wrap'
            }`}
            style={
              drugsCopy.drugsSubTabAlign === 'stretch'
                ? { gridTemplateColumns: `repeat(${Math.max(1, visibleDrugTabs.length)}, minmax(0, 1fr))` }
                : undefined
            }
          >
            {visibleDrugTabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`min-h-[40px] px-2.5 sm:px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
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

        {/* TAB 1: COMPREHENSIVE DRUG PROFILE */}
        {subTab === 'lookup' && (
          <div className="space-y-5">
            <div className="mono-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-white">{drugsCopy.drugsHeading}</h2>
                  <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
                    {drugsCopy.drugsSubtitle}
                  </p>
                </div>

                {/* Compact Region Selector */}
                <label className="inline-flex items-center gap-1.5 text-xs text-zinc-400 shrink-0">
                  <Globe className="w-3.5 h-3.5 text-zinc-500" />
                  <span className="sr-only">Region</span>
                  <select
                    value={selectedRegion}
                    onChange={(e) => {
                      const nextRegion = e.target.value;
                      setSelectedRegion(nextRegion);
                      if (monograph?.drugName) {
                        fetchMonograph(monograph.drugName, undefined, { regionOverride: nextRegion });
                      }
                    }}
                    className="min-h-[36px] rounded-lg bg-[#09090b] border border-zinc-800 px-2.5 py-1 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none cursor-pointer"
                  >
                    {REGION_OPTIONS.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchMonograph(searchValue);
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <div className="flex-1 min-w-0">
                  <DrugAutocompleteInput
                    value={searchValue}
                    onChange={setSearchValue}
                    onSelectDrug={(drug) => fetchMonograph(drug.drugName, drug)}
                    placeholder={drugsCopy.drugsPlaceholder}
                  />
                </div>
                <button
                  type="submit"
                  disabled={!searchValue.trim() || isLoading}
                  className="shrink-0 min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors cursor-pointer"
                >
                  {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                  <span>Look up</span>
                </button>
              </form>

              {selectedLocal && !monograph && !isLoading && (
                <div className="pt-2.5 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-zinc-300">
                    <span className="font-semibold text-white break-words">{selectedLocal.drugName}</span>
                    {selectedLocal.drugClass && <span className="text-zinc-400">· {selectedLocal.drugClass}</span>}
                    {selectedLocal.defaultRoute && (
                      <span className="font-mono text-zinc-400">· {selectedLocal.defaultRoute}</span>
                    )}
                  </div>
                  {onAskAerix && (
                    <button
                      type="button"
                      onClick={() => onAskAerix(`Give complete clinical pharmacology profile for ${selectedLocal.drugName}`)}
                      className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Ask AI</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="mono-card p-4 flex items-center justify-between gap-3 border-zinc-700 text-sm text-zinc-200">
                <span className="leading-snug">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => fetchMonograph(searchValue, undefined, { forceRefresh: true })}
                  className="shrink-0 min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-white cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            )}

            {isLoading && (
              <div className="space-y-3">
                <div className="mono-card px-4 py-3 flex items-center justify-between gap-3 text-xs text-zinc-300">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Loader2 className="w-4 h-4 animate-spin text-zinc-200 shrink-0" />
                    <span className="truncate">
                      {loadingSeconds >= 3
                        ? `Still verifying FDA label, RxTerms strengths, and toxicology safety data (${loadingSeconds}s)...`
                        : `Loading verified clinical profile and overdose reference for "${searchValue.trim()}"...`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelLookup}
                    className="shrink-0 min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-700 hover:bg-zinc-800 text-xs text-zinc-300 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel</span>
                  </button>
                </div>
                <ModuleSkeleton />
              </div>
            )}

            {monograph && !isLoading && (
              <DrugProfileView
                monograph={monograph}
                isSaved={savedDrugNames.has((primaryDisplayName || monograph.drugName).toLowerCase())}
                savingDrug={savingDrug}
                onSave={async () => {
                  setSavingDrug(true);
                  try {
                    await userDataService.saveDrugNote({
                      drugName: primaryDisplayName || monograph.drugName,
                      summary: `${monograph.drugClass || ''} — ${monograph.quickSummary || monograph.mechanismOfAction || ''}`.slice(0, 280),
                      monograph,
                    });
                  } catch {
                  } finally {
                    setSavingDrug(false);
                  }
                }}
                onCopy={handleCopyMonograph}
                copied={copied}
                onRetryFull={() => fetchMonograph(monograph.drugName || primaryDisplayName, undefined, { forceRefresh: true })}
                onAskAerix={onAskAerix}
              />
            )}

            {/* Recent Drug Searches */}
            {recentSearches.length > 0 && !isLoading && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Recent Searches</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {recentSearches.slice(0, 9).map((item) => (
                    <div
                      key={item.id}
                      onClick={() => fetchMonograph(item.drugName)}
                      className="group mono-card px-3.5 py-2.5 min-h-[48px] hover:border-zinc-700 transition-colors cursor-pointer flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-100 break-words">{item.drugName}</p>
                        {item.drugClass && (
                          <p className="text-xs text-zinc-500 truncate">{item.drugClass}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          userDataService.deleteDrugSearch(item.id).catch(() => {});
                        }}
                        aria-label="Remove saved search"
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

        {/* TAB 2: DRUG-DRUG INTERACTIONS */}
        {subTab === 'ddi' && (
          <Suspense fallback={<ModuleSkeleton />}>
            <div className="monochrome-legacy-host">
              <DrugInteractionChecker />
            </div>
          </Suspense>
        )}

        {/* TAB 3: MEDICATION ERRORS */}
        {subTab === 'errors' && (
          <Suspense fallback={<ModuleSkeleton />}>
            <div className="monochrome-legacy-host">
              <MedicationErrorChecker />
            </div>
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default DrugsHubView;
