import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  Animated,
  Dimensions,
  LayoutChangeEvent,
  Switch,
  Image,
  Platform,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
  Easing,
  runOnJS,
  cancelAnimation,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { QuantumSpinner } from '../../../src/components/brand/QuantumLogo';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import {
  ArrowLeft,
  Settings,
  Plus,
  Search,
  Utensils,
  Sparkles,
  Receipt,
  Bot,
  Handshake,
  CheckCircle2,
  Calendar,
  ArrowRight,
  ArrowLeftRight,
  Camera,
  Activity,
  RotateCcw,
  AlertCircle,
} from 'lucide-react-native';
import { THEME } from '../../../src/constants/theme';
import { groupService, GroupDetailData, GroupExpense } from '../../../src/services/group.service';
import { useCurrency } from '../../../src/contexts/currency.context';
import { useAppTheme } from '../../../src/contexts/theme.context';
import { useNetwork } from '../../../src/contexts/network.context';
import { GroupSettlementItem } from '../../../src/services/settlement.service';
import { useAuth } from '../../../src/contexts/auth.context';
import { GroupBudgetTab } from '../../../src/components/groups/GroupBudgetTab';
import { calculateGroupBudgetStats } from '../../../src/utils/budget-utils';
import { ExpenseImpactCol } from '../../../src/components/expenses/ExpenseImpactCol';
import { CategoryIcon } from '../../../src/utils/category-icons';
import { TransactionRowSkeleton } from '../../../src/components/skeletons/TransactionRowSkeleton';
import {
  ExpensesTabSkeleton,
  BalancesTabSkeleton,
  BudgetTabSkeleton,
  AnalysisTabSkeleton,
} from '../../../src/components/skeletons/GroupTabSkeleton';
import { GroupHistoryTab } from '../../../src/components/groups/GroupHistoryTab';
import { GroupAnalysisTab } from '../../../src/components/groups/GroupAnalysisTab';
import { BottomSheetModal } from '../../../src/components/common/BottomSheetModal';
import { settingsService, FALLBACK_GROUP_COVER_IMAGES } from '../../../src/services/settings.service';
import { haptics } from '../../../src/services/haptics.service';
import { appEventEmitter } from '../../../src/services/event-emitter';
import { ActivityExpenseRow, ActivitySettlementRow } from '../../../src/components/activity';
import { useSafeBack } from '../../../src/hooks/useSafeBack';

const TABS = ['expenses', 'balances', 'budget', 'activity', 'analysis'] as const;
type TabType = typeof TABS[number];
type ActivityFilter = 'all' | 'expenses' | 'settlements';

const TAB_LABELS: Record<TabType, string> = {
  expenses: 'Activity',
  balances: 'Balances',
  budget: 'Budget',
  activity: 'Logs',
  analysis: 'Analysis',
};

const PAGE_SIZE = 15;

type GroupActivityStreamItem =
  | { type: 'expense'; id: string; date: string; rawDate: string; data: GroupExpense }
  | { type: 'settlement'; id: string; date: string; rawDate: string; data: GroupSettlementItem };

function getTimelineTimestamp(rawDate?: string, dateStr?: string): number {
  if (rawDate) {
    const parsed = new Date(rawDate).getTime();
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  if (dateStr) {
    const lower = dateStr.toLowerCase().trim();
    if (lower.startsWith('today')) {
      const now = new Date();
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

export default function GroupDetailScreen() {
  const router = useRouter();
  const { handleBack } = useSafeBack({ fallbackRoute: '/(tabs)/groups' });
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const targetId = Array.isArray(id) ? id[0] : (id || '1');
  const requestedTab = (tab && TABS.includes(tab as TabType)) ? (tab as TabType) : null;
  const initialTab: TabType = requestedTab || 'expenses';

  const insets = useSafeAreaInsets();
  const topInset = Math.max(insets.top, 24);

  const HEADER_MIN_HEIGHT = topInset + 54;
  const HEADER_MAX_HEIGHT = topInset + 180;
  const SCROLL_DISTANCE = HEADER_MAX_HEIGHT - HEADER_MIN_HEIGHT;

  const { user } = useAuth();
  const { formatCurrency, currencySymbol } = useCurrency();
  const { currentAccent } = useAppTheme();
  const { requireOnline } = useNetwork();
  const currentUserId = user?.id || '';
  const [group, setGroup] = useState<GroupDetailData | null>(() => groupService.getInMemoryGroupDetail(targetId));
  const [activeTab, setActiveTab] = useState<TabType>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Record<TabType, boolean>>({
    expenses: true,
    balances: initialTab === 'balances',
    budget: initialTab === 'budget',
    activity: initialTab === 'activity',
    analysis: initialTab === 'analysis',
  });
  const [isSimplified, setIsSimplified] = useState(false);
  const [loading, setLoading] = useState(!group);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statStripHeight, setStatStripHeight] = useState(58);
  const loadMoreExpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadMoreActTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (loadMoreExpTimerRef.current) clearTimeout(loadMoreExpTimerRef.current);
      if (loadMoreActTimerRef.current) clearTimeout(loadMoreActTimerRef.current);
    };
  }, []);

  // Group cover selection modal
  const [isCoverModalOpen, setIsCoverModalOpen] = useState(false);
  const [coverOptions, setCoverOptions] = useState<string[]>(() =>
    settingsService.getCachedGroupCoverImages()
  );
  const [isUpdatingCover, setIsUpdatingCover] = useState(false);

  const handleOpenCoverPicker = useCallback(async () => {
    if (group?.archived || (group as any)?.archivedAt) return;
    if (!requireOnline('update the group cover')) return;
    haptics.tap();
    setIsCoverModalOpen(true);
    try {
      const dynamicCovers = await settingsService.getGroupCoverImages();
      if (dynamicCovers.length > 0) {
        setCoverOptions(dynamicCovers);
      }
    } catch {
      // Fallback
    }
  }, [group?.archived, (group as any)?.archivedAt, requireOnline]);

  const handleSelectCover = useCallback(
    async (imageUrl: string) => {
      if (!group || isUpdatingCover || imageUrl === group.coverImageUrl) {
        setIsCoverModalOpen(false);
        return;
      }
      const previousCover = group.coverImageUrl;
      haptics.tap();
      setIsUpdatingCover(true);

      // Optimistic update
      setGroup((prev) => (prev ? { ...prev, coverImageUrl: imageUrl } : null));

      try {
        const targetGroupId = Array.isArray(id) ? id[0] : (id || group.id);
        const success = await groupService.updateGroup(targetGroupId, { coverImageUrl: imageUrl });
        if (success) {
          haptics.saveSuccess();
        }
      } catch {
        haptics.error();
        setGroup((prev) => (prev ? { ...prev, coverImageUrl: previousCover } : null));
      } finally {
        setIsUpdatingCover(false);
        setIsCoverModalOpen(false);
      }
    },
    [group, id, isUpdatingCover]
  );

  // Progressive infinite scroll for expense and activity records
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [visibleExpenseCount, setVisibleExpenseCount] = useState(PAGE_SIZE);
  const [isLoadingMoreExpenses, setIsLoadingMoreExpenses] = useState(false);
  const [visibleActivityCount, setVisibleActivityCount] = useState(PAGE_SIZE);
  const [isLoadingMoreActivities, setIsLoadingMoreActivities] = useState(false);

  const initialTabBarWidth = Dimensions.get('window').width - 20;
  const [tabBarWidth, setTabBarWidth] = useState(initialTabBarWidth);
  const [isScrubbingChart, setIsScrubbingChart] = useState(false);

  const scrollViewRef = useRef<any>(null);
  const scrollY = useRef(new Animated.Value(0)).current;

  const stickyThreshold = SCROLL_DISTANCE + statStripHeight;
  const minTabHeight = Math.max(420, Dimensions.get('window').height - stickyThreshold - 80);

  // Directional Slide & Fade Animation for Tab Content
  const isMovingRight = useSharedValue(true);
  const tabContentProgress = useSharedValue(1);

  const scrollYRef = useRef(0);
  useEffect(() => {
    const id = scrollY.addListener(({ value }) => {
      scrollYRef.current = value;
    });
    return () => {
      scrollY.removeListener(id);
    };
  }, [scrollY]);

  const tabIndicatorShared = useSharedValue(0);
  const fabScale = useSharedValue(1);
  const fabPressScale = useSharedValue(0);
  const tabBarWidthShared = useSharedValue(initialTabBarWidth);
  const fabButtonRef = useRef<any>(null);
  const fabCoordsRef = useRef({
    x: Dimensions.get('window').width - 46,
    y: Dimensions.get('window').height - 64,
  });

  const tabIndicatorAnimatedStyle = useAnimatedStyle(() => {
    const innerWidth = Math.max(0, tabBarWidthShared.value - 6);
    const tabW = innerWidth > 0 ? innerWidth / TABS.length : 0;
    return {
      width: tabW,
      transform: [{ translateX: tabIndicatorShared.value * tabW }],
    };
  });

  const tabContentAnimatedStyle = useAnimatedStyle(() => {
    const startX = isMovingRight.value ? 24 : -24;
    const tx = interpolate(tabContentProgress.value, [0, 1], [startX, 0]);
    const opacity = interpolate(tabContentProgress.value, [0, 0.35, 1], [0.35, 0.7, 1]);
    return {
      transform: [{ translateX: tx }],
      opacity,
    };
  });

  const fabContainerAnimatedStyle = useAnimatedStyle(() => {
    return {
      opacity: fabScale.value,
      transform: [{ scale: fabScale.value }],
    };
  });

  const fabPulseRingAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: 1 + fabPressScale.value * 1.2 }],
      opacity: fabPressScale.value > 0 ? (1 - fabPressScale.value) * 0.45 : 0,
    };
  });

  const fabIconAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        { rotate: `${fabPressScale.value * 45}deg` },
        { scale: 1 - fabPressScale.value * 0.12 },
      ],
    };
  });

  const scrollToTop = () => {
    if (scrollViewRef.current?.scrollTo) {
      scrollViewRef.current.scrollTo({ y: 0, animated: true });
    }
  };

  const loadGroup = async (forceRefresh = false) => {
    try {
      const data = await groupService.getGroupDetails(targetId, { forceRefresh });
      if (data && !data.isPartialOfflineFallback) {
        setGroup(data);
        setLoadError(null);
      } else {
        setLoadError('Could not load group details. Check your connection and try again.');
      }
    } catch (err: any) {
      setLoadError(err?.message || 'Could not load group details.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    setLoadError(null);
    // 0ms instant sync if in-memory cache has this targetId
    const inMem = groupService.getInMemoryGroupDetail(targetId);
    if (inMem && !inMem.isPartialOfflineFallback) {
      setGroup(inMem);
      setLoading(false);
    } else {
      setGroup(null);
      setLoading(true);
    }

    const destTab: TabType = requestedTab || 'expenses';
    const destTabIndex = TABS.indexOf(destTab);
    setVisitedTabs((prev) => ({
      ...prev,
      expenses: true,
      [destTab]: true,
    }));
    setActiveTab(destTab);
    setActivityFilter('all');
    tabIndicatorShared.value = destTabIndex >= 0 ? destTabIndex : 0;
    fabScale.value = destTab === 'expenses' ? 1 : 0;
    tabContentProgress.value = 1;
    setVisibleExpenseCount(PAGE_SIZE);
    setVisibleActivityCount(PAGE_SIZE);

    // 0ms fast tick: hydrate from persistent offline storage
    groupService.getCachedGroupDetails(targetId).then((cached) => {
      if (cached) {
        setGroup(cached);
        setLoading(false);
      }
    });
    loadGroup(true);
  }, [targetId, requestedTab]);

  // Deep-link tab sync if tab parameter changes while screen is focused
  useEffect(() => {
    if (requestedTab && requestedTab !== activeTab) {
      handleTabChange(requestedTab);
    }
  }, [requestedTab]);

  // Real-time event listener when any mutation occurs in this group or globally
  useEffect(() => {
    const unsubscribe = appEventEmitter.on('data-changed', (event) => {
      if (event?.type === 'auth_logout') {
        setGroup(null);
        return;
      }
      if (
        !event?.groupId ||
        event.groupId === targetId ||
        event.type === 'app_resumed' ||
        event.type === 'network_reconnected' ||
        event.type === 'history_restored' ||
        event.type === 'history_deleted'
      ) {
        loadGroup(true);
      }
    });
    return unsubscribe;
  }, [targetId]);

  const onRefresh = () => {
    setRefreshing(true);
    setVisibleExpenseCount(PAGE_SIZE);
    setVisibleActivityCount(PAGE_SIZE);
    haptics.tap();
    loadGroup(true);
  };

  const handleTabChange = useCallback(
    (newTab: TabType) => {
      if (newTab === activeTab) return;
      haptics.tap();

      const prevIndex = TABS.indexOf(activeTab);
      const nextIndex = TABS.indexOf(newTab);
      const movingRight = nextIndex > prevIndex;
      isMovingRight.value = movingRight;

      // 1. Snappy 120Hz native spring sliding indicator pill via UI thread worklet
      tabIndicatorShared.value = withSpring(nextIndex, THEME.animation.spring.snappy);

      // 2. Fast spring scale & fade for Add Expense FAB
      fabScale.value = withSpring(newTab === 'expenses' ? 1 : 0, THEME.animation.spring.snappy);

      // 3. Mark target tab as visited for progressive hydration
      setVisitedTabs((prev) => (prev[newTab] ? prev : { ...prev, [newTab]: true }));

      // 4. Update active tab state
      setActiveTab(newTab);

      // 5. Trigger hardware-accelerated directional slide & fade on tab content
      cancelAnimation(tabContentProgress);
      tabContentProgress.value = 0;
      tabContentProgress.value = withTiming(1, {
        duration: 220,
        easing: Easing.bezier(0.22, 1, 0.36, 1),
      });

      // 6. Dock scroll position to sticky tab bar if scrolled past it, without fighting gestures
      if (scrollYRef.current > stickyThreshold) {
        scrollViewRef.current?.scrollTo?.({ y: stickyThreshold, animated: false });
      }
    },
    [activeTab, stickyThreshold]
  );

  const tabSwipeGesture = useMemo(() => {
    return Gesture.Pan()
      .enabled(!isScrubbingChart)
      .activeOffsetX([-25, 25])
      .failOffsetY([-18, 18])
      .onEnd((event) => {
        'worklet';
        const currentIndex = TABS.indexOf(activeTab);
        if (event.velocityX < -250 || event.translationX < -40) {
          if (currentIndex < TABS.length - 1) {
            runOnJS(handleTabChange)(TABS[currentIndex + 1]);
          }
        } else if (event.velocityX > 250 || event.translationX > 40) {
          if (currentIndex > 0) {
            runOnJS(handleTabChange)(TABS[currentIndex - 1]);
          }
        }
      });
  }, [activeTab, isScrubbingChart, handleTabChange]);

  const onFabLayout = () => {
    fabButtonRef.current?.measureInWindow?.((x: number, y: number, width: number, height: number) => {
      if (width > 0 && height > 0) {
        fabCoordsRef.current = {
          x: x + width / 2,
          y: y + height / 2,
        };
      }
    });
  };

  const isArchived = Boolean(group?.archived || (group as any)?.archivedAt);

  const handleAddExpense = () => {
    if (isArchived) return;
    haptics.confirm();

    // Spring trigger on FAB: slight scale pulse & 45deg rotation via UI thread worklet
    fabPressScale.value = withSpring(1, THEME.animation.spring.press);

    const targetId = Array.isArray(id) ? id[0] : (id || '');
    router.push({
      pathname: '/expenses/new',
      params: {
        groupId: targetId,
        origin: 'fab',
        fabX: Math.round(fabCoordsRef.current.x).toString(),
        fabY: Math.round(fabCoordsRef.current.y).toString(),
      },
    });
  };

  const lastGroupFetchRef = useRef<number>(Date.now());
  useFocusEffect(
    useCallback(() => {
      // Smoothly reset FAB press animation when returning
      fabPressScale.value = withSpring(0, THEME.animation.spring.snappy);

      const now = Date.now();
      if (now - lastGroupFetchRef.current < 2500) return;
      lastGroupFetchRef.current = now;
      requestAnimationFrame(() => {
        loadGroup(true);
      });
    }, [targetId])
  );

  const onTabBarLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w && Math.abs(w - tabBarWidth) > 1) {
      setTabBarWidth(w);
      tabBarWidthShared.value = w;
    }
  };

  const renderTabBar = () => {
    const innerWidth = Math.max(0, tabBarWidth - 6);
    const singleTabWidth = innerWidth > 0 ? innerWidth / TABS.length : 0;
    const highlightTab = activeTab;

    return (
      <View
        style={styles.segmentedTabBar}
        onLayout={onTabBarLayout}
      >
        {/* Smooth Sliding Pill Indicator (pointerEvents="none" prevents blocking taps) */}
        {singleTabWidth > 0 && (
          <Reanimated.View
            pointerEvents="none"
            style={[
              styles.activeTabPill,
              tabIndicatorAnimatedStyle,
            ]}
          />
        )}

        {TABS.map((tab) => (
          <TouchableOpacity
            key={tab}
            style={styles.tabButton}
            onPress={() => handleTabChange(tab)}
            delayPressIn={0}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
          >
            <Text
              style={[
                styles.tabText,
                highlightTab === tab && styles.tabTextActive,
              ]}
            >
              {TAB_LABELS[tab]}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  const expenses = group?.expenses || [];
  const members = useMemo(() => group?.members || [], [group?.members]);
  const simplifiedDebts = useMemo(() => group?.simplifiedDebts || [], [group?.simplifiedDebts]);

  const everythingIsSettled = useMemo(
    () => members.length > 0 && members.every((m) => Math.abs(m.netBalance || 0) < 0.01),
    [members]
  );

  const sortedBalances = useMemo(() => {
    return [...members].sort((a, b) => {
      const getStatus = (balance: number) => {
        if (balance > 0.01) return 0; // Owed / Gets back
        if (balance < -0.01) return 2; // Owes
        return 1; // Settled
      };

      const statusA = getStatus(a.netBalance || 0);
      const statusB = getStatus(b.netBalance || 0);

      if (statusA !== statusB) {
        return statusA - statusB;
      }

      if (statusA === 0) {
        return (b.netBalance || 0) - (a.netBalance || 0);
      }
      if (statusA === 2) {
        return (a.netBalance || 0) - (b.netBalance || 0);
      }

      return (a.name || '').localeCompare(b.name || '');
    });
  }, [members]);

  const getMemberDisplayName = useCallback(
    (memberId: string, rawName: string) => {
      const isViewer = memberId === currentUserId;
      if (isViewer) {
        if (user?.name && user.name !== 'You' && user.name !== 'undefined') {
          return user.name;
        }
      }
      return rawName && rawName !== 'undefined' ? rawName : 'Member';
    },
    [currentUserId, user?.name]
  );
  const currentMonthBudgetStats = useMemo(
    () => calculateGroupBudgetStats(group, group?.expenses || [], new Date()),
    [group, group?.expenses]
  );
  const activities = group?.activities || [];
  const totalGroupSpend = group?.totalGroupSpend || 0;
  const yourNetBalance = group?.yourNetBalance || 0;

  const activityStream: GroupActivityStreamItem[] = useMemo(() => {
    const expItems: GroupActivityStreamItem[] = (group?.expenses || []).map((e) => ({
      type: 'expense' as const,
      id: `exp_${e.id}`,
      date: e.date,
      rawDate: e.rawDate || (e as any).rawDate || e.date,
      data: e,
    }));

    const setItems: GroupActivityStreamItem[] = (group?.settlements || []).map((s) => ({
      type: 'settlement' as const,
      id: `stl_${s.id}`,
      date: s.date,
      rawDate: s.rawDate || s.date,
      data: s,
    }));

    const combined = [...expItems, ...setItems];
    return combined.sort((a, b) => {
      const timeA = getTimelineTimestamp(a.rawDate, a.date);
      const timeB = getTimelineTimestamp(b.rawDate, b.date);
      if (timeA !== timeB) {
        return timeB - timeA;
      }
      return b.id.localeCompare(a.id);
    });
  }, [group?.expenses, group?.settlements]);

  const filteredActivityStream = useMemo(() => {
    if (activityFilter === 'expenses') {
      return activityStream.filter((item) => item.type === 'expense');
    }
    if (activityFilter === 'settlements') {
      return activityStream.filter((item) => item.type === 'settlement');
    }
    return activityStream;
  }, [activityStream, activityFilter]);

  const handlePressGroupExpense = useCallback((exp: GroupExpense) => {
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
  }, [router, targetId]);

  const handlePressGroupSettlement = useCallback((set: GroupSettlementItem) => {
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
  }, [router, targetId]);

  // Progressive infinite scroll data & loader (Called unconditionally before any early returns)
  const visibleActivities = useMemo(
    () => filteredActivityStream.slice(0, visibleExpenseCount),
    [filteredActivityStream, visibleExpenseCount]
  );

  const loadMoreExpenses = useCallback(() => {
    if (isLoadingMoreExpenses || visibleExpenseCount >= filteredActivityStream.length) return;
    setIsLoadingMoreExpenses(true);
    if (loadMoreExpTimerRef.current) clearTimeout(loadMoreExpTimerRef.current);
    loadMoreExpTimerRef.current = setTimeout(() => {
      setVisibleExpenseCount((prev) => Math.min(filteredActivityStream.length, prev + PAGE_SIZE));
      setIsLoadingMoreExpenses(false);
    }, 180);
  }, [isLoadingMoreExpenses, visibleExpenseCount, filteredActivityStream.length]);

  const loadMoreActivities = useCallback(() => {
    const totalActivities = group?.history?.length || 0;
    if (isLoadingMoreActivities || visibleActivityCount >= totalActivities) return;
    setIsLoadingMoreActivities(true);
    if (loadMoreActTimerRef.current) clearTimeout(loadMoreActTimerRef.current);
    loadMoreActTimerRef.current = setTimeout(() => {
      setVisibleActivityCount((prev) => Math.min(totalActivities, prev + PAGE_SIZE));
      setIsLoadingMoreActivities(false);
    }, 180);
  }, [isLoadingMoreActivities, visibleActivityCount, group?.history?.length]);

  const handleScroll = useCallback(
    (event: any) => {
      const { layoutMeasurement, contentOffset, contentSize } = event.nativeEvent;
      if (
        contentSize.height > 0 &&
        layoutMeasurement.height + contentOffset.y >= contentSize.height - 350
      ) {
        if (activeTab === 'expenses') {
          loadMoreExpenses();
        } else if (activeTab === 'activity') {
          loadMoreActivities();
        }
      }
    },
    [activeTab, loadMoreExpenses, loadMoreActivities]
  );

  // Header Animations (100% Native Driver Hardware Accelerated)
  const headerTranslateY = scrollY.interpolate({
    inputRange: [0, SCROLL_DISTANCE],
    outputRange: [0, -SCROLL_DISTANCE],
    extrapolate: 'clamp',
  });

  const imageScale = scrollY.interpolate({
    inputRange: [-150, 0],
    outputRange: [1.3, 1],
    extrapolateRight: 'clamp',
  });

  const imageTranslateY = scrollY.interpolate({
    inputRange: [-150, 0, SCROLL_DISTANCE],
    outputRange: [-75, 0, SCROLL_DISTANCE * 0.5],
    extrapolate: 'clamp',
  });

  const vignetteOpacity = scrollY.interpolate({
    inputRange: [0, SCROLL_DISTANCE],
    outputRange: [0.48, 0.82],
    extrapolate: 'clamp',
  });

  const collapsedTitleOpacity = scrollY.interpolate({
    inputRange: [SCROLL_DISTANCE * 0.5, SCROLL_DISTANCE],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const collapsedTitleTranslateY = scrollY.interpolate({
    inputRange: [0, SCROLL_DISTANCE * 0.5, SCROLL_DISTANCE],
    outputRange: [-30, -30, 0],
    extrapolate: 'clamp',
  });

  const expandedContentOpacity = scrollY.interpolate({
    inputRange: [0, SCROLL_DISTANCE * 0.55],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const expandedContentTranslateY = scrollY.interpolate({
    inputRange: [0, SCROLL_DISTANCE * 0.55, SCROLL_DISTANCE],
    outputRange: [0, -20, -300],
    extrapolate: 'clamp',
  });

  // Seamless docking handoff for fixed tab bar (activates at exact threshold alignment)
  const stickyTabOpacity = scrollY.interpolate({
    inputRange: [Math.max(0, stickyThreshold - 8), stickyThreshold],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const stickyTabTranslateY = scrollY.interpolate({
    inputRange: [0, Math.max(0, stickyThreshold - 1), stickyThreshold],
    outputRange: [-200, -200, 0],
    extrapolate: 'clamp',
  });

  if (!group) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
        <View style={styles.loadingContainer}>
          {loading ? (
            <>
              <QuantumSpinner size={40} color={currentAccent.primary} />
              <Text style={styles.loadingText}>Loading circle...</Text>
            </>
          ) : (
            <>
              <AlertCircle size={36} color={THEME.colors.critical} />
              <Text style={styles.loadingErrorText}>
                {loadError || 'Unable to load this circle offline.'}
              </Text>
              <View style={styles.loadingErrorActions}>
                <TouchableOpacity
                  style={[styles.retryBtn, { backgroundColor: currentAccent.primary }]}
                  onPress={() => {
                    haptics.tap();
                    setLoading(true);
                    setLoadError(null);
                    loadGroup(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Retry loading circle"
                >
                  <RotateCcw size={15} color={THEME.colors.primaryForeground} />
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.backErrorBtn}
                  onPress={handleBack}
                  accessibilityRole="button"
                  accessibilityLabel="Go back"
                >
                  <Text style={styles.backErrorBtnText}>Go Back</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const renderTabContent = (tab: TabType) => {
    switch (tab) {
      case 'expenses':
        return (
          <>
            {/* Activity Stream Section Header (Activity Title on Left, Segmented Filter on Right) */}
            <View style={styles.activityFilterBar}>
              <View style={styles.activityTitleRow}>
                <Activity size={17} color={currentAccent.primary} />
                <Text style={styles.activitySectionTitle}>Activity</Text>
              </View>

              <View style={styles.segmentedTrack}>
                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    activityFilter === 'all' && styles.segmentBtnActive,
                  ]}
                  onPress={() => {
                    haptics.tap();
                    setActivityFilter('all');
                    setVisibleExpenseCount(PAGE_SIZE);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activityFilter === 'all' && [styles.segmentTextActive, { color: currentAccent.primary }],
                    ]}
                  >
                    All
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    activityFilter === 'expenses' && styles.segmentBtnActive,
                  ]}
                  onPress={() => {
                    haptics.tap();
                    setActivityFilter('expenses');
                    setVisibleExpenseCount(PAGE_SIZE);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activityFilter === 'expenses' && [styles.segmentTextActive, { color: currentAccent.primary }],
                    ]}
                  >
                    Expenses
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    activityFilter === 'settlements' && styles.segmentBtnActive,
                  ]}
                  onPress={() => {
                    haptics.tap();
                    setActivityFilter('settlements');
                    setVisibleExpenseCount(PAGE_SIZE);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      activityFilter === 'settlements' && [styles.segmentTextActive, { color: currentAccent.primary }],
                    ]}
                  >
                    Settlements
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {loading && activityStream.length === 0 ? (
              <ExpensesTabSkeleton count={4} />
            ) : (
              <View style={styles.ledgerStream}>
                {filteredActivityStream.length === 0 ? (
                  <View style={styles.emptyContainer}>
                    <Receipt size={32} color={THEME.colors.textMuted} />
                    <Text style={styles.emptyTitle}>
                      {activityFilter === 'settlements'
                        ? 'No settlements recorded'
                        : activityFilter === 'expenses'
                        ? 'No expenses recorded'
                        : 'No activity recorded'}
                    </Text>
                    <Text style={styles.emptySubtitle}>
                      {activityFilter === 'settlements'
                        ? 'No settlements have been recorded in this group yet.'
                        : activityFilter === 'expenses'
                        ? 'Tap "+ Add" to record your first expense in this group!'
                        : 'Tap "+ Add" to record your first expense or settlement in this group!'}
                    </Text>
                  </View>
                ) : (
                  <>
                    {visibleActivities.map((entry, index) => {
                      const isLast =
                        index === visibleActivities.length - 1 &&
                        visibleExpenseCount >= filteredActivityStream.length &&
                        !isLoadingMoreExpenses;

                      if (entry.type === 'expense') {
                        const exp = entry.data;
                        return (
                          <ActivityExpenseRow
                            key={entry.id}
                            expense={exp}
                            currentUserId={currentUserId}
                            isLast={isLast}
                            onPress={() => handlePressGroupExpense(exp)}
                          />
                        );
                      }

                      // Settlement row: modular theme-based ActivitySettlementRow
                      const set = entry.data;

                      return (
                        <ActivitySettlementRow
                          key={entry.id}
                          settlement={set}
                          currentUserId={currentUserId}
                          isLast={isLast}
                          onPress={() => handlePressGroupSettlement(set)}
                        />
                      );
                    })}

                    {/* Progressive Loading Shimmer Indicator */}
                    {isLoadingMoreExpenses && (
                      <View style={styles.progressiveLoaderContainer}>
                        <TransactionRowSkeleton count={2} />
                      </View>
                    )}

                    {/* End of list completion footer */}
                    {filteredActivityStream.length > PAGE_SIZE &&
                      visibleExpenseCount >= filteredActivityStream.length &&
                      !isLoadingMoreExpenses && (
                        <View style={styles.endOfListFooter}>
                          <Text style={styles.endOfListText}>
                            • All {filteredActivityStream.length} activities loaded •
                          </Text>
                        </View>
                      )}
                  </>
                )}
              </View>
            )}
          </>
        );

      case 'balances':
        return (
          loading && members.length === 0 ? (
            <BalancesTabSkeleton />
          ) : (
            <>
              {/* 1. Header with Switch (matches website) */}
              <View style={styles.balancesHeaderRow}>
                <View style={styles.balancesTitleRow}>
                  <ArrowLeftRight size={17} color={currentAccent.primary} />
                  <Text style={styles.balancesSectionTitle}>Group Balances</Text>
                </View>
                {!everythingIsSettled && members.length > 0 && (
                  <View style={styles.switchRow}>
                    <Text style={styles.switchLabel}>Simplify Debts</Text>
                    <Switch
                      value={isSimplified}
                      onValueChange={(val) => {
                        haptics.toggleSwitch();
                        setIsSimplified(val);
                      }}
                      trackColor={{
                        false: 'rgba(255, 255, 255, 0.12)',
                        true: currentAccent.primary,
                      }}
                      thumbColor={THEME.colors.palette.white}
                      style={styles.switchControl}
                    />
                  </View>
                )}
              </View>

              {/* 2. Empty or Settled States */}
              {members.length === 0 ? (
                <View style={styles.settledStateContainer}>
                  <Handshake size={32} color={currentAccent.primary} />
                  <Text style={styles.settledTitle}>No balances to show</Text>
                  <Text style={styles.settledSubtitle}>Add expenses to track balances between members.</Text>
                </View>
              ) : everythingIsSettled ? (
                <View style={styles.settledStateContainer}>
                  <View style={styles.settledIconWrap}>
                    <CheckCircle2 size={36} color={THEME.colors.success} />
                  </View>
                  <Text style={styles.settledTitle}>All debts are settled!</Text>
                  <Text style={styles.settledSubtitle}>Everyone is balanced in this group.</Text>
                </View>
              ) : isSimplified ? (
                /* 3. SIMPLIFIED DEBTS FORM (Website-style simplified settlement plan) */
                <View style={styles.simplifiedPlanList}>
                  {simplifiedDebts.length === 0 ? (
                    <View style={styles.settledStateContainer}>
                      <View style={styles.settledIconWrap}>
                        <CheckCircle2 size={36} color={THEME.colors.success} />
                      </View>
                      <Text style={styles.settledTitle}>All debts are settled!</Text>
                      <Text style={styles.settledSubtitle}>Everyone is balanced in this group.</Text>
                    </View>
                  ) : (
                    simplifiedDebts.map((debt, index) => {
                      const fromMember = members.find((m) => m.id === debt.fromUserId);
                      const toMember = members.find((m) => m.id === debt.toUserId);
                      const isFromViewer = debt.fromUserId === currentUserId;
                      const isToViewer = debt.toUserId === currentUserId;
                      const fromDisplayName = getMemberDisplayName(debt.fromUserId, debt.fromName);
                      const toDisplayName = getMemberDisplayName(debt.toUserId, debt.toName);
                      const fromAvatar = fromMember?.avatarUrl;
                      const toAvatar = toMember?.avatarUrl;

                      return (
                        <TouchableOpacity
                          key={index}
                          style={styles.simplifiedTransferCard}
                          activeOpacity={isArchived ? 1 : 0.7}
                          onPress={() => {
                            if (isArchived) return;
                            if (!requireOnline('record a settlement')) return;
                            haptics.tap();
                            router.push({
                              pathname: '/settle/new',
                              params: {
                                groupId: group.id || targetId,
                                debtorId: debt.fromUserId,
                                debtorName: fromDisplayName,
                                creditorId: debt.toUserId,
                                creditorName: toDisplayName,
                                amount: debt.amount.toString(),
                                upiId: toMember?.upiId || '',
                              },
                            });
                          }}
                        >
                          <View style={styles.transferFlowRow}>
                            {/* Debtor (From) */}
                            <View style={styles.transferPartyCol}>
                              <View style={styles.balanceAvatar}>
                                {fromAvatar ? (
                                  <Image source={{ uri: fromAvatar }} style={styles.avatarImg} />
                                ) : (
                                  <Text style={styles.balanceAvatarInitial}>
                                    {(fromDisplayName || 'M').charAt(0).toUpperCase()}
                                  </Text>
                                )}
                              </View>
                              <View style={styles.transferNameBadge}>
                                <Text
                                  style={styles.transferNameText}
                                  numberOfLines={1}
                                  ellipsizeMode="tail"
                                >
                                  {fromDisplayName}
                                </Text>
                                {isFromViewer && (
                                  <View style={[styles.youBadge, { backgroundColor: currentAccent.primaryMuted }]}>
                                    <Text style={[styles.youBadgeText, { color: currentAccent.primary }]}>YOU</Text>
                                  </View>
                                )}
                              </View>
                            </View>

                            {/* Center Arrow & Amount */}
                            <View style={styles.transferCenterCol}>
                              <Text style={styles.transferCenterAmount}>
                                {formatCurrency(debt.amount, { decimals: 2 })}
                              </Text>
                              <View style={styles.transferArrowPill}>
                                <ArrowRight size={13} color={currentAccent.primary} />
                              </View>
                            </View>

                            {/* Creditor (To) */}
                            <View style={[styles.transferPartyCol, styles.transferPartyColRight]}>
                              <View style={[styles.transferNameBadge, styles.transferNameBadgeRight]}>
                                <Text
                                  style={styles.transferNameText}
                                  numberOfLines={1}
                                  ellipsizeMode="tail"
                                >
                                  {toDisplayName}
                                </Text>
                                {isToViewer && (
                                  <View style={[styles.youBadge, { backgroundColor: currentAccent.primaryMuted }]}>
                                    <Text style={[styles.youBadgeText, { color: currentAccent.primary }]}>YOU</Text>
                                  </View>
                                )}
                              </View>
                              <View style={styles.balanceAvatar}>
                                {toAvatar ? (
                                  <Image source={{ uri: toAvatar }} style={styles.avatarImg} />
                                ) : (
                                  <Text style={styles.balanceAvatarInitial}>
                                    {(toDisplayName || 'M').charAt(0).toUpperCase()}
                                  </Text>
                                )}
                              </View>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              ) : (
                /* 4. NORMAL FORM (Individual member net balances) */
                <View style={styles.normalBalancesList}>
                  {sortedBalances.map((m, index) => {
                    const isLast = index === sortedBalances.length - 1;
                    const isViewer = m.id === currentUserId;
                    const displayName = getMemberDisplayName(m.id, m.name);
                    const isOwed = (m.netBalance || 0) > 0.01;
                    const isDebtor = (m.netBalance || 0) < -0.01;
                    const isSettled = !isOwed && !isDebtor;
                    const canTapSettle = !isArchived && !isViewer && !isSettled && Boolean(currentUserId);

                    const handleTapMemberBalance = () => {
                      if (!canTapSettle) return;
                      if (!requireOnline('record a settlement')) return;
                      haptics.tap();
                      const suggestedAmt = Math.abs(m.netBalance || 0);
                      const viewerIsDebtor = isOwed;
                      const debtorId = viewerIsDebtor ? currentUserId : m.id;
                      const creditorId = viewerIsDebtor ? m.id : currentUserId;
                      const debtorMember = members.find((mem) => mem.id === debtorId);
                      const creditorMember = members.find((mem) => mem.id === creditorId);
                      router.push({
                        pathname: '/settle/new',
                        params: {
                          groupId: group.id || targetId,
                          debtorId,
                          debtorName: getMemberDisplayName(debtorId, debtorMember?.name || 'Member'),
                          creditorId,
                          creditorName: getMemberDisplayName(creditorId, creditorMember?.name || 'Member'),
                          amount: suggestedAmt.toFixed(2),
                          upiId: creditorMember?.upiId || '',
                        },
                      });
                    };

                    return (
                      <TouchableOpacity
                        key={m.id || index}
                        disabled={!canTapSettle}
                        activeOpacity={0.7}
                        onPress={canTapSettle ? handleTapMemberBalance : undefined}
                        style={[styles.balanceMemberRow, !isLast && styles.balanceMemberRowBorder]}
                      >
                        <View style={styles.balanceMemberLeft}>
                          <View style={styles.balanceAvatar}>
                            {m.avatarUrl ? (
                              <Image source={{ uri: m.avatarUrl }} style={styles.avatarImg} />
                            ) : (
                              <Text style={styles.balanceAvatarInitial}>
                                {(displayName || 'M').charAt(0).toUpperCase()}
                              </Text>
                            )}
                          </View>

                          <View style={styles.balanceMemberNameWrap}>
                            <Text
                              style={[
                                styles.balanceMemberName,
                                isViewer && styles.balanceMemberNameUser,
                              ]}
                              numberOfLines={1}
                            >
                              {displayName}
                            </Text>
                            {isViewer && (
                              <View style={[styles.youBadge, { backgroundColor: currentAccent.primaryMuted }]}>
                                <Text style={[styles.youBadgeText, { color: currentAccent.primary }]}>YOU</Text>
                              </View>
                            )}
                          </View>
                        </View>

                        <View style={styles.balanceRightCol}>
                          {isOwed && (
                            <Text style={styles.balanceOwedText}>
                              is owed {formatCurrency(m.netBalance || 0, { decimals: 2 })}
                            </Text>
                          )}
                          {isDebtor && (
                            <Text style={styles.balanceDebtorText}>
                              owes {formatCurrency(Math.abs(m.netBalance || 0), { decimals: 2 })}
                            </Text>
                          )}
                          {isSettled && (
                            <Text style={styles.balanceSettledText}>
                              settled up
                            </Text>
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </>
          )
        );

      case 'budget':
        return (
          loading && !group ? (
            <BudgetTabSkeleton />
          ) : (
            <GroupBudgetTab
              group={group}
              expenses={group.expenses || []}
              onBudgetUpdated={() => loadGroup(true)}
            />
          )
        );

      case 'activity':
        return (
          <GroupHistoryTab
            groupId={targetId}
            history={group?.history}
            loading={loading && (!group?.history || group.history.length === 0)}
            isArchived={isArchived}
            visibleCount={visibleActivityCount}
            isLoadingMore={isLoadingMoreActivities}
            onLoadMore={loadMoreActivities}
            onRefresh={() => loadGroup(true)}
            onViewExpense={(expenseId) => {
              router.push({
                pathname: '/expenses/[id]',
                params: { id: expenseId, groupId: targetId },
              });
            }}
            onViewSettlement={(settlementId) => {
              router.push({
                pathname: '/settlements/[id]',
                params: { id: settlementId, groupId: targetId },
              });
            }}
          />
        );

      case 'analysis':
        return (
          loading && (!group?.expenses || group.expenses.length === 0) ? (
            <AnalysisTabSkeleton />
          ) : (
            <GroupAnalysisTab
              group={group}
              expenses={group?.expenses || []}
              members={group?.members || []}
              onScrubbingChange={setIsScrubbingChart}
            />
          )
        );

      default:
        return null;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={[]}>
      <StatusBar style="light" />

      {/* Scrollable Content Stream (Rendered first so floating overlays sit on top of touch hierarchy) */}
      <Animated.ScrollView
        ref={scrollViewRef}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 100 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        scrollEnabled={!isScrubbingChart}
        keyboardShouldPersistTaps="handled"
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          {
            useNativeDriver: true,
            listener: handleScroll,
          }
        )}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={currentAccent.primary}
            progressViewOffset={HEADER_MAX_HEIGHT}
          />
        }
      >
        {/* Spacer for Collapsing Header */}
        <View style={{ height: HEADER_MAX_HEIGHT }} />

        {/* Minimalist 4-Stat Strip (Clean Typographic Row, No Rigid Box) */}
        <View
          style={styles.statStrip}
          onLayout={(e) => {
            const h = e.nativeEvent.layout.height;
            if (h && Math.abs(h - statStripHeight) > 1) {
              setStatStripHeight(h);
            }
          }}
        >
          <View style={styles.statCol}>
            <Text style={styles.statLabel}>SPENT</Text>
            <Text style={styles.statValue}>{formatCurrency(totalGroupSpend, { decimals: 0 })}</Text>
          </View>

          <View style={styles.statDivider} />

          <View style={styles.statCol}>
            <Text style={styles.statLabel}>YOUR NET</Text>
            <Text
              style={[
                styles.statValue,
                { color: yourNetBalance >= 0 ? currentAccent.primary : THEME.colors.negative },
              ]}
            >
              {formatCurrency(yourNetBalance, { showSign: true, decimals: 0 })}
            </Text>
          </View>

          <View style={styles.statDivider} />

          <TouchableOpacity
            style={styles.statCol}
            onPress={() => handleTabChange('budget')}
            activeOpacity={0.7}
          >
            <Text style={styles.statLabel}>BUDGET</Text>
            <Text
              style={[
                styles.statValue,
                { color: currentMonthBudgetStats.isEnabled ? currentAccent.primaryLight : THEME.colors.textMuted },
              ]}
            >
              {currentMonthBudgetStats.isEnabled && currentMonthBudgetStats.monthlyLimit > 0
                ? `${Math.round(currentMonthBudgetStats.percentageUsed)}%`
                : '+ Set'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* In-Flow Native Tab Bar (Scrolls with 100% native lockstep with stat strip & content — zero lag) */}
        <View style={styles.tabBarInFlowContainer}>
          {renderTabBar()}
        </View>

        {/* Hardware-Accelerated Swipeable Tab Content Stream */}
        <GestureDetector gesture={tabSwipeGesture}>
          <View style={styles.tabSectionWrapper}>
            <Reanimated.View
              style={[
                styles.tabSection,
                { minHeight: minTabHeight },
                tabContentAnimatedStyle,
              ]}
            >
              {renderTabContent(activeTab)}
            </Reanimated.View>
          </View>
        </GestureDetector>
      </Animated.ScrollView>

      {/* Cinematic Collapsing Header (Hardware accelerated native driver) */}
      <Animated.View
        pointerEvents="box-none"
        style={[
          styles.collapsingHeader,
          {
            height: HEADER_MAX_HEIGHT,
            paddingTop: topInset,
            transform: [{ translateY: headerTranslateY }],
          },
        ]}
      >
        <Animated.Image
          source={{
            uri:
              group.coverImageUrl ||
              settingsService.getCachedGroupCoverImages()[0] ||
              FALLBACK_GROUP_COVER_IMAGES[0],
          }}
          style={[
            StyleSheet.absoluteFill,
            {
              transform: [{ scale: imageScale }, { translateY: imageTranslateY }],
            },
          ]}
          resizeMode="cover"
        />
        <Animated.View style={[styles.heroVignette, { opacity: vignetteOpacity }]} />
        {!isArchived && (
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={0.95}
            onPress={handleOpenCoverPicker}
            accessibilityRole="button"
            accessibilityLabel="Change group cover photo"
          />
        )}

        {/* Hero Expanded Title & Floating Actions */}
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.heroBottomBar,
            {
              opacity: expandedContentOpacity,
              transform: [{ translateY: expandedContentTranslateY }],
            },
          ]}
        >
          <View pointerEvents="none" style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.heroGroupTitle} numberOfLines={1}>
              {group.name}
            </Text>
            {group.description ? (
              <Text style={styles.heroGroupDescription} numberOfLines={1}>
                {group.description}
              </Text>
            ) : null}
          </View>

          <View style={styles.heroActionButtons}>
            {isArchived ? (
              <View style={styles.archivedPill}>
                <Text style={styles.archivedPillText}>Archived</Text>
              </View>
            ) : (
              <>
                <TouchableOpacity
                  style={[styles.heroAddBtn, { backgroundColor: currentAccent.primary, shadowColor: currentAccent.primary }]}
                  onPress={handleAddExpense}
                  activeOpacity={0.85}
                >
                  <Plus size={14} color={THEME.colors.primaryForeground} strokeWidth={2.5} />
                  <Text style={styles.heroAddBtnText}>Add</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.heroSettleBtn}
                  onPress={() => {
                    if (!requireOnline('record a settlement')) return;
                    haptics.tap();
                    const preferredDebt =
                      simplifiedDebts.find((d) => d.fromUserId === currentUserId) ||
                      simplifiedDebts.find((d) => d.toUserId === currentUserId) ||
                      simplifiedDebts[0];
                    if (preferredDebt) {
                      const fromMember = members.find((m) => m.id === preferredDebt.fromUserId);
                      const toMember = members.find((m) => m.id === preferredDebt.toUserId);
                      router.push({
                        pathname: '/settle/new',
                        params: {
                          groupId: group.id || targetId,
                          debtorId: preferredDebt.fromUserId,
                          debtorName: fromMember?.name || preferredDebt.fromName,
                          creditorId: preferredDebt.toUserId,
                          creditorName: toMember?.name || preferredDebt.toName,
                          amount: preferredDebt.amount.toString(),
                          upiId: toMember?.upiId || '',
                        },
                      });
                      return;
                    }
                    router.push({
                      pathname: '/settle/new',
                      params: { groupId: group.id || targetId },
                    });
                  }}
                  activeOpacity={0.85}
                >
                  <Handshake size={14} color={THEME.colors.text} />
                  <Text style={styles.heroSettleBtnText}>Settle</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </Animated.View>
      </Animated.View>

      {/* Floating Glass Top Bar (Pinned at topInset, sits above collapsingHeader) */}
      <View style={[styles.heroTopBarFixed, { top: topInset }]}>
        <TouchableOpacity
          onPress={handleBack}
          style={styles.heroGlassBtn}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={18} color={THEME.colors.text} />
        </TouchableOpacity>

        {/* Left-Aligned Collapsed Title */}
        <Animated.View
          style={[
            styles.collapsedTitleWrap,
            {
              opacity: collapsedTitleOpacity,
              transform: [{ translateY: collapsedTitleTranslateY }],
            },
          ]}
        >
          <TouchableOpacity onPress={scrollToTop} activeOpacity={0.7} style={styles.collapsedTitleTouch}>
            <Text style={styles.collapsedTitleText} numberOfLines={1}>
              {group.name}
            </Text>
          </TouchableOpacity>
        </Animated.View>

        <View style={styles.heroTopBarActions}>
          {!isArchived && (
            <TouchableOpacity
              onPress={handleOpenCoverPicker}
              style={styles.heroGlassBtn}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Change cover photo"
            >
              <Camera size={16} color={THEME.colors.text} />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              const targetId = Array.isArray(id) ? id[0] : (id || group.id);
              router.push(`/groups/${targetId}/search`);
            }}
            style={styles.heroGlassBtn}
            activeOpacity={0.8}
          >
            <Search size={17} color={THEME.colors.text} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              router.push({
                pathname: '/ai/chat',
                params: { groupId: group.id, groupName: group.name },
              });
            }}
            style={[styles.heroGlassBtn, { backgroundColor: 'rgba(139, 92, 246, 0.45)' }]}
            activeOpacity={0.8}
          >
            <Sparkles size={16} color={THEME.colors.text} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              router.push(`/groups/${targetId}/settings`);
            }}
            style={styles.heroGlassBtn}
            activeOpacity={0.8}
          >
            <Settings size={18} color={THEME.colors.text} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Fixed Docked Tab Bar (Pinned flush at HEADER_MIN_HEIGHT when scrolled past threshold) */}
      <Animated.View
        style={[
          styles.fixedTabBarContainer,
          {
            top: HEADER_MIN_HEIGHT,
            opacity: stickyTabOpacity,
            transform: [{ translateY: stickyTabTranslateY }],
          },
        ]}
      >
        {renderTabBar()}
      </Animated.View>

      {/* Floating Add Expense Action Button (Smooth spring fade & scale + app-launch burst) */}
      {!isArchived && (
        <Reanimated.View
          pointerEvents={activeTab === 'expenses' ? 'auto' : 'none'}
          style={[
            styles.fabContainer,
            { bottom: Math.max(insets.bottom, 16) + 16 },
            fabContainerAnimatedStyle,
          ]}
        >
          {/* Expanding emerald pulse aura on tap */}
          <Reanimated.View
            pointerEvents="none"
            style={[
              styles.fabPulseRing,
              { backgroundColor: currentAccent.primary },
              fabPulseRingAnimatedStyle,
            ]}
          />
          <TouchableOpacity
            ref={fabButtonRef}
            onLayout={onFabLayout}
            style={[styles.fab, { backgroundColor: currentAccent.primary, shadowColor: currentAccent.primary }]}
            onPress={handleAddExpense}
            activeOpacity={0.85}
          >
            <Reanimated.View style={fabIconAnimatedStyle}>
              <Plus size={22} color={THEME.colors.primaryForeground} strokeWidth={2.5} />
            </Reanimated.View>
          </TouchableOpacity>
        </Reanimated.View>
      )}

      {/* Change Cover Modal (Admin-configurable presets) */}
      <BottomSheetModal
        visible={isCoverModalOpen}
        onClose={() => setIsCoverModalOpen(false)}
        title="Change Group Cover"
        subtitle="Choose from admin-configured covers"
        maxHeight="65%"
      >
        <View style={styles.coverModalContent}>
          <View style={styles.coverGrid}>
            {coverOptions.map((url, idx) => {
              const isSelected = group?.coverImageUrl === url;
              return (
                <TouchableOpacity
                  key={`${url}-${idx}`}
                  style={[styles.coverGridItem, isSelected && [styles.coverGridItemSelected, { borderColor: currentAccent.primary }]]}
                  onPress={() => handleSelectCover(url)}
                  activeOpacity={0.8}
                  disabled={isUpdatingCover}
                  accessibilityLabel={`Cover preset ${idx + 1}`}
                  accessibilityRole="button"
                >
                  <Image source={{ uri: url }} style={styles.coverGridImage} />
                  {isSelected && (
                    <View style={styles.coverGridSelectedOverlay}>
                      <View style={[styles.coverGridCheckCircle, { backgroundColor: currentAccent.primary }]}>
                        <CheckCircle2 size={18} color="#FFFFFF" />
                      </View>
                    </View>
                  )}
                  <View style={styles.coverGridIndexBadge}>
                    <Text style={styles.coverGridIndexText}>{idx + 1}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </BottomSheetModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.textMuted,
    letterSpacing: 0.3,
  },
  loadingErrorText: {
    marginTop: 12,
    fontSize: 14,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  loadingErrorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primaryForeground,
  },
  backErrorBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.surfaceElevated,
  },
  backErrorBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.text,
  },

  // Collapsing Hero Header
  collapsingHeader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    elevation: 8,
    overflow: 'hidden',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingBottom: 10,
    backgroundColor: THEME.colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroVignette: {
    ...StyleSheet.absoluteFill,
    backgroundColor: THEME.colors.palette.black,
  },
  heroTopBarFixed: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 110,
    elevation: 10,
  },
  heroTopBar: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  collapsedTitleWrap: {
    flex: 1,
    paddingLeft: 10,
    paddingRight: 8,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  collapsedTitleTouch: {
    maxWidth: '100%',
    alignSelf: 'flex-start',
  },
  collapsedTitleText: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.colors.text,
    letterSpacing: -0.2,
    textAlign: 'left',
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  heroTopBarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroGlassBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0, 0, 0, 0.60)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    zIndex: 10,
  },
  heroGroupTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: THEME.colors.text,
    letterSpacing: -0.4,
    textShadowColor: 'rgba(0, 0, 0, 0.9)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 4,
  },
  heroGroupDescription: {
    fontSize: 11,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 2,
    textShadowColor: 'rgba(0, 0, 0, 0.85)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  heroActionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  archivedPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  archivedPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  heroAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: THEME.radius.lg,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 3,
  },
  heroAddBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.primaryForeground,
  },
  heroSettleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: THEME.radius.lg,
  },
  heroSettleBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text,
  },

  // Minimalist Stat Strip (Borderless Typographic Row)
  statStrip: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: THEME.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.hairline,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statDivider: {
    width: 1,
    height: 18,
    backgroundColor: THEME.colors.hairlineLight,
  },
  statLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: THEME.colors.textMuted,
    marginBottom: 2,
  },
  statValue: {
    fontSize: 13,
    fontWeight: '900',
    color: THEME.colors.text,
  },

  // In-Flow & Fixed Docked Tab Bar (100% Identical Styling & Sub-pixel Alignment)
  tabBarInFlowContainer: {
    backgroundColor: THEME.colors.background,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 10,
  },
  fixedTabBarContainer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 90,
    elevation: 6,
    backgroundColor: THEME.colors.background,
    paddingTop: 8,
    paddingBottom: 8,
    paddingHorizontal: 10,
    shadowColor: THEME.colors.palette.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
  },
  segmentedTabBar: {
    position: 'relative',
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface,
    padding: 3,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  activeTabPill: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 3,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.hairlineLight,
    shadowColor: THEME.colors.palette.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
    elevation: 2,
    zIndex: 1,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: THEME.radius.md,
    zIndex: 2,
  },
  tabText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
  tabTextActive: {
    color: THEME.colors.text,
    fontWeight: '700',
  },

  // Tab Content Stream
  tabSectionWrapper: {
    width: '100%',
    paddingHorizontal: 10,
  },

  // Content Scroll
  scrollContent: {
    paddingBottom: 100,
  },
  tabSection: {
    gap: 14,
  },
  activityFilterBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
    marginBottom: 6,
    marginTop: 2,
  },
  activityTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  activitySectionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: THEME.colors.text,
    letterSpacing: -0.2,
  },
  segmentedTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: 20,
    padding: 2.5,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  segmentBtn: {
    paddingHorizontal: 11,
    paddingVertical: 4.5,
    borderRadius: 16,
  },
  segmentBtnActive: {
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  segmentText: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: THEME.colors.primary,
    fontWeight: '700',
  },

  // Ledger Stream
  ledgerStream: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    overflow: 'hidden',
  },

  // Balances Tab & Redesigned Header
  balancesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 2,
    marginBottom: 2,
  },
  balancesTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  balancesSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text,
    letterSpacing: -0.2,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  switchLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  switchControl: {
    transform: Platform.OS === 'ios' ? [{ scaleX: 0.82 }, { scaleY: 0.82 }] : [],
  },

  // Normal Balances List (No-div Minimalist Layout)
  normalBalancesList: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  balanceMemberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  balanceMemberRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.07)',
  },
  balanceMemberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  balanceAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: THEME.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    overflow: 'hidden',
  },
  balanceAvatarInitial: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  balanceMemberNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  balanceMemberName: {
    fontSize: 14,
    fontWeight: '600',
    color: THEME.colors.text,
  },
  balanceMemberNameUser: {
    fontWeight: '700',
  },
  youBadge: {
    backgroundColor: 'rgba(28, 194, 159, 0.15)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  youBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: THEME.colors.primary,
    letterSpacing: 0.5,
  },
  balanceRightCol: {
    alignItems: 'flex-end',
    marginLeft: 10,
  },
  balanceOwedText: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.success,
  },
  balanceDebtorText: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.negative,
  },
  balanceSettledText: {
    fontSize: 13,
    fontWeight: '500',
    color: THEME.colors.textMuted,
  },

  // Simplified Settlement Plan
  simplifiedPlanList: {
    gap: 8,
  },
  simplifiedTransferCard: {
    backgroundColor: THEME.colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  transferFlowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  transferPartyCol: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  transferPartyColRight: {
    justifyContent: 'flex-end',
  },
  transferNameBadge: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  transferNameBadgeRight: {
    justifyContent: 'flex-end',
  },
  transferNameText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.text,
    flexShrink: 1,
  },
  transferCenterCol: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    minWidth: 68,
  },
  transferCenterAmount: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.colors.text,
    marginBottom: 2,
  },
  transferArrowPill: {
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Empty / Settled States
  settledStateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
    gap: 6,
  },
  settledIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  settledTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text,
    textAlign: 'center',
  },
  settledSubtitle: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    textAlign: 'center',
  },

  // Budget Tab
  sectionHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: THEME.colors.textMuted,
    marginBottom: 4,
  },
  // Activity Tab
  activityCard: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface,
    padding: 14,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    gap: 12,
  },
  activityIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: THEME.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityDetails: {
    flex: 1,
  },
  activityDescription: {
    fontSize: 13,
    color: THEME.colors.textSecondary,
    lineHeight: 18,
  },
  activityTime: {
    fontSize: 11,
    color: THEME.colors.textMuted,
    marginTop: 4,
  },
  diffBox: {
    backgroundColor: THEME.colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    borderRadius: THEME.radius.md,
    padding: 10,
    marginTop: 8,
    gap: 4,
  },
  diffUnchangedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  diffUnchangedText: {
    fontSize: 11,
    color: THEME.colors.primary,
    fontWeight: '700',
  },
  diffChangeText: {
    fontSize: 11,
    color: THEME.colors.textSecondary,
  },

  // Empty Container
  emptyContainer: {
    paddingVertical: 36,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text,
    marginTop: 6,
  },
  emptySubtitle: {
    fontSize: 12,
    color: THEME.colors.textMuted,
    textAlign: 'center',
  },

  // Progressive Loading & Completion
  progressiveLoaderContainer: {
    paddingVertical: 8,
  },
  endOfListFooter: {
    paddingVertical: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endOfListText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.textMuted,
    letterSpacing: 0.3,
  },

  // FAB
  fabContainer: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    zIndex: 95,
    elevation: 10,
  },
  fab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: THEME.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
  },
  fabPulseRing: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 26,
    backgroundColor: THEME.colors.primary,
    zIndex: -1,
  },
  heroCoverBadgeWrap: {
    position: 'absolute',
    right: 14,
    zIndex: 15,
  },
  heroCoverBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: THEME.radius.full,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: THEME.colors.palette.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.35,
    shadowRadius: 3,
    elevation: 3,
  },
  heroCoverBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  coverModalContent: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  coverGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    justifyContent: 'space-between',
  },
  coverGridItem: {
    width: '48%',
    aspectRatio: 16 / 9,
    borderRadius: THEME.radius.md,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    position: 'relative',
    backgroundColor: THEME.colors.surface,
  },
  coverGridItemSelected: {
    borderColor: THEME.colors.primary,
  },
  coverGridImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  coverGridSelectedOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(16, 185, 129, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverGridCheckCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: THEME.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: THEME.colors.palette.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 4,
  },
  coverGridIndexBadge: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  coverGridIndexText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
