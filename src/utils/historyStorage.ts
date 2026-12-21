export interface HistoryEntry {
  id: string;
  tab: 'chat' | 'disease' | 'drugs' | 'adr';
  query: string;
  responseSummary?: string;
  timestamp: number;
}

const STORAGE_KEY = 'vigilytics_search_history_v1';

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveHistoryItem(entry: Omit<HistoryEntry, 'id' | 'timestamp'>): HistoryEntry[] {
  const current = loadHistory();
  const newEntry: HistoryEntry = {
    ...entry,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
  };
  const updated = [newEntry, ...current].slice(0, 100);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  return updated;
}

export function clearHistory(): void {
  localStorage.removeItem(STORAGE_KEY);
}
