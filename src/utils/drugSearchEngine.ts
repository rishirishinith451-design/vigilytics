import { ClinicalDrugInfo, CLINICAL_DRUG_DATABASE } from '../data/clinicalDrugDb';
import { EXTENDED_WORLD_DRUGS } from '../data/worldDrugsList';
import GLOBAL_DRUGS_DICT from '../data/globalDrugsDictionary.json';

export interface DrugSearchResult {
  drugName: string;
  genericName: string;
  brandExamples: string;
  activeSubstance: string;
  drugClass: string;
  defaultDose: string;
  defaultRoute: string;
  defaultFrequency: string;
  typicalIndication: string;
  commonAdrs: string[];
  source: 'Local Formulary' | 'Global Drug Registry' | 'RxNorm / NLM' | 'Spelling Suggestion';
  matchScore: number;
}

// Levenshtein distance for fuzzy matching
export function calculateLevenshtein(a: string, b: string): number {
  const an = a.length;
  const bn = b.length;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= bn; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= an; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= bn; i++) {
    for (let j = 1; j <= an; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }
  return matrix[bn][an];
}

// Pre-indexed static arrays built once at module load (avoids O(n) re-allocation and lowercasing on every keystroke)
const ALL_CLINICAL_INDEXED = [...CLINICAL_DRUG_DATABASE, ...EXTENDED_WORLD_DRUGS].map((item) => ({
  item,
  dName: item.drugName.toLowerCase(),
  gName: item.genericName.toLowerCase(),
  bName: item.brandExamples.toLowerCase(),
  aName: item.activeSubstance.toLowerCase(),
  key: item.drugName.toLowerCase().replace(/[^a-z0-9]/g, ''),
}));

const GLOBAL_DRUGS_INDEXED = (GLOBAL_DRUGS_DICT as string[]).map((rawName) => {
  const lower = rawName.toLowerCase();
  return {
    rawName,
    lower,
    key: lower.replace(/[^a-z0-9]/g, ''),
  };
});

// In-memory lookup maps for instant 0ms responses
const clinicalMap = new Map<string, ClinicalDrugInfo>();
for (const entry of ALL_CLINICAL_INDEXED) {
  clinicalMap.set(entry.dName, entry.item);
  clinicalMap.set(entry.gName, entry.item);
  clinicalMap.set(entry.aName, entry.item);
}

// Bounded cache for online queries to prevent redundant fetches
const searchCache = new Map<string, DrugSearchResult[]>();
const MAX_SEARCH_CACHE = 200;

export async function searchGlobalDrugs(query: string): Promise<DrugSearchResult[]> {
  const cleanQ = query.trim();
  if (!cleanQ || cleanQ.length < 1) {
    return CLINICAL_DRUG_DATABASE.slice(0, 10).map((d) => ({
      ...d,
      source: 'Local Formulary',
      matchScore: 100,
    }));
  }

  const lowerQ = cleanQ.toLowerCase();
  const results: DrugSearchResult[] = [];
  const seenNames = new Set<string>();

  // 1. Fast pass over curated clinical database (exact / prefix / brand / substring)
  for (let i = 0; i < ALL_CLINICAL_INDEXED.length; i++) {
    const { item, dName, gName, bName, aName, key } = ALL_CLINICAL_INDEXED[i];
    let score = 0;

    if (dName === lowerQ || gName === lowerQ || aName === lowerQ) {
      score = 100;
    } else if (dName.startsWith(lowerQ) || gName.startsWith(lowerQ) || aName.startsWith(lowerQ)) {
      score = 92 - (dName.length - lowerQ.length) * 0.2;
    } else if (bName.includes(lowerQ) && bName.split(',').some((b) => b.trim().startsWith(lowerQ))) {
      score = 88;
    } else if (dName.includes(lowerQ) || gName.includes(lowerQ) || aName.includes(lowerQ) || bName.includes(lowerQ)) {
      score = 78;
    } else if (lowerQ.length >= 3 && Math.abs(dName.length - lowerQ.length) <= 4) {
      const distName = calculateLevenshtein(lowerQ, dName.slice(0, Math.min(dName.length, lowerQ.length + 2)));
      const distGen = calculateLevenshtein(lowerQ, gName.slice(0, Math.min(gName.length, lowerQ.length + 2)));
      const minDist = Math.min(distName, distGen);
      if (minDist <= 1) score = 68;
      else if (minDist <= 2 && lowerQ.length >= 5) score = 58;
    }

    if (score > 50 && !seenNames.has(key)) {
      seenNames.add(key);
      results.push({
        drugName: item.drugName,
        genericName: item.genericName,
        brandExamples: item.brandExamples,
        activeSubstance: item.activeSubstance,
        drugClass: item.drugClass,
        defaultDose: item.defaultDose,
        defaultRoute: item.defaultRoute,
        defaultFrequency: item.defaultFrequency,
        typicalIndication: item.typicalIndication,
        commonAdrs: item.commonAdrs || [],
        source: 'Local Formulary',
        matchScore: score,
      });
    }
  }

  // 2. Fast exact/prefix/substring pass over 27,000+ Global Drugs Dictionary (no Levenshtein here)
  for (let i = 0; i < GLOBAL_DRUGS_INDEXED.length; i++) {
    const { rawName, lower: lowerName, key } = GLOBAL_DRUGS_INDEXED[i];
    if (seenNames.has(key)) continue;

    let score = 0;
    if (lowerName === lowerQ) {
      score = 99;
    } else if (lowerName.startsWith(lowerQ)) {
      score = 89 - Math.min(15, (lowerName.length - lowerQ.length) * 0.1);
    } else if (lowerName.includes(lowerQ)) {
      score = 74;
    }

    if (score > 50) {
      seenNames.add(key);
      const matchedClinical = clinicalMap.get(lowerName);
      results.push({
        drugName: rawName,
        genericName: matchedClinical?.genericName || rawName,
        brandExamples: matchedClinical?.brandExamples || '',
        activeSubstance: matchedClinical?.activeSubstance || rawName,
        drugClass: matchedClinical?.drugClass || 'World Formulary Medication',
        defaultDose: matchedClinical?.defaultDose || '',
        defaultRoute: matchedClinical?.defaultRoute || 'Oral / Systemic',
        defaultFrequency: matchedClinical?.defaultFrequency || '',
        typicalIndication: matchedClinical?.typicalIndication || '',
        commonAdrs: matchedClinical?.commonAdrs || [],
        source: 'Global Drug Registry',
        matchScore: score,
      });
      if (results.length >= 35) break;
    }
  }

  // Only run fuzzy Levenshtein scan over global dictionary when exact/prefix/substring yielded fewer than 6 hits
  if (results.length < 6 && lowerQ.length >= 3) {
    const firstChar = lowerQ[0];
    for (let i = 0; i < GLOBAL_DRUGS_INDEXED.length; i++) {
      const { rawName, lower: lowerName, key } = GLOBAL_DRUGS_INDEXED[i];
      if (seenNames.has(key)) continue;
      if (lowerName[0] !== firstChar) continue;
      if (Math.abs(lowerName.length - lowerQ.length) > 4) continue;

      const sliceLen = Math.min(lowerName.length, lowerQ.length + 2);
      const dist = calculateLevenshtein(lowerQ, lowerName.slice(0, sliceLen));
      const score = dist <= 1 ? 65 : dist <= 2 && lowerQ.length >= 5 ? 55 : 0;
      if (score > 50) {
        seenNames.add(key);
        results.push({
          drugName: rawName,
          genericName: rawName,
          brandExamples: '',
          activeSubstance: rawName,
          drugClass: 'World Formulary Medication',
          defaultDose: '',
          defaultRoute: 'Oral / Systemic',
          defaultFrequency: '',
          typicalIndication: '',
          commonAdrs: [],
          source: 'Global Drug Registry',
          matchScore: score,
        });
        if (results.length >= 20) break;
      }
    }
  }

  results.sort((a, b) => b.matchScore - a.matchScore);
  const topResults = results.slice(0, 20);

  // If we already have strong exact/prefix local matches (>= 8), return immediately without blocking on remote NIH
  const strongLocalCount = topResults.filter((r) => r.matchScore >= 85).length;
  if (strongLocalCount >= 8 || lowerQ.length < 3) {
    return topResults;
  }

  // Check client cache for remote additions
  if (searchCache.has(lowerQ)) {
    return mergeAndDeduplicate(topResults, searchCache.get(lowerQ) || []);
  }

  // 3. Query our server-cached /api/drugs/search endpoint (benefits from server LRU + disk cache & single-flight)
  try {
    const res = await fetch(`/api/drugs/search?q=${encodeURIComponent(cleanQ)}`, {
      signal: AbortSignal.timeout(1800),
    });
    if (!res.ok) return topResults;
    const data = await res.json();
    const onlineResults: DrugSearchResult[] = Array.isArray(data?.results)
      ? data.results.map((item: any) => ({
          drugName: item.name,
          genericName: item.name,
          brandExamples: item.brandOrForm || '',
          activeSubstance: item.name,
          drugClass: 'RxNorm Verified Formulation',
          defaultDose: '',
          defaultRoute: item.brandOrForm || 'Oral / Systemic',
          defaultFrequency: '',
          typicalIndication: '',
          commonAdrs: [],
          source: 'RxNorm / NLM' as const,
          matchScore: typeof item.score === 'number' ? Math.min(84, item.score) : 80,
        }))
      : [];

    if (searchCache.size >= MAX_SEARCH_CACHE) {
      const oldest = searchCache.keys().next().value;
      if (oldest) searchCache.delete(oldest);
    }
    searchCache.set(lowerQ, onlineResults);
    return mergeAndDeduplicate(topResults, onlineResults);
  } catch {
    return topResults;
  }
}

function mergeAndDeduplicate(
  local: DrugSearchResult[],
  online: DrugSearchResult[]
): DrugSearchResult[] {
  const seen = new Set<string>();
  const combined: DrugSearchResult[] = [];

  for (const item of local) {
    const key = item.drugName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(item);
    }
  }

  for (const item of online) {
    const key = item.drugName.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!seen.has(key)) {
      seen.add(key);
      combined.push(item);
    }
  }

  combined.sort((a, b) => b.matchScore - a.matchScore);
  return combined.slice(0, 25);
}
