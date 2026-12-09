import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  PanResponder,
  Keyboard,
  DimensionValue,
  StyleProp,
  ViewStyle,
  Platform,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  interpolate,
  withSpring,
  withTiming,
  cancelAnimation,
  runOnJS,
  Easing,
} from 'react-native-reanimated';

const OPEN_BACKDROP_DURATION_MS = 250;
const CLOSE_BACKDROP_DURATION_MS = 180;
const CLOSE_SHEET_DURATION_MS = 220;
const CLOSE_FALLBACK_TIMEOUT_MS = 280;
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { THEME } from '../../constants/theme';
import { haptics } from '../../services/haptics.service';
import { KeyboardAvoidingView, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';

export interface BottomSheetModalProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  maxHeight?: DimensionValue;
  containerStyle?: StyleProp<ViewStyle>;
  bodyStyle?: StyleProp<ViewStyle>;
  headerRight?: React.ReactNode;
  showHandle?: boolean;
  showCloseButton?: boolean;
  dismissible?: boolean;
  children: React.ReactNode;
}

export const BottomSheetModal = React.memo(function BottomSheetModal({
  visible,
  onClose,
  title,
  subtitle,
  maxHeight = '82%',
  containerStyle,
  bodyStyle,
  headerRight,
  showHandle = true,
  showCloseButton = true,
  dismissible = true,
  children,
}: BottomSheetModalProps) {
  const insets = useSafeAreaInsets();
  const { progress } = useReanimatedKeyboardAnimation();

  const [isModalOpen, setIsModalOpen] = useState(visible);
  const isModalOpenRef = useRef(false);
  const isClosingRef = useRef(false);
  const animationEpochRef = useRef(0);
  const closeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const backdropOpacity = useSharedValue(0);
  const translateY = useSharedValue(500);

  const clearCloseFallbackTimer = useCallback(() => {
    if (closeFallbackTimerRef.current) {
      clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearCloseFallbackTimer();
    };
  }, [clearCloseFallbackTimer]);

  const finalizeClose = useCallback(
    (epoch: number, callback?: () => void) => {
      if (animationEpochRef.current !== epoch) return;
      animationEpochRef.current += 1;
      clearCloseFallbackTimer();
      isClosingRef.current = false;
      isModalOpenRef.current = false;
      setIsModalOpen(false);
      callback?.();
    },
    [clearCloseFallbackTimer]
  );

  const animateOpen = useCallback(() => {
    animationEpochRef.current += 1;
    clearCloseFallbackTimer();
    cancelAnimation(backdropOpacity);
    cancelAnimation(translateY);
    isClosingRef.current = false;
    isModalOpenRef.current = true;
    setIsModalOpen(true);
    backdropOpacity.value = 0;
    translateY.value = 500;
    backdropOpacity.value = withTiming(1, {
      duration: OPEN_BACKDROP_DURATION_MS,
      easing: Easing.out(Easing.cubic),
    });
    translateY.value = withSpring(0, {
      damping: 28,
      stiffness: 280,
      mass: 0.8,
    });
  }, [backdropOpacity, translateY, clearCloseFallbackTimer]);

  const animateClose = useCallback(
    (callback?: () => void) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      const epoch = ++animationEpochRef.current;
      clearCloseFallbackTimer();
      Keyboard.dismiss();

      closeFallbackTimerRef.current = setTimeout(() => {
        finalizeClose(epoch, callback);
      }, CLOSE_FALLBACK_TIMEOUT_MS);

      backdropOpacity.value = withTiming(0, {
        duration: CLOSE_BACKDROP_DURATION_MS,
        easing: Easing.in(Easing.quad),
      });
      translateY.value = withTiming(
        550,
        {
          duration: CLOSE_SHEET_DURATION_MS,
          easing: Easing.in(Easing.cubic),
        },
        () => {
          runOnJS(finalizeClose)(epoch, callback);
        }
      );
    },
    [backdropOpacity, translateY, clearCloseFallbackTimer, finalizeClose]
  );

  const handleClose = useCallback(() => {
    if (!dismissible || isClosingRef.current) return;
    haptics.tap();
    animateClose(onClose);
  }, [dismissible, animateClose, onClose]);

  const handleNonDismissibleBack = useCallback(() => {}, []);

  useEffect(() => {
    if (visible) {
      if (!isModalOpenRef.current || isClosingRef.current) {
        animateOpen();
      }
    } else if (isModalOpenRef.current && !isClosingRef.current) {
      animateClose();
    }
  }, [visible, animateOpen, animateClose]);

  useEffect(() => {
    return () => {
      clearCloseFallbackTimer();
    };
  }, [clearCloseFallbackTimer]);

  // Dedicated PanResponder for drag handle (claims immediately on touch start)
  const handlePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => dismissible,
        onMoveShouldSetPanResponder: () => dismissible,
        onPanResponderMove: (_, gestureState) => {
          if (!dismissible || isClosingRef.current) return;
          if (gestureState.dy > 0) {
            translateY.value = gestureState.dy;
          }
        },
        onPanResponderRelease: (_, gestureState) => {
          if (!dismissible || isClosingRef.current) return;
          if (gestureState.dy > 60 || gestureState.vy > 0.5) {
            haptics.tap();
            animateClose(onClose);
          } else {
            translateY.value = withSpring(0, { damping: 24, stiffness: 260 });
          }
        },
        onPanResponderTerminate: () => {
          if (!isClosingRef.current) {
            translateY.value = withSpring(0, { damping: 24, stiffness: 260 });
          }
        },
      }),
    [dismissible, onClose, translateY, animateClose]
  );

  // PanResponder for header row (only claims on actual downward drag, letting taps reach buttons)
  const headerPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (!dismissible || isClosingRef.current) return false;
          return gestureState.dy > 5 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx) * 1.2;
        },
        onPanResponderMove: (_, gestureState) => {
          if (!dismissible || isClosingRef.current) return;
          if (gestureState.dy > 0) {
            translateY.value = gestureState.dy;
          }
        },
        onPanResponderRelease: (_, gestureState) => {
          if (!dismissible || isClosingRef.current) return;
          if (gestureState.dy > 60 || gestureState.vy > 0.5) {
            haptics.tap();
            animateClose(onClose);
          } else {
            translateY.value = withSpring(0, { damping: 24, stiffness: 260 });
          }
        },
        onPanResponderTerminate: () => {
          if (!isClosingRef.current) {
            translateY.value = withSpring(0, { damping: 24, stiffness: 260 });
          }
        },
      }),
    [dismissible, onClose, translateY, animateClose]
  );

  const animatedBackdropStyle = useAnimatedStyle(() => {
    // Soften backdrop as sheet is dragged down
    const dragDimFactor = interpolate(
      translateY.value,
      [0, 300],
      [1, 0.25],
      'clamp'
    );
    return {
      opacity: backdropOpacity.value * dragDimFactor,
    };
  });

  const animatedSheetStyle = useAnimatedStyle(() => {
    // Robust baseline to guarantee safe clearance above Android 3-button & gesture nav bars without excessive voids
    const closedPadding = insets.bottom > 0
      ? insets.bottom + 8
      : (Platform.OS === 'android' ? 18 : 14);
    const paddingBottom = interpolate(
      progress.value,
      [0, 1],
      [closedPadding, 12]
    );

    return {
      paddingBottom,
      transform: [{ translateY: Math.max(0, translateY.value) }],
    };
  });

  const modalVisible = isModalOpen || visible;
  if (!modalVisible) return null;

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={dismissible ? handleClose : handleNonDismissibleBack}
    >
      <View style={styles.modalOverlay}>
        {/* Full-screen backdrop touchable to dismiss — purely fades in/out across the entire screen */}
        <Animated.View
          style={[
            styles.backdrop,
            animatedBackdropStyle,
          ]}
        >
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={dismissible ? handleClose : undefined}
            disabled={!dismissible}
            accessibilityRole={dismissible ? 'button' : 'none'}
            accessibilityLabel={dismissible ? 'Dismiss sheet' : undefined}
          />
        </Animated.View>

        <KeyboardAvoidingView
          behavior="padding"
          keyboardVerticalOffset={0}
          pointerEvents="box-none"
          style={styles.keyboardWrap}
        >
          <Animated.View
            style={[
              styles.sheetContainer,
              {
                maxHeight,
              },
              animatedSheetStyle,
              containerStyle,
            ]}
          >
            {/* Top Handle Drag Area */}
            {showHandle && (
              <View {...handlePanResponder.panHandlers} style={styles.handleWrap}>
                <View style={styles.handleBar} />
              </View>
            )}

            {/* Header Row Drag Area */}
            {(title || showCloseButton || headerRight) && (
              <View {...headerPanResponder.panHandlers} style={styles.headerRow}>
                <View style={styles.titleCol}>
                  {Boolean(title) && <Text style={styles.sheetTitle}>{title}</Text>}
                  {Boolean(subtitle) && <Text style={styles.sheetSubtitle}>{subtitle}</Text>}
                </View>

                <View style={styles.actionsCol}>
                  {headerRight}
                  {showCloseButton && (
                    <TouchableOpacity
                      onPress={handleClose}
                      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                      style={styles.closeBtn}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel="Close"
                    >
                      <X size={18} color={THEME.colors.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}

            {/* Sheet Body Content */}
            <View style={[styles.bodyContent, bodyStyle]}>{children}</View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  keyboardWrap: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    maxHeight: '100%',
  },
  sheetContainer: {
    backgroundColor: THEME.colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.hairline,
    paddingHorizontal: 16,
    paddingTop: 8,
    overflow: 'hidden',
    flexShrink: 1,
  },
  handleWrap: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 8,
    marginBottom: 4,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: THEME.colors.hairline,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    paddingBottom: 10,
    gap: 12,
  },
  titleCol: {
    flex: 1,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: THEME.colors.text,
    letterSpacing: -0.2,
  },
  sheetSubtitle: {
    fontSize: 13,
    color: THEME.colors.textMuted,
    marginTop: 2,
    lineHeight: 18,
  },
  actionsCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.hairline,
  },
  bodyContent: {
    flexShrink: 1,
  },
});
