import React from 'react';
import { View, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';
import { THEME } from '../../constants/theme';
import { useSkeletonPulseStyle } from './GroupTabSkeleton';

export const SplitBreakdownSkeleton = React.memo(function SplitBreakdownSkeleton({ count = 3 }: { count?: number }) {
  const pulseStyle = useSkeletonPulseStyle();

  return (
    <View style={styles.container}>
      {Array.from({ length: count }).map((_, index) => (
        <View key={index} style={styles.row}>
          <Animated.View style={[styles.avatar, pulseStyle]} />
          <View style={styles.textCol}>
            <Animated.View style={[styles.nameLine, pulseStyle]} />
            <Animated.View style={[styles.subLine, pulseStyle]} />
          </View>
          <Animated.View style={[styles.amountPill, pulseStyle]} />
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    paddingVertical: THEME.spacing.xs,
    gap: THEME.spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: THEME.spacing.xs + 2,
    paddingHorizontal: THEME.spacing.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.colors.skeleton.highlight,
  },
  textCol: {
    flex: 1,
    marginLeft: THEME.spacing.md,
    gap: THEME.spacing.xs + 2,
  },
  nameLine: {
    width: '45%',
    height: 13,
    borderRadius: THEME.radius.xs,
    backgroundColor: THEME.colors.skeleton.highlight,
  },
  subLine: {
    width: '30%',
    height: 10,
    borderRadius: THEME.radius.xs - 1,
    backgroundColor: THEME.colors.skeleton.base,
  },
  amountPill: {
    width: 64,
    height: 20,
    borderRadius: THEME.radius.md - 2,
    backgroundColor: THEME.colors.skeleton.highlight,
  },
});
