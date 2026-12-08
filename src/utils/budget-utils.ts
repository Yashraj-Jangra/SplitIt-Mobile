import type { GroupExpense, GroupBudget } from '../services/group.service';
import { getActiveCurrencySymbol, formatCurrencyAmount } from '../contexts/currency.context';
import { parseExpenseDisplayDate } from './date-utils';

export const getCurrencySymbol = () => getActiveCurrencySymbol();

export type BudgetStatus = 'healthy' | 'caution' | 'warning' | 'overbudget' | 'no_budget';

export interface CategorySpend {
  category: string;
  amount: number;
  percentageOfSpend: number;
  percentageOfBudget: number;
  percentageOfCap?: number;
  allocatedLimit?: number;
  isOverLimit: boolean;
  expenseCount: number;
}

export interface TopSpender {
  userId: string;
  name: string;
  avatarUrl?: string;
  amount: number;
  percentage: number;
}

export interface SmartSuggestion {
  id: string;
  type: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  description: string;
  icon: string;
  tag?: string;
}

export interface GroupBudgetStats {
  hasBudget: boolean;
  isEnabled: boolean;
  monthlyLimit: number;
  monthName: string;
  year: number;
  monthIndex: number; // 0-11
  isFutureMonth: boolean;
  isCurrentMonth: boolean;
  isPastMonth: boolean;

  // Spend stats
  totalSpentThisMonth: number;
  remainingBudget: number;
  percentageUsed: number;
  status: BudgetStatus;

  // Time & burn rate stats
  daysInMonth: number;
  currentDayOfMonth: number;
  daysRemaining: number;
  averageDailySpend: number;
  dailySafeLimit: number;
  projectedMonthEndSpend: number;
  projectedVariance: number; // positive = overbudget projection, negative = savings
  predictedExhaustionDay: number | null; // Day of month when budget will run out

  // Breakdowns
  categoryBreakdowns: CategorySpend[];
  topSpenders: TopSpender[];
  monthlyExpenses: GroupExpense[];
  suggestions: SmartSuggestion[];
}

/**
 * Safely parse an expense date to a valid Date object (or null if unparseable).
 */
function parseExpenseDate(exp: GroupExpense, targetYear: number): Date | null {
  return parseExpenseDisplayDate(exp.rawDate, exp.date, targetYear);
}

/**
 * Calculates budget analytics, pacing, and intelligent recommendations for a group.
 * Matches SplitWise-Clone web analytical engine with 100% mathematical fidelity.
 */
export function calculateGroupBudgetStats(
  group: { budget?: GroupBudget; name?: string } | null | undefined,
  expenses: GroupExpense[] = [],
  targetDate: Date = new Date(),
  currencySymbol?: string
): GroupBudgetStats {
  const budget: GroupBudget | undefined = group?.budget;
  const rawLimit = Number(budget?.monthlyLimit ?? budget?.totalMonthlyLimit ?? 0);
  const hasBudget = !!(budget && rawLimit > 0);
  const isEnabled = !!(hasBudget && budget.enabled !== false);
  const monthlyLimit = isEnabled ? rawLimit : 0;

  const targetYear = targetDate.getFullYear();
  const targetMonth = targetDate.getMonth(); // 0-indexed
  const monthName = targetDate.toLocaleString('default', { month: 'long' });

  // Current calendar comparison
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth();
  const isCurrentMonth = nowYear === targetYear && nowMonth === targetMonth;
  const isPastMonth = targetYear < nowYear || (targetYear === nowYear && targetMonth < nowMonth);
  const isFutureMonth = targetYear > nowYear || (targetYear === nowYear && targetMonth > nowMonth);

  // Days calculations
  const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
  const currentDayOfMonth = isCurrentMonth
    ? Math.min(now.getDate(), daysInMonth)
    : isFutureMonth
    ? 0
    : daysInMonth;
  const daysRemaining = isCurrentMonth
    ? Math.max(1, daysInMonth - currentDayOfMonth + 1)
    : isFutureMonth
    ? daysInMonth
    : 0;

  // Filter expenses strictly for the specified month (ignore unparseable dates instead of defaulting to today)
  const monthlyExpenses = expenses.filter((e) => {
    const expDate = parseExpenseDate(e, targetYear);
    if (!expDate) return false;
    return expDate.getFullYear() === targetYear && expDate.getMonth() === targetMonth;
  });

  const totalSpentThisMonth = monthlyExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const remainingBudget = monthlyLimit - totalSpentThisMonth;
  const percentageUsed = monthlyLimit > 0 ? (totalSpentThisMonth / monthlyLimit) * 100 : 0;

  // Status classification (respects user-selected alertThresholds when present)
  let status: BudgetStatus = 'no_budget';
  if (isEnabled) {
    const hasConfiguredThresholds = Array.isArray(budget?.alertThresholds);
    const activeThresholds = hasConfiguredThresholds
      ? budget!.alertThresholds!
      : [75, 90, 100];

    if (totalSpentThisMonth > monthlyLimit || (activeThresholds.includes(100) && percentageUsed >= 100)) {
      status = 'overbudget';
    } else if (activeThresholds.includes(90) && percentageUsed >= 90) {
      status = 'warning';
    } else if (activeThresholds.includes(75) && percentageUsed >= 75) {
      status = 'caution';
    } else {
      status = 'healthy';
    }
  }

  // Pacing calculations (future projections & exhaustion apply only to active current month)
  const elapsedDays = isCurrentMonth ? Math.max(1, currentDayOfMonth) : daysInMonth;
  const averageDailySpend = isFutureMonth ? 0 : totalSpentThisMonth / Math.max(1, elapsedDays);
  const dailySafeLimit =
    isEnabled && remainingBudget > 0 && daysRemaining > 0 ? remainingBudget / daysRemaining : 0;
  const projectedMonthEndSpend = isFutureMonth
    ? totalSpentThisMonth
    : isPastMonth
    ? totalSpentThisMonth
    : averageDailySpend * daysInMonth;
  const projectedVariance = isEnabled ? projectedMonthEndSpend - monthlyLimit : 0;

  let predictedExhaustionDay: number | null = null;
  if (isCurrentMonth && isEnabled && averageDailySpend > 0 && totalSpentThisMonth < monthlyLimit) {
    const estimatedDaysUntilCap = remainingBudget / averageDailySpend;
    const estDay = Math.round(currentDayOfMonth + estimatedDaysUntilCap);
    if (estDay <= daysInMonth) {
      predictedExhaustionDay = estDay;
    }
  }

  // Category breakdowns
  const catMap: Record<string, { amount: number; count: number }> = {};
  monthlyExpenses.forEach((exp) => {
    const rawCat = exp.category as unknown;
    const cat =
      typeof rawCat === 'string' && rawCat.trim()
        ? rawCat.trim()
        : exp.category?.master || exp.category?.sub || 'Other';
    if (!catMap[cat]) {
      catMap[cat] = { amount: 0, count: 0 };
    }
    catMap[cat].amount += Number(exp.amount || 0);
    catMap[cat].count += 1;
  });

  const categoryBreakdowns: CategorySpend[] = Object.entries(catMap)
    .map(([category, { amount, count }]) => {
      const allocatedLimit =
        budget?.categoryLimits?.[category] ??
        (category === 'Uncategorized'
          ? budget?.categoryLimits?.['Other']
          : category === 'Other'
          ? budget?.categoryLimits?.['Uncategorized']
          : undefined);
      const isOverLimit = !!(allocatedLimit && allocatedLimit > 0 && amount > allocatedLimit);
      const percentageOfCap =
        allocatedLimit && allocatedLimit > 0 ? (amount / allocatedLimit) * 100 : undefined;
      return {
        category,
        amount,
        expenseCount: count,
        percentageOfSpend: totalSpentThisMonth > 0 ? (amount / totalSpentThisMonth) * 100 : 0,
        percentageOfBudget: monthlyLimit > 0 ? (amount / monthlyLimit) * 100 : 0,
        percentageOfCap,
        allocatedLimit,
        isOverLimit,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  // Ensure capped categories with ₹0 spend are still tracked and visible
  if (isEnabled && budget?.categoryLimits) {
    const representedCategories = new Set(categoryBreakdowns.map((c) => c.category));
    const zeroSpendCapped: CategorySpend[] = [];
    Object.entries(budget.categoryLimits).forEach(([catKey, rawCap]) => {
      const limit = Number(rawCap || 0);
      if (limit <= 0) return;
      const isCovered =
        representedCategories.has(catKey) ||
        (catKey === 'Other' && representedCategories.has('Uncategorized')) ||
        (catKey === 'Uncategorized' && representedCategories.has('Other'));
      if (isCovered) return;
      representedCategories.add(catKey);
      zeroSpendCapped.push({
        category: catKey,
        amount: 0,
        expenseCount: 0,
        percentageOfSpend: 0,
        percentageOfBudget: 0,
        percentageOfCap: 0,
        allocatedLimit: limit,
        isOverLimit: false,
      });
    });
    zeroSpendCapped.sort((a, b) => (b.allocatedLimit || 0) - (a.allocatedLimit || 0));
    categoryBreakdowns.push(...zeroSpendCapped);
  }

  // Top Spenders (based on payers)
  const spendersMap: Record<string, { name: string; avatarUrl?: string; amount: number }> = {};
  monthlyExpenses.forEach((exp) => {
    if (Array.isArray(exp.payers) && exp.payers.length > 0) {
      exp.payers.forEach((payer: any) => {
        const uid = payer.user?.uid || payer.user?.id || payer.userId || 'unknown';
        const name = payer.user?.firstName
          ? `${payer.user.firstName} ${payer.user.lastName || ''}`.trim()
          : payer.user?.name || 'Member';
        const avatarUrl = payer.user?.avatarUrl;

        if (!spendersMap[uid]) {
          spendersMap[uid] = { name, avatarUrl, amount: 0 };
        }
        spendersMap[uid].amount += Number(payer.amount || 0);
      });
    } else {
      // Fallback to paidById and paidByName on the expense
      const uid = exp.paidById || 'unknown';
      const name = exp.paidByName || 'Member';
      if (!spendersMap[uid]) {
        spendersMap[uid] = { name, amount: 0 };
      }
      spendersMap[uid].amount += Number(exp.amount || 0);
    }
  });

  const topSpenders: TopSpender[] = Object.entries(spendersMap)
    .map(([uid, { name, avatarUrl, amount }]) => ({
      userId: uid,
      name,
      avatarUrl,
      amount,
      percentage: totalSpentThisMonth > 0 ? (amount / totalSpentThisMonth) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);

  // Generate Smart Suggestions
  const suggestions = generateSmartSuggestions({
    isEnabled,
    isFutureMonth,
    daysInMonth,
    monthlyLimit,
    totalSpentThisMonth,
    remainingBudget,
    percentageUsed,
    status,
    daysRemaining,
    averageDailySpend,
    dailySafeLimit,
    projectedMonthEndSpend,
    projectedVariance,
    predictedExhaustionDay,
    categoryBreakdowns,
    monthName,
    topSpenders,
    currencySymbol,
  });

  return {
    hasBudget,
    isEnabled,
    monthlyLimit,
    monthName,
    year: targetYear,
    monthIndex: targetMonth,
    isFutureMonth,
    isCurrentMonth,
    isPastMonth,
    totalSpentThisMonth,
    remainingBudget,
    percentageUsed,
    status,
    daysInMonth,
    currentDayOfMonth,
    daysRemaining,
    averageDailySpend,
    dailySafeLimit,
    projectedMonthEndSpend,
    projectedVariance,
    predictedExhaustionDay,
    categoryBreakdowns,
    topSpenders,
    monthlyExpenses,
    suggestions,
  };
}

/**
 * Intelligent rules engine generating actionable financial advice and pace alerts.
 */
export function generateSmartSuggestions(params: {
  isEnabled: boolean;
  isFutureMonth?: boolean;
  daysInMonth?: number;
  monthlyLimit: number;
  totalSpentThisMonth: number;
  remainingBudget: number;
  percentageUsed: number;
  status: BudgetStatus;
  daysRemaining: number;
  averageDailySpend: number;
  dailySafeLimit: number;
  projectedMonthEndSpend: number;
  projectedVariance: number;
  predictedExhaustionDay: number | null;
  categoryBreakdowns: CategorySpend[];
  monthName: string;
  topSpenders: TopSpender[];
  currencySymbol?: string;
}): SmartSuggestion[] {
  const list: SmartSuggestion[] = [];
  const sym = params.currencySymbol || getActiveCurrencySymbol();
  const fmtInt = (val: number) => formatCurrencyAmount(val, sym, { decimals: 0 });

  if (!params.isEnabled) {
    list.push({
      id: 'no-budget-prompt',
      type: 'info',
      title: 'Set a Monthly Target',
      description: 'Define a monthly spending budget to track burn rates, get daily allowances, and receive automated pacing alerts.',
      icon: 'Coins',
      tag: 'Setup',
    });
    return list;
  }

  // 1. Overbudget Alert
  if (params.status === 'overbudget') {
    const overAmount = Math.abs(params.remainingBudget);
    list.push({
      id: 'overbudget-alert',
      type: 'danger',
      title: `Over Budget by ${fmtInt(overAmount)}`,
      description: `The group has exceeded the ${params.monthName} limit of ${fmtInt(params.monthlyLimit)}. Consider postponing non-essential shared expenses or revising the limit.`,
      icon: 'TrendingDown',
      tag: 'Critical Alert',
    });
  }
  // Future month guard: do not report surplus or daily burn illusions before month begins
  else if (params.isFutureMonth) {
    const perDayTarget =
      params.daysInMonth && params.daysInMonth > 0
        ? params.monthlyLimit / params.daysInMonth
        : params.dailySafeLimit;
    list.push({
      id: 'upcoming-month-budget',
      type: 'info',
      title: `${params.monthName} Budget Ready (${fmtInt(params.monthlyLimit)})`,
      description: `Tracking begins on day 1 of ${params.monthName} with a target pace of ~${fmtInt(perDayTarget)}/day.`,
      icon: 'ShieldCheck',
      tag: 'Upcoming',
    });
  }
  // 2. High Burn Rate / Predicted Exhaustion
  else if (params.predictedExhaustionDay && params.predictedExhaustionDay <= 31) {
    list.push({
      id: 'exhaustion-warning',
      type: 'warning',
      title: `Budget Projected to Run Out by Day ${params.predictedExhaustionDay}`,
      description: `At the current spending velocity of ${fmtInt(params.averageDailySpend)}/day, the group will exhaust its budget before the end of the month.`,
      icon: 'TrendingDown',
      tag: 'Pacing Warning',
    });
  }
  // 3. Healthy Pacing / Projected Surplus (active current month only)
  else if (params.daysRemaining > 0 && params.status === 'healthy' && params.projectedVariance < 0) {
    const projectedSavings = Math.abs(params.projectedVariance);
    list.push({
      id: 'healthy-pacing',
      type: 'success',
      title: `On Track for ${fmtInt(projectedSavings)} Surplus`,
      description: `Excellent pace! At current velocity, the group will finish ${params.monthName} well under budget with ~${fmtInt(projectedSavings)} remaining.`,
      icon: 'TrendingUp',
      tag: 'On Track',
    });
  }

  // 4. Safe Daily Allowance Guidance (active current month only)
  if (!params.isFutureMonth && params.remainingBudget > 0 && params.daysRemaining > 0) {
    list.push({
      id: 'daily-safe-limit',
      type: 'info',
      title: `Safe Daily Allowance: ${fmtInt(params.dailySafeLimit)}/day`,
      description: `To finish within budget for the remaining ${params.daysRemaining} days, keep group expenditures under ${fmtInt(params.dailySafeLimit)} daily.`,
      icon: 'ShieldCheck',
      tag: 'Daily Allowance',
    });
  }

  // 5. Category Spike Detection (>40% of spend) & All Category Overlimit Alerts
  if (params.categoryBreakdowns.length > 0) {
    const dominantCat = params.categoryBreakdowns[0];
    if (dominantCat.percentageOfSpend >= 40 && dominantCat.amount > 0) {
      list.push({
        id: `dominant-cat-${dominantCat.category}`,
        type: 'warning',
        title: `${dominantCat.category} Dominates ${dominantCat.percentageOfSpend.toFixed(0)}% of Spend`,
        description: `${dominantCat.category} accounts for ${fmtInt(dominantCat.amount)} across ${dominantCat.expenseCount} expenses this month. Reviewing shared alternatives here offers the highest savings.`,
        icon: 'PieChart',
        tag: 'Category Spike',
      });
    }

    const overLimitCats = params.categoryBreakdowns.filter((c) => c.isOverLimit && c.allocatedLimit);
    for (const overLimitCat of overLimitCats) {
      list.push({
        id: `cat-overlimit-${overLimitCat.category}`,
        type: 'danger',
        title: `${overLimitCat.category} Exceeded Allocated Limit`,
        description: `Spent ${fmtInt(overLimitCat.amount)} out of the ${fmtInt(overLimitCat.allocatedLimit || 0)} allocated ceiling for ${overLimitCat.category}.`,
        icon: 'TrendingDown',
        tag: 'Category Limit',
      });
    }
  }

  return list;
}
