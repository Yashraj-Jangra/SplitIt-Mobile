import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  cancelAnimation,
  useReducedMotion,
  Easing,
} from 'react-native-reanimated';
import { THEME } from '../../constants/theme';

const SKELETON_MIN_OPACITY = 0.35;
const SKELETON_MAX_OPACITY = 0.8;
const SKELETON_STATIC_OPACITY = 0.55;
const SKELETON_PULSE_DURATION_MS = 750;

export function useSkeletonPulseStyle() {
  const reducedMotion = useReducedMotion();
  const opacity = useSharedValue(reducedMotion ? SKELETON_STATIC_OPACITY : SKELETON_MIN_OPACITY);

  useEffect(() => {
    if (reducedMotion) {
      cancelAnimation(opacity);
      opacity.value = SKELETON_STATIC_OPACITY;
      return;
    }

    opacity.value = withRepeat(
      withTiming(SKELETON_MAX_OPACITY, {
        duration: SKELETON_PULSE_DURATION_MS,
        easing: Easing.inOut(Easing.quad),
      }),
      -1,
      true
    );

    return () => {
      cancelAnimation(opacity);
    };
  }, [opacity, reducedMotion]);

  return useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));
}

export const ExpensesTabSkeleton = React.memo(function ExpensesTabSkeleton({ count = 4 }: { count?: number }) {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.ledgerStream}>
      {Array.from({ length: count }).map((_, index) => {
        const isLast = index === count - 1;
        return (
          <View key={index} style={[styles.ledgerRow, !isLast && styles.rowBorder]}>
            <Animated.View style={[styles.categoryGlyph, pulseStyle]} />
            <View style={styles.ledgerDetails}>
              <Animated.View style={[styles.titleLine, pulseStyle]} />
              <Animated.View style={[styles.subLine, pulseStyle]} />
            </View>
            <View style={styles.impactCol}>
              <Animated.View style={[styles.amountLine, pulseStyle]} />
              <Animated.View style={[styles.impactBadgeLine, pulseStyle]} />
            </View>
          </View>
        );
      })}
    </View>
  );
});

export const BalancesTabSkeleton = React.memo(function BalancesTabSkeleton() {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.tabSectionGap}>
      {/* Header Row Skeleton with Switch */}
      <View style={styles.balancesHeaderSkeleton}>
        <Animated.View style={[styles.balancesTitleSkeleton, pulseStyle]} />
        <Animated.View style={[styles.switchSkeleton, pulseStyle]} />
      </View>

      {/* Member Balances Rows Skeleton */}
      <View style={styles.balancesListSkeleton}>
        {[1, 2, 3, 4].map((idx) => (
          <View
            key={idx}
            style={[styles.balanceMemberRowSkeleton, idx < 4 && styles.balanceRowBorderSkeleton]}
          >
            <View style={styles.balanceMemberLeftSkeleton}>
              <Animated.View style={[styles.avatarCircle, pulseStyle]} />
              <Animated.View style={[styles.standingNameLine, pulseStyle]} />
            </View>
            <Animated.View style={[styles.standingAmountLine, pulseStyle]} />
          </View>
        ))}
      </View>
    </View>
  );
});

export const BudgetTabSkeleton = React.memo(function BudgetTabSkeleton() {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.tabSectionGap}>
      {/* Pacing Ring Card */}
      <View style={styles.budgetCard}>
        <View style={styles.ringPlaceholder}>
          <Animated.View style={[styles.ringInnerContent, pulseStyle]}>
            <View style={styles.ringPercentLine} />
            <View style={styles.ringSubLine} />
          </Animated.View>
        </View>
        <Animated.View style={[styles.allowancePillLine, pulseStyle]} />
      </View>

      {/* Category Allocations Card */}
      <View style={styles.categoryAllocationsCard}>
        <Animated.View style={[styles.sectionTitleLine, pulseStyle]} />
        {[1, 2, 3].map((idx) => (
          <View key={idx} style={styles.catRow}>
            <View style={styles.catLabelRow}>
              <Animated.View style={[styles.catNameLine, pulseStyle]} />
              <Animated.View style={[styles.catNumbersLine, pulseStyle]} />
            </View>
            <View style={styles.catBarBackground}>
              <Animated.View
                style={[
                  styles.catBarFill,
                  { width: `${40 + idx * 20}%` },
                  pulseStyle,
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
});

export const ActivityTabSkeleton = React.memo(function ActivityTabSkeleton() {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.activityList}>
      {[1, 2, 3, 4].map((idx) => {
        const isLast = idx === 4;
        return (
          <View key={idx} style={[styles.activityRow, !isLast && styles.rowBorder]}>
            <Animated.View style={[styles.activityIconCircle, pulseStyle]} />
            <View style={styles.activityTextCol}>
              <Animated.View style={[styles.activityEventLine, pulseStyle]} />
              <Animated.View style={[styles.activityTimeLine, pulseStyle]} />
            </View>
          </View>
        );
      })}
    </View>
  );
});

export const ActivityRowSkeleton = React.memo(function ActivityRowSkeleton({ count = 2 }: { count?: number }) {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.activityList}>
      {Array.from({ length: count }).map((_, idx) => {
        const isLast = idx === count - 1;
        return (
          <View key={idx} style={[styles.activityRow, !isLast && styles.rowBorder]}>
            <Animated.View style={[styles.activityIconCircle, pulseStyle]} />
            <View style={styles.activityTextCol}>
              <Animated.View style={[styles.activityEventLine, pulseStyle]} />
              <Animated.View style={[styles.activityTimeLine, pulseStyle]} />
            </View>
          </View>
        );
      })}
    </View>
  );
});

export const AnalysisTabSkeleton = React.memo(function AnalysisTabSkeleton() {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.tabSectionGap}>
      <View style={styles.analysisKpiRow}>
        {[1, 2, 3].map((idx) => (
          <View key={idx} style={styles.analysisKpiCard}>
            <Animated.View style={[styles.kpiLabelLine, pulseStyle]} />
            <Animated.View style={[styles.kpiValueLine, pulseStyle]} />
          </View>
        ))}
      </View>

      <View style={styles.categoryAllocationsCard}>
        <Animated.View style={[styles.sectionTitleLine, pulseStyle]} />
        {[1, 2, 3].map((idx) => (
          <View key={idx} style={styles.catRow}>
            <View style={styles.catLabelRow}>
              <Animated.View style={[styles.catNameLine, pulseStyle]} />
              <Animated.View style={[styles.catNumbersLine, pulseStyle]} />
            </View>
            <View style={styles.catBarBackground}>
              <Animated.View
                style={[
                  styles.catBarFill,
                  { width: `${65 - idx * 15}%` },
                  pulseStyle,
                ]}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
});

export const GroupTabSkeleton = React.memo(function GroupTabSkeleton({
  tab,
}: {
  tab: 'expenses' | 'balances' | 'budget' | 'activity' | 'analysis';
}) {
  const pulseStyle = useSkeletonPulseStyle();

  switch (tab) {
    case 'expenses':
      return <ExpensesTabSkeleton count={4} />;
    case 'balances':
      return <BalancesTabSkeleton />;
    case 'budget':
      return <BudgetTabSkeleton />;
    case 'activity':
      return (
        <View style={styles.tabSectionGap}>
          <View style={styles.activityFilterBarSkeleton}>
            <View style={styles.activityTitleRow}>
              <Animated.View style={[styles.iconSquareSmall, pulseStyle]} />
              <Animated.View style={[styles.activityTitleLine, pulseStyle]} />
            </View>
          </View>
          <View style={styles.activityCard}>
            <ActivityTabSkeleton />
          </View>
        </View>
      );
    case 'analysis':
      return <AnalysisTabSkeleton />;
    default:
      return <ExpensesTabSkeleton count={4} />;
  }
});

const styles = StyleSheet.create({
  tabSectionGap: {
    gap: 14,
  },
  ledgerStream: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    paddingHorizontal: 12,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.hairline,
  },
  categoryGlyph: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  ledgerDetails: {
    flex: 1,
  },
  titleLine: {
    width: 140,
    height: 14,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  subLine: {
    width: 95,
    height: 10,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    marginTop: 6,
  },
  impactCol: {
    alignItems: 'flex-end',
  },
  amountLine: {
    width: 58,
    height: 14,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  impactBadgeLine: {
    width: 44,
    height: 10,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    marginTop: 6,
  },

  // Balances
  balancesHeaderSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 2,
  },
  balancesTitleSkeleton: {
    width: 120,
    height: 16,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  switchSkeleton: {
    width: 80,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  balancesListSkeleton: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  balanceMemberRowSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  balanceRowBorderSkeleton: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.07)',
  },
  balanceMemberLeftSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  standingNameLine: {
    width: 100,
    height: 13,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  standingAmountLine: {
    width: 60,
    height: 14,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  iconSquareSmall: {
    width: 16,
    height: 16,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  sectionTitleLine: {
    width: 120,
    height: 10,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: 4,
  },

  // Budget
  budgetCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    padding: 22,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    alignItems: 'center',
  },
  ringPlaceholder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 8,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringInnerContent: {
    alignItems: 'center',
    gap: 6,
  },
  ringPercentLine: {
    width: 46,
    height: 20,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  ringSubLine: {
    width: 56,
    height: 8,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  allowancePillLine: {
    width: 180,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    marginTop: 16,
  },
  categoryAllocationsCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    gap: 14,
  },
  catRow: {
    gap: 6,
  },
  catLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  catNameLine: {
    width: 80,
    height: 12,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  catNumbersLine: {
    width: 90,
    height: 10,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  catBarBackground: {
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  catBarFill: {
    height: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 3,
  },

  // Activity
  activityFilterBarSkeleton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    marginBottom: 2,
    marginTop: 2,
  },
  activityTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  activityTitleLine: {
    width: 90,
    height: 15,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  activityCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    overflow: 'hidden',
  },
  activityList: {
    backgroundColor: THEME.colors.surface,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  activityIconCircle: {
    width: 24,
    height: 24,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  activityTextCol: {
    flex: 1,
    gap: 5,
  },
  activityEventLine: {
    width: '78%',
    height: 12,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
  },
  activityTimeLine: {
    width: 50,
    height: 9,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  analysisKpiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  analysisKpiCard: {
    flex: 1,
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    gap: 6,
  },
  kpiLabelLine: {
    width: 48,
    height: 10,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  kpiValueLine: {
    width: 64,
    height: 16,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
});
