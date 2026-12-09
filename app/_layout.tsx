import { Stack, useRouter, useSegments, usePathname, ThemeProvider, DarkTheme, Theme, ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StyleSheet, View, Text, Platform } from 'react-native';
import { enableFreeze } from 'react-native-screens';
import { THEME } from '../src/constants/theme';
import { QuantumLogo } from '../src/components/brand/QuantumLogo';
import { AuthProvider, useAuth } from '../src/contexts/auth.context';
import { NetworkProvider } from '../src/contexts/network.context';
import { HapticsProvider } from '../src/contexts/haptics.context';
import { CurrencyProvider } from '../src/contexts/currency.context';
import { AppThemeProvider, useAppTheme } from '../src/contexts/theme.context';
import { OfflineBanner } from '../src/components/common/OfflineBanner';
import { ErrorBoundary as AppErrorBoundary, ErrorFallbackView } from '../src/components/common/ErrorBoundary';
import { notificationService } from '../src/services/notification.service';
import { useAppSync } from '../src/hooks/useAppSync';
import { useEffect, useMemo, useRef, useCallback } from 'react';

// Expo Router route error boundary export
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <ErrorFallbackView error={error} onRetry={retry} />;
}

// Disarm react-freeze global suspense unmounts so background screens never suspend with null fallback
enableFreeze(false);

function NavigationGate() {
  useAppSync();
  const { user, isLoading } = useAuth();
  const { currentAccent } = useAppTheme();
  const segments = useSegments();
  const pathname = usePathname();
  const router = useRouter();

  const splitItNavTheme = useMemo<Theme>(() => ({
    ...DarkTheme,
    colors: {
      ...DarkTheme.colors,
      primary: currentAccent.primary,
      background: THEME.colors.background,
      card: THEME.colors.background,
      border: THEME.colors.hairline,
      text: THEME.colors.text,
    },
  }), [currentAccent]);

  const routerRef = useRef(router);
  routerRef.current = router;
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const isAuthReady = !isLoading && Boolean(user?.id);
  const isAuthReadyRef = useRef(isAuthReady);
  isAuthReadyRef.current = isAuthReady;
  const pendingNotificationRouteRef = useRef<string | null>(null);
  const didCheckColdStartRef = useRef(false);
  const lastNavigatedRouteRef = useRef<{ route: string; timestamp: number }>({ route: '', timestamp: 0 });

  const navigateFromNotification = useCallback((targetRoute: string) => {
    if (!isAuthReadyRef.current) {
      pendingNotificationRouteRef.current = targetRoute;
      return;
    }

    const now = Date.now();
    // Throttle duplicate navigation attempts within 800ms
    if (
      lastNavigatedRouteRef.current.route === targetRoute &&
      now - lastNavigatedRouteRef.current.timestamp < 800
    ) {
      return;
    }
    lastNavigatedRouteRef.current = { route: targetRoute, timestamp: now };

    const currentPath = pathnameRef.current;
    const targetBase = targetRoute.split('?')[0];
    const currentBase = currentPath?.split('?')[0];

    // If user is already on the exact target screen, do not stack a duplicate!
    if (currentBase && targetBase && currentBase === targetBase) {
      if (targetRoute.includes('?')) {
        routerRef.current.replace(targetRoute as any);
      }
      return;
    }

    routerRef.current.push(targetRoute as any);
  }, []);

  useEffect(() => {
    notificationService.initNotifications();

    // Proactively prompt for notification permission on initial install/launch if undetermined
    notificationService.getPermissionStatus().then((status) => {
      if (status.status === 'undetermined' && status.canAskAgain) {
        notificationService.requestPermission().catch(() => {});
      }
    }).catch(() => {});

    const sub = notificationService.setupResponseListener(navigateFromNotification);
    return () => {
      sub?.remove?.();
    };
  }, [navigateFromNotification]);

  useEffect(() => {
    if (isLoading || !user?.id) return;

    notificationService.registerForPushNotifications().catch(() => {});
    if (!didCheckColdStartRef.current) {
      didCheckColdStartRef.current = true;
      notificationService.checkColdStartNotification(navigateFromNotification);
    }
  }, [isLoading, user?.id, navigateFromNotification]);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!user && !inAuthGroup) {
      pendingNotificationRouteRef.current = null;
      router.replace('/(auth)/login');
    } else if (user && inAuthGroup) {
      router.replace('/(tabs)');
    } else if (user && pendingNotificationRouteRef.current) {
      const pendingRoute = pendingNotificationRouteRef.current;
      pendingNotificationRouteRef.current = null;
      requestAnimationFrame(() => {
        navigateFromNotification(pendingRoute);
      });
    }
  }, [user, isLoading, segments, router, navigateFromNotification]);

  return (
    <ThemeProvider value={splitItNavTheme}>
      <View style={styles.navContainer} collapsable={false}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: THEME.colors.background },
            animation: 'default',
            gestureEnabled: true,
            fullScreenGestureEnabled: Platform.OS === 'ios',
            freezeOnBlur: false,
          }}
        >
          <Stack.Screen name="(auth)" options={{ animation: 'fade' }} />
          <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
          <Stack.Screen name="groups/[id]/index" />
          <Stack.Screen name="groups/[id]/settings" />
          <Stack.Screen
            name="expenses/new"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen name="expenses/[id]" />
          <Stack.Screen
            name="groups/new"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen name="groups/[id]/search" />
          <Stack.Screen
            name="settle/new"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen
            name="settle/qr"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen name="settlements/[id]" />
          <Stack.Screen name="analysis/index" />
          <Stack.Screen
            name="ai/chat"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
              gestureDirection: 'vertical',
            }}
          />
          <Stack.Screen
            name="ai/scanner"
            options={{
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen name="notifications/index" />
          <Stack.Screen name="notifications/preferences" />
          <Stack.Screen name="support/index" />
          <Stack.Screen
            name="support/new"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen name="support/[id]" />
          <Stack.Screen name="legal/privacy" />
          <Stack.Screen name="legal/terms" />
          <Stack.Screen
            name="legal/delete-account"
            options={{
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
          <Stack.Screen name="settings/account" />
          <Stack.Screen name="settings/preferences" />
          <Stack.Screen name="settings/appearance" />
          <Stack.Screen name="settings/security" />
          <Stack.Screen name="settings/payment" />
          <Stack.Screen name="settings/my-qr" />
          <Stack.Screen name="info/about" />
        </Stack>

        {isLoading && (
          <View style={[StyleSheet.absoluteFill, styles.loadingContainer]} pointerEvents="auto">
            <QuantumLogo size={96} spinning />
            <Text style={styles.loadingTitle}>SplitIt</Text>
          </View>
        )}
      </View>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AppErrorBoundary>
      <GestureHandlerRootView style={styles.container}>
        <SafeAreaProvider>
          <KeyboardProvider statusBarTranslucent navigationBarTranslucent>
          <StatusBar style="light" />
          <HapticsProvider>
            <NetworkProvider>
              <AuthProvider>
                <CurrencyProvider>
                  <AppThemeProvider>
                    <OfflineBanner />
                    <NavigationGate />
                  </AppThemeProvider>
                </CurrencyProvider>
              </AuthProvider>
            </NetworkProvider>
          </HapticsProvider>
        </KeyboardProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </AppErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  navContainer: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: THEME.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: THEME.colors.text,
    letterSpacing: -0.5,
    marginTop: 16,
  },
});
