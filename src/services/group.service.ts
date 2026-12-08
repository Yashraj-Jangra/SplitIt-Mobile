import { simplifyDebts } from '@splitit/core';
import * as SecureStore from 'expo-secure-store';
import { authService } from './auth.service';
import { getAuthenticatedHeaders, API_BASE_URL, notifyUnauthorizedIfNeeded } from './api-headers';
import { demoService } from './demo.service';
import { settingsService, FALLBACK_GROUP_COVER_IMAGES } from './settings.service';
import { storageService, STORAGE_KEYS } from './storage.service';
import { THEME } from '../constants/theme';
import { getActiveCurrencySymbol } from '../contexts/currency.context';
import { safeValidDate } from '../utils/date-utils';
import { buildSummaryExpenseDetail } from '../utils/expense-normalize';
import { GroupSettlementItem } from './settlement.service';
import { appEventEmitter } from './event-emitter';

const DEFAULT_GROUP_STORAGE_KEY = 'splitit_default_group_id';

export interface GroupMember {
  id: string;
  name: string;
  email?: string;
  avatarUrl?: string;
  upiId?: string;
  netBalance: number;
  isCreator?: boolean;
}

export interface RegisteredUser {
  id: string;
  name: string;
  username: string;
  email: string;
  avatarUrl?: string;
  upiId?: string;
}

export interface GroupExpense {
  id: string;
  title: string;
  amount: number;
  currency: string;
  paidById: string;
  paidByName: string;
  date: string;
  rawDate?: string;
  category: {
    master: string;
    sub: string;
  };
  yourShare: number;
  yourImpact: 'get' | 'owe' | 'none';
  userShareStatus?: 'lent' | 'owe' | 'no_balance' | 'not_involved';
  netAmount?: number;
  payers?: any[];
  participants?: any[];
  splitType?: string;
  notes?: string;
  receiptImageUrl?: string;
}

export interface SimplifiedDebt {
  fromUserId: string;
  fromName: string;
  toUserId: string;
  toName: string;
  amount: number;
  currency: string;
}

export interface GroupBudget {
  monthlyLimit: number;
  enabled: boolean;
  alertThresholds?: number[];
  categoryLimits?: Record<string, number>;
  updatedAt?: string;
  updatedBy?: string;
  // Backward compatibility fields
  totalMonthlyLimit?: number;
  totalSpent?: number;
  currency?: string;
  daysRemaining?: number;
  safeDailyAllowance?: number;
  categories?: {
    name: string;
    limit: number;
    spent: number;
    color: string;
  }[];
}

export interface GroupActivityItem {
  id: string;
  type: 'expense_created' | 'settlement' | 'budget_updated' | 'member_joined';
  actorName: string;
  description: string;
  timeAgo: string;
  diffData?: {
    monthlyBudgetUnchanged?: boolean;
    monthlyChange?: { old: number; new: number };
    categoryChanges?: { name: string; old: number; new: number; type: 'added' | 'changed' | 'removed' }[];
  };
}

export interface HistoryEventItem {
  id: string;
  groupId: string;
  eventType: string;
  timestamp: string;
  actor: {
    uid: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    avatarUrl?: string;
    role?: string;
    name?: string;
  };
  description: string;
  data?: any;
  restored?: boolean;
}

export interface GroupListItem {
  id: string;
  name: string;
  description?: string;
  coverImageUrl?: string;
  categoryIcon?: string;
  membersCount: number;
  members: { id: string; name: string; avatarUrl?: string }[];
  totalExpenses: number;
  userNetBalance: number;
  archived?: boolean;
  updatedAt?: string;
  createdAt?: string;
}

export interface GroupDetailData {
  id: string;
  name: string;
  description?: string;
  coverImageUrl?: string;
  currency: string;
  categoryIcon: string;
  totalGroupSpend: number;
  yourNetBalance: number;
  members: GroupMember[];
  expenses: GroupExpense[];
  settlements?: GroupSettlementItem[];
  simplifiedDebts: SimplifiedDebt[];
  budget: GroupBudget;
  activities: GroupActivityItem[];
  history?: HistoryEventItem[];
  createdById?: string;
  createdBy?: {
    id: string;
    name: string;
    email?: string;
    avatarUrl?: string;
  };
  archived?: boolean;
  archivedAt?: string | null;
  isPartialOfflineFallback?: boolean;
}

export interface GetUserGroupsOptions {
  skipBalances?: boolean;
  forceRefresh?: boolean;
}

const CACHE_FRESH_TTL_MS = 15_000;

let _cachedGroups: GroupListItem[] = [];
let _groupsFetchedAt = 0;
let _groupsIncludeBalances = false;
const _groupDetailsMap = new Map<string, GroupDetailData>();
const _groupDetailFetchedAt = new Map<string, number>();
const _rawGroupBalancesCache = new Map<string, { data: any[]; fetchedAt: number }>();
const _inFlightGroupBalances = new Map<string, Promise<any[] | null>>();
const _inFlightUserGroups = new Map<string, Promise<GroupListItem[]>>();
const _inFlightGroupDetails = new Map<string, Promise<GroupDetailData>>();

async function fetchSingleGroupBalances(
  groupId: string,
  token: string,
  forceRefresh?: boolean
): Promise<any[] | null> {
  const existingInFlight = _inFlightGroupBalances.get(groupId);
  if (existingInFlight) {
    return existingInFlight;
  }

  if (!forceRefresh) {
    const cached = _rawGroupBalancesCache.get(groupId);
    if (cached && Date.now() - cached.fetchedAt < CACHE_FRESH_TTL_MS) {
      return cached.data;
    }
  }

  let task: Promise<any[] | null> | null = null;
  task = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}/balances`, {
        headers: getAuthenticatedHeaders(token),
      });
      if (res.status === 401) {
        notifyUnauthorizedIfNeeded(res.status, token);
      }
      if (!res.ok) return null;
      const json = await res.json().catch(() => null);
      if (!Array.isArray(json)) return null;
      _rawGroupBalancesCache.set(groupId, { data: json, fetchedAt: Date.now() });
      return json;
    } catch {
      return null;
    } finally {
      if (_inFlightGroupBalances.get(groupId) === task) {
        _inFlightGroupBalances.delete(groupId);
      }
    }
  })();

  _inFlightGroupBalances.set(groupId, task);
  return task;
}

export const groupService = {
  /**
   * Synchronous accessor for in-memory cached groups list (prevents back-navigation blanking).
   */
  getInMemoryGroups(): GroupListItem[] {
    return _cachedGroups;
  },

  /**
   * Synchronous accessor for in-memory cached group details by ID.
   */
  getInMemoryGroupDetail(groupId: string): GroupDetailData | null {
    return _groupDetailsMap.get(groupId) || null;
  },

  /**
   * Apply an exact-value recorded settlement to the in-memory and storage group caches.
   * Ensures instant UI updates with zero float drift.
   */
  async applyRecordedSettlement(settlement: GroupSettlementItem): Promise<void> {
    let group = _groupDetailsMap.get(settlement.groupId);
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';
    if (!group) {
      group = (await storageService.getItem<GroupDetailData>(STORAGE_KEYS.GROUP_DETAIL(settlement.groupId, currentUserId))) || undefined;
    }
    if (!group) return;

    // 1. Ensure settlement is prepended to settlements list without duplicates
    const existing = group.settlements || [];
    if (!existing.some((s) => s.id === settlement.id)) {
      group.settlements = [settlement, ...existing];
    }

    // 2. Adjust netBalances with exact values
    const exactAmount = Math.round(Number(settlement.amount) * 100) / 100;

    if (group.members && group.members.length > 0) {
      group.members = group.members.map((m) => {
        if (m.id === settlement.payerId) {
          return {
            ...m,
            netBalance: Math.round(((m.netBalance || 0) + exactAmount) * 100) / 100,
          };
        }
        if (m.id === settlement.payeeId) {
          return {
            ...m,
            netBalance: Math.round(((m.netBalance || 0) - exactAmount) * 100) / 100,
          };
        }
        return m;
      });

      // Recalculate simplified debts
      const coreDebts = simplifyDebts(
        group.members.map((m) => ({ user: { uid: m.id }, netBalance: m.netBalance }))
      );
      const nameMap = new Map(group.members.map((m) => [m.id, m.name]));
      group.simplifiedDebts = coreDebts.map((d) => ({
        fromUserId: d.from.uid,
        fromName: nameMap.get(d.from.uid) || 'Member',
        toUserId: d.to.uid,
        toName: nameMap.get(d.to.uid) || 'Member',
        amount: Math.round(d.amount * 100) / 100,
        currency: 'INR',
      }));

      // Update yourNetBalance
      const userMember = group.members.find((m) => m.id === currentUserId);
      if (userMember) {
        group.yourNetBalance = userMember.netBalance;
      }
    }

    // Update in-memory and persistent storage
    _groupDetailsMap.set(settlement.groupId, { ...group });
    await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(settlement.groupId, currentUserId), group);

    // Also update _cachedGroups if present
    if (_cachedGroups.length > 0) {
      _cachedGroups = _cachedGroups.map((g) => {
        if (g.id === settlement.groupId) {
          const delta =
            settlement.payerId === currentUserId
              ? exactAmount
              : settlement.payeeId === currentUserId
                ? -exactAmount
                : 0;
          return {
            ...g,
            userNetBalance: Math.round(((g.userNetBalance || 0) + delta) * 100) / 100,
          };
        }
        return g;
      });
      await storageService.setItem(STORAGE_KEYS.GROUPS(currentUserId), _cachedGroups);
    }
  },

  /**
   * Remove a settlement from in-memory and storage group caches.
   */
  async removeRecordedSettlement(settlementId: string, groupId: string, amount: number, payerId: string, payeeId: string): Promise<void> {
    const group = _groupDetailsMap.get(groupId);
    if (!group) return;

    if (group.settlements) {
      group.settlements = group.settlements.filter((s) => s.id !== settlementId);
    }

    const exactAmount = Math.round(Number(amount) * 100) / 100;
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';

    if (group.members && group.members.length > 0) {
      group.members = group.members.map((m) => {
        if (m.id === payerId) {
          return {
            ...m,
            netBalance: Math.round(((m.netBalance || 0) - exactAmount) * 100) / 100,
          };
        }
        if (m.id === payeeId) {
          return {
            ...m,
            netBalance: Math.round(((m.netBalance || 0) + exactAmount) * 100) / 100,
          };
        }
        return m;
      });

      const coreDebts = simplifyDebts(
        group.members.map((m) => ({ user: { uid: m.id }, netBalance: m.netBalance }))
      );
      const nameMap = new Map(group.members.map((m) => [m.id, m.name]));
      group.simplifiedDebts = coreDebts.map((d) => ({
        fromUserId: d.from.uid,
        fromName: nameMap.get(d.from.uid) || 'Member',
        toUserId: d.to.uid,
        toName: nameMap.get(d.to.uid) || 'Member',
        amount: Math.round(d.amount * 100) / 100,
        currency: 'INR',
      }));

      const userMember = group.members.find((m) => m.id === currentUserId);
      if (userMember) {
        group.yourNetBalance = userMember.netBalance;
      }
    }

    _groupDetailsMap.set(groupId, { ...group });
    await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId), group);
  },

  /**
   * Fast tick lookup of user groups from persistent offline storage (0ms cold boot).
   */
  async getCachedUserGroups(userId?: string): Promise<GroupListItem[]> {
    if (_cachedGroups.length > 0) return _cachedGroups;
    const resolvedUserId = userId || (await authService.getCachedUser())?.id || '';
    const fromStorage = await storageService.getItem<GroupListItem[]>(STORAGE_KEYS.GROUPS(resolvedUserId));
    if (fromStorage && fromStorage.length > 0) {
      _cachedGroups = fromStorage;
      return fromStorage;
    }
    return [];
  },

  /**
   * Fast tick lookup of a group's cached detail from persistent offline storage (0ms instant display).
   */
  async getCachedGroupDetails(groupId: string, userId?: string): Promise<GroupDetailData | null> {
    if (_groupDetailsMap.has(groupId)) {
      return _groupDetailsMap.get(groupId)!;
    }
    try {
      const resolvedUserId = userId || (await authService.getCachedUser())?.id || '';
      const fromStorage = await storageService.getItem<GroupDetailData>(STORAGE_KEYS.GROUP_DETAIL(groupId, resolvedUserId));
      if (fromStorage) {
        if (!fromStorage.history) fromStorage.history = [];
        if (!fromStorage.budget) {
          fromStorage.budget = {
            monthlyLimit: 0,
            enabled: false,
            alertThresholds: [75, 90, 100],
            totalMonthlyLimit: 0,
            totalSpent: 0,
            currency: 'INR',
            daysRemaining: 10,
            safeDailyAllowance: 0,
            categories: [],
          };
        }
        if (!fromStorage.simplifiedDebts) fromStorage.simplifiedDebts = [];
        if (!fromStorage.members) fromStorage.members = [];
        if (!fromStorage.expenses) fromStorage.expenses = [];
        _groupDetailsMap.set(groupId, fromStorage);
        return fromStorage;
      }
      return null;
    } catch {
      return null;
    }
  },

  /**
   * Fast, lightweight member retrieval with multi-tiered caching (0ms memory/storage -> lightweight /members API).
   */
  async getGroupMembers(groupId: string): Promise<{ id: string; name: string; avatarUrl?: string }[]> {
    // 1. In-memory detail cache
    const memDetail = _groupDetailsMap.get(groupId);
    if (memDetail?.members?.length) {
      return memDetail.members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }));
    }

    // 2. In-memory groups list
    const memGroup = _cachedGroups.find((g) => g.id === groupId);
    if (memGroup?.members?.length) {
      return memGroup.members;
    }

    // 3. Persistent storage group detail
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';
    const storedDetail = await storageService.getItem<GroupDetailData>(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId));
    if (storedDetail?.members?.length) {
      return storedDetail.members.map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl }));
    }

    // 4. Persistent storage groups list
    const storedGroups = await storageService.getItem<GroupListItem[]>(STORAGE_KEYS.GROUPS(currentUserId));
    const storedGroup = (storedGroups || []).find((g) => g.id === groupId);
    if (storedGroup?.members?.length) {
      return storedGroup.members;
    }

    // 5. Lightweight /members API call
    try {
      const token = await authService.getToken();
      if (token) {
        const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}/members`, {
          headers: getAuthenticatedHeaders(token),
        });
        if (res.ok) {
          const membersData = await res.json();
          if (Array.isArray(membersData) && membersData.length > 0) {
            const currentUser = await authService.getCachedUser();
            const currentUserId = currentUser?.id || '';
            return membersData.map((m: any) => {
              const uid = m.uid || m.id;
              const rawName = m.firstName ? `${m.firstName} ${m.lastName || ''}`.trim() : m.name;
              return {
                id: uid,
                name: rawName || (uid === currentUserId ? 'You' : 'Member'),
                avatarUrl: m.avatarUrl,
              };
            });
          }
        }
      }
    } catch {
      // fallback
    }

    return [];
  },

  async getGroupBalancesBatch(
    groupIds: string[],
    token: string,
    forceRefresh?: boolean
  ): Promise<Array<any[] | null>> {
    if (groupIds.length === 0) return [];
    return Promise.all(
      groupIds.map((gId) => fetchSingleGroupBalances(gId, token, forceRefresh))
    );
  },

  /**
   * Fetch all user groups with balance & cover images (SWR pattern with in-flight deduplication).
   */
  async getUserGroups(options?: GetUserGroupsOptions): Promise<GroupListItem[]> {
    const skipBalances = Boolean(options?.skipBalances);
    const forceRefresh = Boolean(options?.forceRefresh);
    const cacheSatisfied =
      !forceRefresh &&
      _cachedGroups.length > 0 &&
      Date.now() - _groupsFetchedAt < CACHE_FRESH_TTL_MS &&
      (skipBalances || _groupsIncludeBalances);

    if (cacheSatisfied) {
      return _cachedGroups;
    }

    // Coalesce concurrent requests (prefer sharing an active full fetch over issuing a duplicate)
    const fullForceKey = 'false:true';
    const fullKey = `false:${forceRefresh}`;
    const requestKey = `${skipBalances}:${forceRefresh}`;
    const sharedInFlight =
      _inFlightUserGroups.get(fullForceKey) ||
      (!forceRefresh ? _inFlightUserGroups.get(fullKey) : undefined) ||
      _inFlightUserGroups.get(requestKey);
    if (sharedInFlight) {
      return sharedInFlight;
    }

    let task: Promise<GroupListItem[]> | null = null;
    task = (async () => {
      const currentUser = await authService.getCachedUser();
      const currentUserId = currentUser?.id || '';

      try {
        const token = await authService.getToken();

        if (token) {
          const res = await fetch(`${API_BASE_URL}/api/groups`, {
            headers: getAuthenticatedHeaders(token),
          });
          if (res.status === 401) {
            notifyUnauthorizedIfNeeded(res.status, token);
          }
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
              if (data.length > 0 && currentUserId) {
                await demoService.dismissDemoMode(currentUserId);
              }

              let balanceResults: Array<any[] | null> = [];
              if (!skipBalances && data.length > 0) {
                balanceResults = await Promise.all(
                  data.map((g: any) => fetchSingleGroupBalances(g.id, token, forceRefresh))
                );
              }

              const mapped: GroupListItem[] = data.map((g: any, index: number) => {
                const existingCached = _cachedGroups.find((cg) => cg.id === g.id);
                let computedNet = existingCached?.userNetBalance ?? Number(g.userNetBalance || 0);

                if (!skipBalances) {
                  const balances = balanceResults[index];
                  if (Array.isArray(balances)) {
                    const myBalanceObj = balances.find(
                      (b: any) => (b.user?.uid || b.user?.id) === currentUserId
                    );
                    computedNet = myBalanceObj
                      ? Number(myBalanceObj.netBalance || 0)
                      : Number(g.userNetBalance || 0);
                  }
                }

                return {
                  id: g.id || `g_${index}`,
                  name: g.name,
                  description: g.description,
                  coverImageUrl:
                    g.coverImageUrl ||
                    settingsService.getCachedGroupCoverImages()[
                      index % (settingsService.getCachedGroupCoverImages().length || 1)
                    ] ||
                    FALLBACK_GROUP_COVER_IMAGES[0],
                  categoryIcon: g.categoryIcon || 'Users',
                  membersCount: g.members?.length || 1,
                  members: (g.members || []).map((m: any) => ({
                    id: m.uid || m.id,
                    name: m.firstName
                      ? `${m.firstName} ${m.lastName || ''}`.trim()
                      : m.name || 'Member',
                    avatarUrl: m.avatarUrl,
                  })),
                  totalExpenses: g.totalExpenses || 0,
                  userNetBalance: computedNet,
                  archived: !!g.archivedAt,
                  updatedAt: g.updatedAt,
                  createdAt: g.createdAt,
                };
              });

              _cachedGroups = mapped;
              _groupsFetchedAt = Date.now();
              _groupsIncludeBalances = !skipBalances || _groupsIncludeBalances;
              if (currentUserId) {
                await storageService.setItem(STORAGE_KEYS.GROUPS(currentUserId), mapped);
              }

              if (mapped.length > 0) {
                return mapped;
              }

              // Server verified that user has 0 groups
              const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
              if (isDemoActive) {
                return demoService.getDemoGroups(currentUser?.name);
              }

              return [];
            }
          }
        }
      } catch {
        // Offline fallback
      }

      if (_cachedGroups.length > 0) {
        return _cachedGroups;
      }

      if (currentUserId) {
        const offlineGroups = await storageService.getItem<GroupListItem[]>(STORAGE_KEYS.GROUPS(currentUserId));
        if (offlineGroups && offlineGroups.length > 0) {
          _cachedGroups = offlineGroups;
          return offlineGroups;
        }
      }

      const isDemoActive = currentUserId ? await demoService.isDemoModeActive(currentUserId) : false;
      if (isDemoActive) {
        return demoService.getDemoGroups(currentUser?.name);
      }

      return [];
    })();

    _inFlightUserGroups.set(requestKey, task);
    try {
      return await task;
    } finally {
      if (_inFlightUserGroups.get(requestKey) === task) {
        _inFlightUserGroups.delete(requestKey);
      }
    }
  },

  /**
   * Fetch complete group details, expenses, balances, budget, and activity.
   */
  async getGroupDetails(groupId: string, options?: { forceRefresh?: boolean }): Promise<GroupDetailData> {
    if (groupId.startsWith('demo_')) {
      const currentUser = await authService.getCachedUser();
      const demoDetail = demoService.getDemoGroupDetails(groupId, currentUser?.name);
      if (demoDetail) {
        _groupDetailsMap.set(groupId, demoDetail);
        return demoDetail;
      }
    }

    const forceRefresh = Boolean(options?.forceRefresh);
    if (!forceRefresh) {
      const inMemory = _groupDetailsMap.get(groupId);
      const fetchedAt = _groupDetailFetchedAt.get(groupId) || 0;
      if (inMemory && Date.now() - fetchedAt < CACHE_FRESH_TTL_MS) {
        return inMemory;
      }
    }

    const forceKey = `true:${groupId}`;
    const requestKey = `${forceRefresh}:${groupId}`;
    const shared =
      _inFlightGroupDetails.get(forceKey) ||
      (!forceRefresh ? _inFlightGroupDetails.get(requestKey) : undefined) ||
      _inFlightGroupDetails.get(requestKey);
    if (shared) {
      return shared;
    }

    let task: Promise<GroupDetailData> | null = null;
    task = (async () => {
      const currentUser = await authService.getCachedUser();
      const currentUserId = currentUser?.id || '';
      const token = await authService.getToken();

      try {
        if (token) {
          const headers = getAuthenticatedHeaders(token);

          const [groupRes, expensesRes, balancesRes, historyRes, settlementsRes] = await Promise.allSettled([
            fetch(`${API_BASE_URL}/api/groups/${groupId}`, { headers }),
            fetch(`${API_BASE_URL}/api/expenses?groupId=${groupId}`, { headers }),
            fetch(`${API_BASE_URL}/api/groups/${groupId}/balances`, { headers }),
            fetch(`${API_BASE_URL}/api/history?groupId=${groupId}`, { headers }),
            fetch(`${API_BASE_URL}/api/settlements?groupId=${groupId}`, { headers }),
          ]);

          if (groupRes.status === 'fulfilled' && groupRes.value.status === 401) {
            notifyUnauthorizedIfNeeded(401, token);
          }

          if (groupRes.status === 'fulfilled' && groupRes.value.ok) {
            const groupData = await groupRes.value.json();
            const expensesOk = expensesRes.status === 'fulfilled' && expensesRes.value.ok;
            const balancesOk = balancesRes.status === 'fulfilled' && balancesRes.value.ok;
            const expensesData = expensesOk ? await expensesRes.value.json() : [];
            const balancesData = balancesOk ? await balancesRes.value.json() : [];
            const historyData = historyRes.status === 'fulfilled' && historyRes.value.ok ? await historyRes.value.json() : [];
            const settlementsData = settlementsRes.status === 'fulfilled' && settlementsRes.value.ok ? await settlementsRes.value.json() : [];
            if (balancesOk && Array.isArray(balancesData)) {
              _rawGroupBalancesCache.set(groupId, { data: balancesData, fetchedAt: Date.now() });
            }
            if (!expensesOk && !balancesOk) {
              throw new Error('Partial group fetch failure');
            }

          const creatorId = groupData.createdById || groupData.createdBy?.uid || groupData.createdBy?.id || '';

          // Map members and net balances
          const members: GroupMember[] = Array.isArray(balancesData) && balancesData.length > 0
            ? balancesData.map((b: any) => {
              const uid = b.user?.uid || b.user?.id || 'm';
              const rawName = b.user?.firstName
                ? `${b.user.firstName} ${b.user.lastName || ''}`.trim()
                : b.user?.name;
              const isViewer = uid === currentUserId;
              return {
                id: uid,
                name: rawName || (isViewer ? 'You' : 'Member'),
                email: b.user?.email,
                avatarUrl: b.user?.avatarUrl,
                upiId: b.user?.upiId || (isViewer ? currentUser?.upiId : undefined),
                netBalance: Number(b.netBalance || 0),
                isCreator: uid === creatorId,
              };
            })
            : (groupData.members || []).map((m: any) => {
              const uid = m.uid || m.id;
              const rawName = m.firstName
                ? `${m.firstName} ${m.lastName || ''}`.trim()
                : m.name;
              const isViewer = uid === currentUserId;
              return {
                id: uid,
                name: rawName || (isViewer ? 'You' : 'Member'),
                email: m.email,
                avatarUrl: m.avatarUrl,
                upiId: m.upiId || (isViewer ? currentUser?.upiId : undefined),
                netBalance: 0,
                isCreator: uid === creatorId,
              };
            });

          // Compute simplified debts via @splitit/core
          const coreDebts = simplifyDebts(
            members.map((m) => ({ user: { uid: m.id }, netBalance: m.netBalance }))
          );
          const nameMap = new Map(members.map((m) => [m.id, m.name]));
          const simplifiedDebts: SimplifiedDebt[] = coreDebts.map((d) => ({
            fromUserId: d.from.uid,
            fromName: nameMap.get(d.from.uid) || 'Member',
            toUserId: d.to.uid,
            toName: nameMap.get(d.to.uid) || 'Member',
            amount: d.amount,
            currency: 'INR',
          }));

          const yourNetBalance = members.find((m) => m.id === currentUserId)?.netBalance || 0;

          // Map expenses
          const expenses: GroupExpense[] = Array.isArray(expensesData)
            ? expensesData.map((e: any) => {
              const firstPayer = e.payers?.[0];
              const payerId = firstPayer?.user?.uid || firstPayer?.userId || e.expenseCreatorId || 'unknown';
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

              const validDate = safeValidDate(e.date, e.createdAt);
              const formattedDate = validDate.toLocaleDateString('en-IN', {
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
                amount: Number(e.amount || 0),
                currency: e.currency || 'INR',
                paidById: payerId,
                paidByName: payerName,
                date: formattedDate,
                rawDate: validDate.toISOString(),
                category: {
                  master: masterCategory,
                  sub: subCategory,
                },
                yourShare,
                yourImpact,
                userShareStatus,
                netAmount: net,
                payers: e.payers,
                participants: e.participants,
                splitType: e.splitType || undefined,
                notes: e.notes || undefined,
                receiptImageUrl: e.receiptImageUrl || undefined,
              };
            })
            : [];

          // Map budget with full analytical parity
          const b = groupData.budget;
          const limit = Number(b?.monthlyLimit ?? b?.totalMonthlyLimit ?? 0);
          const enabled = Boolean(b?.enabled);
          const totalSpent = Number(groupData.totalExpenses || 0);
          const now = new Date();
          const daysRemaining = Math.max(1, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate());
          const safeDailyAllowance = limit > totalSpent ? Math.round((limit - totalSpent) / daysRemaining) : 0;

          const catLimits = b?.categoryLimits || {};
          const catKeys = Object.keys(catLimits);
          const colors = [
            THEME.colors.palette.emerald,
            THEME.colors.palette.blue,
            THEME.colors.palette.purple,
            THEME.colors.palette.amber,
            THEME.colors.palette.pink,
            THEME.colors.palette.cyan,
          ];
          const categories = catKeys.map((name, i) => ({
            name,
            limit: Number(catLimits[name] || 0),
            spent: 0,
            color: colors[i % colors.length],
          }));

          const budget: GroupBudget = {
            monthlyLimit: limit,
            enabled,
            alertThresholds: Array.isArray(b?.alertThresholds) ? b.alertThresholds : [75, 90, 100],
            categoryLimits: b?.categoryLimits || {},
            updatedAt: b?.updatedAt,
            updatedBy: b?.updatedBy,
            totalMonthlyLimit: limit,
            totalSpent,
            currency: 'INR',
            daysRemaining,
            safeDailyAllowance,
            categories,
          };

          // Map activities (backward compatibility)
          const activities: GroupActivityItem[] = Array.isArray(historyData)
            ? historyData.slice(0, 30).map((h: any) => ({
              id: h.id || `act_${Math.random()}`,
              type: h.type || h.eventType || 'expense_created',
              actorName: h.actor?.firstName
                ? `${h.actor.firstName} ${h.actor.lastName || ''}`.trim()
                : h.actor?.name || 'Someone',
              description: h.description || 'Activity recorded',
              timeAgo: h.createdAt || h.timestamp ? new Date(h.createdAt || h.timestamp).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' }) : 'Recently',
              diffData: h.data?.diffData,
            }))
            : [];

          // Map full HistoryEvent items matching website
          const history: HistoryEventItem[] = Array.isArray(historyData)
            ? historyData.map((h: any) => ({
              id: h.id || `hist_${Math.random()}`,
              groupId: h.groupId || groupId,
              eventType: h.eventType || h.type || 'expense_created',
              timestamp: h.timestamp || h.createdAt || new Date().toISOString(),
              actor: {
                uid: h.actor?.uid || h.actor?.id || h.actorId || '',
                firstName: h.actor?.firstName,
                lastName: h.actor?.lastName,
                email: h.actor?.email,
                avatarUrl: h.actor?.avatarUrl,
                role: h.actor?.role,
                name: h.actor?.name || (h.actor?.firstName ? `${h.actor.firstName} ${h.actor.lastName || ''}`.trim() : 'Member'),
              },
              description: h.description || 'Activity recorded',
              data: h.data || {},
              restored: Boolean(h.restored),
            }))
            : [];

          // Map settlements
          const settlements: GroupSettlementItem[] = Array.isArray(settlementsData)
            ? settlementsData.map((s: any) => {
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
            })
            : [];

          const detailResult: GroupDetailData = {
            id: groupData.id,
            name: groupData.name || 'Group',
            description: groupData.description || undefined,
            coverImageUrl:
              groupData.coverImageUrl ||
              settingsService.getCachedGroupCoverImages()[0] ||
              FALLBACK_GROUP_COVER_IMAGES[0],
            currency: 'INR',
            categoryIcon: groupData.categoryIcon || 'Users',
            totalGroupSpend: totalSpent,
            yourNetBalance,
            members,
            expenses,
            settlements,
            simplifiedDebts,
            budget,
            activities,
            history,
            createdById: creatorId,
            createdBy: groupData.createdBy ? {
              id: creatorId,
              name: `${groupData.createdBy.firstName || ''} ${groupData.createdBy.lastName || ''}`.trim() || groupData.createdBy.name || 'Creator',
              email: groupData.createdBy.email,
              avatarUrl: groupData.createdBy.avatarUrl,
            } : undefined,
            archived: Boolean(groupData.archivedAt),
            archivedAt: groupData.archivedAt || null,
          };

          // Cache group details offline and in-memory
          _groupDetailsMap.set(groupId, detailResult);
          _groupDetailFetchedAt.set(groupId, Date.now());
          if (currentUserId) {
            await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId), detailResult);
          }

          // Proactively warm absent detail caches without overwriting full fetched records
          const activeSym = getActiveCurrencySymbol();
          if (currentUserId) {
            await Promise.all([
            ...expenses.map(async (exp) => {
              const cacheKey = STORAGE_KEYS.EXPENSE_DETAIL(exp.id, currentUserId);
              const existing = await storageService.getItem(cacheKey);
              if (existing) return;

              await storageService.setItem(
                cacheKey,
                buildSummaryExpenseDetail({
                  id: exp.id,
                  groupId: groupData.id,
                  groupName: groupData.name || 'Group',
                  title: exp.title,
                  amount: exp.amount,
                  currency: exp.currency,
                  date: exp.date,
                  rawDate: exp.rawDate,
                  splitType: exp.splitType,
                  notes: exp.notes,
                  receiptImageUrl: exp.receiptImageUrl,
                  category: exp.category,
                  paidById: exp.paidById,
                  paidByName: exp.paidByName,
                  rawPayers: exp.payers,
                  rawParticipants: exp.participants,
                  currentUserId,
                  currencySymbol: activeSym,
                })
              );
            }),
            ...settlements.map(async (stl) => {
              const cacheKey = STORAGE_KEYS.SETTLEMENT_DETAIL(stl.id, currentUserId);
              const existing = await storageService.getItem(cacheKey);
              if (existing) return;

              await storageService.setItem(cacheKey, {
                id: stl.id,
                groupId: stl.groupId,
                groupName: groupData.name || 'Group',
                amount: stl.amount,
                currency: stl.currency || 'INR',
                date: stl.date,
                rawDate: stl.rawDate,
                createdAt: stl.createdAt,
                method: stl.method,
                notes: stl.notes,
                payer: {
                  id: stl.payerId,
                  name: stl.payerName,
                  avatarUrl: stl.payerAvatarUrl,
                },
                payee: {
                  id: stl.payeeId,
                  name: stl.payeeName,
                  avatarUrl: stl.payeeAvatarUrl,
                },
                recordedBy: {
                  id: stl.payerId,
                  name: stl.payerName,
                },
                logs: [
                  {
                    id: `log_init_${stl.id}`,
                    type: 'settlement_created',
                    actorName: stl.payerName,
                    timestamp: stl.date,
                    timeAgo: stl.date,
                    description: `Settlement recorded: ${stl.payerName} paid ${stl.payeeName} ${activeSym}${Number(stl.amount || 0).toFixed(2)}.`,
                  },
                ],
              });
            }),
          ]);
          }

          return detailResult;
        }
      }
    } catch {
      // Backend request failed or offline
    }

    const inMemoryFallback = _groupDetailsMap.get(groupId);
    if (inMemoryFallback) {
      return inMemoryFallback;
    }

    // Check offline storage before falling back to defaults
    const offlineGroup = currentUserId
      ? await storageService.getItem<GroupDetailData>(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId))
      : null;
    if (offlineGroup) {
      _groupDetailsMap.set(groupId, offlineGroup);
      return offlineGroup;
    }

    // Match requested group by ID from active user groups
    const allUserGroups = await this.getUserGroups({ skipBalances: true });
    const matching = allUserGroups.find((g) => g.id === groupId);

    const baseMembers: GroupMember[] = (matching?.members || []).map((m) => ({
      id: m.id,
      name: m.name,
      avatarUrl: m.avatarUrl,
      netBalance: 0,
      upiId: m.name === 'You' ? currentUser?.upiId : undefined,
    }));

    const fallbackResult: GroupDetailData = {
      id: matching?.id || groupId,
      name: matching?.name || 'Group',
      description: matching?.description,
      coverImageUrl:
        matching?.coverImageUrl ||
        settingsService.getCachedGroupCoverImages()[0] ||
        FALLBACK_GROUP_COVER_IMAGES[0],
      currency: 'INR',
      categoryIcon: matching?.categoryIcon || 'Users',
      totalGroupSpend: matching?.totalExpenses || 0,
      yourNetBalance: matching?.userNetBalance || 0,
      members: baseMembers,
      expenses: [],
      settlements: [],
      simplifiedDebts: [],
      budget: {
        monthlyLimit: 0,
        enabled: false,
      },
      activities: [],
      history: [],
      isPartialOfflineFallback: true,
    };

    // Return best-effort offline summary without poisoning in-memory cache with empty expenses/settlements
    return fallbackResult;
    })();

    _inFlightGroupDetails.set(requestKey, task);
    try {
      return await task;
    } finally {
      if (_inFlightGroupDetails.get(requestKey) === task) {
        _inFlightGroupDetails.delete(requestKey);
      }
    }
  },

  /**
   * Search and fetch registered users from platform
   */
  async getAllRegisteredUsers(options?: { throwOnError?: boolean }): Promise<RegisteredUser[]> {
    try {
      const token = await authService.getToken();
      const res = await fetch(`${API_BASE_URL}/api/users`, {
        headers: getAuthenticatedHeaders(token),
      });
      if (res.ok) {
        const users = await res.json();
        if (Array.isArray(users)) {
          return users.map((u: any) => ({
            id: u.uid || u.id,
            name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || u.username || 'User',
            username: u.username || '',
            email: u.email || '',
            avatarUrl: u.avatarUrl || u.image,
            upiId: u.upiId,
          }));
        }
      } else {
        notifyUnauthorizedIfNeeded(res.status, token);
        if (options?.throwOnError) {
          throw new Error(`Could not load registered users (${res.status}).`);
        }
      }
    } catch (err) {
      if (options?.throwOnError) {
        throw err instanceof Error
          ? err
          : new Error('Could not load registered users. Check your connection.');
      }
    }
    return [];
  },

  /**
   * Create a new group
   */
  async createGroup(data: {
    name: string;
    description?: string;
    category?: string;
    currency?: string;
    memberIds?: string[];
    coverImageUrl?: string;
    // Backward compatibility
    memberEmails?: string[];
  }): Promise<{ success: boolean; id: string; error?: string }> {
    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';

    const resolvedMemberIds = Array.from(
      new Set([currentUserId, ...(data.memberIds || [])].filter(Boolean))
    );

    const payload = {
      name: data.name,
      description: data.description || '',
      memberIds: resolvedMemberIds,
      coverImageUrl:
        data.coverImageUrl ||
        settingsService.getCachedGroupCoverImages()[0] ||
        FALLBACK_GROUP_COVER_IMAGES[0],
      currency: '₹',
    };

    try {
      const token = await authService.getToken();
      if (!token) {
        return { success: false, id: '', error: 'You must be signed in to create a group.' };
      }

      const res = await fetch(`${API_BASE_URL}/api/groups`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const result = await res.json();
        await demoService.dismissDemoMode(currentUserId);
        // Clear cached groups so next fetch reloads authoritatively from server
        this.invalidateCache();
        await storageService.removeItem(STORAGE_KEYS.GROUPS(currentUserId));
        appEventEmitter.emit('data-changed', { type: 'group_created', groupId: result.id });
        return { success: true, id: result.id };
      } else {
        const errData = await res.json().catch(() => ({}));
        const message = errData.error || `Server returned ${res.status}`;
        return { success: false, id: '', error: message };
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Network error while creating group. Please try again.';
      return { success: false, id: '', error: message };
    }
  },

  /**
   * Update group properties (name, description, coverImageUrl, etc.)
   */
  async updateGroup(
    groupId: string,
    updates: { name?: string; description?: string; coverImageUrl?: string; currency?: string }
  ): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to update group details.');
    }

    const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}`, {
      method: 'PATCH',
      headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(updates),
    });

    if (!res.ok) {
      notifyUnauthorizedIfNeeded(res.status, token);
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || `Failed to update group (${res.status}).`);
    }

    const match = _cachedGroups.find((g) => g.id === groupId);
    if (match) {
      if (updates.name !== undefined) match.name = updates.name;
      if (updates.description !== undefined) match.description = updates.description;
      if (updates.coverImageUrl !== undefined) match.coverImageUrl = updates.coverImageUrl;
    }
    const detailMatch = _groupDetailsMap.get(groupId);
    if (detailMatch) {
      if (updates.name !== undefined) detailMatch.name = updates.name;
      if (updates.description !== undefined) detailMatch.description = updates.description;
      if (updates.coverImageUrl !== undefined) detailMatch.coverImageUrl = updates.coverImageUrl;
    }

    const currentUser = await authService.getCachedUser();
    if (currentUser?.id) {
      if (detailMatch) {
        await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUser.id), detailMatch);
      } else {
        await storageService.removeItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUser.id));
      }
      await storageService.setItem(STORAGE_KEYS.GROUPS(currentUser.id), _cachedGroups);
    }

    appEventEmitter.emit('data-changed', { type: 'group_updated', groupId });
    return true;
  },

  /**
   * Add members to group
   */
  async addMembersToGroup(groupId: string, memberIds: string[]): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (token) {
        const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}/members`, {
          method: 'POST',
          headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({ memberIds }),
        });
        if (res.ok) {
          this.invalidateCache(groupId);
          appEventEmitter.emit('data-changed', { type: 'members_updated', groupId });
          return true;
        }
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to add members');
      }
    } catch (e: any) {
      throw e;
    }
    return false;
  },

  /**
   * Remove member from group
   */
  async removeMemberFromGroup(groupId: string, memberId: string): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to remove members.');
    }
    const res = await fetch(
      `${API_BASE_URL}/api/groups/${groupId}/members?userId=${encodeURIComponent(memberId)}`,
      {
        method: 'DELETE',
        headers: getAuthenticatedHeaders(token),
      }
    );
    if (res.ok) {
      this.invalidateCache(groupId);
      appEventEmitter.emit('data-changed', { type: 'members_updated', groupId });
      return true;
    }
    notifyUnauthorizedIfNeeded(res.status, token);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to remove member');
  },

  /**
   * Leave a group as a non-creator member (self-removal)
   */
  async leaveGroup(groupId: string, userId: string): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to leave this group.');
    }
    const res = await fetch(
      `${API_BASE_URL}/api/groups/${groupId}/members?userId=${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        headers: getAuthenticatedHeaders(token),
      }
    );
    if (res.ok) {
      _cachedGroups = _cachedGroups.filter((g) => g.id !== groupId);
      this.invalidateCache(groupId);
      appEventEmitter.emit('data-changed', { type: 'group_left', groupId });
      return true;
    }
    notifyUnauthorizedIfNeeded(res.status, token);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || err.message || 'Failed to leave group');
  },

  /**
   * Archive group
   */
  async archiveGroup(groupId: string): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to archive this group.');
    }
    const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}/archive`, {
      method: 'POST',
      headers: getAuthenticatedHeaders(token),
    });
    if (res.ok) {
      const match = _cachedGroups.find((g) => g.id === groupId);
      if (match) match.archived = true;
      this.invalidateCache(groupId);
      appEventEmitter.emit('data-changed', { type: 'group_archived', groupId });
      return true;
    }
    notifyUnauthorizedIfNeeded(res.status, token);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to archive group');
  },

  /**
   * Restore archived group
   */
  async restoreGroup(groupId: string): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to restore this group.');
    }
    const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}/archive`, {
      method: 'DELETE',
      headers: getAuthenticatedHeaders(token),
    });
    if (res.ok) {
      const match = _cachedGroups.find((g) => g.id === groupId);
      if (match) match.archived = false;
      this.invalidateCache(groupId);
      appEventEmitter.emit('data-changed', { type: 'group_updated', groupId });
      return true;
    }
    notifyUnauthorizedIfNeeded(res.status, token);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to restore group');
  },

  /**
   * Delete group permanently
   */
  async deleteGroup(groupId: string): Promise<boolean> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to delete this group.');
    }
    const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}`, {
      method: 'DELETE',
      headers: getAuthenticatedHeaders(token),
    });
    if (res.ok) {
      _cachedGroups = _cachedGroups.filter((g) => g.id !== groupId);
      this.invalidateCache(groupId);
      appEventEmitter.emit('data-changed', { type: 'group_deleted', groupId });
      return true;
    }
    notifyUnauthorizedIfNeeded(res.status, token);
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to delete group');
  },

  /**
   * Retrieve the user's default group ID for new expenses
   */
  async getDefaultGroupId(userId?: string): Promise<string | null> {
    try {
      const currentUser = await authService.getCachedUser();
      const resolvedUserId = userId || currentUser?.id || '';

      // 1. Try user-scoped storage key first
      if (resolvedUserId) {
        const userScoped = await storageService.getItem<string>(STORAGE_KEYS.DEFAULT_GROUP(resolvedUserId));
        if (userScoped) return userScoped;
      }

      // 2. Fallback to global/unscoped storage key
      const globalScoped = await storageService.getItem<string>(STORAGE_KEYS.DEFAULT_GROUP(''));
      if (globalScoped) return globalScoped;

      return null;
    } catch {
      return null;
    }
  },

  /**
   * Set or clear the user's default group ID for new expenses
   */
  async setDefaultGroupId(groupId: string | null, userId?: string): Promise<void> {
    try {
      const currentUser = await authService.getCachedUser();
      const resolvedUserId = userId || currentUser?.id || '';

      if (groupId) {
        if (resolvedUserId) {
          await storageService.setItem(STORAGE_KEYS.DEFAULT_GROUP(resolvedUserId), groupId);
        }
        await storageService.setItem(STORAGE_KEYS.DEFAULT_GROUP(''), groupId);
      } else {
        if (resolvedUserId) {
          await storageService.removeItem(STORAGE_KEYS.DEFAULT_GROUP(resolvedUserId));
        }
        await storageService.removeItem(STORAGE_KEYS.DEFAULT_GROUP(''));
      }

      appEventEmitter.emit('DEFAULT_GROUP_CHANGED', groupId);
    } catch {
      // Storage error fallback
    }
  },

  /**
   * Retrieve group history audit events matching the website
   */
  async getGroupHistory(groupId: string): Promise<HistoryEventItem[]> {
    const token = await authService.getToken();
    try {
      const headers = getAuthenticatedHeaders(token);
      const res = await fetch(`${API_BASE_URL}/api/history?groupId=${groupId}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          return data.map((h: any) => ({
            id: h.id || `hist_${Math.random()}`,
            groupId: h.groupId || groupId,
            eventType: h.eventType || h.type || 'expense_created',
            timestamp: h.timestamp || h.createdAt || new Date().toISOString(),
            actor: {
              uid: h.actor?.uid || h.actor?.id || h.actorId || '',
              firstName: h.actor?.firstName,
              lastName: h.actor?.lastName,
              email: h.actor?.email,
              avatarUrl: h.actor?.avatarUrl,
              role: h.actor?.role,
              name: h.actor?.name || (h.actor?.firstName ? `${h.actor.firstName} ${h.actor.lastName || ''}`.trim() : 'Member'),
            },
            description: h.description || '',
            data: h.data || {},
            restored: Boolean(h.restored),
          }));
        }
      }
    } catch {
      // Offline fallback
    }
    const cachedDetail = _groupDetailsMap.get(groupId);
    return cachedDetail?.history || [];
  },

  /**
   * Restore a deleted expense via the history restore API
   */
  async restoreExpense(historyEventId: string, _actorId: string): Promise<string | null> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to restore an expense.');
    }

    const headers = getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' });
    const res = await fetch(`${API_BASE_URL}/api/history/restore`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ eventId: historyEventId, type: 'expense' }),
    });
    if (res.ok) {
      const data = await res.json();
      this.invalidateCache();
      appEventEmitter.emit('data-changed', { type: 'history_restored' });
      return data.id || null;
    }
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to restore expense');
  },

  /**
   * Restore a deleted settlement via the history restore API
   */
  async restoreSettlement(historyEventId: string, _actorId: string): Promise<string | null> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to restore a settlement.');
    }

    const headers = getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' });
    const res = await fetch(`${API_BASE_URL}/api/history/restore`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ eventId: historyEventId, type: 'settlement' }),
    });
    if (res.ok) {
      const data = await res.json();
      this.invalidateCache();
      appEventEmitter.emit('data-changed', { type: 'history_restored' });
      return data.id || null;
    }
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || 'Failed to restore settlement');
  },

  /**
   * Delete history event permanently (strictly admin-only, client and server guarded)
   */
  async deleteHistoryEvent(historyEventId: string): Promise<void> {
    const currentUser = await authService.getCachedUser();
    if (currentUser?.role !== 'admin') {
      throw new Error('Unauthorized: Only administrators can delete history events.');
    }

    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to delete history events.');
    }

    const res = await fetch(`${API_BASE_URL}/api/history/${encodeURIComponent(historyEventId)}`, {
      method: 'DELETE',
      headers: getAuthenticatedHeaders(token),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'Failed to delete history event');
    }
    this.invalidateCache();
    appEventEmitter.emit('data-changed', { type: 'history_deleted' });
  },

  /**
   * Update or disable group monthly budget (matches SplitWise-Clone PATCH /api/groups/:id).
   */
  async updateGroupBudget(groupId: string, budgetData: Partial<GroupBudget>): Promise<void> {
    const token = await authService.getToken();
    if (!token) {
      throw new Error('You must be signed in to update group budgets.');
    }

    const currentUser = await authService.getCachedUser();
    const currentUserId = currentUser?.id || '';

    const normalizedBudget: GroupBudget = {
      monthlyLimit: Number(budgetData.monthlyLimit || 0),
      enabled: Boolean(budgetData.enabled),
      alertThresholds: budgetData.alertThresholds || [75, 90, 100],
      categoryLimits: budgetData.categoryLimits,
      updatedAt: new Date().toISOString(),
      updatedBy: currentUserId,
      totalMonthlyLimit: Number(budgetData.monthlyLimit || 0),
    };

    const headers = getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' });
    const res = await fetch(`${API_BASE_URL}/api/groups/${groupId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ budget: normalizedBudget }),
    });

    if (!res.ok) {
      notifyUnauthorizedIfNeeded(res.status, token);
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || errData.message || 'Failed to update group budget.');
    }

    // Update cached group detail cleanly without wiping it afterward
    const inMem = _groupDetailsMap.get(groupId);
    if (inMem) {
      inMem.budget = {
        ...inMem.budget,
        ...normalizedBudget,
      };
      _groupDetailsMap.set(groupId, { ...inMem });
      await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId), inMem);
    } else {
      const stored = await storageService.getItem<GroupDetailData>(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId));
      if (stored) {
        stored.budget = {
          ...stored.budget,
          ...normalizedBudget,
        };
        _groupDetailsMap.set(groupId, { ...stored });
        await storageService.setItem(STORAGE_KEYS.GROUP_DETAIL(groupId, currentUserId), stored);
      }
    }
    appEventEmitter.emit('data-changed', { type: 'budget_updated', groupId });
  },
  invalidateCache(groupId?: string): void {
    _cachedGroups = [];
    _groupsFetchedAt = 0;
    _groupsIncludeBalances = false;
    _inFlightUserGroups.clear();
    if (groupId) {
      _groupDetailsMap.delete(groupId);
      _groupDetailFetchedAt.delete(groupId);
      _rawGroupBalancesCache.delete(groupId);
      _inFlightGroupBalances.delete(groupId);
      _inFlightGroupDetails.delete(`true:${groupId}`);
      _inFlightGroupDetails.delete(`false:${groupId}`);
    } else {
      _groupDetailsMap.clear();
      _groupDetailFetchedAt.clear();
      _rawGroupBalancesCache.clear();
      _inFlightGroupBalances.clear();
      _inFlightGroupDetails.clear();
    }
    authService.getCachedUser().then((user) => {
      if (!user?.id) return;
      storageService.removeItem(STORAGE_KEYS.GROUPS(user.id)).catch(() => { });
      if (groupId) {
        storageService.removeItem(STORAGE_KEYS.GROUP_DETAIL(groupId, user.id)).catch(() => { });
      }
    }).catch(() => { });
  },
  clearCache(): void {
    _cachedGroups = [];
    _groupsFetchedAt = 0;
    _groupsIncludeBalances = false;
    _groupDetailsMap.clear();
    _groupDetailFetchedAt.clear();
    _rawGroupBalancesCache.clear();
    _inFlightGroupBalances.clear();
    _inFlightUserGroups.clear();
    _inFlightGroupDetails.clear();
    authService.getCachedUser().then((user) => {
      if (!user?.id) return;
      storageService.removeItem(STORAGE_KEYS.GROUPS(user.id)).catch(() => { });
    }).catch(() => { });
  },
};