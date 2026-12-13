import { analysisCache, hashKey, normalizeTextToken } from './analysisCache';
import { lookupCuratedToxicology, POISON_CONTROL_NOTICE, SOURCE_POISON_CONTROL } from './toxicologyRegistry';
import type {
  CitationSource,
  DrugMonograph,
  RegionalAvailability,
  RegionalFormulationItem,
  ToxicityAndOverdose,
} from '../src/types/drugProfile';

// Verified INN <-> USAN international name equivalences
const INN_USAN_MAP: Record<string, { usan: string; inn: string; note: string }> = {
  paracetamol: { usan: 'acetaminophen', inn: 'paracetamol', note: 'INN: Paracetamol · USAN: Acetaminophen' },
  acetaminophen: { usan: 'acetaminophen', inn: 'paracetamol', note: 'USAN: Acetaminophen · INN: Paracetamol' },
  salbutamol: { usan: 'albuterol', inn: 'salbutamol', note: 'INN: Salbutamol · USAN: Albuterol' },
  albuterol: { usan: 'albuterol', inn: 'salbutamol', note: 'USAN: Albuterol · INN: Salbutamol' },
  adrenaline: { usan: 'epinephrine', inn: 'adrenaline', note: 'INN: Adrenaline · USAN: Epinephrine' },
  epinephrine: { usan: 'epinephrine', inn: 'adrenaline', note: 'USAN: Epinephrine · INN: Adrenaline' },
  noradrenaline: { usan: 'norepinephrine', inn: 'noradrenaline', note: 'INN: Noradrenaline · USAN: Norepinephrine' },
  lignocaine: { usan: 'lidocaine', inn: 'lignocaine', note: 'INN: Lignocaine · USAN: Lidocaine' },
  frusemide: { usan: 'furosemide', inn: 'frusemide', note: 'Former BAN: Frusemide · INN/USAN: Furosemide' },
  glibenclamide: { usan: 'glyburide', inn: 'glibenclamide', note: 'INN: Glibenclamide · USAN: Glyburide' },
  glyburide: { usan: 'glyburide', inn: 'glibenclamide', note: 'USAN: Glyburide · INN: Glibenclamide' },
  pethidine: { usan: 'meperidine', inn: 'pethidine', note: 'INN: Pethidine · USAN: Meperidine' },
  ciclosporin: { usan: 'cyclosporine', inn: 'ciclosporin', note: 'INN: Ciclosporin · USAN: Cyclosporine' },
  amoxycillin: { usan: 'amoxicillin', inn: 'amoxicillin', note: 'Standard INN/USAN spelling: Amoxicillin' },
};

export function resolveDrugSynonyms(rawName: string): {
  queryTerm: string;
  usanQuery: string;
  innAndUsanNote?: string;
} {
  const clean = String(rawName || '').trim();
  const lower = normalizeTextToken(clean);
  const mapped = INN_USAN_MAP[lower];
  if (mapped) {
    return {
      queryTerm: clean,
      usanQuery: mapped.usan,
      innAndUsanNote: mapped.note,
    };
  }
  return { queryTerm: clean, usanQuery: lower };
}

export interface FdaLabelSummary {
  setId?: string;
  effectiveDate?: string;
  dailyMedUrl?: string;
  genericName?: string;
  brandNames: string[];
  routes: string[];
  pharmClasses: string[];
  indicationsExcerpt?: string;
  dosageAndAdminExcerpt?: string;
  dosageFormsAndStrengthsExcerpt?: string;
  mechanismExcerpt?: string;
  contraindicationsExcerpt?: string;
  boxedWarningExcerpt?: string;
  warningsExcerpt?: string;
  adverseReactionsExcerpt?: string;
  interactionsExcerpt?: string;
  overdosageExcerpt?: string;
  patientCounselingExcerpt?: string;
  specificPopulationsExcerpt?: string;
}

export interface AuthoritativeDrugSnapshot {
  queryTerm: string;
  usanQuery: string;
  innAndUsanNote?: string;
  fdaLabel: FdaLabelSummary | null;
  rxTermsFormulations: RegionalFormulationItem[];
  curatedToxicology: ToxicityAndOverdose | null;
  sources: CitationSource[];
  timingsMs: {
    fdaMs: number;
    rxTermsMs: number;
    cacheHit: boolean;
  };
}

function formatFdaDate(raw?: string): string | undefined {
  if (!raw || !/^\d{8}$/.test(raw)) return undefined;
  return `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`;
}

function cleanExcerpt(arr?: string[], maxChars = 900): string | undefined {
  if (!Array.isArray(arr) || arr.length === 0) return undefined;
  const joined = arr.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return undefined;
  return joined.length > maxChars ? `${joined.slice(0, maxChars).trim()}…` : joined;
}

function scoreFdaLabelCandidate(item: any, targetLower: string): number {
  let score = 0;
  const generics: string[] = Array.isArray(item?.openfda?.generic_name) ? item.openfda.generic_name : [];
  const substances: string[] = Array.isArray(item?.openfda?.substance_name) ? item.openfda.substance_name : [];
  const productType = String(item?.openfda?.product_type?.[0] || '').toUpperCase();

  const exactGeneric = generics.some((g) => {
    const gl = g.toLowerCase().trim();
    return gl === targetLower || gl === `${targetLower} sodium` || gl === `${targetLower} hydrochloride` || gl === `${targetLower} calcium` || gl === `${targetLower} potassium`;
  });
  const isSingleSubstance = substances.length === 1 && substances[0].toLowerCase().includes(targetLower);
  const isCombo = generics.some((g) => /\band\b|\/|,/.test(g.toLowerCase())) && !/\band\b|\/|-/.test(targetLower);

  if (exactGeneric) score += 60;
  if (isSingleSubstance) score += 45;
  if (isCombo) score -= 50;
  if (productType.includes('PRESCRIPTION')) score += 25;
  if (Array.isArray(item?.overdosage) && item.overdosage[0]) score += 30;
  if (Array.isArray(item?.dosage_forms_and_strengths) && item.dosage_forms_and_strengths[0]) score += 20;
  if (Array.isArray(item?.clinical_pharmacology) && item.clinical_pharmacology[0]) score += 15;
  if (Array.isArray(item?.indications_and_usage) && item.indications_and_usage[0]) score += 15;
  if (Array.isArray(item?.drug_interactions) && item.drug_interactions[0]) score += 10;
  if (Array.isArray(item?.boxed_warning) && item.boxed_warning[0]) score += 10;
  if (item?.set_id) score += 10;
  return score;
}

async function fetchOpenFdaLabel(usanQuery: string): Promise<FdaLabelSummary | null> {
  const safeTerm = usanQuery.replace(/["\\]/g, '').trim();
  if (!safeTerm) return null;

  const queries = [
    `https://api.fda.gov/drug/label.json?search=openfda.generic_name:"${encodeURIComponent(safeTerm)}"&limit=4`,
    `https://api.fda.gov/drug/label.json?search=openfda.brand_name:"${encodeURIComponent(safeTerm)}"&limit=3`,
  ];

  let results: any[] = [];
  for (const url of queries) {
    try {
      const resp = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2600),
      });
      if (!resp.ok) continue;
      const json = await resp.json();
      if (Array.isArray(json?.results) && json.results.length > 0) {
        results = json.results;
        break;
      }
    } catch {
      // Fall through to next query or return null cleanly
    }
  }

  if (results.length === 0) return null;

  const targetLower = safeTerm.toLowerCase();
  results.sort((a, b) => scoreFdaLabelCandidate(b, targetLower) - scoreFdaLabelCandidate(a, targetLower));
  const best = results[0];

  // Collect deduplicated brand names and routes across matching single-ingredient labels
  const brandSet = new Set<string>();
  const routeSet = new Set<string>();
  const classSet = new Set<string>();

  for (const item of results.slice(0, 5)) {
    const isCombo =
      Array.isArray(item?.openfda?.generic_name) &&
      item.openfda.generic_name.some((g: string) => /\band\b|\//i.test(g)) &&
      !/\band\b|\/|-/i.test(targetLower);
    if (isCombo) continue;

    (item?.openfda?.brand_name || []).forEach((b: string) => {
      if (b && b.length <= 45) brandSet.add(b.trim());
    });
    (item?.openfda?.route || []).forEach((r: string) => {
      if (r) routeSet.add(r.trim());
    });
    (item?.openfda?.pharm_class_epc || []).forEach((c: string) => {
      if (c) classSet.add(c.replace(/\s*\[EPC\]\s*$/i, '').trim());
    });
  }

  const setId = typeof best?.set_id === 'string' ? best.set_id : undefined;
  return {
    setId,
    effectiveDate: formatFdaDate(best?.effective_time),
    dailyMedUrl: setId ? `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${encodeURIComponent(setId)}` : undefined,
    genericName: best?.openfda?.generic_name?.[0],
    brandNames: Array.from(brandSet).slice(0, 8),
    routes: Array.from(routeSet).slice(0, 6),
    pharmClasses: Array.from(classSet).slice(0, 4),
    indicationsExcerpt: cleanExcerpt(best?.indications_and_usage, 750),
    dosageAndAdminExcerpt: cleanExcerpt(best?.dosage_and_administration, 950),
    dosageFormsAndStrengthsExcerpt: cleanExcerpt(best?.dosage_forms_and_strengths, 550),
    mechanismExcerpt: cleanExcerpt(best?.mechanism_of_action || best?.clinical_pharmacology, 650),
    contraindicationsExcerpt: cleanExcerpt(best?.contraindications, 650),
    boxedWarningExcerpt: cleanExcerpt(best?.boxed_warning, 650),
    warningsExcerpt: cleanExcerpt(best?.warnings_and_cautions || best?.warnings, 750),
    adverseReactionsExcerpt: cleanExcerpt(best?.adverse_reactions, 750),
    interactionsExcerpt: cleanExcerpt(best?.drug_interactions, 750),
    overdosageExcerpt: cleanExcerpt(best?.overdosage, 1200),
    patientCounselingExcerpt: cleanExcerpt(best?.patient_counseling_information || best?.information_for_patients, 650),
    specificPopulationsExcerpt: cleanExcerpt(best?.use_in_specific_populations || best?.pregnancy, 650),
  };
}

function parseFormLabel(rawName: string): { route: string; dosageForm: string } {
  const match = rawName.match(/\(([^)]+)\)\s*$/);
  const inside = match ? match[1].trim() : 'Oral';
  const lower = inside.toLowerCase();

  if (lower.includes('inject') || lower.includes('iv') || lower.includes('infus')) {
    return { route: 'Injectable (IV / IM / SC)', dosageForm: inside };
  }
  if (lower.includes('inhal') || lower.includes('nebul')) {
    return { route: 'Inhalation', dosageForm: inside };
  }
  if (lower.includes('topical') || lower.includes('cream') || lower.includes('oint') || lower.includes('gel')) {
    return { route: 'Topical', dosageForm: inside };
  }
  if (lower.includes('transdermal') || lower.includes('patch')) {
    return { route: 'Transdermal', dosageForm: inside };
  }
  if (lower.includes('rectal') || lower.includes('supp')) {
    return { route: 'Rectal', dosageForm: inside };
  }
  if (lower.includes('nasal')) {
    return { route: 'Intranasal', dosageForm: inside };
  }
  if (lower.includes('ophthalm') || lower.includes('eye')) {
    return { route: 'Ophthalmic', dosageForm: inside };
  }
  if (lower.includes('oral') || lower.includes('pill') || lower.includes('tab') || lower.includes('cap') || lower.includes('liquid')) {
    return { route: 'Oral', dosageForm: inside };
  }
  return { route: inside, dosageForm: inside };
}

async function fetchNlmRxTermsFormulations(usanQuery: string): Promise<RegionalFormulationItem[]> {
  const safeTerm = usanQuery.trim();
  if (!safeTerm) return [];
  const wantsCombo = /\band\b|\/|-/.test(safeTerm.toLowerCase());

  try {
    const url = `https://clinicaltables.nlm.nih.gov/api/rxterms/v3/search?terms=${encodeURIComponent(
      safeTerm
    )}&ef=STRENGTHS_AND_FORMS,DISPLAY_NAME&maxList=18`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2200),
    });
    if (!resp.ok) return [];
    const json = await resp.json();
    const displayNames: string[] = Array.isArray(json?.[1]) ? json[1] : [];
    const strengthsArrays: string[][] = Array.isArray(json?.[2]?.STRENGTHS_AND_FORMS)
      ? json[2].STRENGTHS_AND_FORMS
      : [];

    const lowerTarget = safeTerm.toLowerCase();
    const byRouteForm = new Map<string, RegionalFormulationItem>();

    displayNames.forEach((disp, idx) => {
      const baseName = disp.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
      const isComboEntry = baseName.includes('/') || baseName.includes(' and ') || baseName.includes('-');
      if (!wantsCombo && isComboEntry) return;
      if (!baseName.startsWith(lowerTarget) && baseName !== lowerTarget) return;

      const strengths = Array.isArray(strengthsArrays[idx]) ? strengthsArrays[idx].filter(Boolean) : [];
      if (strengths.length === 0) return;

      const { route, dosageForm } = parseFormLabel(disp);
      const key = `${route}::${dosageForm}`.toLowerCase();
      const existing = byRouteForm.get(key);
      if (existing) {
        const merged = Array.from(new Set([...existing.strengths, ...strengths])).slice(0, 14);
        existing.strengths = merged;
      } else {
        byRouteForm.set(key, {
          dosageForm,
          route,
          strengths: strengths.slice(0, 14),
        });
      }
    });

    return Array.from(byRouteForm.values()).slice(0, 8);
  } catch {
    return [];
  }
}

const AUTHORITY_CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours

export async function fetchAuthoritativeDrugSnapshot(rawDrugName: string): Promise<AuthoritativeDrugSnapshot> {
  const { queryTerm, usanQuery, innAndUsanNote } = resolveDrugSynonyms(rawDrugName);
  const cacheKey = hashKey(`authority_drug::v1::${normalizeTextToken(usanQuery)}`);

  const cached = analysisCache.get<AuthoritativeDrugSnapshot>(cacheKey);
  if (cached.hit && cached.value) {
    return {
      ...cached.value,
      queryTerm,
      innAndUsanNote: innAndUsanNote || cached.value.innAndUsanNote,
      timingsMs: { fdaMs: 0, rxTermsMs: 0, cacheHit: true },
    };
  }

  const { value } = await analysisCache.withSingleFlight(cacheKey, async () => {
    const tFdaStart = performance.now();
    let fdaMs = 0;
    let rxTermsMs = 0;

    const fdaPromise = fetchOpenFdaLabel(usanQuery).finally(() => {
      fdaMs = Math.round(performance.now() - tFdaStart);
    });
    const tRxStart = performance.now();
    const rxPromise = fetchNlmRxTermsFormulations(usanQuery).finally(() => {
      rxTermsMs = Math.round(performance.now() - tRxStart);
    });

    const [fdaLabel, rxTermsFormulations] = await Promise.all([fdaPromise, rxPromise]);
    const curatedToxicology = lookupCuratedToxicology(usanQuery) || lookupCuratedToxicology(queryTerm);

    const sources: CitationSource[] = [];
    if (fdaLabel?.dailyMedUrl) {
      sources.push({
        title: `FDA Prescribing Information (${fdaLabel.genericName || queryTerm})`,
        organization: 'U.S. FDA / NIH NLM DailyMed',
        url: fdaLabel.dailyMedUrl,
        lastUpdated: fdaLabel.effectiveDate,
        scope: 'Official FDA label: indications, dosing, warnings, interactions, and overdosage',
      });
    } else if (fdaLabel) {
      sources.push({
        title: `openFDA Drug Labeling (${fdaLabel.genericName || queryTerm})`,
        organization: 'U.S. FDA openFDA',
        url: 'https://open.fda.gov/apis/drug/label/',
        lastUpdated: fdaLabel.effectiveDate,
        scope: 'Official FDA drug label',
      });
    }

    if (rxTermsFormulations.length > 0) {
      sources.push({
        title: 'RxTerms — Clinical Drug Strengths & Dosage Forms',
        organization: 'U.S. National Library of Medicine (NIH)',
        url: 'https://clinicaltables.nlm.nih.gov/apidoc/rxterms/v3/doc.html',
        scope: 'Verified United States marketed strengths, dosage forms, and routes',
      });
    }

    if (curatedToxicology?.sources?.length) {
      for (const s of curatedToxicology.sources) {
        if (!sources.some((x) => x.url && s.url && x.url === s.url)) {
          sources.push(s);
        }
      }
    }

    const snapshot: AuthoritativeDrugSnapshot = {
      queryTerm,
      usanQuery,
      innAndUsanNote,
      fdaLabel,
      rxTermsFormulations,
      curatedToxicology,
      sources,
      timingsMs: { fdaMs, rxTermsMs, cacheHit: false },
    };

    analysisCache.set(cacheKey, snapshot, {
      namespace: 'authority_drug',
      ttlMs: AUTHORITY_CACHE_TTL_MS,
      persistable: true,
    });

    return snapshot;
  });

  return value;
}

export function buildRegionalAvailability(
  snapshot: AuthoritativeDrugSnapshot,
  selectedRegion = 'United States',
  aiFormulations?: RegionalFormulationItem[]
): RegionalAvailability {
  const today = new Date().toISOString().split('T')[0];

  if (snapshot.rxTermsFormulations.length > 0) {
    const regionNote =
      selectedRegion && selectedRegion !== 'United States'
        ? `Listed strengths and dosage forms reflect United States (FDA / NLM RxTerms) approved products. Product strengths, salt forms, and brand availability in ${selectedRegion} may differ — verify against your local national formulary (e.g., CDSCO/IPC, MHRA/BNF, EMA).`
        : 'Listed strengths and dosage forms reflect United States FDA / NLM RxTerms marketed products. Availability varies by country, market, and manufacturer; not every strength or dosage form is available everywhere.';

    return {
      region: 'United States (FDA / NLM RxTerms)',
      selectedRegion,
      source: 'NIH National Library of Medicine RxTerms & U.S. FDA DailyMed',
      sourceUrl: snapshot.fdaLabel?.dailyMedUrl || 'https://clinicaltables.nlm.nih.gov/apidoc/rxterms/v3/doc.html',
      retrievedDate: snapshot.fdaLabel?.effectiveDate || today,
      formulations: snapshot.rxTermsFormulations,
      availabilityDisclaimer: regionNote,
    };
  }

  if (snapshot.fdaLabel?.dosageFormsAndStrengthsExcerpt) {
    return {
      region: 'United States (FDA Prescribing Information)',
      selectedRegion,
      source: 'U.S. FDA / DailyMed SPL',
      sourceUrl: snapshot.fdaLabel.dailyMedUrl || 'https://dailymed.nlm.nih.gov/',
      retrievedDate: snapshot.fdaLabel.effectiveDate || today,
      formulations: [
        {
          dosageForm: 'FDA-Labeled Dosage Forms & Strengths',
          route: snapshot.fdaLabel.routes.join(', ') || 'See FDA label',
          strengths: [snapshot.fdaLabel.dosageFormsAndStrengthsExcerpt],
        },
      ],
      availabilityDisclaimer:
        'Listed from U.S. FDA prescribing information. Approved strengths and dosage forms differ across countries and regions; verify local availability before prescribing or dispensing.',
    };
  }

  return {
    region: selectedRegion || 'Region-dependent (verify local formulary)',
    selectedRegion,
    source: 'Clinical Pharmacology Reference (verify local national formulary)',
    retrievedDate: today,
    formulations: Array.isArray(aiFormulations) ? aiFormulations : [],
    availabilityDisclaimer:
      'Verified live regulatory strength tables were not returned for this query. Strengths, release profiles, and dosage forms vary widely by country and manufacturer — confirm exact availability in your local regulatory formulary.',
  };
}

export function mergeToxicologyData(
  snapshot: AuthoritativeDrugSnapshot,
  aiToxicity?: Partial<ToxicityAndOverdose>
): ToxicityAndOverdose {
  const curated = snapshot.curatedToxicology;
  const fdaExcerpt = snapshot.fdaLabel?.overdosageExcerpt;
  const fdaSource: CitationSource | null = snapshot.fdaLabel?.dailyMedUrl
    ? {
        title: `FDA Prescribing Information — Overdosage (${snapshot.fdaLabel.genericName || snapshot.queryTerm})`,
        organization: 'U.S. FDA / NIH NLM DailyMed',
        url: snapshot.fdaLabel.dailyMedUrl,
        lastUpdated: snapshot.fdaLabel.effectiveDate,
        scope: 'Official FDA Overdosage section',
      }
    : null;

  if (curated) {
    const mergedSources = [...curated.sources];
    if (fdaSource && !mergedSources.some((s) => s.url === fdaSource.url)) {
      mergedSources.unshift(fdaSource);
    }
    return {
      ...curated,
      fdaOverdosageExcerpt: fdaExcerpt,
      sources: mergedSources,
    };
  }

  const sources: CitationSource[] = [];
  if (fdaSource) sources.push(fdaSource);
  if (Array.isArray(aiToxicity?.sources)) {
    for (const s of aiToxicity.sources) {
      if (s?.title && !sources.some((x) => x.title === s.title)) {
        sources.push(s);
      }
    }
  }
  sources.push(SOURCE_POISON_CONTROL);

  return {
    therapeuticDoseRanges: {
      adult: aiToxicity?.therapeuticDoseRanges?.adult || 'Verify indication-specific adult prescribing information.',
      pediatric:
        aiToxicity?.therapeuticDoseRanges?.pediatric ||
        'Verify weight/age-based pediatric labeling; do not extrapolate adult dosing.',
      maxDailyDoseAdult:
        aiToxicity?.therapeuticDoseRanges?.maxDailyDoseAdult ||
        'Not universally fixed — confirm maximum daily dose in product labeling for the specific indication.',
      maxDailyDosePediatric:
        aiToxicity?.therapeuticDoseRanges?.maxDailyDosePediatric ||
        'Confirm weight- and age-specific maximum in pediatric formulary.',
      routeAndIndicationNotes: aiToxicity?.therapeuticDoseRanges?.routeAndIndicationNotes,
    },
    toxicDoseThresholds: {
      established: Boolean(aiToxicity?.toxicDoseThresholds?.established),
      summary:
        aiToxicity?.toxicDoseThresholds?.summary ||
        'No single reliable toxic dose threshold is established across all patients; toxicity depends on dose, formulation, age, organ function, and co-ingestants.',
      adultThreshold: aiToxicity?.toxicDoseThresholds?.adultThreshold,
      pediatricThreshold: aiToxicity?.toxicDoseThresholds?.pediatricThreshold,
      acuteVsChronicNotes: aiToxicity?.toxicDoseThresholds?.acuteVsChronicNotes,
      patientSpecificFactors:
        aiToxicity?.toxicDoseThresholds?.patientSpecificFactors ||
        'Renal/hepatic impairment, extremes of age, drug interactions, and co-ingestants lower toxicity thresholds.',
    },
    overdoseSymptoms: {
      early:
        Array.isArray(aiToxicity?.overdoseSymptoms?.early) && aiToxicity.overdoseSymptoms.early.length > 0
          ? aiToxicity.overdoseSymptoms.early
          : ['Clinical presentation varies by dose and route; consult official labeling or Poison Control.'],
      severeOrDelayed:
        Array.isArray(aiToxicity?.overdoseSymptoms?.severeOrDelayed) &&
        aiToxicity.overdoseSymptoms.severeOrDelayed.length > 0
          ? aiToxicity.overdoseSymptoms.severeOrDelayed
          : ['Severe toxicity may involve CNS, cardiovascular, respiratory, renal, or hepatic compromise.'],
    },
    emergencySteps:
      Array.isArray(aiToxicity?.emergencySteps) && aiToxicity.emergencySteps.length > 0
        ? aiToxicity.emergencySteps
        : [
            'Call emergency medical services or a poison center immediately.',
            'Stabilize airway, breathing, and circulation (ABC) and assess vital signs and mental status.',
            'Document the exact product name, strength, formulation (IR vs ER), estimated quantity, and time of ingestion.',
          ],
    clinicalManagement:
      Array.isArray(aiToxicity?.clinicalManagement) && aiToxicity.clinicalManagement.length > 0
        ? aiToxicity.clinicalManagement
        : [
            'Provide supportive, symptom-directed care under clinician or medical toxicologist guidance.',
            'Evaluate for co-ingestions and monitor organ-specific laboratory parameters and ECG as clinically indicated.',
          ],
    antidote:
      aiToxicity?.antidote && typeof aiToxicity.antidote.hasSpecificAntidote === 'boolean'
        ? {
            ...aiToxicity.antidote,
            statusNote:
              aiToxicity.antidote.statusNote ||
              (aiToxicity.antidote.hasSpecificAntidote
                ? 'Verify exact antidote protocol with Poison Control or official prescribing information.'
                : 'No specific antidote is established. Management is supportive and symptom-directed.'),
          }
        : {
            hasSpecificAntidote: false,
            statusNote:
              'No specific antidote is reliably established in available verified sources. Contact Poison Control or a medical toxicologist for patient-specific overdose management.',
          },
    fdaOverdosageExcerpt: fdaExcerpt,
    poisonControlNotice: POISON_CONTROL_NOTICE,
    sources,
  };
}

export function buildRegulatoryFallbackMonograph(
  snapshot: AuthoritativeDrugSnapshot,
  selectedRegion: string
): DrugMonograph | null {
  if (!snapshot.fdaLabel && !snapshot.curatedToxicology && snapshot.rxTermsFormulations.length === 0) {
    return null;
  }

  const fda = snapshot.fdaLabel;
  const availability = buildRegionalAvailability(snapshot, selectedRegion);
  const toxicityAndOverdose = mergeToxicologyData(snapshot);
  const routes = Array.from(
    new Set([
      ...(fda?.routes || []),
      ...snapshot.rxTermsFormulations.map((f) => f.route),
    ])
  );

  return {
    drugName: snapshot.queryTerm,
    genericName: fda?.genericName || snapshot.queryTerm,
    innAndUsanNote: snapshot.innAndUsanNote,
    brandNames: fda?.brandNames || [],
    drugClass: fda?.pharmClasses?.join(', ') || 'See official FDA prescribing information',
    quickSummary:
      fda?.indicationsExcerpt?.slice(0, 260) ||
      'Official FDA / NLM reference data loaded. Retry to generate the structured clinical summary.',
    dosageForms: availability.formulations.map((f) => f.dosageForm),
    routes,
    availability,
    indications: fda?.indicationsExcerpt ? [fda.indicationsExcerpt] : [],
    mechanismOfAction:
      fda?.mechanismExcerpt || 'Consult linked FDA DailyMed Clinical Pharmacology section.',
    adultDosing:
      fda?.dosageAndAdminExcerpt ||
      'Consult linked official FDA prescribing information for indication-specific dosing.',
    contraindications: fda?.contraindicationsExcerpt ? [fda.contraindicationsExcerpt] : [],
    precautions: [
      ...(fda?.boxedWarningExcerpt ? [`Boxed Warning: ${fda.boxedWarningExcerpt}`] : []),
      ...(fda?.warningsExcerpt ? [fda.warningsExcerpt] : []),
    ],
    adverseEffects: {
      serious: fda?.boxedWarningExcerpt ? [fda.boxedWarningExcerpt] : [],
      common: fda?.adverseReactionsExcerpt ? [fda.adverseReactionsExcerpt] : [],
    },
    majorInteractions: fda?.interactionsExcerpt ? [fda.interactionsExcerpt] : [],
    pregnancyAndLactation: fda?.specificPopulationsExcerpt,
    patientCounselling: fda?.patientCounselingExcerpt ? [fda.patientCounselingExcerpt] : [],
    toxicityAndOverdose,
    sources: snapshot.sources,
    verificationStatus: 'regulatory_label_only',
    partialNotice:
      'Official U.S. FDA / NLM reference data and verified toxicology guidance are shown below. Automated clinical synthesis is temporarily unavailable — tap Retry for the full structured summary.',
    lastReviewedDate: fda?.effectiveDate || new Date().toISOString().split('T')[0],
  };
}
