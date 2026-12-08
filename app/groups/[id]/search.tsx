import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { QuantumSpinner } from '../../../src/components/brand/QuantumLogo';
import {
  Search,
  X,
  Receipt,
  ArrowLeft,
} from 'lucide-react-native';
import { THEME } from '../../../src/constants/theme';
import { groupService, GroupDetailData, GroupExpense } from '../../../src/services/group.service';
import { GroupSettlementItem } from '../../../src/services/settlement.service';
import { useAuth } from '../../../src/contexts/auth.context';
import { useCurrency } from '../../../src/contexts/currency.context';
import { ActivityExpenseRow, ActivitySettlementRow } from '../../../src/components/activity';
import { haptics } from '../../../src/services/haptics.service';
import { useSafeBack } from '../../../src/hooks/useSafeBack';

type SearchFilterType = 'all' | 'expenses' | 'settlements';

type GroupSearchItem =
  | {
      type: 'expense';
      id: string;
      date: string;
      rawDate: string;
      data: GroupExpense;
    }
  | {
      type: 'settlement';
      id: string;
      date: string;
      rawDate: string;
      data: GroupSettlementItem;
    };

function getTimelineTimestamp(rawDate?: string, dateStr?: string): number {
  if (rawDate) {
    const rawParsed = new Date(rawDate).getTime();
    if (!isNaN(rawParsed) && rawParsed > 0) return rawParsed;
  }
  if (dateStr) {
    const lower = dateStr.trim().toLowerCase();
    const now = new Date();
    if (lower.startsWith('today')) {
      const timePart = dateStr.split(',')[1]?.trim();
      if (timePart) {
        const timeParsed = new Date(`${now.toDateString()} ${timePart}`).getTime();
        if (!isNaN(timeParsed) && timeParsed > 0) return timeParsed;
      }
      return now.getTime();
    }
    if (lower.startsWith('yesterday')) {
      const yest = new Date(Date.now() - 86400000);
      const timePart = dateStr.split(',')[1]?.trim();
      if (timePart) {
        const timeParsed = new Date(`${yest.toDateString()} ${timePart}`).getTime();
        if (!isNaN(timeParsed) && timeParsed > 0) return timeParsed;
      }
      return yest.getTime();
    }
    const currentYear = new Date().getFullYear();
    const withYear = new Date(`${dateStr} ${currentYear}`).getTime();
    if (!isNaN(withYear) && withYear > 0) return withYear;

    const direct = new Date(dateStr).getTime();
    if (!isNaN(direct) && direct > 0) return direct;
  }
  return 0;
}

export default function GroupSearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const targetId = Array.isArray(id) ? id[0] : (id || '1');
  const { handleBack } = useSafeBack({ fallbackRoute: `/groups/${targetId}` });

  const { user } = useAuth();
  const { formatCurrency } = useCurrency();
  const currentUserId = user?.id || '';

  const inMem = groupService.getInMemoryGroupDetail(targetId);
  const [group, setGroup] = useState<GroupDetailData | null>(() => inMem);
  const [loading, setLoading] = useState(!inMem);
  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<SearchFilterType>('all');

  useEffect(() => {
    groupService.getGroupDetails(targetId).then((data) => {
      if (data) setGroup(data);
      setLoading(false);
    });
  }, [targetId]);

  const allItems: GroupSearchItem[] = useMemo(() => {
    const expItems: GroupSearchItem[] = (group?.expenses || []).map((e) => ({
      type: 'expense' as const,
      id: `exp_${e.id}`,
      date: e.date,
      rawDate: e.rawDate || (e as any).rawDate || e.date,
      data: e,
    }));

    const setItems: GroupSearchItem[] = (group?.settlements || []).map((s) => ({
      type: 'settlement' as const,
      id: `stl_${s.id}`,
      date: s.date,
      rawDate: s.rawDate || s.date,
      data: s,
    }));

    return [...expItems, ...setItems].sort((a, b) => {
      const timeA = getTimelineTimestamp(a.rawDate, a.date);
      const timeB = getTimelineTimestamp(b.rawDate, b.date);
      if (timeA !== timeB) return timeB - timeA;
      return b.id.localeCompare(a.id);
    });
  }, [group?.expenses, group?.settlements]);

  const currentUserName = (user?.name || '').trim().toLowerCase();
  const currentUserFirstName = currentUserName.split(/\s+/)[0] || '';

  const matchesPerson = (rawName: string | undefined, personId: string | undefined, needle: string): boolean => {
    const normalized = (rawName || '').trim().toLowerCase();
    if (normalized.includes(needle)) return true;
    const isCurrentUser = Boolean(currentUserId && personId && personId === currentUserId) || normalized === 'you';
    if (isCurrentUser) {
      if (needle === 'you' || needle === 'me') return true;
      if (currentUserName && currentUserName.includes(needle)) return true;
      if (currentUserFirstName && currentUserFirstName.includes(needle)) return true;
    }
    return false;
  };

  const filteredItems = useMemo(() => {
    let items = allItems;
    if (filterType === 'expenses') {
      items = items.filter((item) => item.type === 'expense');
    } else if (filterType === 'settlements') {
      items = items.filter((item) => item.type === 'settlement');
    }

    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return items;

    return items.filter((item) => {
      if (item.type === 'expense') {
        const exp = item.data;
        const titleMatch = (exp.title || '').toLowerCase().includes(trimmed);
        const payerMatch = matchesPerson(exp.paidByName, exp.paidById, trimmed);
        const masterCatMatch = (exp.category?.master || '').toLowerCase().includes(trimmed);
        const subCatMatch = (exp.category?.sub || '').toLowerCase().includes(trimmed);
        const amountMatch = String(exp.amount).includes(trimmed);
        const participantMatch = Array.isArray(exp.participants)
          ? exp.participants.some((p: any) =>
              matchesPerson(
                p?.name || p?.user?.name || p?.user?.firstName,
                p?.userId || p?.user?.uid || p?.user?.id || p?.id,
                trimmed
              )
            )
          : false;

        return titleMatch || payerMatch || masterCatMatch || subCatMatch || amountMatch || participantMatch;
      } else {
        const set = item.data;
        const payerMatch = matchesPerson(set.payerName, set.payerId, trimmed);
        const payeeMatch = matchesPerson(set.payeeName, set.payeeId, trimmed);
        const notesMatch = (set.notes || '').toLowerCase().includes(trimmed);
        const methodMatch = (set.method || '').toLowerCase().includes(trimmed);
        const amountMatch = String(set.amount).includes(trimmed);
        const keywordMatch =
          trimmed.length >= 3 &&
          ('settlements'.startsWith(trimmed) || 'payments'.startsWith(trimmed));

        return payerMatch || payeeMatch || notesMatch || methodMatch || amountMatch || keywordMatch;
      }
    });
  }, [allItems, filterType, query, currentUserId, currentUserName, currentUserFirstName]);

  const totalExpenseCount = (group?.expenses || []).length;
  const totalSettlementCount = (group?.settlements || []).length;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        {/* Sleek Top Search Bar Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={handleBack}
            style={styles.backBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <ArrowLeft size={20} color={THEME.colors.text} />
          </TouchableOpacity>

          <View style={styles.searchBar}>
            <Search size={16} color={THEME.colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search circle..."
              placeholderTextColor={THEME.colors.textMuted}
              value={query}
              onChangeText={setQuery}
              autoFocus={true}
              autoCapitalize="none"
              returnKeyType="search"
              numberOfLines={1}
              multiline={false}
            />
            {query.length > 0 && (
              <TouchableOpacity
                onPress={() => {
                  haptics.tap();
                  setQuery('');
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="Clear search"
                accessibilityRole="button"
              >
                <X size={16} color={THEME.colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Segmented Filter Pills */}
        <View style={styles.filterPillsRow}>
          <TouchableOpacity
            style={[styles.filterPill, filterType === 'all' && styles.filterPillActive]}
            onPress={() => {
              haptics.tap();
              setFilterType('all');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.filterPillText, filterType === 'all' && styles.filterPillTextActive]}>
              All ({allItems.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, filterType === 'expenses' && styles.filterPillActive]}
            onPress={() => {
              haptics.tap();
              setFilterType('expenses');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.filterPillText, filterType === 'expenses' && styles.filterPillTextActive]}>
              Expenses ({totalExpenseCount})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, filterType === 'settlements' && styles.filterPillActive]}
            onPress={() => {
              haptics.tap();
              setFilterType('settlements');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.filterPillText, filterType === 'settlements' && styles.filterPillTextActive]}>
              Settlements ({totalSettlementCount})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Group Context Badge / Results Count */}
        <View style={styles.metaRow}>
          <Text style={styles.metaGroupText} numberOfLines={1}>
            {group ? group.name : 'Group'}
          </Text>
          <Text style={styles.metaCountText}>
            {query.trim()
              ? `${filteredItems.length} result${filteredItems.length === 1 ? '' : 's'}`
              : `${filteredItems.length} item${filteredItems.length === 1 ? '' : 's'}`}
          </Text>
        </View>

        {/* Results Stream */}
        {loading ? (
          <View style={styles.centerContainer}>
            <QuantumSpinner size={28} color={THEME.colors.primary} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={[styles.scrollContent, { paddingBottom: 32 + insets.bottom }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            {filteredItems.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Receipt size={36} color={THEME.colors.textMuted} />
                <Text style={styles.emptyTitle}>
                  {filterType === 'settlements'
                    ? 'No matching settlements'
                    : filterType === 'expenses'
                    ? 'No matching expenses'
                    : 'No matching records'}
                </Text>
                <Text style={styles.emptySubtitle}>
                  {query.trim()
                    ? `No records found matching "${query.trim()}". Try searching by name, merchant, or amount.`
                    : filterType === 'settlements'
                    ? 'No settlements have been recorded in this group yet.'
                    : filterType === 'expenses'
                    ? 'No expenses have been recorded in this group yet.'
                    : 'No activity has been recorded in this group yet.'}
                </Text>
                {(query.trim().length > 0 || filterType !== 'all') && (
                  <TouchableOpacity
                    style={styles.resetFilterBtn}
                    onPress={() => {
                      haptics.tap();
                      setQuery('');
                      setFilterType('all');
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel="Reset search and filter"
                  >
                    <Text style={styles.resetFilterBtnText}>Reset Filter</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={styles.ledgerStream}>
                {filteredItems.map((item, index, arr) => {
                  const isLast = index === arr.length - 1;

                  if (item.type === 'expense') {
                    const exp = item.data;
                    return (
                      <ActivityExpenseRow
                        key={item.id}
                        expense={{
                          ...exp,
                          groupName: undefined,
                        }}
                        currentUserId={currentUserId}
                        isLast={isLast}
                        onPress={() => {
                          haptics.tap();
                          router.push({
                            pathname: '/expenses/[id]',
                            params: {
                              id: exp.id,
                              groupId: targetId,
                              title: exp.title,
                              amount: String(exp.amount),
                              paidByName: exp.paidByName || 'Member',
                              date: exp.date,
                              category:
                                exp.category?.sub ||
                                exp.category?.master ||
                                (typeof exp.category === 'string' ? exp.category : 'Other'),
                            },
                          });
                        }}
                      />
                    );
                  }

                  // Settlement row
                  const set = item.data;
                  return (
                    <ActivitySettlementRow
                      key={item.id}
                      settlement={{
                        ...set,
                        groupName: undefined,
                      }}
                      currentUserId={currentUserId}
                      isLast={isLast}
                      onPress={() => {
                        haptics.tap();
                        router.push({
                          pathname: '/settlements/[id]',
                          params: {
                            id: set.id,
                            groupId: targetId,
                            amount: String(set.amount),
                            payerName: set.payerName,
                            payeeName: set.payeeName,
                            payerId: set.payerId,
                            payeeId: set.payeeId,
                            date: set.date,
                            method: set.method || 'cash',
                            notes: set.notes || '',
                          },
                        });
                      }}
                    />
                  );
                })}
              </View>
            )}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.hairline,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.colors.surface,
    paddingHorizontal: 14,
    height: 42,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: THEME.colors.text,
    paddingVertical: 0,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  metaGroupText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    flex: 1,
  },
  metaCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primary,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: 10,
    paddingBottom: 40,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    paddingHorizontal: 30,
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text,
    marginTop: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  resetFilterBtn: {
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  resetFilterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  ledgerStream: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    overflow: 'hidden',
  },
  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  filterPillActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderColor: THEME.colors.textSecondary,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
  filterPillTextActive: {
    color: THEME.colors.text,
    fontWeight: '700',
  },
});
