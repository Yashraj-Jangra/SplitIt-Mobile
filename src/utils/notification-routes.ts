const ALLOWED_ROUTE_ROOTS = new Set([
  '(tabs)',
  'groups',
  'expenses',
  'settlements',
  'analysis',
  'support',
  'notifications',
  'settings',
  'settle',
  'ai',
  'info',
  'legal',
]);

/**
 * Validates and normalizes an internal push-notification or deep-link route.
 * Rejects external/arbitrary URLs (`http://evil.com`, `javascript:`, protocol-relative `//`)
 * and normalizes legacy `'/(tabs)/analysis'` paths to `'/analysis'`.
 */
export function sanitizeInternalAppRoute(
  rawUrl: unknown,
  allowedBaseUrl?: string
): string | null {
  if (typeof rawUrl !== 'string') return null;
  let candidate = rawUrl.trim();
  if (!candidate) return null;

  if (allowedBaseUrl && candidate.startsWith(allowedBaseUrl)) {
    candidate = candidate.slice(allowedBaseUrl.length) || '/';
  } else if (candidate.startsWith('splitit://')) {
    candidate = `/${candidate.slice('splitit://'.length).replace(/^\/+/, '')}`;
  }

  // Must start with a single leading slash (block protocol-relative '//', http:, javascript:, etc.)
  if (!candidate.startsWith('/') || candidate.startsWith('//')) {
    return null;
  }

  // Normalize legacy non-existent tab route
  if (candidate === '/(tabs)/analysis' || candidate.startsWith('/(tabs)/analysis?')) {
    candidate = candidate.replace('/(tabs)/analysis', '/analysis');
  }

  const [pathOnly] = candidate.split(/[?#]/);
  if (pathOnly === '/') return '/';

  const firstSegment = pathOnly.split('/').filter(Boolean)[0];
  if (!firstSegment || !ALLOWED_ROUTE_ROOTS.has(firstSegment)) {
    return null;
  }

  return candidate;
}

export function resolveNotificationRouteFromData(
  data: Record<string, unknown> | null | undefined,
  allowedBaseUrl?: string
): string | null {
  if (!data || typeof data !== 'object') return null;
  const { type, groupId, expenseId, settlementId, ticketId, url, tab } = data;

  const safeUrl = sanitizeInternalAppRoute(url, allowedBaseUrl);
  if (safeUrl) {
    return safeUrl;
  }

  const gId = typeof groupId === 'string' && groupId ? encodeURIComponent(groupId) : '';
  const eId = typeof expenseId === 'string' && expenseId ? encodeURIComponent(expenseId) : '';
  const sId =
    typeof settlementId === 'string' && settlementId ? encodeURIComponent(settlementId) : '';
  const tId = typeof ticketId === 'string' && ticketId ? encodeURIComponent(ticketId) : '';

  if ((type === 'expense_deleted' || type === 'settlement_deleted') && gId) {
    return `/groups/${gId}`;
  }
  if (eId && gId) {
    return `/expenses/${eId}?groupId=${gId}`;
  }
  if (sId && gId) {
    return `/settlements/${sId}?groupId=${gId}`;
  }
  if (tab === 'budget' && gId) {
    return `/groups/${gId}?tab=budget`;
  }
  if (type === 'budget_alert' || type === 'budget_exceeded' || type === 'budget_updated') {
    if (gId) return `/groups/${gId}?tab=budget`;
  }
  if (type === 'monthly_summary') {
    return '/analysis';
  }
  if (tId || type === 'support_reply') {
    return tId ? `/support/${tId}` : '/support';
  }
  if (gId) {
    return `/groups/${gId}`;
  }
  if (type === 'broadcast_announcement' || type === 'broadcast_critical') {
    return '/notifications';
  }
  return null;
}
