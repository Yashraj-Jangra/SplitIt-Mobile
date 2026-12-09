import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  cancelAnimation,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WifiOff, Check } from 'lucide-react-native';
import { useNetwork } from '../../contexts/network.context';
import { THEME } from '../../constants/theme';

const RECONNECT_BANNER_DURATION_MS = 2500;
const SLIDE_OFF_Y = -60;

export function OfflineBanner() {
  const insets = useSafeAreaInsets();
  const { isOnline } = useNetwork();
  const reduceMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [justReconnected, setJustReconnected] = useState(false);

  const translateY = useSharedValue(SLIDE_OFF_Y);
  const opacity = useSharedValue(0);
  const prevOnlineRef = useRef(isOnline);
  const reconnectHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBannerTimers = () => {
    if (reconnectHoldTimerRef.current) {
      clearTimeout(reconnectHoldTimerRef.current);
      reconnectHoldTimerRef.current = null;
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    const wasOffline = !prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    clearBannerTimers();

    if (!isOnline) {
      cancelAnimation(translateY);
      cancelAnimation(opacity);
      setVisible(true);
      setJustReconnected(false);
      translateY.value = reduceMotion ? 0 : withSpring(0, THEME.animation.spring.snappy);
      opacity.value = reduceMotion ? 1 : withTiming(1, { duration: THEME.animation.timing.fast });
    } else if (wasOffline) {
      setVisible(true);
      setJustReconnected(true);
      reconnectHoldTimerRef.current = setTimeout(() => {
        if (reduceMotion) {
          translateY.value = SLIDE_OFF_Y;
          opacity.value = 0;
          setVisible(false);
          setJustReconnected(false);
        } else {
          translateY.value = withTiming(SLIDE_OFF_Y, { duration: THEME.animation.timing.normal });
          opacity.value = withTiming(0, { duration: THEME.animation.timing.fast });
          hideTimerRef.current = setTimeout(() => {
            setVisible(false);
            setJustReconnected(false);
          }, THEME.animation.timing.normal);
        }
      }, RECONNECT_BANNER_DURATION_MS);
    } else {
      setVisible(false);
    }

    return clearBannerTimers;
  }, [isOnline, opacity, reduceMotion, translateY]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ translateY: translateY.value }],
      opacity: opacity.value,
    };
  });

  if (!visible) return null;

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        { top: insets.top + 8 },
        animatedStyle,
      ]}
    >
      <View style={[styles.pill, justReconnected && styles.pillOnline]}>
        {justReconnected ? (
          <>
            <Check size={13} color={THEME.colors.success} strokeWidth={2.5} />
            <Text style={[styles.text, styles.textOnline]}>Back online · Syncing</Text>
          </>
        ) : (
          <>
            <WifiOff size={13} color={THEME.colors.critical} strokeWidth={2.2} />
            <Text style={styles.text}>Offline Mode · Read Only</Text>
          </>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 52,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 9999,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.xs + 2,
    paddingHorizontal: THEME.spacing.md - 2,
    paddingVertical: THEME.spacing.xs + 2,
    borderRadius: THEME.radius.xl,
    backgroundColor: THEME.colors.skeleton.card,
    borderWidth: 1,
    borderColor: THEME.colors.borderSubtle,
    shadowColor: THEME.colors.palette.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  pillOnline: {
    borderColor: THEME.colors.successBorder,
    backgroundColor: THEME.colors.successSubtle,
  },
  text: {
    fontSize: THEME.typography.size.caption,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
    letterSpacing: -0.2,
  },
  textOnline: {
    color: THEME.colors.successLight,
  },
});
