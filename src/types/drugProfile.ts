export interface CitationSource {
  title: string;
  organization: string;
  url?: string;
  lastUpdated?: string;
  scope?: string;
}

export interface RegionalFormulationItem {
  dosageForm: string;
  route: string;
  strengths: string[];
  notes?: string;
}

export interface RegionalAvailability {
  region: string;
  selectedRegion?: string;
  source: string;
  sourceUrl?: string;
  retrievedDate?: string;
  formulations: RegionalFormulationItem[];
  availabilityDisclaimer: string;
}

export interface AntidoteRegimen {
  hasSpecificAntidote: boolean;
  statusNote: string;
  antidoteName?: string;
  indicationCriteria?: string;
  adultDosing?: string;
  pediatricDosing?: string;
  route?: string;
  repeatSchedule?: string;
  maximumDose?: string;
  importantMonitoring?: string[];
  cautions?: string[];
  sources?: CitationSource[];
}

export interface ToxicityAndOverdose {
  therapeuticDoseRanges: {
    adult?: string;
    pediatric?: string;
    maxDailyDoseAdult?: string;
    maxDailyDosePediatric?: string;
    routeAndIndicationNotes?: string;
  };
  toxicDoseThresholds: {
    established: boolean;
    summary: string;
    adultThreshold?: string;
    pediatricThreshold?: string;
    acuteVsChronicNotes?: string;
    patientSpecificFactors?: string;
  };
  overdoseSymptoms: {
    early: string[];
    severeOrDelayed: string[];
  };
  emergencySteps: string[];
  clinicalManagement: string[];
  antidote: AntidoteRegimen;
  fdaOverdosageExcerpt?: string;
  poisonControlNotice: string;
  sources: CitationSource[];
}

export interface DrugMonograph {
  drugName: string;
  genericName: string;
  innAndUsanNote?: string;
  brandNames?: string[];
  drugClass: string;
  quickSummary?: string;
  dosageForms?: string[];
  routes?: string[];
  availability?: RegionalAvailability;
  indications?: string[];
  mechanismOfAction: string;
  pharmacodynamics?: string;
  pharmacokinetics?:
    | string
    | {
        absorption?: string;
        distribution?: string;
        metabolism?: string;
        elimination?: string;
      };
  adultDosing: string;
  pediatricDosing?: string;
  dosingDetails?: {
    adultByIndication?: string[];
    pediatricWeightBased?: string;
    maxDailyDose?: string;
    administrationNotes?: string;
  };
  route?: string;
  frequency?: string;
  duration?: string;
  contraindications?: string[];
  adverseEffects?: {
    common?: string[];
    serious?: string[];
  };
  majorInteractions?: string[];
  precautions?: string[];
  renalDoseAdjustment?: string;
  hepaticDoseAdjustment?: string;
  renalHepaticAdjustments?: string;
  monitoring?: string[];
  pregnancyAndLactation?: string;
  patientCounselling?: string[];
  toxicityAndOverdose?: ToxicityAndOverdose;
  sources?: CitationSource[];
  verificationStatus?: 'verified_grounded' | 'regulatory_label_only' | 'ai_clinical_reference';
  partialNotice?: string;
  lastReviewedDate?: string;
}
