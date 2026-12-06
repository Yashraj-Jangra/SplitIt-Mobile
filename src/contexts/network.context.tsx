import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { Alert } from 'react-native';
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { haptics } from '../services/haptics.service';

interface NetworkContextValue {
  isOnline: boolean;
  connectionType: string;
  isInternetReachable: boolean | null;
  requireOnline: (actionName?: string) => boolean;
}

const NetworkContext = createContext<NetworkContextValue>({
  isOnline: true,
  connectionType: 'unknown',
  isInternetReachable: true,
  requireOnline: () => true,
});

export function NetworkProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(true);
  const [connectionType, setConnectionType] = useState('unknown');
  const [isInternetReachable, setIsInternetReachable] = useState<boolean | null>(true);

  useEffect(() => {
    // Initial fetch
    NetInfo.fetch().then((state: NetInfoState) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      setIsOnline(online);
      setConnectionType(state.type || 'unknown');
      setIsInternetReachable(state.isInternetReachable);
    });

    // Event listener
    const unsubscribe = NetInfo.addEventListener((state: NetInfoState) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      setIsOnline(online);
      setConnectionType(state.type || 'unknown');
      setIsInternetReachable(state.isInternetReachable);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  /**
   * Action guard: Prompts the user with an alert and haptic feedback
   * if they attempt a server mutation while offline.
   * Returns true if online, false if offline.
   */
  const requireOnline = useCallback(
    (actionName: string = 'modify records') => {
      if (!isOnline) {
        haptics.networkDown();
        Alert.alert(
          'Offline Mode',
          `You are currently offline. Please reconnect to the internet to ${actionName}.`,
          [{ text: 'OK', style: 'default' }]
        );
        return false;
      }
      return true;
    },
    [isOnline]
  );

  const contextValue = useMemo<NetworkContextValue>(
    () => ({
      isOnline,
      connectionType,
      isInternetReachable,
      requireOnline,
    }),
    [isOnline, connectionType, isInternetReachable, requireOnline]
  );

  return (
    <NetworkContext.Provider value={contextValue}>
      {children}
    </NetworkContext.Provider>
  );
}

export function useNetwork() {
  return useContext(NetworkContext);
}
