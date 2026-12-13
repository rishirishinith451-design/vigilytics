import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Search, X } from 'lucide-react';
import { CLINICAL_DRUG_DATABASE, ClinicalDrugInfo } from '../data/clinicalDrugDb';
import { searchGlobalDrugs, DrugSearchResult } from '../utils/drugSearchEngine';
import { recordClientPerf } from '../utils/perfMonitor';

interface DrugAutocompleteInputProps {
  value: string;
  onChange: (val: string) => void;
  onSelectDrug?: (drug: ClinicalDrugInfo) => void;
  placeholder?: string;
  className?: string;
  id?: string;
  autoFocus?: boolean;
}

const GENERIC_PLACEHOLDERS = [
  'per patient clinical prescription',
  'as prescribed',
  'as clinically indicated',
  'prescription formulation',
  'rxnorm',
  'source:',
];

function isValidClinicalField(val?: string): boolean {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  if (!lower) return false;
  return !GENERIC_PLACEHOLDERS.some((p) => lower.includes(p));
}

function normalizeNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function deduplicateResults(items: DrugSearchResult[]): DrugSearchResult[] {
  const seen = new Set<string>();
  const out: DrugSearchResult[] = [];
  for (const item of items) {
    const primaryName = (item.genericName || item.drugName || '').trim();
    const key = normalizeNameKey(primaryName || item.drugName || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

const PREINDEXED_LOCAL_DRUGS = CLINICAL_DRUG_DATABASE.map((d) => ({
  drug: d,
  searchBlob: `${d.drugName} ${d.genericName} ${d.brandExamples} ${d.drugClass}`.toLowerCase(),
}));

const DEFAULT_POPULAR_DRUGS: DrugSearchResult[] = deduplicateResults(
  CLINICAL_DRUG_DATABASE.slice(0, 12).map((d) => ({
    ...d,
    source: 'Local Formulary' as const,
    matchScore: 100,
  }))
);

interface DropdownRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export const DrugAutocompleteInput: React.FC<DrugAutocompleteInputProps> = ({
  value,
  onChange,
  onSelectDrug,
  placeholder = 'Search generic or brand medicine...',
  className = '',
  id,
  autoFocus = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<DrugSearchResult[]>(DEFAULT_POPULAR_DRUGS);
  const [isLoading, setIsLoading] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(-1);
  const [rect, setRect] = useState<DropdownRect | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeqRef = useRef(0);

  // Mobile-first full-width & virtual-keyboard-safe positioning using visualViewport
  const computePosition = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewportHeight = vv ? vv.height : window.innerHeight;
    const viewportWidth = vv ? vv.width : window.innerWidth;
    const isMobile = viewportWidth < 640;

    const spaceBelow = viewportHeight - box.bottom - 12;
    const spaceAbove = box.top - 12;
    const openAbove = spaceBelow < 190 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      170,
      Math.min(340, openAbove ? spaceAbove - 8 : spaceBelow - 8)
    );

    const width = isMobile
      ? Math.max(240, viewportWidth - 24)
      : Math.max(box.width, Math.min(460, viewportWidth - 24));
    const left = isMobile
      ? 12
      : Math.max(12, Math.min(box.left, viewportWidth - width - 12));
    const top = openAbove
      ? Math.max(12, box.top - maxHeight - 6)
      : Math.min(viewportHeight - 160, box.bottom + 6);

    setRect({ top, left, width, maxHeight });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    computePosition();
    const onReposition = () => computePosition();
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('scroll', onReposition);
    return () => {
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('scroll', onReposition);
    };
  }, [isOpen, computePosition]);

  // Fast debounced local + global search with pre-indexed <1ms local pass and perf instrumentation
  useEffect(() => {
    if (!isOpen) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);

    const trimmed = value.trim();
    if (!trimmed) {
      setSuggestions(DEFAULT_POPULAR_DRUGS);
      setIsLoading(false);
      return;
    }

    const lower = trimmed.toLowerCase();
    const localHits: DrugSearchResult[] = [];
    for (let i = 0; i < PREINDEXED_LOCAL_DRUGS.length; i++) {
      const entry = PREINDEXED_LOCAL_DRUGS[i];
      if (entry.searchBlob.includes(lower)) {
        localHits.push({ ...entry.drug, source: 'Local Formulary' as const, matchScore: 95 });
        if (localHits.length >= 14) break;
      }
    }
    const instantLocal = deduplicateResults(localHits);

    if (instantLocal.length > 0) {
      setSuggestions(instantLocal);
    }

    const seq = ++searchSeqRef.current;
    // Avoid spinner flash when we already rendered strong local hits
    if (instantLocal.length < 6) {
      setIsLoading(true);
    }
    const tStart = performance.now();
    debounceRef.current = setTimeout(async () => {
      try {
        const merged = await searchGlobalDrugs(trimmed);
        if (seq !== searchSeqRef.current) return;
        setSuggestions(deduplicateResults(merged));
        recordClientPerf({
          timestamp: new Date().toISOString(),
          operation: 'drug_autocomplete',
          url: `/api/drugs/search?q=${encodeURIComponent(trimmed)}`,
          status: 200,
          clientTotalMs: Math.round((performance.now() - tStart) * 10) / 10,
          serverTotalMs: null,
          cacheStatus: instantLocal.length >= 6 ? 'client-local' : null,
          serverStages: {},
        });
      } catch {
        if (seq !== searchSeqRef.current) return;
        setSuggestions(instantLocal);
      } finally {
        if (seq === searchSeqRef.current) {
          setIsLoading(false);
        }
      }
    }, 100);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [value, isOpen]);

  // Close dropdown on outside pointer click
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (wrapperRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const handleSelect = (drug: DrugSearchResult) => {
    const selectedName = (drug.genericName || drug.drugName || '').trim() || drug.drugName;
    onChange(drug.drugName || selectedName);
    if (onSelectDrug) {
      onSelectDrug({
        drugName: drug.drugName || selectedName,
        genericName: drug.genericName || drug.drugName || selectedName,
        brandExamples: drug.brandExamples || '',
        activeSubstance: drug.activeSubstance || drug.genericName || drug.drugName,
        drugClass: isValidClinicalField(drug.drugClass) ? drug.drugClass : '',
        defaultDose: isValidClinicalField(drug.defaultDose) ? drug.defaultDose : '',
        defaultRoute: isValidClinicalField(drug.defaultRoute) ? drug.defaultRoute : '',
        defaultFrequency: isValidClinicalField(drug.defaultFrequency) ? drug.defaultFrequency : '',
        typicalIndication: isValidClinicalField(drug.typicalIndication) ? drug.typicalIndication : '',
        commonAdrs: drug.commonAdrs || [],
        monitoringLabs: [],
      });
    }
    setIsOpen(false);
    setHighlightIndex(-1);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter') {
      if (highlightIndex >= 0 && highlightIndex < suggestions.length) {
        e.preventDefault();
        handleSelect(suggestions[highlightIndex]);
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const dropdownPortal =
    isOpen && rect && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: `${rect.top}px`,
              left: `${rect.left}px`,
              width: `${rect.width}px`,
              maxHeight: `${rect.maxHeight}px`,
              zIndex: 9999,
            }}
            className="bg-[#111113] border border-zinc-700 rounded-xl shadow-[0_20px_50px_rgba(0,0,0,0.92)] overflow-y-auto overflow-x-hidden overscroll-contain divide-y divide-zinc-800/80"
          >
            <div className="sticky top-0 z-10 px-3.5 py-2 bg-[#16161a] border-b border-zinc-800 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="min-w-0 truncate">
                {value.trim() ? `Results for "${value.trim()}"` : 'Common generic medicines'}
              </span>
              <span className="font-mono text-zinc-500 shrink-0">
                {isLoading ? 'Searching...' : `${suggestions.length} found`}
              </span>
            </div>

            {isLoading && suggestions.length === 0 && (
              <div className="px-4 py-5 flex items-center justify-center gap-2 text-xs text-zinc-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Searching drug formulary...</span>
              </div>
            )}

            {suggestions.length === 0 && !isLoading && (
              <div className="px-4 py-5 text-center text-xs text-zinc-400 leading-relaxed">
                No formulary suggestion for <span className="text-zinc-100 font-medium break-words">"{value.trim()}"</span>. Tap Look up or press Enter to query directly.
              </div>
            )}

            {suggestions.map((drug, idx) => {
              const isHighlighted = idx === highlightIndex;
              const primaryGeneric = (drug.genericName || drug.drugName || '').trim();
              const displayName = drug.drugName?.trim() || primaryGeneric;
              const showSeparateGeneric =
                primaryGeneric &&
                primaryGeneric.toLowerCase() !== displayName.toLowerCase();
              const drugClass = isValidClinicalField(drug.drugClass) ? drug.drugClass.trim() : '';
              const route = isValidClinicalField(drug.defaultRoute) ? drug.defaultRoute.trim() : '';
              const dose = isValidClinicalField(drug.defaultDose) ? drug.defaultDose.trim() : '';
              const brands = drug.brandExamples?.trim() || '';

              return (
                <button
                  key={`${normalizeNameKey(displayName)}-${idx}`}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseDown={(e) => {
                    // Keeps input focused on desktop click without hijacking mobile touch scrolling
                    e.preventDefault();
                  }}
                  onClick={() => handleSelect(drug)}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  className={`w-full min-h-[52px] text-left px-3.5 py-3 transition-colors cursor-pointer block ${
                    isHighlighted ? 'bg-zinc-800/95' : 'hover:bg-zinc-900 active:bg-zinc-800'
                  }`}
                >
                  {/* Full Generic / Drug Name — ALWAYS fully visible, never clipped or truncated */}
                  <div className="flex items-start justify-between gap-2.5">
                    <span className="text-[15px] font-semibold text-white leading-snug whitespace-normal break-words">
                      {displayName}
                    </span>
                    {route && (
                      <span className="shrink-0 text-[11px] font-mono text-zinc-400 pt-0.5">
                        {route}
                      </span>
                    )}
                  </div>

                  {/* Secondary Metadata: Generic Name, Class, Standard Dose */}
                  {(showSeparateGeneric || drugClass || dose) && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-300 leading-snug whitespace-normal break-words">
                      {showSeparateGeneric && (
                        <span>
                          <span className="text-zinc-500">Generic:</span> {primaryGeneric}
                        </span>
                      )}
                      {drugClass && (
                        <span>
                          <span className="text-zinc-500">Class:</span> {drugClass}
                        </span>
                      )}
                      {dose && <span className="font-mono text-zinc-400">{dose}</span>}
                    </div>
                  )}

                  {/* Tertiary Metadata: Brand Names */}
                  {brands && (
                    <div className="mt-1 text-[11.5px] text-zinc-500 leading-snug whitespace-normal break-words">
                      Brands: <span className="text-zinc-400">{brands}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={wrapperRef} className="relative w-full min-w-0">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 pointer-events-none" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
            setHighlightIndex(-1);
          }}
          onFocus={() => {
            setIsOpen(true);
            computePosition();
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          className={`w-full min-h-[44px] pl-10 pr-10 py-2.5 rounded-xl bg-[#09090b] text-zinc-100 placeholder:text-zinc-500 border border-zinc-800 focus:border-zinc-500 focus:outline-none text-sm transition-colors ${className}`}
        />
        <div className="absolute right-2 flex items-center gap-1">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-zinc-400 mr-1.5" />
          ) : value ? (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setHighlightIndex(-1);
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      </div>

      {dropdownPortal}
    </div>
  );
};

export default DrugAutocompleteInput;
