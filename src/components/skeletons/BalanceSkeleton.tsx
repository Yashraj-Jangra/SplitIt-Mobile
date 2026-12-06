import React from 'react';
import { View, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { THEME } from '../../constants/theme';
import { useSkeletonPulseStyle } from './GroupTabSkeleton';

export const BalanceSkeleton = React.memo(function BalanceSkeleton() {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.card}>
      <Animated.View style={[styles.labelLine, pulseStyle]} />
      <Animated.View style={[styles.heroAmount, pulseStyle]} />
      <View style={styles.pillRow}>
        <Animated.View style={[styles.pill, pulseStyle]} />
        <Animated.View style={[styles.pill, pulseStyle]} />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    padding: THEME.spacing.xl,
    borderRadius: THEME.radius.xl,
    backgroundColor: THEME.colors.skeleton.card,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    alignItems: 'center',
    gap: THEME.spacing.md,
  },
  labelLine: {
    width: 90,
    height: 12,
    borderRadius: THEME.radius.xs,
    backgroundColor: THEME.colors.skeleton.highlight,
  },
  heroAmount: {
    width: 160,
    height: 38,
    borderRadius: THEME.radius.md - 2,
    backgroundColor: THEME.colors.skeleton.highlight,
  },
  pillRow: {
    flexDirection: 'row',
    gap: THEME.spacing.lg,
    marginTop: THEME.spacing.sm,
  },
  pill: {
    width: 100,
    height: 24,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.skeleton.base,
  },
});
