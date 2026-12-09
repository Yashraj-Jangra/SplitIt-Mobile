import React, { useEffect } from 'react';
import { View, ViewStyle, StyleProp } from 'react-native';
import Svg, { Path, Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
  cancelAnimation,
  useReducedMotion,
} from 'react-native-reanimated';
import { useAppTheme } from '../../contexts/theme.context';

export interface QuantumLogoProps {
  size?: number;
  color?: string;
  glowColor?: string;
  useGradient?: boolean;
  spinning?: boolean;
  spinDuration?: number;
  style?: StyleProp<ViewStyle>;
}

export interface QuantumSpinnerProps {
  size?: 'small' | 'large' | number;
  color?: string;
  glowColor?: string;
  spinDuration?: number;
  style?: StyleProp<ViewStyle>;
}

function QuantumLogoBase({
  size = 32,
  color,
  glowColor,
  useGradient = false,
  style,
}: Omit<QuantumLogoProps, 'spinning' | 'spinDuration'>) {
  const { currentAccent } = useAppTheme();
  const effectiveColor = color || currentAccent.primary;

  return (
    <View style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
        {/* Orbit Arc 1: Top-left & Bottom-right arc segments (exact 1:1 replica of web Icons.Logo) */}
        <Path
          d="M50 2.5C23.79 2.5 2.5 23.79 2.5 50C2.5 76.21 23.79 97.5 50 97.5C76.21 97.5 97.5 76.21 97.5 50"
          stroke={effectiveColor}
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="44.77 179.07"
          strokeDashoffset={33.58}
        />

        {/* Orbit Arc 2: Top-right arc segment (exact 1:1 replica of web Icons.Logo) */}
        <Path
          d="M50 2.5C76.21 2.5 97.5 23.79 97.5 50C97.5 76.21 76.21 97.5 50 97.5"
          stroke={effectiveColor}
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="29.85 119.38"
          strokeDashoffset={-22.38}
        />

        {/* Nucleus Core: 10px radius with 50% opacity, 5px radius solid (exact web Icons.Logo) */}
        <Circle cx={50} cy={50} r={10} fill={effectiveColor} opacity={0.5} />
        <Circle cx={50} cy={50} r={5} fill={effectiveColor} />
      </Svg>
    </View>
  );
}

function QuantumLogoRotating({
  size = 32,
  color,
  glowColor,
  useGradient = false,
  spinDuration = 1000,
  style,
}: QuantumLogoProps) {
  const { currentAccent } = useAppTheme();
  const effectiveColor = color || currentAccent.primary;
  const reduceMotion = useReducedMotion();
  const rotation = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(rotation);
      rotation.value = 0;
      return;
    }
    rotation.value = withRepeat(
      withTiming(360, {
        duration: spinDuration,
        easing: Easing.linear,
      }),
      -1,
      false
    );
    return () => {
      cancelAnimation(rotation);
    };
  }, [reduceMotion, rotation, spinDuration]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  return (
    <Animated.View style={[{ width: size, height: size }, animatedStyle, style]}>
      <QuantumLogoBase
        size={size}
        color={effectiveColor}
        glowColor={glowColor}
        useGradient={useGradient}
      />
    </Animated.View>
  );
}

/**
 * SplitIt Quantum Atomic Logo (Vector Component)
 * Exact mathematical arc replica matching website's Icons.Logo & Icons.AppLogo
 * Rendered with hardware acceleration via react-native-svg and react-native-reanimated.
 */
export function QuantumLogo({
  size = 32,
  color,
  glowColor,
  useGradient = false,
  spinning = false,
  spinDuration = 1000,
  style,
}: QuantumLogoProps) {
  const { currentAccent } = useAppTheme();
  const effectiveColor = color || currentAccent.primary;

  if (spinning) {
    return (
      <QuantumLogoRotating
        size={size}
        color={effectiveColor}
        glowColor={glowColor}
        useGradient={useGradient}
        spinDuration={spinDuration}
        style={style}
      />
    );
  }

  return (
    <QuantumLogoBase
      size={size}
      color={effectiveColor}
      glowColor={glowColor}
      useGradient={useGradient}
      style={style}
    />
  );
}

/**
 * SplitIt Branded Spinner
 * Flagship spinner using QuantumLogo with 360-degree linear rotation matching the web app.
 */
export function QuantumSpinner({
  size = 'small',
  color,
  glowColor,
  spinDuration = 1000,
  style,
}: QuantumSpinnerProps) {
  const { currentAccent } = useAppTheme();
  const effectiveColor = color || currentAccent.primary;

  const numericSize =
    typeof size === 'number'
      ? size
      : size === 'large'
        ? 36
        : 18;

  return (
    <QuantumLogo
      size={numericSize}
      color={effectiveColor}
      glowColor={glowColor}
      spinning
      spinDuration={spinDuration}
      style={style}
    />
  );
}

/**
 * Circular brand emblem badge image for embedding inside UPI QR codes
 */
export const BRAND_QR_BADGE = require('../../../assets/brand/logo-badge.png');
