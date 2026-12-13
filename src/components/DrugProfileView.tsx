import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { CitationSource, DrugMonograph } from '../types/drugProfile';

interface DrugProfileViewProps {
  monograph: DrugMonograph;
  isSaved: boolean;
  savingDrug: boolean;
  onSave: () => void;
  onCopy: () => void;
  copied: boolean;
  onRetryFull?: () => void;
  onAskAerix?: (prompt: string) => void;
}

type SectionKey =
  | 'pharmacology'
  | 'dosing'
  | 'contraindications'
  | 'adverse'
  | 'interactions'
  | 'monitoring'
  | 'counselling';

const ALL_SECTION_KEYS: SectionKey[] = [
  'pharmacology',
  'dosing',
  'contraindications',
  'adverse',
  'interactions',
  'monitoring',
  'counselling',
];

function formatPkLines(pk?: DrugMonograph['pharmacokinetics']): Array<{ label?: string; text: string }> {
  if (!pk) return [];
  if (typeof pk === 'string') return pk.trim() ? [{ text: pk.trim() }] : [];
  const items: Array<{ label?: string; text: string }> = [];
  if (pk.absorption) items.push({ label: 'Absorption', text: pk.absorption });
  if (pk.distribution) items.push({ label: 'Distribution', text: pk.distribution });
  if (pk.metabolism) items.push({ label: 'Metabolism', text: pk.metabolism });
  if (pk.elimination) items.push({ label: 'Elimination', text: pk.elimination });
  return items;
}

function SourcesList({ sources, title = 'Authoritative Sources & Citations' }: { sources: CitationSource[]; title?: string }) {
  if (!sources || sources.length === 0) return null;
  return (
    <section className="pt-4 border-t border-zinc-800/80 space-y-2.5">
      <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">{title}</h4>
      <div className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800/80 bg-[#0d0d10]">
        {sources.map((src, idx) => (
          <div key={`${src.title}-${idx}`} className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
            <div className="min-w-0 space-y-0.5">
              <div className="font-medium text-zinc-200 break-words">
                {src.url ? (
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-zinc-100 hover:text-white underline decoration-zinc-600 underline-offset-2"
                  >
                    <span>{src.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 text-zinc-400" />
                  </a>
                ) : (
                  src.title
                )}
              </div>
              <div className="text-[11px] text-zinc-400">
                <span>{src.organization}</span>
                {src.lastUpdated && <span className="tabular-nums"> · Updated {src.lastUpdated}</span>}
                {src.scope && <span> · {src.scope}</span>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

interface AccordionSectionProps {
  title: string;
  preview: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  title,
  preview,
  isOpen,
  onToggle,
  children,
}) => (
  <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] overflow-hidden">
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={isOpen}
      className="w-full min-h-[48px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-zinc-900/60 transition-colors cursor-pointer"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold uppercase tracking-wider text-zinc-200">{title}</div>
        {!isOpen && preview && (
          <p className="text-xs text-zinc-400 truncate mt-0.5">{preview}</p>
        )}
      </div>
      {isOpen ? (
        <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
      ) : (
        <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
      )}
    </button>
    {isOpen && (
      <div className="px-4 pb-4 pt-3 border-t border-zinc-800/80 text-sm text-zinc-200 space-y-3">
        {children}
      </div>
    )}
  </div>
);

export const DrugProfileView: React.FC<DrugProfileViewProps> = ({
  monograph,
  isSaved,
  savingDrug,
  onSave,
  onCopy,
  copied,
  onRetryFull,
  onAskAerix,
}) => {
  const [profileTab, setProfileTab] = useState<'clinical' | 'toxicity'>('clinical');
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    pharmacology: false,
    dosing: true,
    contraindications: true,
    adverse: false,
    interactions: false,
    monitoring: false,
    counselling: false,
  });
  const [showFdaOverdoseExcerpt, setShowFdaOverdoseExcerpt] = useState(false);

  const primaryDisplayName = monograph.genericName?.trim() || monograph.drugName || '';
  const pkLines = useMemo(() => formatPkLines(monograph.pharmacokinetics), [monograph.pharmacokinetics]);
  const allExpanded = ALL_SECTION_KEYS.every((k) => openSections[k]);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAllSections = () => {
    const nextVal = !allExpanded;
    const updated = {} as Record<SectionKey, boolean>;
    for (const k of ALL_SECTION_KEYS) updated[k] = nextVal;
    setOpenSections(updated);
  };

  const toxicity = monograph.toxicityAndOverdose;
  const availability = monograph.availability;

  return (
    <article className="mono-card overflow-hidden">
      {/* Partial / Regulatory-Only Notice — Never present incomplete synthesis as complete */}
      {monograph.verificationStatus === 'regulatory_label_only' && (
        <div className="px-4 sm:px-6 py-3 bg-[#151518] border-b border-zinc-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-zinc-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-zinc-200 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {monograph.partialNotice ||
                'Official regulatory label and verified toxicology data are shown below. Automated clinical synthesis is temporarily unavailable.'}
            </p>
          </div>
          {onRetryFull && (
            <button
              type="button"
              onClick={onRetryFull}
              className="shrink-0 min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry full summary</span>
            </button>
          )}
        </div>
      )}

      {/* Sticky Compact Drug Identity Bar */}
      <div className="sticky top-0 z-10 bg-[#111113]/95 backdrop-blur-sm border-b border-zinc-800 px-4 sm:px-6 py-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg sm:text-2xl font-semibold text-white tracking-tight break-words leading-snug">
              {primaryDisplayName}
            </h3>
            <div className="mt-1 text-xs text-zinc-400 leading-relaxed break-words">
              {[
                monograph.innAndUsanNote,
                monograph.drugName &&
                monograph.genericName &&
                monograph.drugName.toLowerCase() !== monograph.genericName.toLowerCase() &&
                !monograph.innAndUsanNote
                  ? `Searched: ${monograph.drugName}`
                  : null,
                monograph.drugClass,
                monograph.routes?.length ? monograph.routes.join(', ') : monograph.route,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {monograph.brandNames && monograph.brandNames.length > 0 && (
              <div className="mt-1 text-xs text-zinc-400 break-words">
                <span className="text-zinc-500">Brands:</span>{' '}
                <span className="text-zinc-300">{monograph.brandNames.join(', ')}</span>
              </div>
            )}
          </div>

          <div className="shrink-0 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingDrug}
              onClick={onSave}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-700 hover:bg-zinc-800 disabled:opacity-50 text-xs font-medium text-zinc-100 transition-colors cursor-pointer"
            >
              {isSaved ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>Save</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onCopy}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-800 hover:bg-zinc-900 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            {onAskAerix && (
              <button
                type="button"
                onClick={() =>
                  onAskAerix(
                    `Review clinical dosing adjustments, drug interactions, and overdose monitoring for ${primaryDisplayName}`
                  )
                }
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Ask AI</span>
              </button>
            )}
          </div>
        </div>

        {/* Profile Sub-Tab Switcher: Clinical Profile | Toxicity & Overdose */}
        <div
          role="tablist"
          aria-label="Drug profile sections"
          className="grid grid-cols-2 sm:inline-flex p-1 rounded-xl bg-[#09090b] border border-zinc-800 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'clinical'}
            onClick={() => setProfileTab('clinical')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
              profileTab === 'clinical'
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            Clinical Profile
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={profileTab === 'toxicity'}
            onClick={() => setProfileTab('toxicity')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              profileTab === 'toxicity'
                ? 'bg-white text-zinc-950'
                : 'text-zinc-400 hover:text-zinc-100'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>Toxicity &amp; Overdose</span>
          </button>
        </div>
      </div>

      {/* TAB A: CLINICAL PROFILE */}
      {profileTab === 'clinical' && (
        <div className="p-4 sm:p-6 space-y-5 text-sm">
          {/* Concise At-a-Glance Summary */}
          <section className="space-y-3">
            {monograph.quickSummary && (
              <p className="text-sm text-zinc-100 leading-relaxed">{monograph.quickSummary}</p>
            )}

            {/* Key Regimen Metrics Strip */}
            {(monograph.route || monograph.frequency || monograph.duration || monograph.dosingDetails?.maxDailyDose) && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {monograph.route && (
                  <div className="p-3 rounded-lg bg-[#0d0d10] border border-zinc-800/80">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Route</div>
                    <div className="text-xs sm:text-sm text-zinc-100 mt-1 font-medium break-words">
                      {monograph.route}
                    </div>
                  </div>
                )}
                {monograph.frequency && (
                  <div className="p-3 rounded-lg bg-[#0d0d10] border border-zinc-800/80">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Frequency</div>
                    <div className="text-xs sm:text-sm text-zinc-100 mt-1 font-medium tabular-nums break-words">
                      {monograph.frequency}
                    </div>
                  </div>
                )}
                {monograph.duration && (
                  <div className="p-3 rounded-lg bg-[#0d0d10] border border-zinc-800/80">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Duration</div>
                    <div className="text-xs sm:text-sm text-zinc-100 mt-1 font-medium break-words">
                      {monograph.duration}
                    </div>
                  </div>
                )}
                {monograph.dosingDetails?.maxDailyDose && (
                  <div className="p-3 rounded-lg bg-[#0d0d10] border border-zinc-800/80">
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">Max Dose</div>
                    <div className="text-xs sm:text-sm text-zinc-100 mt-1 font-medium tabular-nums break-words">
                      {monograph.dosingDetails.maxDailyDose}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Primary Indications */}
            {monograph.indications && monograph.indications.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#0d0d10] border border-zinc-800/80 space-y-1.5">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Primary Clinical Uses / Indications
                </h4>
                <ul className="list-disc pl-4 space-y-1 text-zinc-200 leading-relaxed">
                  {monograph.indications.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* High-Priority Serious / Boxed Warning Preview */}
            {monograph.adverseEffects?.serious && monograph.adverseEffects.serious.length > 0 && (
              <div className="p-3.5 rounded-xl bg-[#151518] border border-zinc-700 space-y-1">
                <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-white">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>Serious / Boxed Warnings</span>
                </div>
                <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                  {monograph.adverseEffects.serious.join(' · ')}
                </p>
              </div>
            )}
          </section>

          {/* Available Strengths, Dose Forms & Routes (Regional & Source-Attributed) */}
          {availability && (
            <section className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] overflow-hidden">
              <div className="px-4 py-3 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Available Strengths, Dose Forms &amp; Routes
                  </h4>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    Region: <span className="text-zinc-200 font-medium">{availability.region}</span>
                    {availability.retrievedDate && (
                      <span className="tabular-nums"> · Label/Ref: {availability.retrievedDate}</span>
                    )}
                  </p>
                </div>
                <div className="text-[11px] text-zinc-400">
                  {availability.sourceUrl ? (
                    <a
                      href={availability.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-zinc-300 hover:text-white underline decoration-zinc-600 underline-offset-2"
                    >
                      <span>{availability.source}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span>{availability.source}</span>
                  )}
                </div>
              </div>

              {availability.formulations.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-zinc-800/80 text-[11px] uppercase tracking-wider text-zinc-500">
                        <th className="py-2.5 px-4 font-semibold">Dosage Form</th>
                        <th className="py-2.5 px-4 font-semibold">Route</th>
                        <th className="py-2.5 px-4 font-semibold">Available Strengths</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/70">
                      {availability.formulations.map((form, idx) => (
                        <tr key={`${form.dosageForm}-${idx}`} className="align-top">
                          <td className="py-2.5 px-4 font-medium text-zinc-100 whitespace-nowrap sm:whitespace-normal">
                            {form.dosageForm}
                          </td>
                          <td className="py-2.5 px-4 text-zinc-300 whitespace-nowrap sm:whitespace-normal">
                            {form.route}
                          </td>
                          <td className="py-2.5 px-4 text-zinc-200 tabular-nums leading-relaxed break-words">
                            {form.strengths.length > 0
                              ? form.strengths.join(' · ')
                              : 'Verify local marketed strengths'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-4 py-3 text-xs text-zinc-400 leading-relaxed">
                  Verified regulatory strength listings were not returned for this query. Consult your local national formulary for approved strengths and release formulations.
                </div>
              )}

              <div className="px-4 py-2.5 border-t border-zinc-800/80 bg-[#09090b] text-[11px] text-zinc-400 leading-relaxed">
                {availability.availabilityDisclaimer}
              </div>
            </section>
          )}

          {/* Expandable Clinical Detail Sections */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                Detailed Clinical Sections
              </h4>
              <button
                type="button"
                onClick={toggleAllSections}
                className="text-xs text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
              >
                {allExpanded ? 'Collapse all' : 'Expand all'}
              </button>
            </div>

            <AccordionSection
              title="Dosing, Pediatric Guidance & Organ Adjustments"
              preview={monograph.adultDosing}
              isOpen={openSections.dosing}
              onToggle={() => toggleSection('dosing')}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Adult Dosing
                  </div>
                  <p className="text-zinc-200 leading-relaxed tabular-nums">{monograph.adultDosing}</p>
                  {monograph.dosingDetails?.adultByIndication &&
                    monograph.dosingDetails.adultByIndication.length > 0 && (
                      <ul className="list-disc pl-4 pt-1 space-y-1 text-xs text-zinc-300 tabular-nums">
                        {monograph.dosingDetails.adultByIndication.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    )}
                </div>

                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Pediatric &amp; Weight-Based Dosing
                  </div>
                  <p className="text-zinc-200 leading-relaxed tabular-nums">
                    {monograph.dosingDetails?.pediatricWeightBased ||
                      monograph.pediatricDosing ||
                      'Verify age- and weight-based pediatric guidelines before dosing.'}
                  </p>
                </div>

                {monograph.dosingDetails?.administrationNotes && (
                  <div className="md:col-span-2 space-y-1 pt-2 border-t border-zinc-800/70">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Administration Notes
                    </div>
                    <p className="text-zinc-300 text-xs sm:text-sm leading-relaxed">
                      {monograph.dosingDetails.administrationNotes}
                    </p>
                  </div>
                )}

                <div className="space-y-1 pt-2 border-t border-zinc-800/70">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Renal Dose Adjustment
                  </div>
                  <p className="text-zinc-300 leading-relaxed">
                    {monograph.renalDoseAdjustment ||
                      monograph.renalHepaticAdjustments ||
                      'Verify eGFR/CrCl before prescribing.'}
                  </p>
                </div>

                <div className="space-y-1 pt-2 border-t border-zinc-800/70">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Hepatic Dose Adjustment
                  </div>
                  <p className="text-zinc-300 leading-relaxed">
                    {monograph.hepaticDoseAdjustment ||
                      monograph.renalHepaticAdjustments ||
                      'Use clinical caution in hepatic impairment.'}
                  </p>
                </div>

                {monograph.pregnancyAndLactation && (
                  <div className="md:col-span-2 space-y-1 pt-2 border-t border-zinc-800/70">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Pregnancy &amp; Lactation
                    </div>
                    <p className="text-zinc-300 leading-relaxed">{monograph.pregnancyAndLactation}</p>
                  </div>
                )}
              </div>
            </AccordionSection>

            <AccordionSection
              title="Contraindications & Precautions"
              preview={
                monograph.contraindications?.[0] ||
                monograph.precautions?.[0] ||
                'Absolute contraindications and special warnings'
              }
              isOpen={openSections.contraindications}
              onToggle={() => toggleSection('contraindications')}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Contraindications
                  </div>
                  {monograph.contraindications && monograph.contraindications.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1 text-zinc-200 leading-relaxed">
                      {monograph.contraindications.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">Verify hypersensitivity and official prescribing labeling.</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Precautions &amp; Warnings
                  </div>
                  {monograph.precautions && monograph.precautions.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1 text-zinc-300 leading-relaxed">
                      {monograph.precautions.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">Consult linked prescribing information for specific precautions.</p>
                  )}
                </div>
              </div>
            </AccordionSection>

            <AccordionSection
              title="Mechanism of Action & Pharmacology (PK / PD)"
              preview={monograph.mechanismOfAction}
              isOpen={openSections.pharmacology}
              onToggle={() => toggleSection('pharmacology')}
            >
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Mechanism of Action
                  </div>
                  <p className="text-zinc-200 leading-relaxed">{monograph.mechanismOfAction}</p>
                </div>
                {monograph.pharmacodynamics && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Pharmacodynamics
                    </div>
                    <p className="text-zinc-300 leading-relaxed">{monograph.pharmacodynamics}</p>
                  </div>
                )}
                {pkLines.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800/70">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Pharmacokinetics (ADME)
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs sm:text-sm">
                      {pkLines.map((item, idx) => (
                        <div key={idx} className="p-2.5 rounded-lg bg-[#09090b] border border-zinc-800/80">
                          {item.label && (
                            <dt className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                              {item.label}
                            </dt>
                          )}
                          <dd className="text-zinc-300 leading-relaxed mt-0.5">{item.text}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            </AccordionSection>

            <AccordionSection
              title="Adverse Effects (Serious & Common)"
              preview={
                monograph.adverseEffects?.serious?.[0] ||
                monograph.adverseEffects?.common?.slice(0, 3).join(', ') ||
                'Adverse reaction profile'
              }
              isOpen={openSections.adverse}
              onToggle={() => toggleSection('adverse')}
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-white">
                    Serious / Severe Adverse Effects
                  </div>
                  {monograph.adverseEffects?.serious && monograph.adverseEffects.serious.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1 text-zinc-200 leading-relaxed">
                      {monograph.adverseEffects.serious.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">No boxed warning extracted; review full label.</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Common Adverse Effects
                  </div>
                  {monograph.adverseEffects?.common && monograph.adverseEffects.common.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1 text-zinc-300 leading-relaxed">
                      {monograph.adverseEffects.common.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-400">See linked prescribing information.</p>
                  )}
                </div>
              </div>
            </AccordionSection>

            <AccordionSection
              title="Drug Interactions"
              preview={monograph.majorInteractions?.[0] || 'Clinically significant drug and food interactions'}
              isOpen={openSections.interactions}
              onToggle={() => toggleSection('interactions')}
            >
              {monograph.majorInteractions && monograph.majorInteractions.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                  {monograph.majorInteractions.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-400">
                  Run the Interactions tab for patient-specific multi-drug regimen screening.
                </p>
              )}
            </AccordionSection>

            <AccordionSection
              title="Monitoring Parameters"
              preview={monograph.monitoring?.slice(0, 2).join(' · ') || 'Laboratory and clinical monitoring'}
              isOpen={openSections.monitoring}
              onToggle={() => toggleSection('monitoring')}
            >
              {monograph.monitoring && monograph.monitoring.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                  {monograph.monitoring.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-400">Monitor clinical response, vital signs, and organ function per indication.</p>
              )}
            </AccordionSection>

            <AccordionSection
              title="Patient Counseling"
              preview={monograph.patientCounselling?.[0] || 'Administration, adherence, and red-flag symptoms'}
              isOpen={openSections.counselling}
              onToggle={() => toggleSection('counselling')}
            >
              {monograph.patientCounselling && monograph.patientCounselling.length > 0 ? (
                <ul className="list-disc pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                  {monograph.patientCounselling.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-400">Counsel on exact dosing schedule, missed doses, and urgent warning signs.</p>
              )}
            </AccordionSection>
          </div>

          <SourcesList sources={monograph.sources || []} />

          <p className="text-[11px] text-zinc-500 leading-relaxed pt-1">
            Clinical reference only — not a substitute for independent clinical judgment, institutional protocols, or emergency medical care. Confirm patient-specific dosing, regional product availability, and pregnancy/pediatric labeling with authoritative local formularies.
          </p>
        </div>
      )}

      {/* TAB B: TOXICITY & OVERDOSE */}
      {profileTab === 'toxicity' && (
        <div className="p-4 sm:p-6 space-y-5 text-sm">
          {/* Emergency & Poison Control Directive */}
          <div className="p-4 rounded-xl bg-[#151518] border border-zinc-700 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>Emergency &amp; Poison Center Guidance</span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
              {toxicity?.poisonControlNotice ||
                'Suspected overdose is a medical emergency. Contact local emergency services or a Poison Control Center immediately (US: 1-800-222-1222 · UK: 111 / 999 · India NPIC: 1800-116-117). This reference does not replace a clinician, medical toxicologist, or emergency care.'}
            </p>
          </div>

          {!toxicity ? (
            <div className="p-4 rounded-xl border border-zinc-800 bg-[#0d0d10] space-y-2 text-xs sm:text-sm text-zinc-300">
              <p>
                Structured toxicology guidance was not stored with this older saved profile. Refresh this medication to load verified FDA overdosage labeling, dose thresholds, and antidote data.
              </p>
              {onRetryFull && (
                <button
                  type="button"
                  onClick={onRetryFull}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Load verified toxicity profile</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* 1. Therapeutic Dose Ranges & Established Maximums */}
              <section className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Therapeutic Dose Ranges &amp; Maximum Doses
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
                  <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Adult Therapeutic Range
                    </div>
                    <p className="text-zinc-100 leading-relaxed tabular-nums">
                      {toxicity.therapeuticDoseRanges.adult || 'Verify indication-specific adult prescribing information.'}
                    </p>
                    {toxicity.therapeuticDoseRanges.maxDailyDoseAdult && (
                      <p className="text-xs text-zinc-300 pt-1 border-t border-zinc-800/70 tabular-nums">
                        <span className="text-zinc-500 font-medium">Max Daily (Adult): </span>
                        {toxicity.therapeuticDoseRanges.maxDailyDoseAdult}
                      </p>
                    )}
                  </div>

                  <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                      Pediatric / Weight-Based Range
                    </div>
                    <p className="text-zinc-100 leading-relaxed tabular-nums">
                      {toxicity.therapeuticDoseRanges.pediatric ||
                        'Verify age- and weight-based pediatric labeling; do not extrapolate adult doses.'}
                    </p>
                    {toxicity.therapeuticDoseRanges.maxDailyDosePediatric && (
                      <p className="text-xs text-zinc-300 pt-1 border-t border-zinc-800/70 tabular-nums">
                        <span className="text-zinc-500 font-medium">Max Daily (Pediatric): </span>
                        {toxicity.therapeuticDoseRanges.maxDailyDosePediatric}
                      </p>
                    )}
                  </div>
                </div>
                {toxicity.therapeuticDoseRanges.routeAndIndicationNotes && (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    <span className="text-zinc-300 font-medium">Route / Indication Notes: </span>
                    {toxicity.therapeuticDoseRanges.routeAndIndicationNotes}
                  </p>
                )}
              </section>

              {/* 2. Toxic-Dose Thresholds */}
              <section className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Toxic-Dose Thresholds
                  </h4>
                  <span className="text-[11px] font-mono text-zinc-400">
                    {toxicity.toxicDoseThresholds.established
                      ? 'Established clinical threshold'
                      : 'No single fixed threshold established'}
                  </span>
                </div>
                <p className="text-zinc-200 leading-relaxed">{toxicity.toxicDoseThresholds.summary}</p>

                {(toxicity.toxicDoseThresholds.adultThreshold || toxicity.toxicDoseThresholds.pediatricThreshold) && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
                    {toxicity.toxicDoseThresholds.adultThreshold && (
                      <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                          Adult Toxic Threshold
                        </div>
                        <p className="text-zinc-100 leading-relaxed tabular-nums">
                          {toxicity.toxicDoseThresholds.adultThreshold}
                        </p>
                      </div>
                    )}
                    {toxicity.toxicDoseThresholds.pediatricThreshold && (
                      <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                          Pediatric Toxic Threshold
                        </div>
                        <p className="text-zinc-100 leading-relaxed tabular-nums">
                          {toxicity.toxicDoseThresholds.pediatricThreshold}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {toxicity.toxicDoseThresholds.acuteVsChronicNotes && (
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    <span className="text-zinc-400 font-semibold">Acute vs Chronic / Repeated Dosing: </span>
                    {toxicity.toxicDoseThresholds.acuteVsChronicNotes}
                  </p>
                )}
                {toxicity.toxicDoseThresholds.patientSpecificFactors && (
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    <span className="text-zinc-300 font-semibold">Patient-Specific Risk Factors: </span>
                    {toxicity.toxicDoseThresholds.patientSpecificFactors}
                  </p>
                )}
              </section>

              {/* 3. Specific Antidote & Evidence-Based Dosing */}
              <section className="rounded-xl border border-zinc-700/90 bg-[#121215] p-4 space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                    Specific Antidote &amp; Regimen
                  </h4>
                  <span className="text-[11px] font-mono text-zinc-300">
                    {toxicity.antidote.hasSpecificAntidote
                      ? 'Evidence-supported antidote'
                      : 'No specific antidote established'}
                  </span>
                </div>

                {!toxicity.antidote.hasSpecificAntidote ? (
                  <div className="p-3.5 rounded-lg bg-[#09090b] border border-zinc-800 text-zinc-200 leading-relaxed">
                    <p className="font-medium text-white mb-1">No specific antidote is established.</p>
                    <p className="text-xs sm:text-sm text-zinc-300">{toxicity.antidote.statusNote}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <div className="text-base font-semibold text-white">
                        {toxicity.antidote.antidoteName}
                      </div>
                      <p className="text-xs sm:text-sm text-zinc-300 mt-0.5 leading-relaxed">
                        {toxicity.antidote.statusNote}
                      </p>
                    </div>

                    {toxicity.antidote.indicationCriteria && (
                      <div className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                        <span className="text-zinc-400 font-semibold">Indication Criteria: </span>
                        {toxicity.antidote.indicationCriteria}
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs sm:text-sm">
                      {toxicity.antidote.adultDosing && (
                        <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            Adult Antidote Dosing
                          </div>
                          <p className="text-zinc-100 leading-relaxed tabular-nums">
                            {toxicity.antidote.adultDosing}
                          </p>
                        </div>
                      )}
                      {toxicity.antidote.pediatricDosing && (
                        <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            Pediatric / Weight-Based Dosing
                          </div>
                          <p className="text-zinc-100 leading-relaxed tabular-nums">
                            {toxicity.antidote.pediatricDosing}
                          </p>
                        </div>
                      )}
                      {toxicity.antidote.route && (
                        <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            Route of Administration
                          </div>
                          <p className="text-zinc-100 leading-relaxed">{toxicity.antidote.route}</p>
                        </div>
                      )}
                      {toxicity.antidote.repeatSchedule && (
                        <div className="p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            Repeat Schedule / Infusion Course
                          </div>
                          <p className="text-zinc-100 leading-relaxed tabular-nums">
                            {toxicity.antidote.repeatSchedule}
                          </p>
                        </div>
                      )}
                      {toxicity.antidote.maximumDose && (
                        <div className="md:col-span-2 p-3 rounded-lg bg-[#09090b] border border-zinc-800/80 space-y-1">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                            Maximum Dose
                          </div>
                          <p className="text-zinc-100 leading-relaxed tabular-nums">
                            {toxicity.antidote.maximumDose}
                          </p>
                        </div>
                      )}
                    </div>

                    {toxicity.antidote.importantMonitoring && toxicity.antidote.importantMonitoring.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Antidote Monitoring
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-xs sm:text-sm text-zinc-200 leading-relaxed">
                          {toxicity.antidote.importantMonitoring.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {toxicity.antidote.cautions && toxicity.antidote.cautions.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-zinc-800/70">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                          Key Cautions &amp; Contraindications
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-xs sm:text-sm text-zinc-300 leading-relaxed">
                          {toxicity.antidote.cautions.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* 4. Overdose Symptoms */}
              <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Early Overdose Symptoms
                  </h4>
                  <ul className="list-disc pl-4 space-y-1 text-zinc-200 leading-relaxed">
                    {toxicity.overdoseSymptoms.early.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                    Severe or Delayed Toxicity
                  </h4>
                  <ul className="list-disc pl-4 space-y-1 text-zinc-200 leading-relaxed">
                    {toxicity.overdoseSymptoms.severeOrDelayed.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* 5. Emergency Steps & Clinical Management */}
              <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-white">
                    Immediate Emergency Steps
                  </h4>
                  <ol className="list-decimal pl-4 space-y-1.5 text-zinc-200 leading-relaxed">
                    {toxicity.emergencySteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>
                </div>

                <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] p-4 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                    Hospital &amp; Toxicology Management
                  </h4>
                  <ul className="list-disc pl-4 space-y-1.5 text-zinc-300 leading-relaxed">
                    {toxicity.clinicalManagement.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ul>
                </div>
              </section>

              {/* 6. Official FDA Overdosage Label Excerpt (Collapsible) */}
              {toxicity.fdaOverdosageExcerpt && (
                <div className="rounded-xl border border-zinc-800/90 bg-[#0d0d10] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowFdaOverdoseExcerpt((prev) => !prev)}
                    aria-expanded={showFdaOverdoseExcerpt}
                    className="w-full min-h-[46px] px-4 py-3 text-left flex items-center justify-between gap-2 hover:bg-zinc-900/60 transition-colors cursor-pointer"
                  >
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Official U.S. FDA Overdosage Label Excerpt
                    </span>
                    {showFdaOverdoseExcerpt ? (
                      <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                  </button>
                  {showFdaOverdoseExcerpt && (
                    <div className="px-4 pb-4 pt-3 border-t border-zinc-800/80 text-xs text-zinc-300 leading-relaxed whitespace-pre-line">
                      {toxicity.fdaOverdosageExcerpt}
                    </div>
                  )}
                </div>
              )}

              <SourcesList sources={toxicity.sources} title="Toxicology & Overdose Citations" />
            </>
          )}
        </div>
      )}
    </article>
  );
};

export default DrugProfileView;
