import type { ToxicityAndOverdose, CitationSource } from '../src/types/drugProfile';

export interface CuratedToxicologyEntry {
  canonicalKey: string;
  aliases: string[];
  data: ToxicityAndOverdose;
}

const POISON_CONTROL_NOTICE =
  'For any suspected overdose or poisoning, contact local emergency medical services immediately or call Poison Control (US Poison Help: 1-800-222-1222; UK NHS 111 / 999; India National Poisons Information Centre AIIMS: 1800-116-117 / 011-26589391). This reference does not replace emergency clinical care or a medical toxicologist.';

const SOURCE_POISON_CONTROL: CitationSource = {
  title: 'Poison Help — Emergency Poisoning Guidance',
  organization: 'America’s Poison Centers / HRSA',
  url: 'https://www.poisonhelp.org/',
  scope: 'Emergency triage and poison center guidance',
};

export const CURATED_TOXICOLOGY_REGISTRY: CuratedToxicologyEntry[] = [
  {
    canonicalKey: 'acetaminophen',
    aliases: ['acetaminophen', 'paracetamol', 'tylenol', 'dolo', 'crocin', 'calpol', 'panadol'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Oral: 325–650 mg every 4–6 hours, or 1,000 mg every 6 hours PRN (IV >=50 kg: 1,000 mg q6h or 650 mg q4h).',
        pediatric: 'Oral/Rectal: 10–15 mg/kg/dose every 4–6 hours PRN (IV 2–12 years: 15 mg/kg q6h or 12.5 mg/kg q4h).',
        maxDailyDoseAdult: '4,000 mg/day across all prescription and OTC products (<=2,000–3,000 mg/day advised in chronic alcohol use, malnutrition, low body weight <50 kg, or chronic liver disease).',
        maxDailyDosePediatric: '75 mg/kg/day, not to exceed 4,000 mg/day (some pediatric OTC labels cap at 5 doses/24 hours).',
        routeAndIndicationNotes: 'Weight-based dosing is mandatory in children and adults <50 kg; verify total acetaminophen across combination analgesics and cold/flu products.',
      },
      toxicDoseThresholds: {
        established: true,
        summary: 'Well-established acute single-ingestion and repeated supratherapeutic hepatotoxicity thresholds; risk assessment relies on the Rumack-Matthew nomogram for acute single ingestions.',
        adultThreshold: 'Acute single ingestion: >=7.5–10 g (or >=150–200 mg/kg) within 24 hours; severe hepatotoxicity risk increases sharply above 10–15 g.',
        pediatricThreshold: 'Acute single ingestion: >=150–200 mg/kg within 24 hours (evaluation threshold typically >=150 mg/kg, or >=200 mg/kg in healthy children <6 years per poison center protocols).',
        acuteVsChronicNotes: 'Repeated supratherapeutic ingestion (RSTI): >=10 g or >=200 mg/kg over 24 hours, or >=6 g/day or >=150 mg/kg/day for >=48 hours (lower thresholds in high-risk patients).',
        patientSpecificFactors: 'Chronic alcohol use, fasting/malnutrition, CYP2E1 inducers (isoniazid, carbamazepine), and baseline liver disease lower the threshold for hepatotoxicity.',
      },
      overdoseSymptoms: {
        early: [
          '0–24 hours (Stage 1): Often asymptomatic or nonspecific nausea, vomiting, anorexia, diaphoresis, malaise.',
        ],
        severeOrDelayed: [
          '24–72 hours (Stage 2): Right upper quadrant abdominal pain, rising AST/ALT, elevated bilirubin and INR.',
          '72–96 hours (Stage 3): Fulminant hepatic necrosis, jaundice, coagulopathy, hepatic encephalopathy, hypoglycemia, lactic acidosis, acute kidney injury, multi-organ failure.',
        ],
      },
      emergencySteps: [
        'Call emergency services or a poison center immediately; record exact product formulation (IR vs ER), estimated total mg ingested, and exact time of ingestion.',
        'Stabilize airway, breathing, and circulation (ABC).',
        'Obtain serum acetaminophen concentration at 4 hours post-ingestion (or immediately if time unknown or >4 hours elapsed) to plot on the Rumack-Matthew nomogram.',
        'Consider activated charcoal (1 g/kg PO, max 50 g) ONLY in alert patients with intact airway presenting within 1–4 hours of ingestion, per poison center/clinician direction.',
      ],
      clinicalManagement: [
        'Plot 4-to-24-hour serum acetaminophen concentration on the Rumack-Matthew nomogram (treatment line starts at 150 mcg/mL at 4 hours) for acute single ingestions.',
        'Obtain baseline and serial AST, ALT, total bilirubin, INR/PT, serum creatinine, glucose, electrolytes, venous blood gas/lactate, and pregnancy test if applicable.',
        'Initiate N-acetylcysteine (NAC) immediately without waiting for lab levels if ingestion time >8 hours, time unknown with suspected toxic dose, or clinical/biochemical evidence of liver injury.',
        'Evaluate King’s College Criteria early and consult hepatology / liver transplant center if fulminant hepatic failure develops.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific antidote established (FDA-approved): N-Acetylcysteine (NAC). Most effective when started within 8 hours of acute ingestion, but still indicated later if hepatotoxicity or detectable acetaminophen persists.',
        antidoteName: 'N-Acetylcysteine (NAC)',
        indicationCriteria: 'Serum acetaminophen level at or above the Rumack-Matthew treatment line (150 mcg/mL at 4 hours), detectable acetaminophen with elevated transaminases in RSTI, or suspected toxic ingestion with delayed labs >8 hours.',
        adultDosing: 'IV 21-hour standard FDA 3-bag regimen (total 300 mg/kg): Loading 150 mg/kg IV over 60 min -> 50 mg/kg IV over 4 hours -> 100 mg/kg IV over 16 hours (capped at 100 kg body weight per FDA label; consult poison center for patients >100 kg or massive overdose). Oral 72-hour regimen: Loading 140 mg/kg PO, then 70 mg/kg PO every 4 hours for 17 doses.',
        pediatricDosing: 'Weight-based (same mg/kg schedule as adult); adjust IV diluent volume strictly by weight (<40 kg) per FDA Acetadote dosing tables to prevent hyponatremia and fluid overload.',
        route: 'Intravenous (IV) or Oral (PO)',
        repeatSchedule: 'IV: Continue 100 mg/kg over 16 hours (6.25 mg/kg/hr) beyond 21 hours if acetaminophen remains detectable (>10 mcg/mL) or AST/ALT/INR remain elevated or rising. PO: Repeat 70 mg/kg q4h x 17 doses (repeat dose if vomited within 1 hour).',
        maximumDose: 'FDA IV label caps weight calculation at 100 kg (15 g / 5 g / 10 g bags) for standard dosing; high-dose/extended protocols for massive ingestions (>300 mcg/mL at 4h) require toxicologist guidance.',
        importantMonitoring: [
          'Repeat serum acetaminophen level, AST/ALT, and INR before stopping NAC infusion.',
          'Monitor for anaphylactoid reactions (flushing, urticaria, bronchospasm, hypotension) during IV loading; slow/pause infusion and treat with antihistamine/supportive care rather than permanently stopping NAC.',
          'Monitor serum sodium and fluid balance closely in children <40 kg receiving IV NAC.',
        ],
        cautions: [
          'Do not discontinue NAC until acetaminophen is undetectable AND transaminases/INR are normal or clearly improving.',
        ],
        sources: [
          {
            title: 'Acetadote (acetylcysteine) Injection — FDA Prescribing Information',
            organization: 'U.S. FDA / DailyMed (NLM)',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=acetylcysteine',
            scope: 'Antidote IV dosing and weight-based diluent tables',
          },
          {
            title: 'Acetaminophen Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK441917/',
            scope: 'Toxic thresholds, Rumack-Matthew nomogram, NAC protocols',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Acetaminophen Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK441917/',
          scope: 'Overdose thresholds, clinical stages, and NAC management',
        },
        {
          title: 'Acetadote (acetylcysteine) Injection — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=acetylcysteine',
          scope: 'Approved antidote regimen and monitoring',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'opioid',
    aliases: ['morphine', 'oxycodone', 'hydrocodone', 'hydromorphone', 'fentanyl', 'methadone', 'codeine', 'tramadol', 'meperidine', 'pethidine', 'heroine'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Highly individualized by specific opioid, formulation (IR vs ER), route, and prior opioid tolerance. Never extrapolate between opioid-naive and opioid-tolerant patients.',
        pediatric: 'Strictly weight-based and agent-specific; codeine and tramadol are contraindicated in children <12 years (and <18 years post-tonsillectomy/adenoidectomy) per FDA boxed warnings.',
        maxDailyDoseAdult: 'No universal ceiling dose for pure mu-opioid agonists in opioid-tolerant patients; dose is limited by respiratory depression and adverse effects (tramadol IR max 400 mg/day; ER max 300 mg/day).',
        maxDailyDosePediatric: 'Agent- and weight-specific; verify pediatric reference and avoid codeine/tramadol in restricted age groups.',
        routeAndIndicationNotes: 'IV, IM, SC, PO, transdermal, and transmucosal routes differ drastically in potency and onset.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No single fixed toxic dose threshold applies across patients because tolerance, specific opioid potency (e.g., fentanyl vs morphine), route, age, and co-ingestants (benzodiazepines, alcohol, gabapentinoids) drastically alter lethal thresholds.',
        adultThreshold: 'Depends on opioid tolerance and exact agent; even small doses can cause fatal respiratory depression in opioid-naive patients or with CNS depressant co-ingestion.',
        pediatricThreshold: 'Single adult tablet or partial transdermal patch can be fatal in a young child; any unintended pediatric exposure warrants immediate emergency evaluation.',
        acuteVsChronicNotes: 'Long-acting opioids (methadone, ER oxycodone/morphine) and high-potency synthetic opioids (fentanyl) cause prolonged or recurrent respiratory depression.',
        patientSpecificFactors: 'Opioid-naive status, renal impairment (accumulation of morphine/hydromorphone/tramadol metabolites), sleep apnea, COPD, and concomitant sedatives markedly increase risk.',
      },
      overdoseSymptoms: {
        early: [
          'Drowsiness, slurred speech, pinpoint pupils (miosis), slowed respiratory rate (<12 breaths/min).',
        ],
        severeOrDelayed: [
          'Apnea, cyanosis, unresponsiveness/coma, hypoxemia, bradycardia, hypotension, non-cardiogenic pulmonary edema, cardiac arrest.',
          'Agent-specific: QTc prolongation / Torsades de Pointes (methadone); seizures and serotonin syndrome (tramadol).',
        ],
      },
      emergencySteps: [
        'Call emergency services immediately.',
        'Assess airway and breathing first: support ventilation with bag-valve-mask / rescue breathing and supplemental oxygen immediately.',
        'Administer naloxone promptly if respiratory depression or unresponsiveness with suspected opioid toxicity is present.',
        'Remove any transdermal opioid patches using gloved hands and wash skin with water (not soap/alcohol).',
      ],
      clinicalManagement: [
        'Prioritize ventilation and oxygenation; titrate naloxone to restore adequate spontaneous respiration rather than full abrupt awakening.',
        'Observe continuously after naloxone because naloxone half-life (30–90 min) is shorter than most opioids (especially methadone and ER formulations), risking recurrent respiratory depression.',
        'Check fingerstick blood glucose, pulse oximetry, end-tidal CO2, ECG (QTc for methadone/loperamide), and evaluate for co-ingestions (e.g., acetaminophen in combination products).',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific antidote established (FDA-approved): Naloxone hydrochloride (competitive mu-opioid receptor antagonist).',
        antidoteName: 'Naloxone hydrochloride',
        indicationCriteria: 'Suspected or confirmed opioid overdose presenting with respiratory depression (RR <12/min or hypoxemia) or unresponsiveness.',
        adultDosing: 'Community/prehospital: 4 mg intranasal (1 spray in one nostril) OR 0.4–2 mg IM/SC/IV. Hospital IV titration (to avoid precipitated withdrawal in opioid-dependent patients): 0.04–0.4 mg IV initially, escalating every 2–3 minutes as needed for adequate ventilation.',
        pediatricDosing: 'FDA label: 0.01 mg/kg IV/IM/SC initially; if inadequate response, may give subsequent dose of 0.1 mg/kg (pediatric emergency dosing: 0.1 mg/kg IV/IO/IM up to 2 mg/dose in apnea/severe toxicity). Intranasal 4 mg spray is FDA-approved for community rescue across ages when IV access is unavailable.',
        route: 'Intranasal (IN), Intravenous (IV), Intramuscular (IM), Subcutaneous (SC), or Intraosseous (IO)',
        repeatSchedule: 'Repeat every 2–3 minutes if adequate spontaneous breathing is not restored. Continuous IV infusion (typically 2/3 of the initial effective wake-up dose per hour) may be required for long-acting opioids (e.g., methadone).',
        maximumDose: 'If no clinical response after cumulative 10 mg IV/IM/IN, reconsider diagnosis (non-opioid overdose, hypoxia, intracranial event) while continuing ventilatory support.',
        importantMonitoring: [
          'Continuous pulse oximetry, respiratory rate, capnography (EtCO2), level of consciousness, and blood pressure.',
          'Monitor for recurrent respiratory depression for at least 2–4 hours after short-acting opioids and >=12–24 hours for methadone or ER formulations.',
          'Monitor for acute opioid withdrawal (agitation, vomiting, tachycardia) and rare acute pulmonary edema.',
        ],
        cautions: [
          'In opioid-dependent patients, start with lower IV doses (0.04–0.1 mg) in hospital settings to restore breathing without precipitating severe withdrawal or aspiration.',
        ],
        sources: [
          {
            title: 'Narcan (naloxone HCl) Nasal Spray & Injection — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=naloxone',
            scope: 'FDA-approved adult & pediatric naloxone regimens',
          },
          {
            title: 'Opioid Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK470415/',
            scope: 'Clinical management and observation intervals',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Narcan (naloxone HCl) — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=naloxone',
          scope: 'Antidote dosing, route, and repeat intervals',
        },
        {
          title: 'Opioid Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK470415/',
          scope: 'Clinical presentation and resuscitation',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'warfarin',
    aliases: ['warfarin', 'coumadin', 'jantoven', 'warf'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Initial: typically 2–5 mg PO once daily (lower 2–2.5 mg in elderly, hepatic impairment, or interacting drugs); maintenance typically 2–10 mg/day titrated strictly to target INR (usually 2.0–3.0, or 2.5–3.5 for mechanical mitral valve).',
        pediatric: 'Initial: 0.1–0.2 mg/kg PO once daily (max 5–10 mg initial), adjusted by pediatric hematology to target INR.',
        maxDailyDoseAdult: 'No fixed numerical maximum; dosing is governed exclusively by target INR and bleeding risk.',
        maxDailyDosePediatric: 'No fixed maximum; governed strictly by serial INR monitoring.',
        routeAndIndicationNotes: 'Oral administration; dose requirements vary markedly with CYP2C9/VKORC1 genetics, vitamin K intake, and interacting medications.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No fixed toxic milligram threshold applies universally because anticoagulation sensitivity varies widely by baseline INR, chronicity, genetics, and liver function; clinical toxicity is defined by supratherapeutic INR and bleeding.',
        adultThreshold: 'Any supratherapeutic INR (>4.5 increases major bleeding risk markedly; INR >10 carries high hemorrhage risk). Single accidental ingestions in non-anticoagulated adults <0.5 mg/kg rarely cause significant coagulopathy, but intentional or repeated overdoses require serial INR checks.',
        pediatricThreshold: 'Accidental single ingestion of a small amount in a warfarin-naive child rarely causes coagulopathy (<0.5 mg/kg), but larger ingestions require 24–48 hour INR monitoring per poison center guidance.',
        acuteVsChronicNotes: 'INR elevation is delayed 24–48 hours post-ingestion (peak 48–72 hours) because clotting factors II, VII, IX, and X deplete gradually.',
        patientSpecificFactors: 'Concurrent antiplatelets/NSAIDs, CYP2C9 inhibitors (fluconazole, amiodarone, metronidazole), hepatic dysfunction, and age >65 markedly increase bleeding severity.',
      },
      overdoseSymptoms: {
        early: [
          'Often asymptomatic initially despite rising INR; minor mucosal bleeding (epistaxis, gingival bleeding, easy bruising).',
        ],
        severeOrDelayed: [
          'Gastrointestinal hemorrhage (hematemesis, melena), gross hematuria, retroperitoneal hematoma, intracranial hemorrhage (headache, focal neurologic deficits, altered mental status), hemorrhagic shock.',
        ],
      },
      emergencySteps: [
        'For any active major bleeding (GI, intracranial, hemodynamic instability), activate emergency services immediately.',
        'Hold warfarin and any concomitant antiplatelet or NSAID agents.',
        'Obtain STAT INR/PT, CBC/hemoglobin, type and crossmatch, and targeted imaging (e.g., head CT if any neurological symptoms or head trauma).',
      ],
      clinicalManagement: [
        'INR 4.5–10 without bleeding: Hold 1–2 doses of warfarin and recheck INR; routine vitamin K is generally not required unless bleeding risk is high (per ACCP/ASH guidelines).',
        'INR >10 without active bleeding: Hold warfarin and administer oral Vitamin K1 (phytonadione 2.5–5 mg PO); recheck INR in 24 hours.',
        'Major or life-threatening bleeding (any elevated INR): Administer 4-Factor Prothrombin Complex Concentrate (4F-PCC) IV PLUS Vitamin K1 5–10 mg slow IV infusion for immediate and sustained reversal.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific reversal agents established: Vitamin K1 (Phytonadione) for factor synthesis restoration, combined with 4-Factor Prothrombin Complex Concentrate (4F-PCC, e.g., Kcentra) for major/life-threatening hemorrhage.',
        antidoteName: 'Phytonadione (Vitamin K1) + 4-Factor PCC (for major bleeding)',
        indicationCriteria: 'Vitamin K1 PO for INR >10 without bleeding (or high-risk INR 4.5–10); Vitamin K1 IV + 4F-PCC IV for major or life-threatening bleeding.',
        adultDosing: 'Non-bleeding INR >10: Phytonadione 2.5–5 mg PO. Major/life-threatening bleeding: Phytonadione 5–10 mg slow IV infusion (over 20–30 min) PLUS 4F-PCC weight- and INR-based IV (INR 2–<4: 25 units/kg, max 2,500 units; INR 4–6: 35 units/kg, max 3,500 units; INR >6: 50 units/kg, max 5,000 units).',
        pediatricDosing: 'Non-bleeding high INR: Phytonadione 0.5–2 mg (or 0.03 mg/kg) PO; life-threatening bleeding: 1–5 mg slow IV (<=1 mg/min) plus 4F-PCC/FFP per pediatric hematology.',
        route: 'Vitamin K1: Oral (preferred if non-bleeding) or slow IV infusion (avoid IM/SC due to hematoma/erratic absorption). 4F-PCC: IV.',
        repeatSchedule: 'Recheck INR 15–30 minutes after 4F-PCC and every 6–12 hours; repeat Vitamin K1 every 12–24 hours if INR rebounds.',
        maximumDose: '4F-PCC single dose capped at 100 kg body weight (max 2,500 / 3,500 / 5,000 units by INR tier); avoid excessive Vitamin K1 (>10 mg) which causes prolonged warfarin resistance.',
        importantMonitoring: [
          'Serial INR/PT (at 15–30 min post-PCC, 6h, 12h, 24h, and 48h), hemoglobin/hematocrit, vital signs, and neurological status.',
          'Monitor for rare anaphylactoid reactions during IV Vitamin K1 infusion (infuse slowly, never rapid IV push) and thromboembolic risk after 4F-PCC.',
        ],
        cautions: [
          'Do NOT administer Vitamin K1 prophylactically in intentional warfarin overdose in patients with mechanical heart valves without specialist input unless bleeding/supratherapeutic INR occurs.',
        ],
        sources: [
          {
            title: 'Coumadin (warfarin sodium) — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=warfarin',
            scope: 'Overdosage and Vitamin K1 / PCC reversal guidance',
          },
          {
            title: 'Warfarin Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK431112/',
            scope: 'INR-tiered management and 4F-PCC dosing',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Coumadin (warfarin sodium) — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=warfarin',
          scope: 'FDA label overdosage and reversal',
        },
        {
          title: 'Warfarin Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK431112/',
          scope: 'Clinical management and monitoring',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'digoxin',
    aliases: ['digoxin', 'lanoxin'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Maintenance: typically 0.125–0.25 mg PO once daily (lower 0.0625–0.125 mg in elderly or renal impairment); target serum trough 0.5–0.9 ng/mL (heart failure) or 0.5–2.0 ng/mL (AFib).',
        pediatric: 'Weight- and age-specific mcg/kg/day (varies substantially from premature neonates to adolescents; verify pediatric cardiology protocol).',
        maxDailyDoseAdult: 'Maintenance rarely exceeds 0.25–0.375 mg/day; dosing must be guided by renal function and serum digoxin concentration.',
        maxDailyDosePediatric: 'Strictly weight- and age-calculated; never use adult tablet fractions without pediatric pharmacist verification.',
        routeAndIndicationNotes: 'IV dosing is ~20–25% lower than oral tablet dosing due to higher bioavailability.',
      },
      toxicDoseThresholds: {
        established: true,
        summary: 'Narrow therapeutic index; toxicity correlates with both serum digoxin concentration (>2.0 ng/mL, though chronic toxicity can occur lower with hypokalemia) and ingested dose.',
        adultThreshold: 'Acute ingestion of >10 mg in healthy adults (or serum level >2.0 ng/mL at >=6 hours post-dose; severe acute toxicity with serum K+ >5.0–5.5 mEq/L).',
        pediatricThreshold: 'Acute ingestion of >4 mg (or >0.1 mg/kg) in children warrants emergency evaluation and Digoxin Immune Fab consideration.',
        acuteVsChronicNotes: 'Acute overdose typically causes hyperkalemia (strong mortality predictor); chronic toxicity is frequently precipitated by renal decline, hypokalemia/hypomagnesemia, or P-gp inhibitors (amiodarone, verapamil, clarithromycin).',
        patientSpecificFactors: 'CKD/AKI, hypokalemia, hypomagnesemia, hypercalcemia, and elderly age precipitate toxicity even at standard daily doses.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, anorexia, abdominal pain, fatigue, visual disturbances (yellow-green halos / xanthopsia, blurred vision).',
        ],
        severeOrDelayed: [
          'Severe bradycardia, high-degree AV block, bidirectional ventricular tachycardia, ventricular fibrillation, hyperkalemia (acute overdose), confusion/delirium, cardiac arrest.',
        ],
      },
      emergencySteps: [
        'Call emergency services immediately; place patient on continuous 12-lead ECG / cardiac telemetry.',
        'Obtain STAT serum potassium, magnesium, calcium, creatinine/eGFR, and serum digoxin concentration (note: acute levels drawn <6 hours post-ingestion reflect distribution and may overestimate tissue burden).',
        'Administer atropine for symptomatic bradycardia while preparing Digoxin Immune Fab; avoid routine IV calcium in digoxin-induced hyperkalemia unless directed by toxicologist.',
      ],
      clinicalManagement: [
        'Administer Digoxin Immune Fab immediately for life-threatening arrhythmias, serum K+ >5.0–5.5 mEq/L in acute overdose, hemodynamic instability, or massive acute ingestion (>10 mg adult / >4 mg child).',
        'Correct hypokalemia and hypomagnesemia cautiously in chronic toxicity (while avoiding worsening hyperkalemia in acute overdose).',
        'Activated charcoal (1 g/kg PO, max 50 g) may be considered within 1–2 hours of acute ingestion in alert patients.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific antidote established (FDA-approved): Digoxin Immune Fab (ovine) (DigiFab).',
        antidoteName: 'Digoxin Immune Fab (DigiFab)',
        indicationCriteria: 'Life-threatening cardiac arrhythmias, progressive bradyarrhythmia/AV block, hyperkalemia (>5.0–5.5 mEq/L in acute ingestion), acute ingestion >10 mg (adult) or >4 mg (child), or steady-state serum digoxin >10–15 ng/mL.',
        adultDosing: 'Known amount ingested: Number of vials = (total mg ingested x 0.8) / 0.5 (round up). Known steady-state level: Vials = (serum digoxin ng/mL x weight kg) / 100 (round up). Unknown acute overdose: 10 vials IV (may repeat 10 vials if inadequate response). Chronic toxicity unknown level: 3–6 vials IV (titrate to clinical response).',
        pediatricDosing: 'Use weight-based steady-state formula: Vials = (serum digoxin ng/mL x weight kg) / 100; infants/small children (<20 kg) may require partial vials diluted carefully (1 vial = 40 mg Fab binds ~0.5 mg digoxin); chronic toxicity empiric starting dose 1 vial.',
        route: 'Intravenous (IV) infusion over 30 minutes (may give IV bolus in imminent cardiac arrest).',
        repeatSchedule: 'Reassess ECG and hemodynamics at 30–60 minutes; additional vials may be given if toxicity persists or recurs.',
        maximumDose: 'Up to 20 vials in massive unknown acute overdose per FDA DigiFab label (guided by clinical toxicity and toxicologist).',
        importantMonitoring: [
          'Continuous cardiac telemetry/ECG and blood pressure during and after infusion.',
          'Serial serum potassium every 1–2 hours (rapid shift of potassium back into cells can cause rebound hypokalemia after Fab!).',
          'Standard serum digoxin immunoassays become unreliable (falsely elevated) for days after Fab because they measure bound + free digoxin; only free digoxin levels are interpretable if needed.',
        ],
        cautions: [
          'Watch for worsening heart failure or rapid ventricular response in AFib as therapeutic digoxin effect is reversed.',
          'Monitor for hypersensitivity reactions (ovine antibody product).',
        ],
        sources: [
          {
            title: 'DigiFab (Digoxin Immune Fab [Ovine]) — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=DigiFab',
            scope: 'Exact vial dosing formulas and post-Fab monitoring',
          },
          {
            title: 'Digoxin Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK470568/',
            scope: 'Acute vs chronic thresholds and emergency management',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'DigiFab — FDA Prescribing Information',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=DigiFab',
          scope: 'Antidote dosing and assay interference',
        },
        {
          title: 'Digoxin Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK470568/',
          scope: 'Toxic thresholds and clinical management',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'heparin',
    aliases: ['heparin', 'unfractionated heparin'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Prophylaxis: 5,000 units SC every 8–12 hours. Therapeutic anticoagulation (DVT/PE/ACS): weight-based IV bolus (typically 60–80 units/kg) followed by continuous IV infusion (12–18 units/kg/hr) titrated strictly to institutional aPTT or anti-Xa nomogram.',
        pediatric: 'Weight-based IV bolus (75 units/kg) and infusion (20–28 units/kg/hr depending on age) per pediatric hematology nomogram.',
        maxDailyDoseAdult: 'No fixed maximum; guided strictly by serial aPTT/anti-Xa and bleeding status.',
        maxDailyDosePediatric: 'Guided strictly by pediatric anti-Xa/aPTT nomogram.',
        routeAndIndicationNotes: 'IV and SC routes only (never IM due to hematoma risk). Verify vial concentration carefully to prevent 10-fold/100-fold dosing errors.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No fixed toxic unit threshold applies across all patients; toxicity is defined by supratherapeutic aPTT/anti-Xa and hemorrhage.',
        adultThreshold: 'Excessive IV bolus/infusion causing markedly elevated aPTT (>2.5–3x control) or active bleeding.',
        pediatricThreshold: 'High risk from concentration mix-ups (e.g., 10,000 units/mL vs 10 units/mL flush vials); any suspected error requires immediate aPTT/anti-Xa check.',
        acuteVsChronicNotes: 'IV unfractionated heparin has a short half-life (~60–90 minutes, dose-dependent), so stopping the infusion rapidly decreases effect in mild elevations.',
        patientSpecificFactors: 'Recent surgery, thrombocytopenia/HIT, concurrent antiplatelets/thrombolytics, and severe hepatic/renal failure elevate bleeding risk.',
      },
      overdoseSymptoms: {
        early: [
          'Oozing from venipuncture/catheter sites, bruising, epistaxis, microscopic hematuria.',
        ],
        severeOrDelayed: [
          'Major GI, retroperitoneal, or intracranial hemorrhage; hypovolemic shock.',
        ],
      },
      emergencySteps: [
        'Stop the heparin infusion immediately and contact the prescribing team / emergency services if active bleeding is present.',
        'Obtain STAT aPTT, anti-Xa, CBC/platelets, and type & crossmatch.',
        'Apply direct mechanical pressure to accessible bleeding sites and prepare IV protamine sulfate for major bleeding.',
      ],
      clinicalManagement: [
        'For mild-to-moderate supratherapeutic aPTT without bleeding, stopping IV heparin is often sufficient due to its short half-life.',
        'For major or life-threatening bleeding, administer IV protamine sulfate based on heparin received over the preceding 2–3 hours.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific antidote established (FDA-approved): Protamine sulfate.',
        antidoteName: 'Protamine sulfate',
        indicationCriteria: 'Major or life-threatening hemorrhage or severe unfractionated heparin overdose requiring immediate reversal.',
        adultDosing: '1 mg IV protamine neutralizes approximately 100 units of unfractionated heparin administered within the previous 30 minutes (0.5–0.75 mg/100 units if 30–60 min elapsed; 0.25–0.375 mg/100 units if >2 hours elapsed). For continuous IV infusion, calculate based on heparin given in the last 2–2.5 hours.',
        pediatricDosing: 'Same neutralization ratio (1 mg per 100 units heparin remaining, adjusted for time since dose), capped at 50 mg per single dose.',
        route: 'Slow Intravenous (IV) injection over at least 10 minutes (rate must NOT exceed 5 mg/minute).',
        repeatSchedule: 'Recheck aPTT 5–15 minutes after infusion; repeat smaller supplemental dose (e.g., 0.5 mg per 100 units estimated residual heparin) only if aPTT remains elevated with ongoing bleeding.',
        maximumDose: '50 mg in any single 10-minute period (excess protamine itself has an anticoagulant effect).',
        importantMonitoring: [
          'Continuous blood pressure, heart rate, and oxygen saturation during infusion (severe hypotension, bradycardia, pulmonary hypertension, and anaphylaxis risk).',
          'Check aPTT / ACT 5–15 minutes post-dose and again 2–4 hours later for heparin rebound.',
        ],
        cautions: [
          'Higher anaphylaxis risk in patients with prior protamine/NPH insulin exposure, vasectomy, or severe fish allergy; have resuscitation equipment immediately available.',
        ],
        sources: [
          {
            title: 'Protamine Sulfate Injection — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=protamine+sulfate',
            scope: 'Neutralization ratio, maximum 50 mg dose, and slow IV rate',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Heparin Sodium & Protamine Sulfate — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=heparin+sodium',
          scope: 'FDA label overdosage and protamine reversal',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'benzodiazepine',
    aliases: ['lorazepam', 'diazepam', 'alprazolam', 'clonazepam', 'midazolam', 'ativan', 'valium', 'xanax', 'klonopin'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Agent- and indication-specific (e.g., lorazepam 0.5–2 mg PO q8–12h PRN for anxiety, max 10 mg/day; status epilepticus 4 mg IV).',
        pediatric: 'Strictly weight- and agent-based (e.g., status epilepticus lorazepam 0.1 mg/kg IV, max 4 mg/dose).',
        maxDailyDoseAdult: 'Varies by specific agent (e.g., lorazepam 10 mg/day; alprazolam IR 4 mg/day for anxiety).',
        maxDailyDosePediatric: 'Agent- and indication-specific; verify pediatric reference.',
        routeAndIndicationNotes: 'IV administration carries much higher risk of acute respiratory depression and apnea than oral dosing.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No fixed toxic milligram threshold is established; isolated oral benzodiazepine overdose rarely causes fatal respiratory arrest in healthy adults, whereas co-ingestion with opioids, alcohol, or other CNS depressants is frequently fatal.',
        adultThreshold: 'Highly variable depending on tolerance, age, specific agent, and co-ingestants.',
        pediatricThreshold: 'Children are more sensitive to CNS and respiratory depression; any accidental ingestion should be evaluated by Poison Control.',
        acuteVsChronicNotes: 'Chronic users develop tolerance but face severe, potentially fatal withdrawal seizures if abruptly reversed with flumazenil.',
        patientSpecificFactors: 'Concomitant opioids/alcohol/barbiturates, COPD/sleep apnea, elderly age, and hepatic impairment markedly increase respiratory depression risk.',
      },
      overdoseSymptoms: {
        early: [
          'Drowsiness, slurred speech, ataxia, diplopia, confusion.',
        ],
        severeOrDelayed: [
          'Stupor, coma, hypoventilation/respiratory depression (especially with co-ingestants or IV overdose), hypotension, aspiration.',
        ],
      },
      emergencySteps: [
        'Call emergency services immediately; prioritize airway protection, oxygenation, and ventilatory support.',
        'Evaluate carefully for co-ingestions (especially opioids—give naloxone if opioid co-ingestion suspected—and tricyclic antidepressants via 12-lead ECG).',
        'Supportive care is the cornerstone of management; do NOT give flumazenil routinely in unknown or mixed overdoses.',
      ],
      clinicalManagement: [
        'Maintain airway, oxygenation, IV fluids, and continuous cardiorespiratory monitoring.',
        'Obtain 12-lead ECG (to screen for QRS widening from TCA co-ingestion before ever considering flumazenil), blood glucose, and co-ingestion labs.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific antidote established (FDA-approved) with STRICT CONTRAINDICATIONS: Flumazenil is reserved mainly for iatrogenic procedural over-sedation or confirmed isolated pediatric ingestion in benzodiazepine-naive patients; it is generally AVOIDED in chronic benzodiazepine users or mixed overdoses due to seizure risk.',
        antidoteName: 'Flumazenil (Strict Restricted Use Only)',
        indicationCriteria: 'Reversal of known isolated benzodiazepine sedation (e.g., procedural sedation or confirmed isolated benzodiazepine-naive overdose) ONLY after excluding chronic benzodiazepine dependence, seizure disorder, and pro-convulsant co-ingestion (e.g., TCAs, bupropion).',
        adultDosing: 'FDA label (suspected overdose): 0.2 mg IV over 30 seconds; if no response after 30 seconds, give 0.3 mg IV over 30 seconds; further doses of 0.5 mg IV over 30 seconds may be given at 1-minute intervals.',
        pediatricDosing: '0.01 mg/kg IV (max 0.2 mg/dose) over 15–30 seconds; may repeat 0.01 mg/kg (max 0.2 mg) every 1 minute up to 4 additional times (max total 0.05 mg/kg or 1 mg, whichever is lower).',
        route: 'Intravenous (IV) only',
        repeatSchedule: 'Because flumazenil half-life (~40–80 min) is shorter than most benzodiazepines, resedation may occur; repeat titration no more than 3 mg total in any 1 hour if strictly indicated.',
        maximumDose: 'Adult: 3 mg cumulative in 1 hour (rarely up to 5 mg if partial response). Pediatric: 1 mg or 0.05 mg/kg total.',
        importantMonitoring: [
          'Continuous ECG, pulse oximetry, respiratory rate, and level of consciousness for at least 2 hours after last dose for resedation.',
          'Immediate readiness to treat precipitated refractory seizures.',
        ],
        cautions: [
          'CONTRAINDICATED in patients taking benzodiazepines for seizure control, patients with cyclic antidepressant (TCA) co-ingestion, or suspected chronic benzodiazepine dependence (high risk of status epilepticus).',
        ],
        sources: [
          {
            title: 'Flumazenil Injection — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=flumazenil',
            scope: 'Dosing, maximum dose, and boxed seizure contraindications',
          },
          {
            title: 'Benzodiazepine Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK482238/',
            scope: 'Supportive care and flumazenil risk/benefit criteria',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Flumazenil — FDA Prescribing Information',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=flumazenil',
          scope: 'Antidote dosing and contraindications',
        },
        {
          title: 'Benzodiazepine Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK482238/',
          scope: 'Clinical presentation and supportive management',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'aspirin',
    aliases: ['aspirin', 'acetylsalicylic acid', 'ecotrin', 'ecosprin', 'disprin', 'salicylate'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Antiplatelet: 75–100 mg (US: 81 mg) PO once daily. Analgesic/antipyretic: 325–650 mg PO q4–6h.',
        pediatric: 'Avoid in children/adolescents for viral fever/pain due to Reye syndrome risk; Kawasaki disease dosing is strictly specialist-directed (weight-based).',
        maxDailyDoseAdult: '4,000 mg/day for analgesic/anti-inflammatory use (short-term; monitor closely above 3 g/day).',
        maxDailyDosePediatric: 'Avoid routine pediatric use; specialist-directed only (e.g., Kawasaki disease).',
        routeAndIndicationNotes: 'Enteric-coated tablets delay absorption and peak salicylate levels in overdose (peaks may occur >12–24 hours post-ingestion).',
      },
      toxicDoseThresholds: {
        established: true,
        summary: 'Established acute weight-based salicylate ingestion thresholds; chronic toxicity occurs at much lower levels.',
        adultThreshold: 'Acute ingestion: >150 mg/kg mild-to-moderate toxicity; >300 mg/kg severe toxicity; >500 mg/kg potentially lethal.',
        pediatricThreshold: 'Acute ingestion: >150 mg/kg warrants emergency hospital evaluation; >300 mg/kg severe life-threatening toxicity.',
        acuteVsChronicNotes: 'Chronic salicylism can cause severe CNS toxicity and pulmonary edema at serum salicylate concentrations of 30–50 mg/dL (much lower than acute overdose).',
        patientSpecificFactors: 'Elderly patients, renal impairment, dehydration, and acidemia dramatically worsen CNS salicylate entry and mortality.',
      },
      overdoseSymptoms: {
        early: [
          'Tinnitus, decreased hearing, nausea, vomiting, tachypnea/hyperpnea (primary respiratory alkalosis), diaphoresis.',
        ],
        severeOrDelayed: [
          'High anion-gap metabolic acidosis, hyperthermia, agitation/delirium, seizures, coma, non-cardiogenic pulmonary edema, hypoglycemia (CNS neuroglycopenia), cardiovascular collapse.',
        ],
      },
      emergencySteps: [
        'Call emergency services immediately; do NOT underestimate normal early levels with enteric-coated aspirin.',
        'Obtain STAT and serial (every 2 hours) serum salicylate levels, ABG/VBG, BMP/potassium, glucose, and lactate.',
        'Avoid endotracheal intubation unless strictly unavoidable (loss of compensatory hyperventilation causes abrupt acidemia and sudden CNS salicylate shift/arrest; if intubated, match high minute ventilation and alkalinize aggressively).',
      ],
      clinicalManagement: [
        'Serum and urinary alkalinization with IV Sodium Bicarbonate (bolus 1–2 mEq/kg IV, then infusion of 150 mEq NaHCO3 in 1 L D5W at 1.5–2x maintenance, targeting urine pH 7.5–8.0 and avoiding serum pH >7.55) traps salicylate in urine and keeps it out of the CNS.',
        'Aggressively replete serum potassium (urinary alkalinization fails if hypokalemic) and maintain IV dextrose.',
        'Early intermittent hemodialysis per EXTRIP criteria: altered mental status, acute respiratory distress/pulmonary edema, renal failure, refractory acidemia (pH <=7.20), or serum salicylate >100 mg/dL (>90 mg/dL with impaired renal function).',
      ],
      antidote: {
        hasSpecificAntidote: false,
        statusNote: 'No specific pharmacological antidote is established for salicylate/aspirin overdose. Primary specific therapies are IV sodium bicarbonate urinary/serum alkalinization, electrolyte/dextrose correction, and early hemodialysis for severe toxicity.',
        importantMonitoring: [
          'Serial serum salicylate every 2 hours until clearly falling and <30 mg/dL, serial blood gas pH (keep serum pH <=7.55), urine pH (target 7.5–8.0), serum potassium, and blood glucose.',
        ],
        sources: [
          {
            title: 'Salicylate Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK499879/',
            scope: 'Toxic thresholds, alkalinization, and EXTRIP dialysis criteria',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Salicylate Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK499879/',
          scope: 'Weight-based thresholds, symptoms, and emergency management',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'metformin',
    aliases: ['metformin', 'glucophage', 'glycomet', 'glumetza'],
    data: {
      therapeuticDoseRanges: {
        adult: 'IR: start 500 mg PO once or twice daily with meals; titrate up to 2,000–2,550 mg/day in divided doses. ER: start 500 mg PO once daily; max 2,000 mg/day.',
        pediatric: 'Age >=10 years (IR): start 500 mg PO twice daily; max 2,000 mg/day.',
        maxDailyDoseAdult: 'IR: 2,550 mg/day; ER: 2,000 mg/day (contraindicated if eGFR <30 mL/min/1.73m²).',
        maxDailyDosePediatric: '2,000 mg/day (>=10 years); not established under 10 years.',
        routeAndIndicationNotes: 'Oral IR and ER tablets/solutions; hold during acute kidney injury, sepsis, hypoxia, or iodinated contrast with impaired renal function.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No single universal milligram threshold predicts metformin-associated lactic acidosis (MALA); toxicity depends heavily on renal clearance and concurrent illness, though acute adult ingestions >5–10 g (or >50 g massive) carry significant MALA risk.',
        adultThreshold: 'No strict cutoff; acute ingestions >5 g warrant Poison Control evaluation, and large ingestions (especially >20–50 g) or any overdose with AKI carry high risk of severe lactic acidosis.',
        pediatricThreshold: 'Accidental pediatric ingestions <1,700 mg rarely cause severe toxicity in healthy children, but higher doses require emergency assessment and glucose/lactate monitoring.',
        acuteVsChronicNotes: 'Chronic accumulation during intercurrent dehydration/AKI frequently precipitates MALA even at standard prescribed doses.',
        patientSpecificFactors: 'eGFR <30 mL/min/1.73m², AKI, dehydration, sepsis, heart failure exacerbation, hepatic impairment, and heavy alcohol use.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, abdominal pain, diarrhea, malaise, tachycardia.',
        ],
        severeOrDelayed: [
          'Severe high anion-gap lactic acidosis (MALA), tachypnea/Kussmaul respirations, refractory hypotension/vasoplegic shock, hypothermia, altered mental status, acute kidney injury, hypoglycemia (less common than with sulfonylureas but possible in massive overdose).',
        ],
      },
      emergencySteps: [
        'Call emergency services or Poison Control immediately for intentional overdose or any patient with severe GI distress, rapid breathing, confusion, or hypotension.',
        'Obtain STAT venous/arterial blood gas, serum lactate, BMP/creatinine/eGFR, and fingerstick blood glucose.',
        'Initiate IV crystalloid resuscitation and early nephrology consultation for hemodialysis if severe acidosis or renal impairment is present.',
      ],
      clinicalManagement: [
        'Supportive critical care: IV fluids, vasopressors for shock, airway/ventilation support, and IV dextrose if hypoglycemic.',
        'Early intermittent hemodialysis (EXTRIP recommended) for severe MALA: serum lactate >20 mmol/L, blood pH <=7.0, shock, failure of standard supportive therapy, or impaired kidney function.',
      ],
      antidote: {
        hasSpecificAntidote: false,
        statusNote: 'No specific antidote is established for metformin overdose or metformin-associated lactic acidosis (MALA). Management is supportive resuscitation and early hemodialysis for severe lactic acidosis.',
        importantMonitoring: [
          'Serial blood gas pH, serum lactate, renal function (creatinine/eGFR), electrolytes, blood glucose, and hemodynamics.',
        ],
        sources: [
          {
            title: 'Metformin Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK580485/',
            scope: 'MALA presentation and EXTRIP hemodialysis criteria',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Metformin Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK580485/',
          scope: 'Overdose evaluation and hemodialysis criteria',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'ibuprofen',
    aliases: ['ibuprofen', 'advil', 'motrin', 'brufen'],
    data: {
      therapeuticDoseRanges: {
        adult: 'OTC: 200–400 mg PO q4–6h (max 1,200 mg/day OTC). Prescription anti-inflammatory: 400–800 mg PO q6–8h.',
        pediatric: 'Age >=6 months: 4–10 mg/kg/dose PO every 6–8 hours.',
        maxDailyDoseAdult: '1,200 mg/day OTC; 3,200 mg/day maximum prescription dose (use lowest effective dose for shortest duration).',
        maxDailyDosePediatric: '40 mg/kg/day (not to exceed 2,400 mg/day in adolescents).',
        routeAndIndicationNotes: 'Oral tablets, capsules, suspension, and IV injection; avoid in infants <6 months.',
      },
      toxicDoseThresholds: {
        established: true,
        summary: 'Established acute weight-based ingestion ranges guide emergency triage.',
        adultThreshold: '<100 mg/kg usually minimal/no symptoms; 100–400 mg/kg mild-to-moderate GI/CNS toxicity; >400 mg/kg risk of severe metabolic acidosis, AKI, CNS depression, and hypotension.',
        pediatricThreshold: '<100 mg/kg rarely causes significant toxicity; >100–200 mg/kg warrants Poison Control/medical evaluation; >400 mg/kg high risk of severe systemic toxicity (seizures, coma, apnea, acidosis, AKI).',
        acuteVsChronicNotes: 'Chronic supratherapeutic use primarily causes GI ulceration/bleeding, acute kidney injury, and cardiovascular risk.',
        patientSpecificFactors: 'Pre-existing CKD, dehydration, ACEi/ARB/diuretic co-therapy, peptic ulcer history, and anticoagulant use increase toxicity at lower doses.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, epigastric pain, drowsiness, dizziness, tinnitus.',
        ],
        severeOrDelayed: [
          'High anion-gap metabolic acidosis, acute kidney injury, GI hemorrhage, hypotension, CNS depression/coma, seizures, apnea (rare, usually >400 mg/kg).',
        ],
      },
      emergencySteps: [
        'Call Poison Control or emergency services immediately if >100–200 mg/kg was ingested, ingestion was intentional, or any severe symptoms are present.',
        'Support airway, breathing, and circulation; administer IV fluids for dehydration or hypotension.',
        'Obtain BMP/renal function, electrolytes, venous blood gas/lactate, and CBC if large ingestion (>200–400 mg/kg) or symptomatic.',
      ],
      clinicalManagement: [
        'Primarily supportive care: IV crystalloid hydration, antiemetics, PPI/gastroprotection if GI bleeding suspected, and correction of metabolic acidosis.',
        'Activated charcoal (1 g/kg PO, max 50 g) may be considered within 1–2 hours of massive ingestion (>400 mg/kg) in alert patients.',
        'Hemodialysis does not effectively remove ibuprofen (highly protein-bound) but may be used for severe refractory AKI/acidosis.',
      ],
      antidote: {
        hasSpecificAntidote: false,
        statusNote: 'No specific antidote is established for ibuprofen or NSAID overdose. Treatment is supportive care and monitoring for GI, renal, and metabolic complications.',
        importantMonitoring: [
          'Renal function (creatinine/eGFR), electrolytes, acid-base status (VBG/anion gap), urine output, and signs of GI bleeding.',
        ],
        sources: [
          {
            title: 'NSAID Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK526006/',
            scope: 'Weight-based ibuprofen thresholds and supportive management',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'NSAID Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK526006/',
          scope: 'Thresholds, symptoms, and management',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'methotrexate',
    aliases: ['methotrexate', 'trexall', 'rasuvo', 'folitrax'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Rheumatoid arthritis / psoriasis: 7.5–25 mg ONCE WEEKLY (PO/SC/IM) — NEVER DAILY. Oncology protocols: indication-specific high-dose regimens under oncology supervision.',
        pediatric: 'Juvenile idiopathic arthritis: 10–15 mg/m² ONCE WEEKLY; oncology dosing strictly protocol-driven.',
        maxDailyDoseAdult: 'Non-oncologic dosing is WEEKLY (max 25–30 mg/week); daily dosing is a well-known fatal medication error.',
        maxDailyDosePediatric: 'Non-oncologic dosing is WEEKLY; oncology protocols require mandatory leucovorin rescue.',
        routeAndIndicationNotes: 'CRITICAL: Distinguish once-weekly autoimmune dosing from oncology protocols; daily non-oncologic intake for >=3 days causes life-threatening myelosuppression.',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'Toxicity depends more on duration of exposure (e.g., accidental daily dosing for >=3 consecutive days) and renal clearance than a single acute low-dose ingestion.',
        adultThreshold: 'Inadvertent daily dosing of non-oncologic doses (e.g., 10–25 mg/day for >=3 days) causes severe pancytopenia/mucositis; high-dose IV toxicity is guided by timed serum methotrexate nomograms.',
        pediatricThreshold: 'Any accidental repeated dosing or ingestion >1 mg/kg warrants immediate Poison Control / hematology consultation.',
        acuteVsChronicNotes: 'Repeated daily dosing is far more toxic than an equivalent single acute ingestion because prolonged exposure exhausts folate pools in dividing marrow/mucosal cells.',
        patientSpecificFactors: 'Renal impairment (eGFR <60), NSAIDs, PPIs, trimethoprim-sulfamethoxazole, third-space fluid (ascites/pleural effusion), and hypoalbuminemia dramatically prolong methotrexate half-life.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, oral pain/stomatitis, fatigue (often minimal in first 24–48 hours).',
        ],
        severeOrDelayed: [
          'Severe mucositis/GI ulceration, profound pancytopenia/neutropenic sepsis (nadir 7–14 days), hepatotoxicity, acute kidney injury, pneumonitis, neurotoxicity.',
        ],
      },
      emergencySteps: [
        'Immediately stop methotrexate and contact emergency services / Poison Control / hematology-oncology.',
        'Obtain STAT CBC with differential, BMP/creatinine/eGFR, LFTs, and serum methotrexate concentration.',
        'Initiate IV Leucovorin (folinic acid) rescue promptly without waiting for serum levels if daily dosing error or significant overdose is confirmed.',
      ],
      clinicalManagement: [
        'Administer Leucovorin rescue early (ideally within 24–36 hours of exposure) and adjust dose based on serial serum methotrexate concentrations.',
        'Aggressive IV hydration and urinary alkalinization (sodium bicarbonate to keep urine pH >=7.0) to prevent renal tubular methotrexate precipitation.',
        'For severe high-dose toxicity with acute renal failure and toxic serum MTX levels, consult oncology/toxicology for Glucarpidase (Voraxaze) where available.',
      ],
      antidote: {
        hasSpecificAntidote: true,
        statusNote: 'Specific rescue antidote established (FDA-approved): Leucovorin (folinic acid); Glucarpidase (Voraxaze) is FDA-approved for delayed methotrexate clearance due to impaired renal function in high-dose regimens.',
        antidoteName: 'Leucovorin (Folinic Acid) [+/- Glucarpidase in severe renal failure]',
        indicationCriteria: 'Suspected/confirmed methotrexate overdose, inadvertent daily dosing error, or delayed clearance on high-dose oncology nomogram.',
        adultDosing: 'Inadvertent overdose / daily dosing error: Leucovorin 10–15 mg/m² (typically 15–25 mg) IV or PO every 6 hours until serum methotrexate <0.05–0.1 micromol/L (or >=72 hours if levels unavailable); escalate to 100 mg/m² IV q3–6h if high serum MTX levels per nomogram.',
        pediatricDosing: 'Leucovorin 10–15 mg/m² IV/PO every 6 hours (adjust upward strictly per serum MTX nomogram and pediatric oncology/toxicology guidance).',
        route: 'Intravenous (IV) preferred initially in overdose/mucositis (Oral acceptable for low doses <=25 mg if absorbing well).',
        repeatSchedule: 'Every 6 hours continuously until serum methotrexate concentration falls below 0.05 micromol/L and marrow recovery is assured.',
        maximumDose: 'Guided by serum methotrexate nomogram (no fixed ceiling in massive high-dose toxicity); do NOT substitute folic acid for leucovorin in acute rescue.',
        importantMonitoring: [
          'Serial serum methotrexate levels (q24h), daily CBC with differential (watch for 7–14 day nadir), serum creatinine/eGFR, LFTs, and urine pH (>=7.0).',
        ],
        cautions: [
          'Do NOT confuse folic acid with folinic acid (leucovorin); folic acid cannot bypass DHFR blockade in acute methotrexate toxicity.',
          'Never give leucovorin intrathecally (fatal).',
        ],
        sources: [
          {
            title: 'Leucovorin Calcium & Methotrexate — FDA Prescribing Information',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=leucovorin+calcium',
            scope: 'Overdose rescue schedule and serum level monitoring',
          },
          {
            title: 'Methotrexate Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK556114/',
            scope: 'Daily dosing error toxicity, leucovorin, and glucarpidase',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Leucovorin Calcium — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=leucovorin+calcium',
          scope: 'FDA-approved methotrexate rescue dosing',
        },
        {
          title: 'Methotrexate Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK556114/',
          scope: 'Clinical management and monitoring',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'lithium',
    aliases: ['lithium', 'lithobid', 'eskalith', 'licab'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Typically 600–1,800 mg/day PO in divided doses (or ER q12h), titrated strictly to serum trough 0.6–1.2 mEq/L (0.8–1.2 mEq/L acute mania; 0.6–1.0 mEq/L maintenance).',
        pediatric: 'Age >=7 years (weight-based): initiated low and titrated strictly to serum trough 0.6–1.2 mEq/L by pediatric psychiatry.',
        maxDailyDoseAdult: 'Guided by serum trough (<1.2 mEq/L); rarely >1,800–2,400 mg/day.',
        maxDailyDosePediatric: 'Guided strictly by serum lithium concentration.',
        routeAndIndicationNotes: 'Oral IR/ER tablets and liquid; narrow therapeutic index with renal excretion dependent on sodium and volume balance.',
      },
      toxicDoseThresholds: {
        established: true,
        summary: 'Toxicity is defined by serum lithium concentration (>1.5 mEq/L) AND clinical neurotoxicity (chronic toxicity can be severe even at 1.5–2.5 mEq/L).',
        adultThreshold: 'Serum lithium 1.5–2.0 mEq/L (mild), 2.0–2.5 mEq/L (moderate), >2.5–3.0 mEq/L (severe/life-threatening); acute ingestion >40 mg/kg lithium carbonate (~1 mEq/kg) warrants hospital monitoring.',
        pediatricThreshold: 'Any unintended pediatric ingestion >1 tablet or >20–40 mg/kg warrants emergency medical evaluation.',
        acuteVsChronicNotes: 'Chronic or acute-on-chronic toxicity causes much worse neurotoxicity at lower serum levels than acute naive overdose because brain lithium is already equilibrated.',
        patientSpecificFactors: 'Dehydration, AKI/CKD, thiazide diuretics, ACEi/ARBs, and NSAIDs precipitate chronic toxicity.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, diarrhea (prominent in acute overdose), coarse hand tremor, weakness, mild ataxia.',
        ],
        severeOrDelayed: [
          'Confusion, slurred speech, hyperreflexia, myoclonus, seizures, coma, SILENT syndrome (persistent cerebellar sequelae), nephrogenic diabetes insipidus, bradycardia/QT prolongation.',
        ],
      },
      emergencySteps: [
        'Call emergency services or Poison Control immediately; hold lithium and interacting drugs (NSAIDs, diuretics, ACEi/ARBs).',
        'Administer IV isotonic saline (0.9% NaCl) to restore renal perfusion and promote lithium excretion.',
        'Obtain STAT and serial (every 2–4 hours) serum lithium levels, BMP/creatinine/sodium, and 12-lead ECG.',
      ],
      clinicalManagement: [
        'Activated charcoal does NOT bind lithium; whole-bowel irrigation with PEG may be considered early after massive sustained-release ingestion in an awake patient with intact airway.',
        'Consult nephrology early for intermittent hemodialysis per EXTRIP criteria: impaired kidney function with serum lithium >4.0 mEq/L, decreased consciousness/seizures/life-threatening dysrhythmias at any toxic level, or serum lithium >5.0 mEq/L.',
      ],
      antidote: {
        hasSpecificAntidote: false,
        statusNote: 'No specific pharmacological antidote is established for lithium toxicity. Management relies on IV normal saline volume resuscitation, stopping offending agents, and intermittent hemodialysis in severe neurotoxicity or high levels.',
        importantMonitoring: [
          'Serial serum lithium levels every 2–4 hours (watch for post-dialysis rebound), serum sodium, renal function, urine output, neurological exams, and ECG.',
        ],
        sources: [
          {
            title: 'Lithium Toxicity — StatPearls',
            organization: 'NCBI Bookshelf (NIH)',
            url: 'https://www.ncbi.nlm.nih.gov/books/NBK499992/',
            scope: 'Serum thresholds and EXTRIP hemodialysis indications',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Lithium Toxicity — StatPearls',
          organization: 'NCBI Bookshelf (NIH)',
          url: 'https://www.ncbi.nlm.nih.gov/books/NBK499992/',
          scope: 'Clinical presentation and management',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
  {
    canonicalKey: 'amoxicillin',
    aliases: ['amoxicillin', 'amoxil', 'mox', 'novamox'],
    data: {
      therapeuticDoseRanges: {
        adult: 'Oral: typically 250–500 mg every 8 hours, or 500–875 mg every 12 hours depending on infection site and severity.',
        pediatric: 'Oral (>3 months): typically 25–45 mg/kg/day divided q12h, or high-dose 80–90 mg/kg/day divided q12h for acute otitis media / CAP (infants <=3 months: max 30 mg/kg/day divided q12h).',
        maxDailyDoseAdult: 'Typically 3,000–4,000 mg/day (indication-dependent; adjust in eGFR <30 mL/min).',
        maxDailyDosePediatric: '90 mg/kg/day, not to exceed adult maximum (typically 3,000–4,000 mg/day).',
        routeAndIndicationNotes: 'Oral capsules, tablets, chewable tablets, and oral suspension; dose frequency reduced in severe renal impairment (eGFR <30 mL/min).',
      },
      toxicDoseThresholds: {
        established: false,
        summary: 'No strict lethal or toxic milligram threshold is established; amoxicillin has a wide margin of safety, though massive overdoses (>250 mg/kg in children) increase risk of GI distress, crystalluria, and interstitial nephritis.',
        adultThreshold: 'No established single toxic cutoff; high doses with inadequate hydration can cause crystalluria and reversible renal injury, and very high levels in renal failure can lower seizure threshold.',
        pediatricThreshold: 'Ingestions <250 mg/kg rarely cause severe toxicity; >250 mg/kg warrants Poison Control evaluation and hydration monitoring.',
        acuteVsChronicNotes: 'Allergic/anaphylactic reactions are immune-mediated and NOT dose-dependent (can occur at any therapeutic dose in penicillin-allergic patients).',
        patientSpecificFactors: 'Severe renal impairment (eGFR <30 mL/min), dehydration, and history of beta-lactam hypersensitivity.',
      },
      overdoseSymptoms: {
        early: [
          'Nausea, vomiting, abdominal cramping, diarrhea.',
        ],
        severeOrDelayed: [
          'Crystalluria (cloudy urine, hematuria), oliguria/acute kidney injury, electrolyte imbalance, or rarely neurotoxicity/seizures in severe renal impairment.',
        ],
      },
      emergencySteps: [
        'For any signs of anaphylaxis (hives, facial/throat swelling, wheezing, hypotension), call emergency services immediately and administer epinephrine.',
        'For large oral overdose without allergy, contact Poison Control; encourage oral/IV hydration to maintain brisk urine output and prevent crystalluria.',
      ],
      clinicalManagement: [
        'Discontinue amoxicillin and provide supportive care with hydration and electrolyte monitoring.',
        'Obtain urinalysis (check for amoxicillin crystals/hematuria) and renal function panel after massive ingestion or if oliguria develops.',
        'Amoxicillin can be removed by hemodialysis in severe overdose with renal failure.',
      ],
      antidote: {
        hasSpecificAntidote: false,
        statusNote: 'No specific antidote is established for amoxicillin overdose. Management is supportive hydration, renal monitoring, and hemodialysis only in severe renal-impaired toxicity.',
        importantMonitoring: [
          'Urine output, urinalysis (crystalluria), serum creatinine/eGFR, and electrolytes.',
        ],
        sources: [
          {
            title: 'Amoxicillin — FDA Prescribing Information (Overdosage)',
            organization: 'U.S. FDA / NLM DailyMed',
            url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=amoxicillin',
            scope: 'FDA label overdosage and crystalluria guidance',
          },
        ],
      },
      poisonControlNotice: POISON_CONTROL_NOTICE,
      sources: [
        {
          title: 'Amoxicillin — DailyMed',
          organization: 'U.S. FDA / NLM DailyMed',
          url: 'https://dailymed.nlm.nih.gov/dailymed/search.cfm?labeltype=all&query=amoxicillin',
          scope: 'FDA prescribing information',
        },
        SOURCE_POISON_CONTROL,
      ],
    },
  },
];

export function lookupCuratedToxicology(drugName: string): ToxicityAndOverdose | null {
  const lower = String(drugName || '')
    .trim()
    .toLowerCase();
  if (!lower) return null;

  for (const entry of CURATED_TOXICOLOGY_REGISTRY) {
    if (entry.canonicalKey === lower) return entry.data;
    if (entry.aliases.some((a) => lower === a || lower.startsWith(`${a} `) || lower.includes(a))) {
      return entry.data;
    }
  }
  return null;
}

export { POISON_CONTROL_NOTICE, SOURCE_POISON_CONTROL };
