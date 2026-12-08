import * as ImageManipulator from 'expo-image-manipulator';
import { authService } from './auth.service';
import { getAuthenticatedHeaders, API_BASE_URL, notifyUnauthorizedIfNeeded } from './api-headers';
import { settingsService } from './settings.service';
import { groupService } from './group.service';
import { balanceService } from './balance.service';
import { appEventEmitter } from './event-emitter';

export class ReceiptScanError extends Error {
  constructor(
    public readonly code:
      | 'NETWORK_ERROR'
      | 'UNAUTHORIZED'
      | 'UPLOAD_FAILED'
      | 'OCR_PARSE_FAILED'
      | 'IMAGE_PROCESSING_FAILED',
    message: string
  ) {
    super(message);
    this.name = 'ReceiptScanError';
  }
}

export interface BudgetProposalCategoryChange {
  name: string;
  old: number;
  new: number;
  diff: number;
}

export interface BudgetActionProposal {
  id: string;
  groupId: string;
  groupName: string;
  totalMonthlyLimit: number;
  categoryChanges: BudgetProposalCategoryChange[];
  aiReasoning: string;
  status: 'pending' | 'applied' | 'dismissed';
}

export interface ScannedReceiptResult {
  amount: number;
  description: string;
  date: string;
  category: {
    master: string;
    sub: string;
  };
  merchant?: string;
  imageUrl?: string;
}

export interface SseStreamCallbacks {
  onToken: (token: string) => void;
  onProposal?: (proposal: BudgetActionProposal) => void;
  onStatus?: (status: { stage: string; message: string }) => void;
}

/**
 * Incrementally parses SSE `data:` frames across arbitrary chunk boundaries.
 * Returns the incomplete trailing line fragment to prepend to the next chunk.
 */
export function consumeSseBuffer(
  buffer: string,
  flush: boolean,
  callbacks: SseStreamCallbacks
): string {
  const parts = buffer.split('\n');
  const linesToProcess = flush ? parts : parts.slice(0, -1);
  const remainder = flush ? '' : parts[parts.length - 1] ?? '';

  for (const rawLine of linesToProcess) {
    const line = rawLine.replace(/\r$/, '');
    if (!line.startsWith('data:')) continue;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') continue;

    try {
      const parsed = JSON.parse(dataStr);
      if (parsed && typeof parsed === 'object') {
        if (parsed.error) {
          throw new Error(String(parsed.error));
        }
        if (parsed.status && callbacks.onStatus) {
          callbacks.onStatus({
            stage: parsed.status,
            message: parsed.message || 'Processing ledger...',
          });
        }
        if (parsed.token) callbacks.onToken(parsed.token);
        if (parsed.budgetProposal && callbacks.onProposal) {
          callbacks.onProposal(parsed.budgetProposal);
        }
      } else {
        callbacks.onToken(dataStr);
      }
    } catch (err) {
      if (err instanceof SyntaxError) {
        callbacks.onToken(dataStr);
      } else {
        throw err;
      }
    }
  }

  return remainder;
}

export const aiService = {
  /**
   * Streams conversational AI responses from the backend SSE endpoint.
   * Throws an informative Error on authentication, HTTP, or network failure.
   */
  async streamChat(
    prompt: string,
    groupId: string | undefined,
    onToken: (token: string) => void,
    onProposal?: (proposal: BudgetActionProposal) => void,
    onStatus?: (status: { stage: string; message: string }) => void,
    abortSignal?: AbortSignal,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<void> {
    if (abortSignal?.aborted) return;

    const token = await authService.getToken();
    if (!token) {
      throw new Error('Sign in required to use the AI Financial Assistant.');
    }

    const callbacks: SseStreamCallbacks = { onToken, onProposal, onStatus };

    try {
      const res = await fetch(`${API_BASE_URL}/api/ai/chat`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: prompt,
          prompt,
          groupId,
          history: history || [],
        }),
        signal: abortSignal,
      });

      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        let errorMessage =
          res.status === 401
            ? 'Your session has expired. Please sign in again.'
            : `AI service error (${res.status}). Please try again.`;
        try {
          const errData = await res.json();
          if (errData?.error || errData?.message) {
            errorMessage = String(errData.error || errData.message);
          }
        } catch {
          // Use status-based fallback message
        }
        throw new Error(errorMessage);
      }

      if (res.body && typeof res.body.getReader === 'function') {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let done = false;

        try {
          while (!done) {
            if (abortSignal?.aborted) {
              await reader.cancel().catch(() => { });
              return;
            }
            const { value, done: readerDone } = await reader.read();
            done = readerDone;
            if (value) {
              const chunk = decoder.decode(value, { stream: true });
              sseBuffer = consumeSseBuffer(sseBuffer + chunk, false, callbacks);
            }
          }

          if (!abortSignal?.aborted) {
            const trailing = decoder.decode();
            consumeSseBuffer(sseBuffer + trailing, true, callbacks);
          }
        } catch (streamErr) {
          await reader.cancel().catch(() => { });
          throw streamErr;
        }
        return;
      }

      // Fallback when runtime fetch does not expose ReadableStream.getReader()
      const fullText = await res.text();
      if (abortSignal?.aborted || !fullText) return;

      if (fullText.includes('data:')) {
        consumeSseBuffer(fullText, true, callbacks);
        return;
      }

      try {
        const jsonPayload = JSON.parse(fullText);
        if (jsonPayload?.error) {
          throw new Error(String(jsonPayload.error));
        }
        const textOut = jsonPayload?.token || jsonPayload?.reply || jsonPayload?.message;
        if (textOut) onToken(String(textOut));
        if (jsonPayload?.budgetProposal && onProposal) {
          onProposal(jsonPayload.budgetProposal);
        }
      } catch (parseErr) {
        if (parseErr instanceof SyntaxError) {
          onToken(fullText);
        } else {
          throw parseErr;
        }
      }
    } catch (err) {
      if (abortSignal?.aborted || (err as { name?: string })?.name === 'AbortError') {
        return;
      }
      throw err instanceof Error
        ? err
        : new Error('Unable to reach SplitIt AI right now. Check your internet connection and try again.');
    }
  },

  /**
   * Applies an approved budget proposal and refreshes affected group & balance caches.
   */
  async applyBudgetProposal(proposalId: string, groupId?: string): Promise<boolean> {
    try {
      const token = await authService.getToken();
      if (!token) return false;
      const res = await fetch(`${API_BASE_URL}/api/ai/budget`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ action: 'approve', proposalId }),
      });
      if (!res.ok) {
        notifyUnauthorizedIfNeeded(res.status, token);
        return false;
      }
      groupService.invalidateCache(groupId);
      balanceService.clearCache();
      appEventEmitter.emit('data-changed', { type: 'budget_updated', groupId });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Pre-processes camera photo and sends to backend Vision OCR.
   * Throws ReceiptScanError with exact diagnostic details on failure.
   * Never returns fabricated or mock receipt data.
   */
  async scanReceipt(uri: string): Promise<ScannedReceiptResult> {
    const token = await authService.getToken();
    if (!token) {
      throw new ReceiptScanError('UNAUTHORIZED', 'Sign in required to scan receipts.');
    }

    let manipulatedUri = uri;
    try {
      const manipulated = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: 1400 } }],
        { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }
      );
      manipulatedUri = manipulated.uri;
    } catch (e: any) {
      throw new ReceiptScanError(
        'IMAGE_PROCESSING_FAILED',
        'Could not prepare receipt image. Please select a clear JPG or PNG image.'
      );
    }

    const formData = new FormData();
    formData.append('file', {
      uri: manipulatedUri,
      name: 'receipt.jpg',
      type: 'image/jpeg',
    } as any);

    const uploadHeaders = getAuthenticatedHeaders(token);
    delete (uploadHeaders as any)['Content-Type'];

    let uploadRes: Response;
    try {
      uploadRes = await fetch(`${API_BASE_URL}/api/upload/receipt`, {
        method: 'POST',
        headers: uploadHeaders,
        body: formData,
      });
    } catch {
      throw new ReceiptScanError(
        'NETWORK_ERROR',
        'Unable to connect to SplitIt server. Please check your network connection.'
      );
    }

    if (!uploadRes.ok) {
      if (uploadRes.status === 401) {
        notifyUnauthorizedIfNeeded(uploadRes.status, token);
        throw new ReceiptScanError('UNAUTHORIZED', 'Session expired. Please sign in to scan receipts.');
      }
      const errJson = await uploadRes.json().catch(() => ({}));
      throw new ReceiptScanError(
        'UPLOAD_FAILED',
        errJson.error || `Receipt upload failed (${uploadRes.status}). Please try again.`
      );
    }

    const uploadData = await uploadRes.json().catch(() => ({}));
    const { url } = uploadData;
    if (!url) {
      throw new ReceiptScanError('UPLOAD_FAILED', 'Server did not return a valid receipt image reference.');
    }

    let ocrRes: Response;
    try {
      ocrRes = await fetch(`${API_BASE_URL}/api/ai/scan-receipt`, {
        method: 'POST',
        headers: getAuthenticatedHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ imageUrl: url }),
      });
    } catch {
      throw new ReceiptScanError(
        'NETWORK_ERROR',
        'Connection lost during receipt analysis. Please retry.'
      );
    }

    if (!ocrRes.ok) {
      if (ocrRes.status === 401) {
        notifyUnauthorizedIfNeeded(ocrRes.status, token);
        throw new ReceiptScanError('UNAUTHORIZED', 'Session expired. Please sign in to scan receipts.');
      }
      const errJson = await ocrRes.json().catch(() => ({}));
      throw new ReceiptScanError(
        'OCR_PARSE_FAILED',
        errJson.error || 'SplitIt Vision was unable to parse this receipt clearly. Please verify the photo is in focus.'
      );
    }

    const result = await ocrRes.json();
    const parsedAmount =
      typeof result.amount === 'number' && !isNaN(result.amount)
        ? result.amount
        : typeof result.amount === 'string'
          ? parseFloat(result.amount) || 0
          : 0;

    const detectedTitle =
      result.title?.trim() || result.merchantName?.trim() || 'Scanned Receipt';
    const detectedSub = result.category || 'Dining Out';
    const detectedMaster =
      result.masterCategory || settingsService.getMasterCategory(detectedSub);

    return {
      amount: parsedAmount,
      description: detectedTitle,
      date: result.date || new Date().toISOString().split('T')[0],
      category: {
        master: detectedMaster,
        sub: detectedSub,
      },
      merchant: detectedTitle,
      imageUrl: url,
    };
  },
};
