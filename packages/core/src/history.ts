export type ParsedChange =
  | { type: 'changed'; name: string; from: string; to: string }
  | { type: 'added'; name: string; detail: string }
  | { type: 'removed'; name: string; detail: string }
  | { type: 'unknown'; text: string };

/**
 * Parses structured text changes from expense history audit logs.
 */
export function parseComplexChange(text: string): ParsedChange[] {
  const changes: ParsedChange[] = [];
  if (!text || typeof text !== 'string') return changes;

  const parts = text.split(';').map(s => s.trim()).filter(Boolean);

  for (const part of parts) {
    // 1. Changed: "changed [NAME]'s [share/payment] from [VALUE] to [VALUE]"
    const changedMatch = part.match(/changed (.*?)'s (?:share|payment) from (.*?) to (.*?)$/i);
    if (changedMatch) {
      changes.push({
        type: 'changed',
        name: changedMatch[1].trim(),
        from: changedMatch[2].trim(),
        to: changedMatch[3].trim(),
      });
      continue;
    }

    // 2. Added: "added [NAME] who paid [VALUE]" OR "added [NAME] to split (owes [VALUE])"
    const addedPaidMatch = part.match(/added (.*?) who paid (.*?)$/i);
    if (addedPaidMatch) {
      changes.push({
        type: 'added',
        name: addedPaidMatch[1].trim(),
        detail: `paid ${addedPaidMatch[2].trim()}`,
      });
      continue;
    }
    const addedOwesMatch = part.match(/added (.*?) to split \(owes (.*?)\)$/i);
    if (addedOwesMatch) {
      changes.push({
        type: 'added',
        name: addedOwesMatch[1].trim(),
        detail: `owes ${addedOwesMatch[2].trim()}`,
      });
      continue;
    }

    // 3. Removed: "removed [NAME] (who paid [VALUE])" OR "removed [NAME] from split (was owing [VALUE])"
    const removedPaidMatch = part.match(/removed (.*?) \(who paid (.*?)\)$/i);
    if (removedPaidMatch) {
      changes.push({
        type: 'removed',
        name: removedPaidMatch[1].trim(),
        detail: `paid ${removedPaidMatch[2].trim()}`,
      });
      continue;
    }
    const removedOwesMatch = part.match(/removed (.*?) from split \(was owing (.*?)\)$/i);
    if (removedOwesMatch) {
      changes.push({
        type: 'removed',
        name: removedOwesMatch[1].trim(),
        detail: `was owing ${removedOwesMatch[2].trim()}`,
      });
      continue;
    }

    // Fallback for any other format
    changes.push({ type: 'unknown', text: part });
  }

  return changes;
}

export interface PersonAmountItem {
  userId: string;
  name?: string;
  amount: number;
}

/**
 * Computes exact per-person diff for split participants (amountOwed).
 * Strictly logs ONLY members whose split amount actually changed, were added, or were removed.
 * Returns formatted string items compatible with parseComplexChange, e.g.:
 * "changed Rohit's share from ₹200.00 to ₹150.00"
 */
export function diffSplitParticipants(
  oldList: PersonAmountItem[] = [],
  newList: PersonAmountItem[] = [],
  getName: (userId: string) => string = (id) => id,
  currencySymbol: string = '₹'
): string[] {
  const diffs: string[] = [];

  const oldMap = new Map<string, { name?: string; amount: number }>();
  for (const item of oldList) {
    const uid = item.userId;
    if (!uid) continue;
    const rawAmount = Number(item.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;
    const existing = oldMap.get(uid);
    oldMap.set(uid, {
      name: item.name || existing?.name,
      amount: (existing?.amount || 0) + amount,
    });
  }

  const newMap = new Map<string, { name?: string; amount: number }>();
  for (const item of newList) {
    const uid = item.userId;
    if (!uid) continue;
    const rawAmount = Number(item.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;
    const existing = newMap.get(uid);
    newMap.set(uid, {
      name: item.name || existing?.name,
      amount: (existing?.amount || 0) + amount,
    });
  }

  const allUids = Array.from(new Set([...oldMap.keys(), ...newMap.keys()]));

  for (const uid of allUids) {
    const oldEntry = oldMap.get(uid);
    const newEntry = newMap.get(uid);

    const oldVal = oldEntry ? Number(oldEntry.amount) : 0;
    const newVal = newEntry ? Number(newEntry.amount) : 0;
    const oldCents = Math.round(oldVal * 100);
    const newCents = Math.round(newVal * 100);

    const rawName = oldEntry?.name || newEntry?.name || getName(uid) || 'Member';
    const name = rawName === 'undefined' ? (getName(uid) || 'Member') : rawName;

    // Added participant
    if (!oldEntry || (oldCents === 0 && newCents > 0)) {
      if (newCents > 0) {
        diffs.push(`added ${name} to split (owes ${currencySymbol}${(newCents / 100).toFixed(2)})`);
      }
      continue;
    }

    // Removed participant
    if (!newEntry || (oldCents > 0 && newCents === 0)) {
      if (oldCents > 0) {
        diffs.push(`removed ${name} from split (was owing ${currencySymbol}${(oldCents / 100).toFixed(2)})`);
      }
      continue;
    }

    // Changed participant amount (only if actually changed by >= 1 cent/paisa)
    if (oldCents !== newCents) {
      diffs.push(`changed ${name}'s share from ${currencySymbol}${(oldCents / 100).toFixed(2)} to ${currencySymbol}${(newCents / 100).toFixed(2)}`);
    }
  }

  return diffs;
}

/**
 * Computes exact per-person diff for payers (amount).
 * Strictly logs ONLY members whose payment amount actually changed, were added, or were removed.
 * Returns formatted string items compatible with parseComplexChange, e.g.:
 * "changed Rohit's payment from ₹500.00 to ₹1,000.00"
 */
export function diffPayers(
  oldList: PersonAmountItem[] = [],
  newList: PersonAmountItem[] = [],
  getName: (userId: string) => string = (id) => id,
  currencySymbol: string = '₹'
): string[] {
  const diffs: string[] = [];

  const oldMap = new Map<string, { name?: string; amount: number }>();
  for (const item of oldList) {
    const uid = item.userId;
    if (!uid) continue;
    const rawAmount = Number(item.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;
    const existing = oldMap.get(uid);
    oldMap.set(uid, {
      name: item.name || existing?.name,
      amount: (existing?.amount || 0) + amount,
    });
  }

  const newMap = new Map<string, { name?: string; amount: number }>();
  for (const item of newList) {
    const uid = item.userId;
    if (!uid) continue;
    const rawAmount = Number(item.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;
    const existing = newMap.get(uid);
    newMap.set(uid, {
      name: item.name || existing?.name,
      amount: (existing?.amount || 0) + amount,
    });
  }

  const allUids = Array.from(new Set([...oldMap.keys(), ...newMap.keys()]));

  for (const uid of allUids) {
    const oldEntry = oldMap.get(uid);
    const newEntry = newMap.get(uid);

    const oldVal = oldEntry ? Number(oldEntry.amount) : 0;
    const newVal = newEntry ? Number(newEntry.amount) : 0;
    const oldCents = Math.round(oldVal * 100);
    const newCents = Math.round(newVal * 100);

    const rawName = oldEntry?.name || newEntry?.name || getName(uid) || 'Member';
    const name = rawName === 'undefined' ? (getName(uid) || 'Member') : rawName;

    // Added payer
    if (!oldEntry || (oldCents === 0 && newCents > 0)) {
      if (newCents > 0) {
        diffs.push(`added ${name} who paid ${currencySymbol}${(newCents / 100).toFixed(2)}`);
      }
      continue;
    }

    // Removed payer
    if (!newEntry || (oldCents > 0 && newCents === 0)) {
      if (oldCents > 0) {
        diffs.push(`removed ${name} (who paid ${currencySymbol}${(oldCents / 100).toFixed(2)})`);
      }
      continue;
    }

    // Changed payer amount (only if actually changed by >= 1 cent/paisa)
    if (oldCents !== newCents) {
      diffs.push(`changed ${name}'s payment from ${currencySymbol}${(oldCents / 100).toFixed(2)} to ${currencySymbol}${(newCents / 100).toFixed(2)}`);
    }
  }

  return diffs;
}
