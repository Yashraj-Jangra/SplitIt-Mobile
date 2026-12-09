import { authService } from './auth.service';
import { getAuthenticatedHeaders, API_BASE_URL, notifyUnauthorizedIfNeeded } from './api-headers';
import { getActiveCurrencySymbol } from '../contexts/currency.context';

export type TicketCategory = 'general' | 'bug' | 'feature' | 'billing' | 'account';
export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface TicketMessage {
  message: string;
  sentAt: string;
  sentBy: {
    uid: string;
    firstName?: string;
    name?: string;
    email?: string;
  };
}

export interface SupportTicketItem {
  id: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  messages: TicketMessage[];
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
  category: TicketCategory;
}

const FAQS: FaqItem[] = [
  {
    id: 'faq-1',
    category: 'general',
    question: 'How does mathematical debt simplification work?',
    answer:
      'SplitIt uses graph simplification algorithms to eliminate circular and redundant debts. For example, if Ananya owes Rohit ₹500 and Rohit owes Aman ₹500, SplitIt simplifies this so Ananya settles directly with Aman in one single payment.',
  },
  {
    id: 'faq-2',
    category: 'billing',
    question: 'Can I settle directly via PhonePe, Google Pay, or Paytm?',
    answer:
      'Yes! SplitIt generates certified NPCI-compliant UPI QR codes and deep links. When you tap "Pay via UPI", SplitIt opens your installed UPI banking apps (Google Pay, PhonePe, Paytm, BHIM) with pre-filled recipient VPA and exact amount.',
  },
  {
    id: 'faq-3',
    category: 'feature',
    question: 'How do group monthly budgets and flexible pools work?',
    answer:
      'Group admins can define an overall monthly limit and allocate specific caps to categories like Food, Travel, or Lodging. Any unallocated amount becomes the "flexible pool", automatically accommodating unexpected shared expenses.',
  },
  {
    id: 'faq-4',
    category: 'account',
    question: 'Can I export group expense reports as CSV or PDF?',
    answer:
      'Yes. Go to any group, tap the settings gear icon in the top right, and select "Export CSV". You will receive a clean tabular ledger of all expenses, dates, payers, and participant splits.',
  },
  {
    id: 'faq-5',
    category: 'billing',
    question: 'Are there any hidden fees or transaction cuts on settlements?',
    answer:
      'SplitIt is 100% free and peer-to-peer. All settlements execute directly over the UPI network between your bank accounts without intermediate wallet holding or platform fees.',
  },
];

let _cachedTickets: SupportTicketItem[] = [];
let _inFlightTickets: Promise<SupportTicketItem[]> | null = null;

export const supportService = {
  /**
   * Synchronous accessor for in-memory cached tickets (prevents screen blanking).
   */
  getInMemoryTickets(): SupportTicketItem[] {
    return _cachedTickets;
  },

  /**
   * Fetch curated frequently asked questions
   */
  getFaqs(): FaqItem[] {
    const sym = getActiveCurrencySymbol();
    return FAQS.map((faq) => {
      if (faq.id === 'faq-1') {
        return {
          ...faq,
          answer: `SplitIt uses graph simplification algorithms to eliminate circular and redundant debts. For example, if Ananya owes Rohit ${sym}500 and Rohit owes Aman ${sym}500, SplitIt simplifies this so Ananya settles directly with Aman in one single payment.`,
        };
      }
      return faq;
    });
  },

  /**
   * Fetch all support tickets for the current authenticated user
   */
  async getTickets(options?: {
    forceRefresh?: boolean;
    throwOnError?: boolean;
  }): Promise<SupportTicketItem[]> {
    const forceRefresh = Boolean(options?.forceRefresh);
    const throwOnError = Boolean(options?.throwOnError);

    if (!forceRefresh && _inFlightTickets && !throwOnError) {
      return _inFlightTickets;
    }

    const executeFetch = async (): Promise<SupportTicketItem[]> => {
      const token = await authService.getToken();
      if (!token) {
        if (throwOnError) {
          throw new Error('Sign in required to load support tickets.');
        }
        return _cachedTickets;
      }

      const res = await fetch(`${API_BASE_URL}/api/support`, {
        headers: getAuthenticatedHeaders(token),
      });
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        if (throwOnError) {
          throw new Error(`Failed to load support tickets (${res.status}).`);
        }
        return _cachedTickets;
      }

      const data = await res.json();
      if (Array.isArray(data)) {
        _cachedTickets = data;
        return data;
      }
      return _cachedTickets;
    };

    if (throwOnError) {
      return executeFetch();
    }

    const request = executeFetch()
      .catch(() => _cachedTickets)
      .finally(() => {
        if (_inFlightTickets === request) {
          _inFlightTickets = null;
        }
      });

    if (!forceRefresh) {
      _inFlightTickets = request;
    }
    return request;
  },

  /**
   * Fetch single ticket by ID
   */
  async getTicketById(
    ticketId: string,
    options?: { forceRefresh?: boolean; throwOnError?: boolean }
  ): Promise<SupportTicketItem | null> {
    const list = await this.getTickets(options);
    return list.find((t) => t.id === ticketId) || null;
  },

  /**
   * Submit a new support ticket
   */
  async createTicket(
    subject: string,
    category: TicketCategory,
    message: string
  ): Promise<{ success: boolean; ticketId?: string; error?: string }> {
    try {
      const token = await authService.getToken();
      if (!token) {
        return { success: false, error: 'You must be signed in to submit a support ticket.' };
      }

      const currentUser = await authService.getCachedUser();
      const res = await fetch(`${API_BASE_URL}/api/support/ticket`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ subject, category, message }),
      });

      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.error || errData.message || `Failed to create ticket (${res.status}).`,
        };
      }

      const json = await res.json().catch(() => ({}));
      const createdId = String(json.ticketId || json.id || '');
      if (!createdId) {
        return { success: false, error: 'Invalid response from support server.' };
      }

      const senderUid = currentUser?.id || '';
      const nowIso = new Date().toISOString();
      const newTicket: SupportTicketItem = {
        id: createdId,
        subject,
        category,
        status: 'open',
        createdAt: nowIso,
        updatedAt: nowIso,
        messages: [
          {
            message,
            sentAt: nowIso,
            sentBy: {
              uid: senderUid,
              firstName: currentUser?.firstName || currentUser?.name || 'You',
              name: currentUser?.name,
              email: currentUser?.email,
            },
          },
        ],
      };

      _cachedTickets = [newTicket, ..._cachedTickets.filter((t) => t.id !== createdId)];
      return { success: true, ticketId: createdId };
    } catch (err: unknown) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Network error submitting support ticket.',
      };
    }
  },

  /**
   * Post a reply to an existing support ticket
   */
  async replyToTicket(ticketId: string, replyMessage: string): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (!token) return false;

      const currentUser = await authService.getCachedUser();
      const res = await fetch(`${API_BASE_URL}/api/support/reply`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ticketId, replyMessage }),
      });

      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return false;
      }

      const nowIso = new Date().toISOString();
      _cachedTickets = _cachedTickets.map((t) => {
        if (t.id === ticketId) {
          return {
            ...t,
            updatedAt: nowIso,
            messages: [
              ...t.messages,
              {
                message: replyMessage,
                sentAt: nowIso,
                sentBy: {
                  uid: currentUser?.id || '',
                  firstName: currentUser?.firstName || currentUser?.name || 'You',
                  name: currentUser?.name,
                  email: currentUser?.email,
                },
              },
            ],
          };
        }
        return t;
      });

      return true;
    } catch {
      return false;
    }
  },

  /**
   * Mark ticket as resolved
   */
  async resolveTicket(ticketId: string): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (!token) return false;

      const res = await fetch(`${API_BASE_URL}/api/support/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'resolved' }),
      });
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return false;
      }

      _cachedTickets = _cachedTickets.map((t) =>
        t.id === ticketId
          ? { ...t, status: 'resolved' as TicketStatus, updatedAt: new Date().toISOString() }
          : t
      );
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Reopen a closed or resolved ticket
   */
  async reopenTicket(ticketId: string): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (!token) return false;

      const res = await fetch(`${API_BASE_URL}/api/support/${encodeURIComponent(ticketId)}`, {
        method: 'PATCH',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ status: 'open' }),
      });
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return false;
      }

      _cachedTickets = _cachedTickets.map((t) =>
        t.id === ticketId
          ? { ...t, status: 'open' as TicketStatus, updatedAt: new Date().toISOString() }
          : t
      );
      return true;
    } catch {
      return false;
    }
  },

  clearCache(): void {
    _cachedTickets = [];
  },
};
