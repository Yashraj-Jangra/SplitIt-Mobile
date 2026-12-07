import Constants from 'expo-constants';
import { appEventEmitter } from './event-emitter';

export const PRODUCTION_API_URL = 'https://split.cvweb.qzz.io';

export function resolveApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (
    envUrl &&
    !envUrl.includes('localhost') &&
    !envUrl.includes('127.0.0.1') &&
    !envUrl.includes('10.0.2.2')
  ) {
    return envUrl;
  }

  const extraUrl = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)?.apiUrl;
  if (
    extraUrl &&
    typeof extraUrl === 'string' &&
    !extraUrl.includes('localhost') &&
    !extraUrl.includes('127.0.0.1') &&
    !extraUrl.includes('10.0.2.2')
  ) {
    return extraUrl;
  }
  return PRODUCTION_API_URL;
}

export const API_BASE_URL = resolveApiBaseUrl();

let _lastUnauthorizedEmitAt = 0;
let _lastUnauthorizedToken: string | null = null;
const UNAUTHORIZED_EMIT_COOLDOWN_MS = 5000;

/**
 * Emits a debounced `auth_expired` event when an authenticated request returns HTTP 401
 * with a non-empty token, allowing AuthContext to clear stale sessions safely.
 */
export function notifyUnauthorizedIfNeeded(status: number, tokenUsed?: string | null): void {
  if (status !== 401 || !tokenUsed) return;
  const now = Date.now();
  if (_lastUnauthorizedToken === tokenUsed && now - _lastUnauthorizedEmitAt < UNAUTHORIZED_EMIT_COOLDOWN_MS) {
    return;
  }
  _lastUnauthorizedToken = tokenUsed;
  _lastUnauthorizedEmitAt = now;
  appEventEmitter.emit('data-changed', {
    type: 'auth_expired',
    authToken: tokenUsed,
  });
}

/**
 * Builds headers for Better-Auth and backend API requests with required Origin,
 * Referer, and session cookie headers to avoid 403 MISSING_OR_NULL_ORIGIN or
 * unauthorized session rejections on HTTPS production servers.
 */
export function getAuthenticatedHeaders(
  token?: string | null,
  extra?: Record<string, string>
): Record<string, string> {
  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'Origin': API_BASE_URL,
    'Referer': `${API_BASE_URL}/`,
    ...extra,
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    // Send both cookie variants: standard and __Secure- for HTTPS environments
    headers['Cookie'] = `__Secure-better-auth.session_token=${token}; better-auth.session_token=${token}`;
  }

  return headers;
}
