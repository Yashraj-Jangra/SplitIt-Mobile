import { authService } from './auth.service';
import { getAuthenticatedHeaders, API_BASE_URL, notifyUnauthorizedIfNeeded } from './api-headers';
import { demoService } from './demo.service';
import { parseComplexChange, ParsedChange } from '@splitit/core';
import { groupService } from './group.service';
import { balanceService } from './balance.service';
import { settingsService } from './settings.service';
import { storageService, STORAGE_KEYS } from './storage.service';
import { getActiveCurrencySymbol } from '../contexts/currency.context';
import * as ImageManipulator from 'expo-image-manipulator';
import { appEventEmitter } from './event-emitter';
import { safeValidDate } from '../utils/date-utils';
import {
  normalizeDetailPayers,
  normalizeDetailParticipants,
  buildSummaryExpenseDetail,
} from '../utils/expense-normalize';

export interface CreateExpensePayload {
  groupId: string;
  amount: number;
  description: string;
  category: string;
  masterCategory?: string;
  splitType: 'equally' | 'unequally' | 'by_shares' | 'by_percentage' | 'shares' | 'percentage';
  date?: string;
  notes?: string;
  receiptImageUrl?: string | null;
  payers: Array<{ userId: string; amount: number }>;
  participants: Array<{ userId: string; amountOwed: number; share?: number }>;
}

export interface UserTransactionItem {
  id: string;
  title: string;
  groupName: string;
  groupId: string;
  amount: number;
  yourShare: number;
  yourOwed?: number;
  yourImpact: 'get' | 'owe' | 'none';
  userShareStatus?: 'lent' | 'owe' | 'no_balance' | 'not_involved';
  netAmount?: number;
  currency?: string;
  payers?: any[];
  participants?: any[];
  date: string;
  rawDate?: string;
  category: string;
  masterCategory: string;
  paidByName: string;
  splitType?: string;
  notes?: string;
  receiptImageUrl?: string;
}

export interface ExpenseHistoryLog {
  id: string;
  type:
  | 'expense_created'
  | 'expense_updated'
  | 'expense_deleted'
  | 'expense_restored'
  | 'settlement_created'
  | 'settlement_updated'
  | 'settlement_deleted'
  | 'settlement_restored'
  | 'comment'
  | string;
  actorName: string;
  actorAvatar?: string;
  timestamp: string;
  timeAgo: string;
  description?: string;
  commentText?: string;
  changes?: Array<{
    field: string;
    from: string;
    to: string;
    type?: 'changed' | 'added' | 'removed' | 'unknown';
    detail?: string;
  }>;
}

export interface ExpenseDetailModel {
  id: string;
  groupId: string;
  groupName?: string;
  title: string;
  amount: number;
  currency: string;
  date: string;
  rawDate: string;
  createdAt?: string;
  category: {
    master: string;
    sub: string;
  };
  splitType: string;
  notes?: string;
  receiptImageUrl?: string;
  paidById: string;
  paidByName: string;
  paidByAvatar?: string;
  payers: Array<{
    userId: string;
    name: string;
    avatarUrl?: string;
    amount: number;
  }>;
  participants: Array<{
    userId: string;
    name: string;
    avatarUrl?: string;
    amountOwed: number;
    isCurrentUser: boolean;
    shares?: number;
    percentage?: number;
  }>;
  creator: {
    id: string;
    name: string;
    avatarUrl?: string;
  };
  logs: ExpenseHistoryLog[];
}

const EXPENSE_CACHE_FRESH_TTL_MS = 15_000;
const PREWARM_EXPENSE_DETAIL_COUNT = 20;

const _commentsCache = new Map<string, ExpenseHistoryLog[]>();
let _cachedUserExpenses: UserTransactionItem[] = [];
let _userExpensesFetchedAt = 0;
let _inFlightUserExpenses: Promise<UserTransactionItem[]> | null = null;
const _cachedExpenseDetailsMap = new Map<string, ExpenseDetailModel>();

/**
 * Deduplicate expense history audit logs.
 * Guarantees exactly one 'expense_created' log is retained (preferring the authoritative backend log over synthetic fallbacks)
 * and eliminates duplicate log IDs.
 */
export function deduplicateExpenseLogs(logs: ExpenseHistoryLog[]): ExpenseHistoryLog[] {
  if (!logs || logs.length === 0) return [];

  const isCreatedType = (type?: string) => type === 'expense_created' || type === 'settlement_created';
  const isSyntheticId = (id?: string) =>
    id?.startsWith('created_') || id?.startsWith('log_init_') || id?.startsWith('init_');

  const hasRealCreatedLog = logs.some(
    (l) => isCreatedType(l.type) && !isSyntheticId(l.id)
  );

  const seenIds = new Set<string>();
  let seenCreated = false;

  return logs.filter((log) => {
    if (log.id) {
      if (seenIds.has(log.id)) return false;
      seenIds.add(log.id);
    }

    if (isCreatedType(log.type)) {
      if (hasRealCreatedLog && isSyntheticId(log.id)) {
        return false;
      }
      if (seenCreated) {
        return false;
      }
      seenCreated = true;
    }

    return true;
  });
}

export const expenseService = {
  /**
   * Synchronous accessor for in-memory cached user transactions (prevents back-navigation blanking).
   */
  getInMemoryUserExpenses(): UserTransactionItem[] {
    return _cachedUserExpenses;
  },

  /**
   * Synchronous accessor for in-memory cached expense details by ID.
   */
  getInMemoryExpenseDetails(expenseId: string): ExpenseDetailModel | null {
    return _cachedExpenseDetailsMap.get(expenseId) || null;
  },

  /**
   * Fast tick lookup of recent transactions from persistent offline storage (0ms cold boot).
   */
  async getCachedUserExpenses(userId?: string): Promise<UserTransactionItem[]> {
    if (_cachedUserExpenses.length > 0) return _cachedUserExpenses;
    try {
      const resolvedUserId = userId || (await authService.getCachedUser())?.id || '';
      const cached = await storageService.getItem<UserTransactionItem[]>(STORAGE_KEYS.USER_TRANSACTIONS(resolvedUserId));
      if (cached && cached.length > 0) {
        _cachedUserExpenses = cached;
        return cached;
      }
      return [];
    } catch {
      return [];
    }
  },

  /**
   * Fast tick lookup of an expense's cached details and split record from persistent offline storage.
   */
  async getCachedExpenseDetails(expenseId: string, userId?: string): Promise<ExpenseDetailModel | null> {
    if (_cachedExpenseDetailsMap.has(expenseId)) {
      const cached = _cachedExpenseDetailsMap.get(expenseId)!;
      if (cached.logs) {
        cached.logs = deduplicateExpenseLogs(cached.logs);
      }
      return cached;
    }
    try {
      const resolvedUserId = userId || (await authService.getCachedUser())?.id || '';
      const fromStorage = await storageService.getItem<ExpenseDetailModel>(STORAGE_KEYS.EXPENSE_DETAIL(expenseId, resolvedUserId));
      if (fromStorage) {
        if (fromStorage.logs) {
          fromStorage.logs = deduplicateExpenseLogs(fromStorage.logs);
        }
        _cachedExpenseDetailsMap.set(expenseId, fromStorage);
        return fromStorage;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Fetch recent expenses for the authenticated user across all groups.
   */
  async getUserExpenses(limit: number = 20, options?: { forceRefresh?: boolean }): Promise<UserTransactionItem[]> {
    const sliceToLimit = (list: UserTransactionItem[]) =>
      Number.isFinite(limit) && limit > 0 ? list.slice(0, limit) : list;
    const forceRefresh = Boolean(options?.forceRefresh);
    if (
      !forceRefresh &&
      _cachedUserExpenses.length > 0 &&
      Date.now() - _userExpensesFetchedAt < EXPENSE_CACHE_FRESH_TTL_MS
    ) {
      return sliceToLimit(_cachedUserExpenses);
    }

    if (_inFlightUserExpenses && !forceRefresh) {
      const list = await _inFlightUserExpenses;
      return sliceToLimit(list);
    }

    let task: Promise<UserTransactionItem[]> | null = null;
    task = (async () => {
      try {
        const token = await authService.getToken();
        const currentUser = await authService.getCachedUser();
        const currentUserId = currentUser?.id || '';

        if (!token) {
          const cached = currentUserId
            ? await storageService.getItem<UserTransactionItem[]>(STORAGE_KEYS.USER_TRANSACTIONS(currentUserId))
            : null;
          if (cached && cached.length > 0) return cached;
          const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
          if (isDemoActive) return demoService.getDemoExpenses(currentUser?.name);
          return [];
        }

        const res = await fetch(`${API_BASE_URL}/api/expenses`, {
          headers: getAuthenticatedHeaders(token),
        });

        if (!res.ok) {
          notifyUnauthorizedIfNeeded(res.status, token);
          const cached = currentUserId
            ? await storageService.getItem<UserTransactionItem[]>(STORAGE_KEYS.USER_TRANSACTIONS(currentUserId))
            : null;
          if (cached && cached.length > 0) return cached;
          const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
          if (isDemoActive) return demoService.getDemoExpenses(currentUser?.name);
          return [];
        }

        const raw = await res.json();
        if (!Array.isArray(raw)) {
          const cached = currentUserId
            ? await storageService.getItem<UserTransactionItem[]>(STORAGE_KEYS.USER_TRANSACTIONS(currentUserId))
            : null;
          if (cached && cached.length > 0) return cached;
          const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
          if (isDemoActive) return demoService.getDemoExpenses(currentUser?.name);
          return [];
        }

        let groupNameMap = new Map<string, string>();
        try {
          const userGroups = await groupService.getUserGroups({ skipBalances: true });
          groupNameMap = new Map(userGroups.map((g) => [g.id, g.name]));
        } catch {
          // Safe ignore
        }

        const mapped: UserTransactionItem[] = raw.map((e: any) => {
          const firstPayer = e.payers?.[0];
          const payerId = firstPayer?.user?.uid || firstPayer?.userId || e.expenseCreatorId || '';
          const payerName = payerId === currentUserId
            ? 'You'
            : (firstPayer?.user?.firstName
              ? `${firstPayer.user.firstName} ${firstPayer.user.lastName || ''}`.trim()
              : firstPayer?.user?.name || e.expenseCreator?.firstName || 'Member');

          const myParticipants = (e.participants || []).filter(
            (p: any) => (p.user?.uid || p.userId || p.id) === currentUserId
          );
          const myPayers = (e.payers || []).filter(
            (p: any) => (p.user?.uid || p.userId || p.id) === currentUserId
          );

          const myPaid = myPayers.reduce((sum: number, p: any) => sum + (Number(p.amount) || 0), 0);
          const myOwed = myParticipants.reduce((sum: number, p: any) => sum + (Number(p.amountOwed) || 0), 0);
          const isPayer = myPayers.length > 0 || myPaid > 0;
          const isParticipant = myParticipants.length > 0;

          const net = myPaid - myOwed;
          let yourShare = 0;
          let yourImpact: 'get' | 'owe' | 'none' = 'none';
          let userShareStatus: 'lent' | 'owe' | 'no_balance' | 'not_involved' = 'not_involved';

          if (net > 0.01) {
            yourShare = net;
            yourImpact = 'get';
            userShareStatus = 'lent';
          } else if (net < -0.01) {
            yourShare = Math.abs(net);
            yourImpact = 'owe';
            userShareStatus = 'owe';
          } else if (isPayer || isParticipant) {
            yourShare = 0;
            yourImpact = 'none';
            userShareStatus = 'no_balance';
          } else {
            yourShare = 0;
            yourImpact = 'none';
            userShareStatus = 'not_involved';
          }

          const rawDate = safeValidDate(e.date, e.createdAt);
          const formattedDate = rawDate.toLocaleDateString('en-IN', {
            month: 'short',
            day: 'numeric',
          });

          const subCategory = typeof e.category === 'string' ? e.category : e.category?.sub || 'Other';
          const masterCategory =
            e.masterCategory ||
            (typeof e.category === 'object' ? e.category?.master : undefined) ||
            settingsService.getMasterCategory(subCategory) ||
            'Uncategorized';

        return {
          id: e.id,
          title: e.description || e.title || 'Expense',
          groupName: e.groupName || groupNameMap.get(e.groupId) || 'Group',
          groupId: e.groupId || '',
          amount: Number(e.amount || 0),
          yourShare,
          yourOwed: myOwed,
          yourImpact,
          userShareStatus,
          netAmount: net,
          currency: e.currency || 'INR',
          payers: e.payers,
          participants: e.participants,
          date: formattedDate,
          rawDate: rawDate.toISOString(),
          category: subCategory,
          masterCategory,
          paidByName: payerName,
          splitType: e.splitType || undefined,
          notes: e.notes || undefined,
          receiptImageUrl: e.receiptImageUrl || undefined,
        };
      });

        if (mapped.length > 0) {
          await demoService.dismissDemoMode(currentUserId);
        }

        // Persist user transactions for instant offline rendering
        _cachedUserExpenses = mapped;
        _userExpensesFetchedAt = Date.now();
        if (currentUserId) {
          await storageService.setItem(STORAGE_KEYS.USER_TRANSACTIONS(currentUserId), mapped);
        }

        if (mapped.length === 0) {
          const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
          if (isDemoActive) {
            return demoService.getDemoExpenses(currentUser?.name);
          }
          return [];
        }

        // Pre-warm individual expense detail caches only when not already stored (preserve true dates, splitType & full logs)
        const activeSym = getActiveCurrencySymbol();
        if (currentUserId) {
          await Promise.all(
            mapped.slice(0, PREWARM_EXPENSE_DETAIL_COUNT).map(async (item) => {
              if (!item.payers || !item.participants || item.payers.length === 0) return;
              const cacheKey = STORAGE_KEYS.EXPENSE_DETAIL(item.id, currentUserId);
              const existing = await storageService.getItem<ExpenseDetailModel>(cacheKey);
              if (existing) return;

              const warmDetail: ExpenseDetailModel = buildSummaryExpenseDetail({
                id: item.id,
                groupId: item.groupId,
                groupName: item.groupName,
                title: item.title,
                amount: item.amount,
                currency: item.currency || 'INR',
                date: item.date,
                rawDate: item.rawDate,
                splitType: item.splitType,
                notes: item.notes,
                receiptImageUrl: item.receiptImageUrl,
                category: {
                  master: item.masterCategory,
                  sub: item.category,
                },
                paidByName: item.paidByName,
                rawPayers: item.payers,
                rawParticipants: item.participants,
                currentUserId,
                currencySymbol: activeSym,
              });
              await storageService.setItem(cacheKey, warmDetail);
            })
          );
        }

        return mapped;
      } catch {
        const currentUser = await authService.getCachedUser();
        const currentUserId = currentUser?.id || '';
        const cached = currentUserId
          ? await storageService.getItem<UserTransactionItem[]>(STORAGE_KEYS.USER_TRANSACTIONS(currentUserId))
          : null;
        if (cached && cached.length > 0) return cached;
        const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
        if (isDemoActive) return demoService.getDemoExpenses(currentUser?.name);
        return [];
      } finally {
        if (_inFlightUserExpenses === task) {
          _inFlightUserExpenses = null;
        }
      }
    })();

    _inFlightUserExpenses = task;
    const all = await task;
    return sliceToLimit(all);
  },

  /**
   * Fetch complete expense details including payers, participant breakdown tree, receipt, and audit logs.
   */
  async getExpenseDetails(expenseId: string, groupId?: string): Promise<ExpenseDetailModel | null> {
    const token = await authService.getToken();
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';

    if (expenseId.startsWith('demo_')) {
      const demoDetail = demoService.getDemoExpenseDetails(expenseId, currentUser?.name);
      if (demoDetail) {
        _cachedExpenseDetailsMap.set(expenseId, demoDetail);
        return demoDetail;
      }
    }

    try {
      if (token) {
        const headers = getAuthenticatedHeaders(token);

        const expenseUrl = groupId
          ? `${API_BASE_URL}/api/expenses/${expenseId}?groupId=${groupId}`
          : `${API_BASE_URL}/api/expenses/${expenseId}`;

        const expenseRes = await fetch(expenseUrl, { headers });

        if (expenseRes.ok) {
          const e = await expenseRes.json();
          const targetGroupId = e.groupId || groupId;

          let historyList: any[] = [];
          if (targetGroupId) {
            try {
              const historyRes = await fetch(
                `${API_BASE_URL}/api/history?groupId=${targetGroupId}&expenseId=${expenseId}`,
                { headers }
              );
              if (historyRes.ok) {
                historyList = await historyRes.json();
              }
            } catch {
              // History fetch is optional
            }
          }

          const payers = normalizeDetailPayers(e.payers, currentUserId);

          const primaryPayer = payers[0] || {
            userId: e.expenseCreatorId || currentUserId,
            name: e.expenseCreator?.firstName
              ? `${e.expenseCreator.firstName} ${e.expenseCreator.lastName || ''}`.trim()
              : (e.paidByName && e.paidByName !== 'undefined' ? e.paidByName : 'You'),
            avatarUrl: e.expenseCreator?.avatarUrl,
            amount: Number(e.amount || 0),
          };

          const participants = normalizeDetailParticipants(e.participants, currentUserId);

          // Filter history entries to this expenseId when expense metadata is present on the event
          const targetId = String(expenseId);
          const filteredHistory = (Array.isArray(historyList) ? historyList : []).filter((h: any) => {
            const hExpId = h.data?.expenseId ? String(h.data.expenseId) : '';
            const hNewId = h.data?.newExpenseId ? String(h.data.newExpenseId) : '';
            const hOrigId = h.data?.originalExpenseId ? String(h.data.originalExpenseId) : '';
            if (hExpId || hNewId || hOrigId) {
              return hExpId === targetId || hNewId === targetId || hOrigId === targetId;
            }
            if (h.eventType && String(h.eventType).startsWith('settlement_')) {
              return false;
            }
            return true;
          });

          // Parse history audit logs
          const parsedLogs: ExpenseHistoryLog[] = filteredHistory.map((h: any) => {
            const rawChanges = h.data?.changes || [];
            const changesList: any[] = [];

            for (const ch of rawChanges) {
              if (
                ch.from === 'previous split' ||
                ch.to === 'updated split' ||
                ch.from === 'previous payers' ||
                ch.to === 'updated payers'
              ) {
                continue;
              }

              const isComplex = (ch.field === 'Payers' || ch.field === 'Split' || ch.field === 'Participants') && ch.from;
              if (isComplex) {
                const parsed = parseComplexChange(ch.from);
                for (const p of parsed) {
                  if (p.type === 'changed') {
                    changesList.push({
                      field: p.name ? `${p.name} (${ch.field === 'Payers' ? 'Payer' : 'Split'})` : ch.field,
                      name: p.name || '',
                      from: p.from || '',
                      to: p.to || '',
                      type: 'changed',
                      detail: `${p.name}'s ${ch.field === 'Payers' ? 'payment' : 'share'}`,
                    });
                  } else if (p.type === 'added') {
                    changesList.push({
                      field: ch.field === 'Payers' ? 'Payers' : 'Split',
                      name: p.name || '',
                      from: '',
                      to: p.detail || '',
                      type: 'added',
                      detail: `${p.name} (${p.detail})`,
                    });
                  } else if (p.type === 'removed') {
                    changesList.push({
                      field: ch.field === 'Payers' ? 'Payers' : 'Split',
                      name: p.name || '',
                      from: p.detail || '',
                      to: '',
                      type: 'removed',
                      detail: `${p.name} (${p.detail})`,
                    });
                  } else if (p.type === 'unknown' && p.text) {
                    changesList.push({
                      field: ch.field,
                      from: '',
                      to: '',
                      type: 'changed',
                      detail: p.text,
                    });
                  }
                }
              } else {
                changesList.push({
                  field: ch.field,
                  from: String(ch.from || ''),
                  to: String(ch.to || ''),
                  type: 'changed',
                });
              }
            }

            const rawTs = safeValidDate(h.createdAt || h.timestamp);
            return {
              id: h.id || `log_${Math.random()}`,
              type: h.type || h.eventType || 'expense_updated',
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

          // Add creator log only if not already present in parsed history logs
          const hasCreatedLog = parsedLogs.some((l) => l.type === 'expense_created');
          if (!hasCreatedLog) {
            const createdDate = safeValidDate(e.createdAt, e.date);
            parsedLogs.push({
              id: `created_${e.id}`,
              type: 'expense_created',
              actorName: e.expenseCreator?.firstName
                ? `${e.expenseCreator.firstName} ${e.expenseCreator.lastName || ''}`.trim()
                : 'You',
              actorAvatar: e.expenseCreator?.avatarUrl,
              timestamp: createdDate.toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              }),
              timeAgo: createdDate.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }),
              description: `Created this expense for ${getActiveCurrencySymbol()}${Number(e.amount || 0).toFixed(2)}`,
            });
          }

          // Preserve local user comments across in-memory refreshes and app restarts
          let comments = _commentsCache.get(expenseId) || [];
          if (comments.length === 0 && currentUserId) {
            const existingStored = await storageService
              .getItem<ExpenseDetailModel>(STORAGE_KEYS.EXPENSE_DETAIL(expenseId, currentUserId))
              .catch(() => null);
            const recoveredComments = (existingStored?.logs || []).filter((l) => l.type === 'comment');
            if (recoveredComments.length > 0) {
              comments = recoveredComments;
              _commentsCache.set(expenseId, recoveredComments);
            }
          }
          const allLogs = deduplicateExpenseLogs([...[...comments].reverse(), ...parsedLogs]);

          // Resolve group name if not on expense object
          let resolvedGroupName = e.groupName;
          if (!resolvedGroupName && targetGroupId) {
            try {
              const allGroups = await groupService.getUserGroups();
              const matchedGroup = allGroups.find((g) => g.id === targetGroupId);
              if (matchedGroup) {
                resolvedGroupName = matchedGroup.name;
              }
            } catch {
              // Ignore
            }
          }

          const dateObj = safeValidDate(e.date, e.createdAt);
          const subCategory = typeof e.category === 'string' ? e.category : e.category?.sub || 'Other';
          const masterCategory =
            e.masterCategory ||
            (typeof e.category === 'object' ? e.category?.master : undefined) ||
            settingsService.getMasterCategory(subCategory) ||
            'Uncategorized';

          const detailResult: ExpenseDetailModel = {
            id: e.id,
            groupId: targetGroupId || '',
            groupName: resolvedGroupName || 'Group',
            title: e.description || e.title || 'Expense',
            amount: Number(e.amount || 0),
            currency: 'INR',
            date: dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
            rawDate: dateObj.toISOString(),
            createdAt: e.createdAt,
            category: {
              master: masterCategory,
              sub: subCategory,
            },
            splitType: e.splitType || 'equally',
            notes: e.notes || undefined,
            receiptImageUrl: e.receiptImageUrl || undefined,
            paidById: primaryPayer.userId,
            paidByName: primaryPayer.name,
            paidByAvatar: primaryPayer.avatarUrl,
            payers,
            participants,
            creator: {
              id: e.expenseCreatorId || currentUserId,
              name: e.expenseCreator?.firstName
                ? `${e.expenseCreator.firstName} ${e.expenseCreator.lastName || ''}`.trim()
                : 'You',
              avatarUrl: e.expenseCreator?.avatarUrl,
            },
            logs: allLogs,
          };

          // Cache expense detail offline and in-memory
          _cachedExpenseDetailsMap.set(expenseId, detailResult);
          if (currentUserId) {
            await storageService.setItem(STORAGE_KEYS.EXPENSE_DETAIL(expenseId, currentUserId), detailResult);
          }

          return detailResult;
        }
      }
    } catch {
      // Offline fallback
    }

    // Check offline storage before falling back to defaults
    const cachedExpense = currentUserId
      ? await storageService.getItem<ExpenseDetailModel>(STORAGE_KEYS.EXPENSE_DETAIL(expenseId, currentUserId))
      : null;
    if (cachedExpense) {
      if (cachedExpense.logs) {
        cachedExpense.logs = deduplicateExpenseLogs(cachedExpense.logs);
      }
      _cachedExpenseDetailsMap.set(expenseId, cachedExpense);
      return cachedExpense;
    }

    // Dynamic Group-Aware Fallback: Look up from cached group details
    if (groupId) {
      try {
        const groupDetails = await groupService.getGroupDetails(groupId);
        const matchedExpense = groupDetails.expenses?.find((x) => x.id === expenseId);
        if (matchedExpense) {
          const defaultAmount = matchedExpense.amount;
          const activeSym = getActiveCurrencySymbol();
          const hasRawParticipants = Array.isArray(matchedExpense.participants) && matchedExpense.participants.length > 0;
          const summaryModel = buildSummaryExpenseDetail({
            id: expenseId,
            groupId,
            groupName: groupDetails.name,
            title: matchedExpense.title,
            amount: defaultAmount,
            currency: matchedExpense.currency || 'INR',
            date: matchedExpense.date,
            rawDate: matchedExpense.rawDate,
            splitType: matchedExpense.splitType || 'equally',
            notes: matchedExpense.notes,
            receiptImageUrl: matchedExpense.receiptImageUrl,
            category: matchedExpense.category,
            paidById: matchedExpense.paidById,
            paidByName: matchedExpense.paidByName,
            rawPayers: matchedExpense.payers,
            rawParticipants: hasRawParticipants
              ? matchedExpense.participants
              : (groupDetails.members || []).map((m) => ({
                userId: m.id,
                name: m.name,
                avatarUrl: m.avatarUrl,
                amountOwed: Number((defaultAmount / Math.max(1, groupDetails.members.length)).toFixed(2)),
              })),
            currentUserId,
            currencySymbol: activeSym,
          });
          const comments = _commentsCache.get(expenseId) || [];
          const matchedResult: ExpenseDetailModel = {
            ...summaryModel,
            paidByAvatar: groupDetails.members.find((m) => m.id === matchedExpense.paidById)?.avatarUrl,
            logs: deduplicateExpenseLogs([...summaryModel.logs, ...comments]),
          };
          return matchedResult;
        }
      } catch {
        // Fall through
      }
    }

    // Do not poison in-memory caches with fabricated ₹0 placeholder details when offline/missing
    return null;
  },

  /**
   * Update an existing expense.
   */
  async updateExpense(
    expenseId: string,
    payload: {
      groupId: string;
      amount: number;
      oldAmount?: number;
      description: string;
      category?: string;
      masterCategory?: string;
      notes?: string;
      receiptImageUrl?: string | null;
      date?: string;
      splitType?: string;
      payers?: Array<{ userId: string; amount: number }>;
      participants?: Array<{ userId: string; amountOwed: number; share?: number }>;
    }
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const token = await authService.getToken();
      if (!token) return { success: false, error: 'User is not authenticated' };

      const resolvedMasterCategory =
        payload.masterCategory ||
        (payload.category ? settingsService.getMasterCategory(payload.category) : undefined);

      const normalizedSplitType =
        payload.splitType === 'shares'
          ? 'by_shares'
          : payload.splitType === 'percentage'
            ? 'by_percentage'
            : payload.splitType;

      const bodyPayload = {
        ...payload,
        ...('receiptImageUrl' in payload ? { receiptImageUrl: payload.receiptImageUrl ?? null } : {}),
        ...(normalizedSplitType ? { splitType: normalizedSplitType } : {}),
        masterCategory: resolvedMasterCategory,
      };

      const res = await fetch(`${API_BASE_URL}/api/expenses/${expenseId}`, {
        method: 'PUT',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(bodyPayload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return { success: false, error: data.error || `HTTP ${res.status}` };
      }

      this.clearCache();
      groupService.invalidateCache(payload.groupId);
      balanceService.clearCache();
      appEventEmitter.emit('data-changed', { groupId: payload.groupId, type: 'expense_updated' });

      return { success: true };
    } catch (e: any) {
      return { success: false, error: e.message || 'Failed to update expense' };
    }
  },

  /**
   * Add a comment to an expense log timeline.
   */
  async addExpenseComment(expenseId: string, commentText: string, groupId?: string): Promise<ExpenseHistoryLog> {
    const currentUser = await authService.getCachedUser();
    const now = new Date();

    const newLog: ExpenseHistoryLog = {
      id: `comment_${Date.now()}`,
      type: 'comment',
      actorName: currentUser?.name || 'You',
      actorAvatar: currentUser?.avatarUrl,
      timestamp: now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }),
      timeAgo: 'Just now',
      commentText: commentText.trim(),
    };

    const existing = _commentsCache.get(expenseId) || [];
    existing.push(newLog);
    _commentsCache.set(expenseId, existing);

    const cached = _cachedExpenseDetailsMap.get(expenseId);
    if (cached) {
      cached.logs = deduplicateExpenseLogs([...(cached.logs || []), newLog]);
      if (currentUser?.id) {
        storageService.setItem(STORAGE_KEYS.EXPENSE_DETAIL(expenseId, currentUser.id), cached).catch(() => { });
      }
    }

    appEventEmitter.emit('data-changed', {
      groupId: groupId || cached?.groupId,
      expenseId,
      type: 'comment_added',
    });

    return newLog;
  },

  /**
   * Create an expense on the backend.
   */
  async createExpense(payload: CreateExpensePayload): Promise<{ success: boolean; id?: string; error?: string }> {
    try {
      const token = await authService.getToken();
      if (!token) return { success: false, error: 'User is not authenticated' };

      const resolvedMasterCategory =
        payload.masterCategory || settingsService.getMasterCategory(payload.category);

      const normalizedSplitType =
        payload.splitType === 'shares'
          ? 'by_shares'
          : payload.splitType === 'percentage'
            ? 'by_percentage'
            : payload.splitType;

      const bodyPayload = {
        ...payload,
        splitType: normalizedSplitType,
        masterCategory: resolvedMasterCategory,
      };

      const currentUser = await authService.getCachedUser();
      const res = await fetch(`${API_BASE_URL}/api/expenses`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(bodyPayload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return { success: false, error: data.error || `Error: ${res.status}` };
      }

      this.clearCache();
      groupService.invalidateCache(payload.groupId);
      balanceService.clearCache();
      await demoService.dismissDemoMode(currentUser?.id);
      appEventEmitter.emit('data-changed', { groupId: payload.groupId, type: 'expense_created' });
      return { success: true, id: data.id };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error creating expense' };
    }
  },

  /**
   * Delete an expense from a group.
   */
  async deleteExpense(expenseId: string, groupId: string, amount: number): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (!token) return false;

      const res = await fetch(`${API_BASE_URL}/api/expenses/${expenseId}?groupId=${groupId}&amount=${amount}`, {
        method: 'DELETE',
        headers: getAuthenticatedHeaders(token),
      });

      if (res.ok) {
        _commentsCache.delete(expenseId);
        this.clearCache();
        groupService.invalidateCache(groupId);
        balanceService.clearCache();
        appEventEmitter.emit('data-changed', { groupId, type: 'expense_deleted' });
        return true;
      }

      notifyUnauthorizedIfNeeded(res.status, token);
      return false;
    } catch {
      return false;
    }
  },

  /**
   * Upload receipt image to server and get persistent remote URL
   */
  async uploadReceiptImage(localUri: string): Promise<string | null> {
    try {
      const token = await authService.getToken();
      if (!token) return null;

      const manipulated = await ImageManipulator.manipulateAsync(
        localUri,
        [{ resize: { width: 1400 } }],
        { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
      );

      const formData = new FormData();
      formData.append('file', {
        uri: manipulated.uri,
        name: 'receipt.jpg',
        type: 'image/jpeg',
      } as any);

      const uploadHeaders = getAuthenticatedHeaders(token);
      delete (uploadHeaders as any)['Content-Type'];

      const res = await fetch(`${API_BASE_URL}/api/upload/receipt`, {
        method: 'POST',
        headers: uploadHeaders,
        body: formData,
      });

      if (res.status === 401) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return null;
      }

      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        return data.url || null;
      }
      return null;
    } catch {
      return null;
    }
  },

  clearCache(options?: { clearComments?: boolean }): void {
    _cachedUserExpenses = [];
    _userExpensesFetchedAt = 0;
    _inFlightUserExpenses = null;
    _cachedExpenseDetailsMap.clear();
    if (options?.clearComments) {
      _commentsCache.clear();
    }
    authService.getCachedUser().then((user) => {
      if (!user?.id) return;
      storageService.removeItem(STORAGE_KEYS.USER_TRANSACTIONS(user.id)).catch(() => { });
    }).catch(() => { });
  },
};