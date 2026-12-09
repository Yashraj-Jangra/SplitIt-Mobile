export type TimelineFrequency = 'daily' | 'weekly' | 'monthly';

export interface TimelineBucket {
  key: string;
  label: string;
  fullDate: string;
}

const FOUR_DIGIT_YEAR_RE = /\b\d{4}\b/;
const MONTH_NAME_OR_MD_RE =
  /(?:\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|^\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?$)/i;

/**
 * Parses an expense date from an ISO `rawDate` timestamp or display date string (e.g. "Nov 14", "Today").
 * Avoids JS/Hermes yearless parsing defaulting to 2001 and returns null when unparseable.
 */
export function parseExpenseDisplayDate(
  rawDate?: string | Date | null,
  displayDate?: string | null,
  fallbackYear: number = new Date().getFullYear()
): Date | null {
  if (rawDate) {
    const parsed = rawDate instanceof Date ? new Date(rawDate.getTime()) : new Date(rawDate);
    if (!isNaN(parsed.getTime())) {
      return parsed;
    }
  }

  if (!displayDate || typeof displayDate !== 'string') {
    return null;
  }

  const trimmed = displayDate.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const now = new Date();
  if (lower === 'today' || lower === 'just now') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  if (lower === 'yesterday') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  }

  // If the string already contains a 4-digit year, parse directly
  if (FOUR_DIGIT_YEAR_RE.test(trimmed)) {
    const direct = new Date(trimmed);
    return isNaN(direct.getTime()) ? null : direct;
  }

  // Require an explicit month name or M/D date format before appending fallbackYear,
  // because V8 parses "<garbage> 2026" as Jan 1 2026.
  if (!MONTH_NAME_OR_MD_RE.test(trimmed)) {
    return null;
  }

  // Yearless strings such as "Oct 14" default to 2001 in JS; append fallbackYear explicitly
  const withYear = new Date(`${trimmed} ${fallbackYear}`);
  if (!isNaN(withYear.getTime())) {
    return withYear;
  }

  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Safely coerces an arbitrary date input (plus optional secondary fallback) into a valid Date.
 * Prevents `RangeError: Invalid time value` when calling `.toISOString()`.
 */
export function safeValidDate(
  primary?: string | Date | number | null,
  secondary?: string | Date | number | null
): Date {
  if (primary !== null && primary !== undefined && primary !== '') {
    const d = primary instanceof Date ? new Date(primary.getTime()) : new Date(primary);
    if (!isNaN(d.getTime())) return d;
  }
  if (secondary !== null && secondary !== undefined && secondary !== '') {
    const d = secondary instanceof Date ? new Date(secondary.getTime()) : new Date(secondary);
    if (!isNaN(d.getTime())) return d;
  }
  return new Date();
}

/**
 * Generates a collision-free lexicographically sortable bucket key and chart labels
 * for daily, weekly (Sunday-start), and monthly timelines.
 */
export function getTimelineBucket(
  d: Date,
  frequency: TimelineFrequency,
  locale: string = 'en-IN'
): TimelineBucket {
  if (frequency === 'daily') {
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const label = d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    return { key, label, fullDate: label };
  }

  if (frequency === 'weekly') {
    const firstDayOfWeek = new Date(d.getFullYear(), d.getMonth(), d.getDate() - d.getDay());
    const key = `${firstDayOfWeek.getFullYear()}-${pad2(firstDayOfWeek.getMonth() + 1)}-${pad2(
      firstDayOfWeek.getDate()
    )}`;
    const weekLabel = firstDayOfWeek.toLocaleDateString(locale, {
      month: 'short',
      day: 'numeric',
    });
    return {
      key,
      label: weekLabel,
      fullDate: `Week of ${weekLabel}`,
    };
  }

  const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  const label = d.toLocaleDateString(locale, { month: 'short', year: '2-digit' });
  const fullDate = d.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  return { key, label, fullDate };
}

/**
 * Returns the local midnight epoch (ms) for calendar date comparisons, ignoring time-of-day.
 */
export function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Checks whether a calendar date falls strictly outside inclusive [minDate, maxDate] local-day bounds.
 */
export function isDateOutsideBounds(
  d: Date,
  minDate?: Date,
  maxDate?: Date
): boolean {
  const dayTs = startOfLocalDay(d);
  if (minDate && !isNaN(minDate.getTime()) && dayTs < startOfLocalDay(minDate)) {
    return true;
  }
  if (maxDate && !isNaN(maxDate.getTime()) && dayTs > startOfLocalDay(maxDate)) {
    return true;
  }
  return false;
}

/**
 * Clamps a Date to inclusive local-day [minDate, maxDate] bounds.
 */
export function clampDateToBounds(
  d: Date,
  minDate?: Date,
  maxDate?: Date
): Date {
  let result = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (minDate && !isNaN(minDate.getTime()) && startOfLocalDay(result) < startOfLocalDay(minDate)) {
    result = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate());
  }
  if (maxDate && !isNaN(maxDate.getTime()) && startOfLocalDay(result) > startOfLocalDay(maxDate)) {
    result = new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate());
  }
  return result;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Computes the inclusive local calendar-day span and matching preceding comparison window
 * for analytics date filters (handles open-ended start dates without collapsing to 1 day).
 */
export function getPreviousComparisonWindow(
  from: Date,
  to: Date | null,
  referenceNow: Date = new Date()
): { effectiveTo: Date; prevFrom: Date; prevTo: Date; daysInPeriod: number } {
  const fromDay = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 0, 0, 0, 0);
  let effectiveToDay: Date;

  if (to && !isNaN(to.getTime())) {
    effectiveToDay = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59, 999);
  } else if (startOfLocalDay(fromDay) <= startOfLocalDay(referenceNow)) {
    effectiveToDay = new Date(
      referenceNow.getFullYear(),
      referenceNow.getMonth(),
      referenceNow.getDate(),
      23,
      59,
      59,
      999
    );
  } else {
    effectiveToDay = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 23, 59, 59, 999);
  }

  const endMidnight = startOfLocalDay(effectiveToDay);
  const startMidnight = startOfLocalDay(fromDay);
  const daysInPeriod = Math.max(1, Math.round((endMidnight - startMidnight) / MS_PER_DAY) + 1);

  const prevTo = new Date(from.getFullYear(), from.getMonth(), from.getDate() - 1, 23, 59, 59, 999);
  const prevFrom = new Date(
    prevTo.getFullYear(),
    prevTo.getMonth(),
    prevTo.getDate() - (daysInPeriod - 1),
    0,
    0,
    0,
    0
  );

  return {
    effectiveTo: effectiveToDay,
    prevFrom,
    prevTo,
    daysInPeriod,
  };
}
