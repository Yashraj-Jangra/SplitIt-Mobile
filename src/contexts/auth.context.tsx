import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { authService, AuthUser, AuthResponse } from '../services/auth.service';
import { groupService } from '../services/group.service';
import { expenseService } from '../services/expense.service';
import { balanceService } from '../services/balance.service';
import { notificationService } from '../services/notification.service';
import { settlementService } from '../services/settlement.service';
import { supportService } from '../services/support.service';
import { demoService } from '../services/demo.service';
import { storageService } from '../services/storage.service';
import { appEventEmitter } from '../services/event-emitter';

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  signInWithEmail: (email: string, password: string) => Promise<AuthResponse>;
  signUpWithEmail: (name: string, email: string, password: string) => Promise<AuthResponse>;
  signInWithGoogle: () => Promise<AuthResponse>;
  signOut: () => Promise<void>;
  updateUserProfile: (updates: Partial<AuthUser>) => Promise<AuthUser | null>;
  refreshUser: () => Promise<void>;
}

function isSameAuthUser(a: AuthUser | null, b: AuthUser): boolean {
  if (!a) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.firstName === b.firstName &&
    a.lastName === b.lastName &&
    a.username === b.username &&
    a.email === b.email &&
    a.avatarUrl === b.avatarUrl &&
    a.role === b.role &&
    a.upiId === b.upiId &&
    a.mobileNumber === b.mobileNumber &&
    a.countryCode === b.countryCode
  );
}

const defaultAuthContext: AuthContextType = {
  user: null,
  isLoading: true,
  signInWithEmail: async (email, password) => authService.signInWithEmail(email, password),
  signUpWithEmail: async (name, email, password) => authService.signUpWithEmail(name, email, password),
  signInWithGoogle: async () => authService.signInWithGoogle(),
  signOut: async () => authService.clearSession(),
  updateUserProfile: async (updates) => authService.updateUserProfile(updates),
  refreshUser: async () => { },
};

const AuthContext = createContext<AuthContextType>(defaultAuthContext);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const isMountedRef = useRef(true);
  // Incremented on every sign-in, sign-up, and sign-out so stale async profile fetches cannot write across accounts
  const sessionEpochRef = useRef(0);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearAllAppData = useCallback(async () => {
    // 1. Wipe all user-scoped caches from persistent storage
    await storageService.clearAllUserData();

    // 2. Clear all in-memory service singletons and memory maps
    groupService.clearCache();
    expenseService.clearCache({ clearComments: true });
    balanceService.clearCache();
    notificationService.clearCache();
    notificationService.stopLiveSync();
    settlementService.clearCache({ clearComments: true });
    supportService.clearCache();
    demoService.clearCache();
  }, []);

  const syncRemoteProfile = useCallback((token: string | undefined, expectedEpoch: number) => {
    authService
      .fetchUserProfile(token)
      .then((remote) => {
        if (remote && isMountedRef.current && sessionEpochRef.current === expectedEpoch) {
          setUser((prev) => (isSameAuthUser(prev, remote) ? prev : remote));
          demoService.preloadDismissedState(remote.id).catch(() => { });
        }
      })
      .catch(() => { });
  }, []);

  const refreshUser = useCallback(async () => {
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }

    const epoch = sessionEpochRef.current;
    let task: Promise<void> | null = null;
    task = (async () => {
      try {
        const token = await authService.getToken();
        if (!token || sessionEpochRef.current !== epoch) {
          return;
        }
        const cached = await authService.getCachedUser();
        if (!cached || !isMountedRef.current || sessionEpochRef.current !== epoch) {
          return;
        }
        setUser((prev) => (isSameAuthUser(prev, cached) ? prev : cached));

        const remote = await authService.fetchUserProfile(token);
        if (remote && isMountedRef.current && sessionEpochRef.current === epoch) {
          setUser((prev) => (isSameAuthUser(prev, remote) ? prev : remote));
        }
      } catch {
        // safe fallback
      } finally {
        if (inFlightRefreshRef.current === task) {
          inFlightRefreshRef.current = null;
        }
      }
    })();

    inFlightRefreshRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    const initialEpoch = sessionEpochRef.current;
    // Check for existing session in Keychain/Keystore
    const rehydrateAuth = async () => {
      try {
        const token = await authService.getToken();
        if (token && isMountedRef.current && sessionEpochRef.current === initialEpoch) {
          const cachedUser = await authService.getCachedUser();
          if (cachedUser && isMountedRef.current && sessionEpochRef.current === initialEpoch) {
            setUser(cachedUser);
            demoService.preloadDismissedState(cachedUser.id).catch(() => { });
          }
          // Fetch authoritative profile with upiId in background
          syncRemoteProfile(token, initialEpoch);
        }
      } catch {
        // Rehydration fallback
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    };

    rehydrateAuth();
  }, [syncRemoteProfile]);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<AuthResponse> => {
    const epoch = ++sessionEpochRef.current;
    inFlightRefreshRef.current = null;
    await clearAllAppData();
    const res = await authService.signInWithEmail(email, password);
    if (res.success && res.user && isMountedRef.current && sessionEpochRef.current === epoch) {
      setUser(res.user);
      demoService.preloadDismissedState(res.user.id).catch(() => { });
      syncRemoteProfile(res.token, epoch);
    }
    return res;
  }, [clearAllAppData, syncRemoteProfile]);

  const signUpWithEmail = useCallback(async (name: string, email: string, password: string): Promise<AuthResponse> => {
    const epoch = ++sessionEpochRef.current;
    inFlightRefreshRef.current = null;
    await clearAllAppData();
    const res = await authService.signUpWithEmail(name, email, password);
    if (res.success && res.user && isMountedRef.current && sessionEpochRef.current === epoch) {
      setUser(res.user);
      demoService.preloadDismissedState(res.user.id).catch(() => { });
      syncRemoteProfile(res.token, epoch);
    }
    return res;
  }, [clearAllAppData, syncRemoteProfile]);

  const signInWithGoogle = useCallback(async (): Promise<AuthResponse> => {
    const epoch = ++sessionEpochRef.current;
    inFlightRefreshRef.current = null;
    await clearAllAppData();
    const res = await authService.signInWithGoogle();
    if (res.success && res.user && isMountedRef.current && sessionEpochRef.current === epoch) {
      setUser(res.user);
      demoService.preloadDismissedState(res.user.id).catch(() => { });
      syncRemoteProfile(res.token, epoch);
    }
    return res;
  }, [clearAllAppData, syncRemoteProfile]);

  const signOut = useCallback(async () => {
    sessionEpochRef.current += 1;
    inFlightRefreshRef.current = null;
    // 1. Immediately reset React context user state
    setUser(null);

    // 2. Notify all active screens to clear their local in-memory lists
    appEventEmitter.emit('data-changed', { type: 'auth_logout' });

    // 3. Wipe persistent storage, SecureStore, and backend session concurrently
    await Promise.allSettled([
      clearAllAppData(),
      authService.clearSession(),
    ]);
  }, [clearAllAppData]);

  useEffect(() => {
    const unsubscribe = appEventEmitter.on('data-changed', async (event) => {
      if (event?.type !== 'auth_expired') return;
      const activeToken = await authService.getToken().catch(() => null);
      if (!activeToken) return;
      if (event.authToken && activeToken !== event.authToken) return;
      await signOut();
    });
    return unsubscribe;
  }, [signOut]);

  const updateUserProfile = useCallback(async (updates: Partial<AuthUser>): Promise<AuthUser | null> => {
    const epoch = sessionEpochRef.current;
    const updated = await authService.updateUserProfile(updates);
    if (updated && isMountedRef.current && sessionEpochRef.current === epoch) {
      setUser(updated);
    }
    return updated;
  }, []);

  const contextValue = useMemo<AuthContextType>(
    () => ({
      user,
      isLoading,
      signInWithEmail,
      signUpWithEmail,
      signInWithGoogle,
      signOut,
      updateUserProfile,
      refreshUser,
    }),
    [user, isLoading, signInWithEmail, signUpWithEmail, signInWithGoogle, signOut, updateUserProfile, refreshUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const ctx = useContext(AuthContext);
  return ctx || defaultAuthContext;
};
