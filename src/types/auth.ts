export type AuthProviderType = 'phone' | 'mobile_otp' | 'google' | 'email_password';

export type MainNavTab = 'chat' | 'disease' | 'drugs' | 'adr' | 'history' | 'settings' | 'home' | 'aerix';

export interface AppUser {
  id: string;
  name: string;
  displayName?: string;
  email?: string;
  emailVerified?: boolean;
  phoneNumber?: string;
  phoneVerified?: boolean;
  avatar?: string;
  provider: AuthProviderType;
  createdAt: string;
  lastLoginAt: string;
  role?: string;
  organization?: string;
}

export interface AuthSession {
  user: AppUser | null;
  token: string | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
}

export interface ChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: Array<{ name: string; type: string }>;
}

export interface ChatThreadRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessageRecord[];
}

export interface SavedDiseaseNote {
  id: string;
  diseaseName: string;
  summary: string;
  savedAt: string;
  dossier: any;
}

export interface SavedDrugNote {
  id: string;
  drugName: string;
  summary: string;
  savedAt: string;
  monograph: any;
}

export interface SavedDrugSearch {
  id: string;
  drugName: string;
  genericName?: string;
  drugClass?: string;
  route?: string;
  brandExamples?: string;
  searchedAt: string;
}

export interface SavedClinicalAnalysis {
  id: string;
  kind: 'casesheet' | 'ddi' | 'med_error' | 'adr';
  title: string;
  summary: string;
  savedAt: string;
  payload?: any;
}

export interface SavedAiAnswer {
  id: string;
  title: string;
  summary: string;
  content: string;
  threadId?: string;
  savedAt: string;
}

export interface UserPreferences {
  compactMode: boolean;
  defaultClinicalDetail: 'concise' | 'detailed';
  saveSearchHistory: boolean;
  privacyWarningAcknowledged: boolean;
}

export interface UserDataStore {
  chats: ChatThreadRecord[];
  savedAnswers: SavedAiAnswer[];
  savedDiseases: SavedDiseaseNote[];
  savedDrugs: SavedDrugNote[];
  drugSearches: SavedDrugSearch[];
  clinicalAnalyses: SavedClinicalAnalysis[];
  preferences: UserPreferences;
  legacyHistory: UserHistoryItem[];
  isLoading: boolean;
  syncError: string | null;
}

export type HistoryItemType =
  | 'search'
  | 'casesheet'
  | 'ddi_check'
  | 'med_error'
  | 'case_analysis'
  | 'aerix_chat';

export interface UserHistoryItem {
  id: string;
  userId: string;
  type: HistoryItemType;
  title: string;
  summary: string;
  timestamp: string;
  tags?: string[];
  metadata?: {
    drugNames?: string[];
    adverseEvent?: string;
    severity?: string;
    fileNames?: string[];
    fileCount?: number;
    caseNumber?: string;
  };
  payload?: any;
}
