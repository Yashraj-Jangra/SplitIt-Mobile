import { safeValidDate } from './date-utils';

export interface NormalizedDetailPayer {
  userId: string;
  name: string;
  avatarUrl?: string;
  amount: number;
}

export interface NormalizedDetailParticipant {
  userId: string;
  name: string;
  avatarUrl?: string;
  amountOwed: number;
  isCurrentUser: boolean;
  shares?: number;
  percentage?: number;
}

export function resolveNormalizedPersonName(
  rawObj: any,
  userId: string,
  currentUserId: string
): string {
  if (rawObj?.user?.firstName) {
    return `${rawObj.user.firstName} ${rawObj.user.lastName || ''}`.trim();
  }
  const candidate = rawObj?.user?.name ?? rawObj?.name;
  if (
    typeof candidate === 'string' &&
    candidate.trim() !== '' &&
    candidate.trim().toLowerCase() !== 'undefined' &&
    candidate.trim().toLowerCase() !== 'null'
  ) {
    return candidate.trim();
  }
  return userId && userId === currentUserId ? 'You' : 'Member';
}

export function normalizeDetailPayers(
  rawPayers: any[] | undefined,
  currentUserId: string
): NormalizedDetailPayer[] {
  if (!Array.isArray(rawPayers)) return [];
  return rawPayers.map((p: any) => {
    const uid = p?.user?.uid || p?.user?.id || p?.userId || p?.id || '';
    const amount =
      typeof p?.amount === 'number' && !isNaN(p.amount) ? p.amount : Number(p?.amount || 0);
    return {
      userId: uid,
      name: resolveNormalizedPersonName(p, uid, currentUserId),
      avatarUrl: p?.user?.avatarUrl || p?.avatarUrl,
      amount,
    };
  });
}

export function normalizeDetailParticipants(
  rawParticipants: any[] | undefined,
  currentUserId: string
): NormalizedDetailParticipant[] {
  if (!Array.isArray(rawParticipants)) return [];
  return rawParticipants.map((p: any) => {
    const uid = p?.user?.uid || p?.user?.id || p?.userId || p?.id || '';
    const amountOwed =
      typeof p?.amountOwed === 'number' && !isNaN(p.amountOwed)
        ? p.amountOwed
        : Number(p?.amountOwed || 0);
    const rawShares = p?.shares ?? p?.share;
    const shares =
      typeof rawShares === 'number' && !isNaN(rawShares)
        ? rawShares
        : rawShares !== undefined && rawShares !== null && !isNaN(Number(rawShares))
        ? Number(rawShares)
        : undefined;
    const percentage =
      typeof p?.percentage === 'number' && !isNaN(p.percentage)
        ? p.percentage
        : p?.percentage !== undefined && p?.percentage !== null && !isNaN(Number(p.percentage))
        ? Number(p.percentage)
        : undefined;

    return {
      userId: uid,
      name: resolveNormalizedPersonName(p, uid, currentUserId),
      avatarUrl: p?.user?.avatarUrl || p?.avatarUrl,
      amountOwed,
      isCurrentUser: Boolean(uid && uid === currentUserId),
      ...(shares !== undefined ? { shares } : {}),
      ...(percentage !== undefined ? { percentage } : {}),
    };
  });
}

export function buildSummaryExpenseDetail(params: {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
  amount: number;
  currency?: string;
  date: string;
  rawDate?: string;
  splitType?: string;
  notes?: string;
  receiptImageUrl?: string;
  category: { master: string; sub: string };
  paidById?: string;
  paidByName?: string;
  rawPayers?: any[];
  rawParticipants?: any[];
  currentUserId: string;
  currencySymbol?: string;
}) {
  const payers = normalizeDetailPayers(params.rawPayers, params.currentUserId);
  const participants = normalizeDetailParticipants(params.rawParticipants, params.currentUserId);
  const resolvedPaidById = params.paidById || payers[0]?.userId || '';
  const resolvedPaidByName = params.paidByName || payers[0]?.name || 'Member';
  const validRawDate = safeValidDate(params.rawDate).toISOString();
  const sym = params.currencySymbol || '₹';

  return {
    id: params.id,
    groupId: params.groupId,
    groupName: params.groupName,
    title: params.title,
    amount: params.amount,
    currency: params.currency || 'INR',
    date: params.date,
    rawDate: validRawDate,
    category: params.category,
    splitType: params.splitType || 'equally',
    notes: params.notes,
    receiptImageUrl: params.receiptImageUrl,
    paidById: resolvedPaidById,
    paidByName: resolvedPaidByName,
    payers,
    participants,
    creator: {
      id: resolvedPaidById,
      name: resolvedPaidByName,
    },
    logs: [
      {
        id: `log_init_${params.id}`,
        type: 'expense_created',
        actorName: resolvedPaidByName,
        timestamp: params.date,
        timeAgo: params.date,
        description: `Created this expense for ${sym}${Number(params.amount || 0).toFixed(2)}`,
      },
    ],
  };
}

/**
 * Resolves the signed-in user's personal expense share (what they consumed / owe),
 * distinct from `yourShare` which stores net lent/owed balance impact (`|paid - owed|`).
 */
export function resolvePersonalExpenseShare(
  item: {
    amount?: number;
    yourOwed?: number;
    yourShare?: number;
    yourImpact?: 'get' | 'owe' | 'none';
    userShareStatus?: string;
    paidByName?: string;
    participants?: any[];
  },
  currentUserId?: string
): number {
  if (typeof item.yourOwed === 'number' && Number.isFinite(item.yourOwed)) {
    return Math.max(0, item.yourOwed);
  }
  if (currentUserId && Array.isArray(item.participants) && item.participants.length > 0) {
    const myOwed = item.participants
      .filter((p: any) => (p?.user?.uid || p?.user?.id || p?.userId || p?.id) === currentUserId)
      .reduce((sum: number, p: any) => sum + (Number(p?.amountOwed) || 0), 0);
    return Math.max(0, myOwed);
  }
  if (item.yourImpact === 'owe') {
    return Math.max(0, Number(item.yourShare) || 0);
  }
  if (item.yourImpact === 'get') {
    const amt = Number(item.amount) || 0;
    const share = Number(item.yourShare) || 0;
    return Math.max(0, parseFloat((amt - share).toFixed(2)));
  }
  if (item.userShareStatus === 'no_balance' && item.paidByName === 'You') {
    return Math.max(0, Number(item.amount) || 0);
  }
  return 0;
}

/**
 * Sanitizes pasted or typed currency input cleanly to max 2 decimals and 10 integer digits:
 * - Strips thousands commas when a decimal point is already present ("1,250.50" -> "1250.50")
 * - Converts decimal commas when no dot is present ("12,50" -> "12.50")
 * - Collapses extra decimal points while keeping strict 2-decimal precision ("12.34.56" -> "12.34")
 */
export function sanitizeCurrencyAmountInput(val: string): string {
  if (!val) return '';
  let cleaned = val.trim();

  if (cleaned.includes('.')) {
    cleaned = cleaned.replace(/,/g, '');
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  cleaned = cleaned.replace(/[^0-9.]/g, '');

  if (cleaned.startsWith('.')) {
    cleaned = '0' + cleaned;
  }

  const dotIndex = cleaned.indexOf('.');
  if (dotIndex !== -1) {
    const intPart = cleaned.slice(0, dotIndex).slice(0, 10);
    const decPart = cleaned.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2);
    cleaned = `${intPart || '0'}.${decPart}`;
  } else {
    cleaned = cleaned.slice(0, 10);
  }

  if (cleaned.startsWith('0') && cleaned.length > 1 && !cleaned.startsWith('0.')) {
    cleaned = cleaned.replace(/^0+/, '') || '0';
  }

  return cleaned;
}
