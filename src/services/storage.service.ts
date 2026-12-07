import AsyncStorage from '@react-native-async-storage/async-storage';

interface CacheEnvelope<T> {
  data: T;
  timestamp: number;
  ttlMs?: number;
}

export const STORAGE_KEYS = {
  GROUPS: (userId?: string) => (userId ? `splitit_cache_groups_${userId}` : 'splitit_cache_groups'),
  GROUP_DETAIL: (id: string, userId?: string) => (userId ? `splitit_cache_group_detail_${userId}_${id}` : `splitit_cache_group_detail_${id}`),
  USER_TRANSACTIONS: (userId?: string) => (userId ? `splitit_cache_user_transactions_${userId}` : 'splitit_cache_user_transactions'),
  USER_SETTLEMENTS: (userId?: string) => (userId ? `splitit_cache_user_settlements_${userId}` : 'splitit_cache_user_settlements'),
  EXPENSE_DETAIL: (id: string, userId?: string) => (userId ? `splitit_cache_expense_detail_${userId}_${id}` : `splitit_cache_expense_detail_${id}`),
  SETTLEMENT_DETAIL: (id: string, userId?: string) => (userId ? `splitit_cache_settlement_detail_${userId}_${id}` : `splitit_cache_settlement_detail_${id}`),
  BALANCE_SUMMARY: (userId?: string) => (userId ? `splitit_cache_balance_summary_${userId}` : 'splitit_cache_balance_summary'),
  CATEGORIES: 'splitit_cache_expense_categories',
  DEFAULT_GROUP: (userId?: string) => (userId ? `splitit_default_group_id_${userId}` : 'splitit_default_group_id'),
  CURRENCY_PREFERENCE: 'splitit_pref_currency',
  HAPTICS_PREFERENCE: 'splitit_pref_haptics',
  GROUPS_SORT_PREFERENCE: 'splitit_pref_groups_sort',
  ACCENT_COLOR_PREFERENCE: 'splitit_pref_accent_color',
} as const;

const PRESERVED_ON_LOGOUT_PREFIXES = [
  'splitit_pref_',
  'splitit_demo_mode_dismissed_v1_',
] as const;

const PRESERVED_ON_LOGOUT_EXACT_KEYS = new Set<string>([
  'splitit_cached_update_check',
  'splitit_install_permission_guide_seen',
]);

export function shouldPreserveKeyOnLogout(key: string): boolean {
  if (PRESERVED_ON_LOGOUT_EXACT_KEYS.has(key)) return true;
  return PRESERVED_ON_LOGOUT_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function parseStoredValue<T>(raw: string): { value: T | null; expired: boolean; corrupted: boolean } {
  try {
    const parsed: CacheEnvelope<T> = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || parsed.data === undefined) {
      return { value: parsed as unknown as T, expired: false, corrupted: false };
    }
    if (parsed.ttlMs && Date.now() - parsed.timestamp > parsed.ttlMs) {
      return { value: null, expired: true, corrupted: false };
    }
    return { value: parsed.data, expired: false, corrupted: false };
  } catch {
    return { value: null, expired: false, corrupted: true };
  }
}

export const storageService = {
  /**
   * Retrieve a typed item from persistent offline storage.
   * Handles JSON parsing, self-heals corrupted payloads, and enforces TTL expiration.
   */
  async getItem<T>(key: string): Promise<T | null> {
    try {
      const raw = await AsyncStorage.getItem(key);
      if (!raw) return null;

      const parsed = parseStoredValue<T>(raw);
      if (parsed.expired || parsed.corrupted) {
        AsyncStorage.removeItem(key).catch(() => {});
        return null;
      }
      return parsed.value;
    } catch {
      return null;
    }
  },

  /**
   * Persist a typed item to offline storage.
   * Envelopes with write timestamp for SWR freshness checks.
   */
  async setItem<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    try {
      const envelope: CacheEnvelope<T> = {
        data: value,
        timestamp: Date.now(),
        ttlMs,
      };
      await AsyncStorage.setItem(key, JSON.stringify(envelope));
    } catch {
      // Storage write error - safe fallback
    }
  },

  /**
   * Delete an item from storage.
   */
  async removeItem(key: string): Promise<void> {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      // Safe ignore
    }
  },

  /**
   * Clear all keys matching a prefix (e.g. for user logout or cache wipe).
   */
  async clearPrefix(prefix: string): Promise<void> {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const targetKeys = allKeys.filter((k) => k.startsWith(prefix));
      if (targetKeys.length > 0) {
        await AsyncStorage.multiRemove(targetKeys);
      }
    } catch {
      // Safe ignore
    }
  },

  /**
   * Complete clean sweep of all user-specific data from persistent offline storage.
   * Invoked on logout, account switch, or auth token invalidation.
   * Wipes 100% of cached groups, expenses, settlements, balances, searches, AI chats, and session artifacts.
   * Preserves device/hardware preferences, update flags, and user-scoped demo dismissal state.
   */
  async clearAllUserData(): Promise<void> {
    try {
      const allKeys = await AsyncStorage.getAllKeys();
      const keysToRemove = allKeys.filter((k) => !shouldPreserveKeyOnLogout(k));

      if (keysToRemove.length > 0) {
        try {
          await AsyncStorage.multiRemove(keysToRemove);
        } catch {
          // Fallback individual removal if multiRemove encounters batch constraint
          for (const k of keysToRemove) {
            await AsyncStorage.removeItem(k).catch(() => {});
          }
        }
      }
    } catch {
      // Safe ignore
    }
  },

  async getCurrencyPreference(): Promise<{ code: string; symbol: string; isCustom?: boolean }> {
    const val = await this.getItem<any>(STORAGE_KEYS.CURRENCY_PREFERENCE);
    if (!val) return { code: 'INR', symbol: '₹', isCustom: false };
    if (typeof val === 'string') {
      const symbols: Record<string, string> = {
        INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', AUD: 'A$', CAD: 'C$', AED: 'AED',
        SGD: 'S$', CHF: 'CHF', BRL: 'R$', TRY: '₺', THB: '฿', KRW: '₩',
      };
      const symbol = symbols[val.toUpperCase()] || val;
      return { code: val, symbol, isCustom: !symbols[val.toUpperCase()] };
    }
    return val;
  },

  async setCurrencyPreference(currency: { code: string; symbol: string; isCustom?: boolean } | string): Promise<void> {
    await this.setItem(STORAGE_KEYS.CURRENCY_PREFERENCE, currency);
  },

  async getHapticsPreference(): Promise<boolean> {
    const val = await this.getItem<boolean>(STORAGE_KEYS.HAPTICS_PREFERENCE);
    return val !== false;
  },

  async setHapticsPreference(enabled: boolean): Promise<void> {
    await this.setItem(STORAGE_KEYS.HAPTICS_PREFERENCE, enabled);
  },
};
