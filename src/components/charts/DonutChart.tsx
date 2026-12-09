import React, { useCallback, useEffect, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { G, Circle, Text as SvgText } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { THEME } from '../../constants/theme';
import { haptics } from '../../services/haptics.service';

export interface DonutSlice {
  id: string;
  label: string;
  value: number;
  color: string;
  percentage?: number;
}

export interface DonutChartProps {
  slices: DonutSlice[];
  size?: number;
  strokeWidth?: number;
  centerValue?: string;
  centerLabel?: string;
  selectedSliceId?: string | null;
  onSelectSlice?: (slice: DonutSlice | null) => void;
  onScrubbingChange?: (isScrubbing: boolean) => void;
}

export const DonutChart: React.FC<DonutChartProps> = React.memo(({
  slices,
  size = 130,
  strokeWidth = 18,
  centerValue,
  centerLabel,
  selectedSliceId,
  onSelectSlice,
  onScrubbingChange,
}) => {
  const center = size / 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const validSlices = useMemo(() => slices.filter((s) => s.value > 0), [slices]);
  const totalValue = useMemo(
    () => validSlices.reduce((sum, s) => sum + s.value, 0),
    [validSlices]
  );

  // Reset stale slice selection when slice dataset changes
  useEffect(() => {
    if (selectedSliceId && !validSlices.some((s) => s.id === selectedSliceId)) {
      onSelectSlice?.(null);
    }
  }, [validSlices, selectedSliceId, onSelectSlice]);

  // Calculate angles & dash arrays unconditionally before early returns (Rules of Hooks)
  const renderedSlices = useMemo(() => {
    if (totalValue <= 0 || validSlices.length === 0) return [];
    let accumulatedPercent = 0;
    const isSingle = validSlices.length === 1;
    return validSlices.map((slice) => {
      const fraction = slice.value / totalValue;
      const startFraction = accumulatedPercent;
      const endFraction = accumulatedPercent + fraction;
      const rawDash = fraction * circumference;
      const gap = !isSingle && rawDash > 3 ? 1.5 : 0;
      const strokeDash = isSingle || fraction >= 0.9999 ? circumference : Math.max(1, rawDash - gap);
      const strokeOffset = -accumulatedPercent * circumference;
      accumulatedPercent += fraction;

      return {
        ...slice,
        fraction,
        startFraction,
        endFraction,
        strokeDash,
        strokeOffset,
        isSingle: isSingle || fraction >= 0.9999,
        isSelected: selectedSliceId === slice.id,
      };
    });
  }, [validSlices, totalValue, circumference, selectedSliceId]);

  const handleTouchCoords = useCallback(
    (locationX: number, locationY: number, isTap = false) => {
      if (renderedSlices.length === 0) return;
      const dx = locationX - center;
      const dy = locationY - center;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Dead center tap toggles/deselects
      if (distance < radius - strokeWidth) {
        if (isTap && selectedSliceId) {
          haptics.chartScrub();
          onSelectSlice?.(null);
        }
        return;
      }

      // Calculate angle from 12 o'clock clockwise in [0, 2π)
      let angle = Math.atan2(dy, dx) + Math.PI / 2;
      if (angle < 0) {
        angle += 2 * Math.PI;
      }
      const fraction = angle / (2 * Math.PI);

      const targetSlice =
        renderedSlices.find((s) => fraction >= s.startFraction && fraction < s.endFraction) ||
        renderedSlices[renderedSlices.length - 1];

      if (targetSlice && targetSlice.id !== selectedSliceId) {
        haptics.chartScrub();
        onSelectSlice?.(targetSlice);
      } else if (isTap && targetSlice && targetSlice.id === selectedSliceId) {
        haptics.chartScrub();
        onSelectSlice?.(null);
      }
    },
    [renderedSlices, center, radius, strokeWidth, selectedSliceId, onSelectSlice]
  );

  const notifyScrubbing = useCallback(
    (active: boolean) => {
      onScrubbingChange?.(active);
    },
    [onScrubbingChange]
  );

  const chartGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .minDistance(4)
      .onBegin(() => {
        'worklet';
        runOnJS(notifyScrubbing)(true);
      })
      .onStart((e) => {
        'worklet';
        runOnJS(handleTouchCoords)(e.x, e.y, false);
      })
      .onUpdate((e) => {
        'worklet';
        runOnJS(handleTouchCoords)(e.x, e.y, false);
      })
      .onFinalize(() => {
        'worklet';
        runOnJS(notifyScrubbing)(false);
      });

    const tap = Gesture.Tap().onEnd((e) => {
      'worklet';
      runOnJS(handleTouchCoords)(e.x, e.y, true);
    });

    return Gesture.Race(pan, tap);
  }, [handleTouchCoords, notifyScrubbing]);

  const containerStyle = useMemo(
    () => [styles.container, { width: size, height: size }],
    [size]
  );

  // If no data, render an empty ring
  if (totalValue === 0 || validSlices.length === 0) {
    return (
      <View style={containerStyle}>
        <Svg width={size} height={size} pointerEvents="none">
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={THEME.colors.border}
            strokeWidth={strokeWidth}
            fill="none"
          />
          <SvgText
            x={center}
            y={center - 2}
            textAnchor="middle"
            alignmentBaseline="central"
            fill={THEME.colors.textMuted}
            fontSize="11"
            fontWeight="600"
          >
            No Spend
          </SvgText>
        </Svg>
      </View>
    );
  }

  return (
    <GestureDetector gesture={chartGesture}>
      <View style={containerStyle}>
        <Svg width={size} height={size} pointerEvents="none">
          {/* Background track circle */}
          <Circle
            cx={center}
            cy={center}
            r={radius}
            stroke={THEME.colors.hairline}
            strokeWidth={strokeWidth}
            fill="none"
          />

          {/* Rotated group so arcs begin at 12 o'clock */}
          <G rotation="-90" origin={`${center}, ${center}`}>
            {renderedSlices.map((slice) => (
              <Circle
                key={slice.id}
                cx={center}
                cy={center}
                r={radius}
                stroke={slice.color}
                strokeWidth={slice.isSelected ? strokeWidth + 3 : strokeWidth}
                strokeDasharray={
                  slice.isSingle ? `${circumference} 0` : `${slice.strokeDash} ${circumference}`
                }
                strokeDashoffset={slice.strokeOffset}
                strokeLinecap="butt"
                fill="none"
              />
            ))}
          </G>

        {/* Center Labels */}
        {centerValue && (
          <SvgText
            x={center}
            y={centerLabel ? center - 6 : center}
            textAnchor="middle"
            alignmentBaseline="central"
            fill={THEME.colors.text}
            fontSize={centerValue.length > 7 ? '12' : '14'}
            fontWeight="800"
          >
            {centerValue}
          </SvgText>
        )}

        {centerLabel && (
          <SvgText
            x={center}
            y={center + 11}
            textAnchor="middle"
            alignmentBaseline="central"
            fill={THEME.colors.textMuted}
            fontSize="9"
            fontWeight="700"
            letterSpacing={0.4}
          >
            {centerLabel.toUpperCase()}
          </SvgText>
        )}
      </Svg>
      </View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
