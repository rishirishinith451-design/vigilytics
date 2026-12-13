export interface LabTemplateItem {
  testName: string;
  unit: string;
  referenceRange: string;
  isAbnormal: boolean;
  significance: string;
}

export interface LabPanelDefinition {
  id: string;
  name: string;
  shortName: string;
  category: 'Hepatic' | 'Renal' | 'Cardiac' | 'Hematology' | 'Coagulation' | 'Urinalysis';
  description: string;
  tests: LabTemplateItem[];
}

export const CLINICAL_LAB_PANELS: LabPanelDefinition[] = [
  {
    id: 'lft',
    name: 'Liver Function Tests (LFT)',
    shortName: 'LFT',
    category: 'Hepatic',
    description: 'Evaluates hepatocellular injury, cholestasis, and Hy’s Law DILI criteria.',
    tests: [
      { testName: 'ALT / SGPT', unit: 'U/L', referenceRange: '7–56', isAbnormal: false, significance: 'Hepatocellular transaminase' },
      { testName: 'AST / SGOT', unit: 'U/L', referenceRange: '10–40', isAbnormal: false, significance: 'Hepatic / muscle transaminase' },
      { testName: 'Total Bilirubin', unit: 'mg/dL', referenceRange: '0.1–1.2', isAbnormal: false, significance: 'Hepatic clearance / Hy’s Law marker' },
      { testName: 'Alkaline Phosphatase (ALP)', unit: 'U/L', referenceRange: '44–147', isAbnormal: false, significance: 'Cholestatic injury marker' },
    ],
  },
  {
    id: 'rft',
    name: 'Renal Function Tests (RFT)',
    shortName: 'RFT',
    category: 'Renal',
    description: 'Assesses glomerular filtration, acute kidney injury (KDIGO), and renal dose adjustment thresholds.',
    tests: [
      { testName: 'Serum Creatinine', unit: 'mg/dL', referenceRange: '0.6–1.2', isAbnormal: false, significance: 'Primary renal clearance biomarker' },
      { testName: 'eGFR', unit: 'mL/min/1.73m²', referenceRange: '>= 90', isAbnormal: false, significance: 'Renal dosing threshold indicator' },
      { testName: 'Blood Urea Nitrogen (BUN)', unit: 'mg/dL', referenceRange: '7–20', isAbnormal: false, significance: 'Azotemia / volume status indicator' },
      { testName: 'Serum Potassium', unit: 'mEq/L', referenceRange: '3.5–5.0', isAbnormal: false, significance: 'Hyperkalemia / hypokalemia safety marker' },
    ],
  },
  {
    id: 'urine_pcr',
    name: 'Urine PCR & Urinalysis',
    shortName: 'Urine PCR',
    category: 'Urinalysis',
    description: 'Quantifies proteinuria and drug-induced nephrotoxicity.',
    tests: [
      { testName: 'Urine Protein-to-Creatinine Ratio (UPCR)', unit: 'mg/g', referenceRange: '< 150', isAbnormal: false, significance: 'Quantitative proteinuria screening' },
      { testName: 'Urine Albumin-to-Creatinine Ratio (uACR)', unit: 'mg/g', referenceRange: '< 30', isAbnormal: false, significance: 'Glomerular barrier injury marker' },
    ],
  },
  {
    id: 'cardiac_muscle',
    name: 'Cardiac & Muscle Biomarkers',
    shortName: 'Cardiac / CPK',
    category: 'Cardiac',
    description: 'Screens for statin myopathy/rhabdomyolysis and immune-mediated myocarditis.',
    tests: [
      { testName: 'Creatine Kinase / CPK', unit: 'U/L', referenceRange: '30–200', isAbnormal: false, significance: 'Skeletal muscle injury / rhabdomyolysis marker' },
      { testName: 'High-Sensitivity Troponin I', unit: 'ng/L', referenceRange: '< 19', isAbnormal: false, significance: 'Acute myocardial injury / myocarditis marker' },
      { testName: 'BNP / NT-proBNP', unit: 'pg/mL', referenceRange: '< 100', isAbnormal: false, significance: 'Ventricular wall stress / heart failure' },
    ],
  },
  {
    id: 'cbc',
    name: 'Complete Blood Count (CBC)',
    shortName: 'CBC',
    category: 'Hematology',
    description: 'Monitors myelosuppression, agranulocytosis, and drug-induced cytopenias.',
    tests: [
      { testName: 'Hemoglobin', unit: 'g/dL', referenceRange: '12.0–17.0', isAbnormal: false, significance: 'Anemia / occult hemorrhage marker' },
      { testName: 'WBC Count', unit: '10^3/µL', referenceRange: '4.0–11.0', isAbnormal: false, significance: 'Leukopenia / agranulocytosis screen' },
      { testName: 'Platelets', unit: '10^3/µL', referenceRange: '150–450', isAbnormal: false, significance: 'Thrombocytopenia / HIT monitoring' },
    ],
  },
  {
    id: 'coagulation',
    name: 'Coagulation Profile',
    shortName: 'Coag / INR',
    category: 'Coagulation',
    description: 'Monitors anticoagulation safety and coagulopathy.',
    tests: [
      { testName: 'INR', unit: 'ratio', referenceRange: '0.8–1.2 (2.0–3.0 on warfarin)', isAbnormal: false, significance: 'Warfarin efficacy & bleeding risk' },
      { testName: 'aPTT', unit: 'seconds', referenceRange: '25–35', isAbnormal: false, significance: 'Unfractionated heparin monitoring' },
    ],
  },
];
