import React, { useState, useMemo, useCallback, useRef, useEffect, useId } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  LayoutChangeEvent,
} from 'react-native';
import Svg, { Path, Defs, LinearGradient, Stop, Line, Circle } from 'react-native-svg';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { THEME } from '../../constants/theme';
import { useAppTheme } from '../../contexts/theme.context';
import { useCurrency } from '../../contexts/currency.context';
import { haptics } from '../../services/haptics.service';

export interface TimelineDataPoint {
  label: string;
  amount: number;
  fullDate?: string;
}

export interface SpendingTimelineChartProps {
  data: TimelineDataPoint[];
  frequency: 'daily' | 'weekly' | 'monthly';
  onChangeFrequency: (freq: 'daily' | 'weekly' | 'monthly') => void;
  height?: number;
  title?: string;
  onScrubbingChange?: (isScrubbing: boolean) => void;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];

    const cp1x = p0.x + (p1.x - p0.x) / 2;
    const cp1y = p0.y;
    const cp2x = p0.x + (p1.x - p0.x) / 2;
    const cp2y = p1.y;

    path += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)} ${cp2x.toFixed(1)} ${cp2y.toFixed(1)} ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  return path;
}

export const SpendingTimelineChart: React.FC<SpendingTimelineChartProps> = React.memo(({
  data,
  frequency,
  onChangeFrequency,
  height = 175,
  title = 'SPENDING OVER TIME',
  onScrubbingChange,
}) => {
  const { currentAccent } = useAppTheme();
  const { formatCurrency } = useCurrency();
  const rawId = useId();
  const gradientId = `spendingGradient_${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [chartWidth, setChartWidth] = useState<number>(340);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSelectedIndex(null);
  }, [data, frequency]);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    if (w > 0) setChartWidth(w);
  }, []);

  const safeData = useMemo(
    () =>
      data.map((d) => ({
        ...d,
        amount: Number.isFinite(d.amount) ? Math.max(0, d.amount) : 0,
      })),
    [data]
  );

  const totalSpend = useMemo(() => {
    return safeData.reduce((sum, d) => sum + d.amount, 0);
  }, [safeData]);

  const maxAmount = useMemo(() => {
    const max = safeData.reduce((acc, d) => (d.amount > acc ? d.amount : acc), 0);
    return max > 0 ? max : 1;
  }, [safeData]);

  // Chart bounds & padding
  const paddingLeft = 14;
  const paddingRight = 14;
  const paddingTop = 24;
  const paddingBottom = 30;
  const plotWidth = Math.max(chartWidth - paddingLeft - paddingRight, 10);
  const plotHeight = Math.max(height - paddingTop - paddingBottom, 10);

  // Map data to SVG coordinates
  const coordinates = useMemo(() => {
    if (safeData.length === 0) return [];

    const stepX = safeData.length > 1 ? plotWidth / (safeData.length - 1) : 0;

    return safeData.map((d, index) => {
      const x = paddingLeft + (safeData.length === 1 ? plotWidth / 2 : index * stepX);
      const normalizedY = d.amount / maxAmount;
      const y = paddingTop + plotHeight - normalizedY * plotHeight;
      return { x, y, data: d };
    });
  }, [safeData, plotWidth, plotHeight, maxAmount, paddingLeft, paddingTop]);

  const sampledXLabels = useMemo(() => {
    const n = coordinates.length;
    if (n === 0) return [];
    if (n <= 5) return coordinates;
    const indices = new Set<number>();
    const maxTicks = 5;
    for (let k = 0; k < maxTicks; k++) {
      indices.add(Math.round((k * (n - 1)) / (maxTicks - 1)));
    }
    return Array.from(indices)
      .sort((a, b) => a - b)
      .map((idx) => coordinates[idx]);
  }, [coordinates]);

  const strokePath = useMemo(() => {
    if (coordinates.length === 0) return '';
    return buildSmoothPath(coordinates);
  }, [coordinates]);

  const areaPath = useMemo(() => {
    if (coordinates.length === 0) return '';
    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    const baselineY = paddingTop + plotHeight;

    const smoothLine = buildSmoothPath(coordinates);
    return `${smoothLine} L ${last.x.toFixed(1)} ${baselineY} L ${first.x.toFixed(1)} ${baselineY} Z`;
  }, [coordinates, paddingTop, plotHeight]);

  // Touch Scrubber Handler — Clamped horizontally across plot width
  const handleTouchX = useCallback(
    (rawX: number) => {
      if (coordinates.length === 0) return;
      const clampedX = Math.max(paddingLeft, Math.min(chartWidth - paddingRight, rawX));

      let closestIdx = 0;
      let minDistance = Infinity;

      coordinates.forEach((pt, idx) => {
        const dist = Math.abs(pt.x - clampedX);
        if (dist < minDistance) {
          minDistance = dist;
          closestIdx = idx;
        }
      });

      if (closestIdx !== selectedIndex) {
        haptics.chartScrub();
        setSelectedIndex(closestIdx);
      }
    },
    [coordinates, selectedIndex, paddingLeft, chartWidth, paddingRight]
  );

  const scheduleAutoDismiss = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = setTimeout(() => {
      setSelectedIndex(null);
    }, 6000);
  }, []);

  const handleScrubStart = useCallback(
    (rawX: number) => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
      onScrubbingChange?.(true);
      handleTouchX(rawX);
    },
    [onScrubbingChange, handleTouchX]
  );

  const handleScrubEnd = useCallback(() => {
    onScrubbingChange?.(false);
    scheduleAutoDismiss();
  }, [onScrubbingChange, scheduleAutoDismiss]);

  const timelineGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-14, 14])
      .onBegin((e) => {
        'worklet';
        runOnJS(handleScrubStart)(e.x);
      })
      .onUpdate((e) => {
        'worklet';
        runOnJS(handleTouchX)(e.x);
      })
      .onFinalize(() => {
        'worklet';
        runOnJS(handleScrubEnd)();
      });

    const tap = Gesture.Tap().onEnd((e) => {
      'worklet';
      runOnJS(handleTouchX)(e.x);
      runOnJS(scheduleAutoDismiss)();
    });

    return Gesture.Race(pan, tap);
  }, [handleScrubStart, handleTouchX, handleScrubEnd, scheduleAutoDismiss]);

  const selectedPoint = selectedIndex !== null && coordinates[selectedIndex] ? coordinates[selectedIndex] : null;
  const singleRestingPoint = coordinates.length === 1 && !selectedPoint ? coordinates[0] : null;

  return (
    <View style={styles.container}>
      {/* Chart Section Header */}
      <View style={styles.headerRow}>
        <View>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionTotal}>
            {formatCurrency(selectedPoint ? selectedPoint.data.amount : totalSpend, { decimals: 0 })}
            <Text style={styles.sectionSub}>
              {selectedPoint ? ` on ${selectedPoint.data.fullDate || selectedPoint.data.label}` : ' in period'}
            </Text>
          </Text>
        </View>

        {/* Frequency Toggle Pills */}
        <View style={styles.freqPillTrack}>
          <TouchableOpacity
            style={[styles.freqPill, frequency === 'daily' && [styles.freqPillActive, { backgroundColor: currentAccent.primary }]]}
            onPress={() => {
              haptics.tap();
              setSelectedIndex(null);
              onChangeFrequency('daily');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.freqText, frequency === 'daily' && styles.freqTextActive]}>Days</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.freqPill, frequency === 'weekly' && [styles.freqPillActive, { backgroundColor: currentAccent.primary }]]}
            onPress={() => {
              haptics.tap();
              setSelectedIndex(null);
              onChangeFrequency('weekly');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.freqText, frequency === 'weekly' && styles.freqTextActive]}>Weeks</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.freqPill, frequency === 'monthly' && [styles.freqPillActive, { backgroundColor: currentAccent.primary }]]}
            onPress={() => {
              haptics.tap();
              setSelectedIndex(null);
              onChangeFrequency('monthly');
            }}
            activeOpacity={0.7}
          >
            <Text style={[styles.freqText, frequency === 'monthly' && styles.freqTextActive]}>Months</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* SVG Canvas Area */}
      <GestureDetector gesture={timelineGesture}>
        <View style={[styles.chartCanvasWrap, { height }]} onLayout={onLayout}>
          {coordinates.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>No spending timeline in selected range</Text>
            </View>
          ) : (
            <Svg width={chartWidth} height={height} pointerEvents="none">
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor={currentAccent.primary} stopOpacity={0.35} />
                <Stop offset="80%" stopColor={currentAccent.primary} stopOpacity={0.03} />
                <Stop offset="100%" stopColor={currentAccent.primary} stopOpacity={0.0} />
              </LinearGradient>
            </Defs>

            {/* Horizontal Guide Lines */}
            <Line
              x1={paddingLeft}
              y1={paddingTop}
              x2={chartWidth - paddingRight}
              y2={paddingTop}
              stroke="rgba(255, 255, 255, 0.05)"
              strokeDasharray="4 4"
            />
            <Line
              x1={paddingLeft}
              y1={paddingTop + plotHeight / 2}
              x2={chartWidth - paddingRight}
              y2={paddingTop + plotHeight / 2}
              stroke="rgba(255, 255, 255, 0.05)"
              strokeDasharray="4 4"
            />
            <Line
              x1={paddingLeft}
              y1={paddingTop + plotHeight}
              x2={chartWidth - paddingRight}
              y2={paddingTop + plotHeight}
              stroke="rgba(255, 255, 255, 0.08)"
            />

            {/* Gradient Fill under curve */}
            {areaPath ? <Path d={areaPath} fill={`url(#${gradientId})`} /> : null}

            {/* Main Bezier Stroke */}
            {strokePath ? (
              <Path
                d={strokePath}
                fill="none"
                stroke={currentAccent.primary}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {/* Single-Point Visible Anchor */}
            {singleRestingPoint && (
              <>
                <Line
                  x1={paddingLeft}
                  y1={singleRestingPoint.y}
                  x2={chartWidth - paddingRight}
                  y2={singleRestingPoint.y}
                  stroke={currentAccent.primary}
                  strokeOpacity={0.28}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
                <Circle
                  cx={singleRestingPoint.x}
                  cy={singleRestingPoint.y}
                  r={8}
                  fill={currentAccent.primary}
                  fillOpacity={0.22}
                />
                <Circle
                  cx={singleRestingPoint.x}
                  cy={singleRestingPoint.y}
                  r={4.5}
                  fill="#FFFFFF"
                  stroke={currentAccent.primary}
                  strokeWidth={2.5}
                />
              </>
            )}

            {/* Scrubber vertical line & indicator dot */}
            {selectedPoint && (
              <>
                <Line
                  x1={selectedPoint.x}
                  y1={paddingTop}
                  x2={selectedPoint.x}
                  y2={paddingTop + plotHeight}
                  stroke={currentAccent.primary}
                  strokeWidth={1.5}
                  strokeDasharray="3 3"
                />
                <Circle
                  cx={selectedPoint.x}
                  cy={selectedPoint.y}
                  r={5}
                  fill="#FFFFFF"
                  stroke={currentAccent.primary}
                  strokeWidth={2.5}
                />
              </>
            )}
          </Svg>
        )}

        {/* X-Axis Date Labels Row */}
        {sampledXLabels.length > 0 && (
          <View
            style={[
              styles.xAxisRow,
              sampledXLabels.length === 1 && styles.xAxisRowSingle,
            ]}
            pointerEvents="none"
          >
            {sampledXLabels.map((pt, i) => (
              <Text key={`${pt.data.label}_${i}`} style={styles.xAxisLabel} numberOfLines={1}>
                {pt.data.label}
              </Text>
            ))}
          </View>
        )}
        </View>
      </GestureDetector>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.xl,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
    paddingVertical: 14,
    paddingHorizontal: 14,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.textMuted,
    letterSpacing: 0.6,
  },
  sectionTotal: {
    fontSize: 18,
    fontWeight: '900',
    color: THEME.colors.text,
    letterSpacing: -0.4,
    marginTop: 2,
  },
  sectionSub: {
    fontSize: 11,
    fontWeight: '500',
    color: THEME.colors.textMuted,
  },
  freqPillTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: 16,
    padding: 2,
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  freqPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 14,
  },
  freqPillActive: {},
  freqText: {
    fontSize: 10,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
  freqTextActive: {
    color: THEME.colors.primaryForeground,
    fontWeight: '800',
  },
  chartCanvasWrap: {
    width: '100%',
    position: 'relative',
    justifyContent: 'center',
  },
  xAxisRow: {
    position: 'absolute',
    bottom: 2,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  xAxisRowSingle: {
    justifyContent: 'center',
  },
  xAxisLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
  },
  emptyText: {
    fontSize: 12,
    fontWeight: '500',
    color: THEME.colors.textMuted,
  },
});
