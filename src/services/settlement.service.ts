import { authService } from './auth.service';
import { getAuthenticatedHeaders, API_BASE_URL, notifyUnauthorizedIfNeeded } from './api-headers';
import { storageService, STORAGE_KEYS } from './storage.service';
import { groupService } from './group.service';
import { expenseService, ExpenseHistoryLog, deduplicateExpenseLogs } from './expense.service';
import { balanceService } from './balance.service';
import { getActiveCurrencyCode, getActiveCurrencySymbol } from '../contexts/currency.context';
import { appEventEmitter } from './event-emitter';
import { safeValidDate } from '../utils/date-utils';

export interface RecordSettlementParams {
  groupId: string;
  groupName?: string;
  payerId: string;
  payerName: string;
  payeeId: string;
  payeeName: string;
  amount: number;
  method: 'upi' | 'cash' | 'bank_transfer';
  notes?: string;
  date?: string;
}

export interface GroupSettlementItem {
  id: string;
  groupId: string;
  groupName?: string;
  amount: number;
  currency?: string;
  date: string;
  rawDate: string;
  payerId: string;
  payerName: string;
  payerAvatarUrl?: string;
  payeeId: string;
  payeeName: string;
  payeeAvatarUrl?: string;
  notes?: string;
  method?: string;
  createdAt?: string;
}

export interface SettlementDetailModel {
  id: string;
  groupId: string;
  groupName?: string;
  amount: number;
  currency: string;
  date: string;
  rawDate: string;
  createdAt?: string;
  method?: string;
  notes?: string;
  payer: {
    id: string;
    name: string;
    avatarUrl?: string;
    upiId?: string;
  };
  payee: {
    id: string;
    name: string;
    avatarUrl?: string;
    upiId?: string;
  };
  recordedBy?: {
    id: string;
    name: string;
  };
  logs: ExpenseHistoryLog[];
}

const _cachedSettlementDetailsMap = new Map<string, SettlementDetailModel>();
const _settlementCommentsCache = new Map<string, ExpenseHistoryLog[]>();

export const settlementService = {
  getInMemorySettlementDetails(settlementId: string): SettlementDetailModel | null {
    return _cachedSettlementDetailsMap.get(settlementId) || null;
  },

  async getCachedSettlementDetails(settlementId: string, userId?: string): Promise<SettlementDetailModel | null> {
    if (_cachedSettlementDetailsMap.has(settlementId)) {
      return _cachedSettlementDetailsMap.get(settlementId)!;
    }
    const resolvedUserId = userId || (await authService.getCachedUser())?.id || '';
    const fromStorage = await storageService.getItem<SettlementDetailModel>(
      STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, resolvedUserId)
    );
    if (fromStorage) {
      _cachedSettlementDetailsMap.set(settlementId, fromStorage);
      return fromStorage;
    }
    return null;
  },

  /**
   * Fetch all global settlements involving the current user across groups
   */
  async getUserSettlements(options?: { forceRefresh?: boolean }): Promise<GroupSettlementItem[]> {
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';

    if (!options?.forceRefresh && currentUserId) {
      const fromStorage = await storageService.getItem<GroupSettlementItem[]>(
        STORAGE_KEYS.USER_SETTLEMENTS(currentUserId)
      );
      if (fromStorage && Array.isArray(fromStorage) && fromStorage.length > 0) {
        return fromStorage;
      }
    }

    try {
      const token = await authService.getToken();
      if (token) {
        const res = await fetch(`${API_BASE_URL}/api/settlements`, {
          headers: getAuthenticatedHeaders(token),
        });
        if (res.status === 401) {
          notifyUnauthorizedIfNeeded(res.status, token);
        }
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            const userGroups = await groupService.getUserGroups();
            const groupNameMap = new Map(userGroups.map((g) => [g.id, g.name]));

            const normalized: GroupSettlementItem[] = data.map((s: any) => {
              const payerId = s.paidBy?.uid || s.paidBy?.id || s.paidById || s.payerId || '';
              const payeeId = s.paidTo?.uid || s.paidTo?.id || s.paidToId || s.payeeId || '';
              const payerName =
                payerId === currentUserId
                  ? 'You'
                  : s.paidBy?.firstName
                    ? `${s.paidBy.firstName} ${s.paidBy.lastName || ''}`.trim()
                    : s.paidBy?.name || s.payerName || 'Member';
              const payeeName =
                payeeId === currentUserId
                  ? 'You'
                  : s.paidTo?.firstName
                    ? `${s.paidTo.firstName} ${s.paidTo.lastName || ''}`.trim()
                    : s.paidTo?.name || s.payeeName || 'Member';

              const rawDate = safeValidDate(s.date, s.createdAt);
              const formattedDate = rawDate.toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric',
              });

              const resolvedGroupId = s.groupId || '';
              const resolvedGroupName = s.group?.name || groupNameMap.get(resolvedGroupId) || 'Group Settlement';

              return {
                id: s.id,
                groupId: resolvedGroupId,
                groupName: resolvedGroupName,
                amount: Number(s.amount || 0),
                currency: s.currency || 'INR',
                date: formattedDate,
                rawDate: rawDate.toISOString(),
                payerId,
                payerName,
                payerAvatarUrl: s.paidBy?.avatarUrl,
                payeeId,
                payeeName,
                payeeAvatarUrl: s.paidTo?.avatarUrl,
                notes: s.notes,
                method: s.method,
              };
            });

            if (currentUserId) {
              await storageService.setItem(STORAGE_KEYS.USER_SETTLEMENTS(currentUserId), normalized);
            }
            return normalized;
          }
        }
      }
    } catch {
      // Fallback to storage
      if (currentUserId) {
        const cached = await storageService.getItem<GroupSettlementItem[]>(
          STORAGE_KEYS.USER_SETTLEMENTS(currentUserId)
        );
        if (cached) return cached;
      }
    }
    return [];
  },

  async getSettlementsByGroupId(groupId: string): Promise<GroupSettlementItem[]> {
    try {
      const token = await authService.getToken();
      const currentUser = await authService.getCachedUser();
      const currentUserId = currentUser?.id || '';

      if (token) {
        const res = await fetch(`${API_BASE_URL}/api/settlements?groupId=${groupId}`, {
          headers: getAuthenticatedHeaders(token),
        });
        if (res.status === 401) {
          notifyUnauthorizedIfNeeded(res.status, token);
        }
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data)) {
            return data.map((s: any) => {
              const payerId = s.paidBy?.uid || s.paidBy?.id || s.paidById || s.payerId || '';
              const payeeId = s.paidTo?.uid || s.paidTo?.id || s.paidToId || s.payeeId || '';
              const payerName =
                payerId === currentUserId
                  ? 'You'
                  : s.paidBy?.firstName
                    ? `${s.paidBy.firstName} ${s.paidBy.lastName || ''}`.trim()
                    : s.paidBy?.name || s.payerName || 'Member';
              const payeeName =
                payeeId === currentUserId
                  ? 'You'
                  : s.paidTo?.firstName
                    ? `${s.paidTo.firstName} ${s.paidTo.lastName || ''}`.trim()
                    : s.paidTo?.name || s.payeeName || 'Member';

              const rawDate = safeValidDate(s.date, s.createdAt);
              const formattedDate = rawDate.toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric',
              });

              return {
                id: s.id,
                groupId: s.groupId || groupId,
                amount: Number(s.amount || 0),
                currency: s.currency || 'INR',
                date: formattedDate,
                rawDate: rawDate.toISOString(),
                payerId,
                payerName,
                payerAvatarUrl: s.paidBy?.avatarUrl,
                payeeId,
                payeeName,
                payeeAvatarUrl: s.paidTo?.avatarUrl,
                notes: s.notes || undefined,
                method: s.method || 'cash',
                createdAt: s.createdAt,
              };
            });
          }
        }
      }
    } catch {
      // Offline fallback
    }
    return [];
  },

  async getSettlementDetails(settlementId: string, groupId?: string, options?: { forceRefresh?: boolean }): Promise<SettlementDetailModel | null> {
    if (!options?.forceRefresh && _cachedSettlementDetailsMap.has(settlementId)) {
      return _cachedSettlementDetailsMap.get(settlementId)!;
    }

    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';
    const fromStorage = !options?.forceRefresh && currentUserId
      ? await storageService.getItem<SettlementDetailModel>(
        STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUserId)
      )
      : null;
    if (fromStorage) {
      _cachedSettlementDetailsMap.set(settlementId, fromStorage);
    }

    const token = await authService.getToken();

    try {
      if (token) {
        const headers = getAuthenticatedHeaders(token);

        let found: any = null;
        try {
          const singleRes = await fetch(
            `${API_BASE_URL}/api/settlements/${settlementId}${groupId ? `?groupId=${groupId}` : ''}`,
            { headers }
          );
          if (singleRes.status === 401) {
            notifyUnauthorizedIfNeeded(singleRes.status, token);
          }
          if (singleRes.ok) {
            found = await singleRes.json();
          }
        } catch {
          // Fallback to list search
        }

        if (!found) {
          const settlementsUrl = groupId
            ? `${API_BASE_URL}/api/settlements?groupId=${groupId}`
            : `${API_BASE_URL}/api/settlements?all=true`;
          const res = await fetch(settlementsUrl, { headers });
          if (res.ok) {
            const list = await res.json();
            found = Array.isArray(list) ? list.find((s: any) => s.id === settlementId) : null;
          }
        }

        if (found) {
          const targetGId = found.groupId || groupId;
          let groupName = 'Group Settlement';
          if (targetGId) {
            const groupData = await groupService.getCachedGroupDetails(targetGId);
            if (groupData?.name) groupName = groupData.name;
          }

          let historyList: any[] = [];
          if (targetGId) {
            try {
              const hRes = await fetch(`${API_BASE_URL}/api/history?groupId=${targetGId}&settlementId=${settlementId}`, { headers });
              if (hRes.ok) {
                historyList = await hRes.json();
              } else {
                const fallbackRes = await fetch(`${API_BASE_URL}/api/history?groupId=${targetGId}`, { headers });
                if (fallbackRes.ok) {
                  historyList = await fallbackRes.json();
                }
              }
            } catch {
              // Ignore history error
            }
          }

          const rawDate = safeValidDate(found.date, found.createdAt);
          const payerId = found.paidBy?.uid || found.paidBy?.id || found.paidById || '';
          const payeeId = found.paidTo?.uid || found.paidTo?.id || found.paidToId || '';

          const payerName =
            payerId === currentUserId
              ? 'You'
              : found.paidBy?.firstName
                ? `${found.paidBy.firstName} ${found.paidBy.lastName || ''}`.trim()
                : found.paidBy?.name || 'Member';

          const payeeName =
            payeeId === currentUserId
              ? 'You'
              : found.paidTo?.firstName
                ? `${found.paidTo.firstName} ${found.paidTo.lastName || ''}`.trim()
                : found.paidTo?.name || 'Member';

          const targetId = String(settlementId);
          const relevantHistory = historyList.filter((h: any) => {
            const hSetId = String(h.data?.settlementId || '');
            const hNewId = String(h.data?.newSettlementId || '');
            const hOrigId = String(h.data?.originalSettlementId || '');
            return (
              hSetId === targetId ||
              hNewId === targetId ||
              hOrigId === targetId ||
              (h.eventType && h.eventType.startsWith('settlement_') && h.description?.includes(targetId))
            );
          });

          const parsedLogs: ExpenseHistoryLog[] = relevantHistory.map((h: any) => {
            const rawChanges = h.data?.changes || [];
            const changesList: any[] = [];
            for (const ch of rawChanges) {
              changesList.push({
                field: ch.field,
                from: String(ch.from || ''),
                to: String(ch.to || ''),
                type: ch.type || (ch.to !== undefined && ch.from !== undefined ? 'changed' : 'info'),
                detail: ch.detail || '',
              });
            }

            const rawTs = safeValidDate(h.timestamp || h.createdAt);
            return {
              id: h.id || `log_${Math.random()}`,
              type: h.eventType || h.type,
              actorName: h.actor?.firstName
                ? `${h.actor.firstName} ${h.actor.lastName || ''}`.trim()
                : h.actor?.name || 'Member',
              actorAvatar: h.actor?.avatarUrl,
              timestamp: rawTs.toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              }),
              timeAgo: rawTs.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
              description: h.description,
              changes: changesList,
            };
          });

          // Ensure creation log is always present
          const hasCreatedLog = parsedLogs.some(
            (l) => l.type === 'settlement_created' || l.type === 'expense_created'
          );
          if (!hasCreatedLog) {
            const createdDate = safeValidDate(found.createdAt, found.date);
            parsedLogs.push({
              id: `created_${settlementId}`,
              type: 'settlement_created',
              actorName: payerName,
              actorAvatar: found.paidBy?.avatarUrl,
              timestamp: createdDate.toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
              timeAgo: createdDate.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
              description: `Settlement recorded: ${payerName} paid ${payeeName} ${getActiveCurrencySymbol()}${Number(found.amount || 0).toFixed(2)}.`,
              changes: [],
            });
          }

          let comments = _settlementCommentsCache.get(settlementId) || [];
          if (comments.length === 0 && fromStorage?.logs) {
            const recoveredComments = fromStorage.logs.filter((l) => l.type === 'comment');
            if (recoveredComments.length > 0) {
              comments = recoveredComments;
              _settlementCommentsCache.set(settlementId, recoveredComments);
            }
          }
          const combinedLogs = deduplicateExpenseLogs([...parsedLogs, ...comments]);

          const detail: SettlementDetailModel = {
            id: found.id,
            groupId: targetGId,
            groupName,
            amount: Number(found.amount || 0),
            currency: 'INR',
            date: rawDate.toLocaleDateString('en-IN', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }),
            rawDate: rawDate.toISOString(),
            createdAt: found.createdAt,
            method: found.method || 'cash',
            notes: found.notes || undefined,
            payer: {
              id: payerId,
              name: payerName,
              avatarUrl: found.paidBy?.avatarUrl,
              upiId: found.paidBy?.upiId,
            },
            payee: {
              id: payeeId,
              name: payeeName,
              avatarUrl: found.paidTo?.avatarUrl,
              upiId: found.paidTo?.upiId,
            },
            recordedBy: {
              id: payerId,
              name: payerName,
            },
            logs: combinedLogs,
          };

          _cachedSettlementDetailsMap.set(settlementId, detail);
          if (currentUserId) {
            await storageService.setItem(STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUserId), detail);
          }
          return detail;
        }
      }
    } catch {
      // Network error, fall back to storage
    }

    return fromStorage;
  },

  async updateSettlement(
    settlementId: string,
    data: {
      groupId: string;
      amount: number;
      method: string;
      notes?: string;
      date?: string;
      paidById?: string;
      paidToId?: string;
    }
  ): Promise<{ success: boolean; error?: string }> {
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';
    try {
      const token = await authService.getToken();
      if (!token) {
        return { success: false, error: 'Sign in required to update settlements.' };
      }

      const res = await fetch(`${API_BASE_URL}/api/settlements/${settlementId}`, {
        method: 'PUT',
        headers: getAuthenticatedHeaders(token, {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify(data),
      });
      if (res.ok) {
        _cachedSettlementDetailsMap.delete(settlementId);
        if (currentUserId) {
          await Promise.all([
            storageService.removeItem(STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUserId)),
            storageService.removeItem(STORAGE_KEYS.USER_SETTLEMENTS(currentUserId)),
          ]);
        }
        expenseService.clearCache();
        groupService.invalidateCache(data.groupId);
        balanceService.clearCache();
        appEventEmitter.emit('data-changed', { groupId: data.groupId, type: 'settlement_updated' });
        return { success: true };
      }
      const errData = await res.json().catch(() => ({}));
      return { success: false, error: errData.error || 'Failed to update settlement' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  },

  async deleteSettlement(settlementId: string, groupId: string): Promise<{ success: boolean; error?: string }> {
    const cachedDetail = _cachedSettlementDetailsMap.get(settlementId);
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';
    try {
      const token = await authService.getToken();
      if (!token) {
        return { success: false, error: 'Sign in required to delete settlements.' };
      }

      const res = await fetch(`${API_BASE_URL}/api/settlements/${settlementId}?groupId=${groupId}`, {
        method: 'DELETE',
        headers: getAuthenticatedHeaders(token, { Accept: 'application/json' }),
      });
      if (res.ok) {
        _cachedSettlementDetailsMap.delete(settlementId);
        _settlementCommentsCache.delete(settlementId);
        if (currentUserId) {
          await Promise.all([
            storageService.removeItem(STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUserId)),
            storageService.removeItem(STORAGE_KEYS.USER_SETTLEMENTS(currentUserId)),
          ]);
        }
        if (cachedDetail) {
          await groupService.removeRecordedSettlement(
            settlementId,
            groupId,
            cachedDetail.amount,
            cachedDetail.payer.id,
            cachedDetail.payee.id
          );
        } else {
          groupService.invalidateCache(groupId);
        }
        expenseService.clearCache();
        balanceService.clearCache();
        appEventEmitter.emit('data-changed', { groupId, type: 'settlement_deleted' });
        return { success: true };
      }
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data.error || 'Failed to delete settlement' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  },

  async addSettlementComment(settlementId: string, commentText: string, groupId?: string): Promise<ExpenseHistoryLog> {
    const currentUser = await authService.getCachedUser();
    const userName = currentUser?.name || 'You';
    const now = new Date();
    const formattedTs = now.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      day: 'numeric',
    });
    const newLog: ExpenseHistoryLog = {
      id: `com_${Date.now()}`,
      type: 'comment',
      actorName: userName,
      actorAvatar: currentUser?.avatarUrl,
      timestamp: formattedTs,
      timeAgo: 'Just now',
      commentText: commentText.trim(),
    };
    const existing = _settlementCommentsCache.get(settlementId) || [];
    _settlementCommentsCache.set(settlementId, [...existing, newLog]);

    const cached = _cachedSettlementDetailsMap.get(settlementId);
    if (cached) {
      cached.logs = deduplicateExpenseLogs([...(cached.logs || []), newLog]);
      if (currentUser?.id) {
        storageService.setItem(STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUser.id), cached).catch(() => { });
      }
    }

    appEventEmitter.emit('data-changed', {
      groupId: groupId || cached?.groupId,
      settlementId,
      type: 'comment_added',
    });

    return newLog;
  },

  async recordSettlement(params: RecordSettlementParams): Promise<{ success: boolean; error?: string; settlementId?: string }> {
    try {
      const exactAmount = Math.round(Number(params.amount) * 100) / 100;
      const token = await authService.getToken();
      if (!token) {
        return { success: false, error: 'Sign in required to record settlements.' };
      }

      const payload = {
        groupId: params.groupId,
        paidById: params.payerId,
        paidToId: params.payeeId,
        payerId: params.payerId,
        payerName: params.payerName,
        payeeId: params.payeeId,
        payeeName: params.payeeName,
        amount: exactAmount,
        method: params.method || 'cash',
        notes: params.notes,
        date: params.date,
      };

      const res = await fetch(`${API_BASE_URL}/api/settlements`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        }),
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const resData = await res.json().catch(() => ({}));
        const settlementId = resData.id || `stl_${Date.now()}`;
        const rawDate = new Date();
        const activeCurrency = getActiveCurrencyCode();
        const cachedGroup = params.groupId ? groupService.getInMemoryGroupDetail(params.groupId) : null;
        const resolvedGroupName = params.groupName || cachedGroup?.name || 'Group Settlement';

        // 1. Pre-warm local settlement detail cache with exact amount
        const detailModel: SettlementDetailModel = {
          id: settlementId,
          groupId: params.groupId,
          groupName: resolvedGroupName,
          amount: exactAmount,
          currency: activeCurrency,
          date: 'Today',
          rawDate: rawDate.toISOString(),
          createdAt: rawDate.toISOString(),
          method: params.method || 'cash',
          notes: params.notes || undefined,
          payer: {
            id: params.payerId,
            name: params.payerName,
          },
          payee: {
            id: params.payeeId,
            name: params.payeeName,
          },
          recordedBy: {
            id: params.payerId,
            name: params.payerName,
          },
          logs: [
            {
              id: `log_init_${settlementId}`,
              type: 'settlement_created',
              actorName: params.payerName,
              timestamp: 'Today',
              timeAgo: 'Just now',
              description: `Settlement recorded: ${params.payerName} paid ${params.payeeName} ${getActiveCurrencySymbol()}${exactAmount.toFixed(2)}.`,
            },
          ],
        };
        _cachedSettlementDetailsMap.set(settlementId, detailModel);
        const currentUserId = (await authService.getCachedUser())?.id || '';
        if (currentUserId) {
          await Promise.all([
            storageService.setItem(STORAGE_KEYS.SETTLEMENT_DETAIL(settlementId, currentUserId), detailModel),
            storageService.removeItem(STORAGE_KEYS.USER_SETTLEMENTS(currentUserId)),
          ]);
        }

        // 2. Pre-warm and update local group activity and balances with exact amount
        await groupService.applyRecordedSettlement({
          id: settlementId,
          groupId: params.groupId,
          amount: exactAmount,
          currency: activeCurrency,
          date: 'Today',
          rawDate: rawDate.toISOString(),
          payerId: params.payerId,
          payerName: params.payerName,
          payeeId: params.payeeId,
          payeeName: params.payeeName,
          method: params.method || 'cash',
          notes: params.notes,
          createdAt: rawDate.toISOString(),
        });

        expenseService.clearCache();
        balanceService.clearCache();
        appEventEmitter.emit('data-changed', { groupId: params.groupId, type: 'settlement_recorded' });

        return { success: true, settlementId };
      }
      const data = await res.json().catch(() => ({}));
      return { success: false, error: data.error || 'Failed to record settlement' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while recording settlement' };
    }
  },

  clearCache(options?: { clearComments?: boolean }): void {
    _cachedSettlementDetailsMap.clear();
    if (options?.clearComments) {
      _settlementCommentsCache.clear();
    }
    authService.getCachedUser().then((user) => {
      if (!user?.id) return;
      storageService.removeItem(STORAGE_KEYS.USER_SETTLEMENTS(user.id)).catch(() => { });
    }).catch(() => { });
  },
};
