import { UserHistoryItem, HistoryItemType } from '../types/auth';
import { userDataService } from './userDataService';

function mapHistoryTypeToKind(
  type: HistoryItemType
): 'casesheet' | 'ddi' | 'med_error' | 'adr' {
  if (type === 'ddi_check') return 'ddi';
  if (type === 'med_error') return 'med_error';
  if (type === 'case_analysis') return 'adr';
  return 'casesheet';
}

class HistoryService {
  public getHistory(userId: string, typeFilter?: HistoryItemType | 'ALL'): UserHistoryItem[] {
    if (!userId) return [];
    const analyses = userDataService.getSnapshot().clinicalAnalyses || [];
    const mapped: UserHistoryItem[] = analyses.map((item) => ({
      id: item.id,
      userId,
      type:
        item.kind === 'ddi'
          ? 'ddi_check'
          : item.kind === 'med_error'
            ? 'med_error'
            : item.kind === 'adr'
              ? 'case_analysis'
              : 'casesheet',
      title: item.title,
      summary: item.summary,
      timestamp: item.savedAt,
      payload: item.payload,
    }));

    if (typeFilter && typeFilter !== 'ALL') {
      return mapped.filter((i) => i.type === typeFilter);
    }
    return mapped;
  }

  public addHistoryItem(
    userId: string,
    item: Omit<UserHistoryItem, 'id' | 'userId' | 'timestamp'>
  ): UserHistoryItem | null {
    if (!userId) return null;

    const created: UserHistoryItem = {
      ...item,
      id: `hist_${Date.now().toString(36)}`,
      userId,
      timestamp: new Date().toISOString(),
    };

    userDataService
      .saveClinicalAnalysis({
        kind: mapHistoryTypeToKind(item.type),
        title: item.title,
        summary: item.summary,
        payload: {
          tags: item.tags || [],
          metadata: item.metadata || {},
        },
      })
      .catch(() => {});

    return created;
  }

  public deleteHistoryItem(userId: string, itemId: string): boolean {
    if (!userId || !itemId) return false;
    userDataService.deleteClinicalAnalysis(itemId).catch(() => {});
    return true;
  }

  public clearAllHistory(userId: string): boolean {
    if (!userId) return false;
    userDataService.clearAllData().catch(() => {});
    return true;
  }

  public searchHistory(
    userId: string,
    query: string,
    typeFilter?: HistoryItemType | 'ALL'
  ): UserHistoryItem[] {
    const all = this.getHistory(userId, typeFilter);
    if (!query.trim()) return all;
    const q = query.toLowerCase();
    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q)
    );
  }
}

export const historyService = new HistoryService();
