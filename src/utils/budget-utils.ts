import type { GroupExpense, GroupBudget } from '../services/group.service';
import { getActiveCurrencySymbol } from '../contexts/currency.context';
import { parseExpenseDisplayDate } from './date-utils';

export const getCurrencySymbol = () => getActiveCurrencySymbol();

export type BudgetStatus = 'healthy' | 'caution' | 'warning' | 'overbudget' | 'no_budget';

export interface CategorySpend {
  category: string;
  amount: number;
  percentageOfSpend: number;
  percentageOfBudget: number;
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

  // Status classification
  let status: BudgetStatus = 'no_budget';
  if (isEnabled) {
    const thresholdCaution = budget?.alertThresholds?.[0] ?? 75;
    const thresholdWarning = budget?.alertThresholds?.[1] ?? 90;

    if (percentageUsed >= 100) {
      status = 'overbudget';
    } else if (percentageUsed >= thresholdWarning) {
      status = 'warning';
    } else if (percentageUsed >= thresholdCaution) {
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
        (category === 'Uncategorized' ? budget?.categoryLimits?.['Other'] : undefined);
      const isOverLimit = !!(allocatedLimit && allocatedLimit > 0 && amount > allocatedLimit);
      return {
        category,
        amount,
        expenseCount: count,
        percentageOfSpend: totalSpentThisMonth > 0 ? (amount / totalSpentThisMonth) * 100 : 0,
        percentageOfBudget: monthlyLimit > 0 ? (amount / monthlyLimit) * 100 : 0,
        allocatedLimit,
        isOverLimit,
      };
    })
    .sort((a, b) => b.amount - a.amount);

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
      title: `Over Budget by ${sym}${overAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`,
      description: `The group has exceeded the ${params.monthName} limit of ${sym}${params.monthlyLimit.toLocaleString('en-IN')}. Consider postponing non-essential shared expenses or revising the limit.`,
      icon: 'TrendingDown',
      tag: 'Critical Alert',
    });
  }
  // 2. High Burn Rate / Predicted Exhaustion
  else if (params.predictedExhaustionDay && params.predictedExhaustionDay <= 31) {
    list.push({
      id: 'exhaustion-warning',
      type: 'warning',
      title: `Budget Projected to Run Out by Day ${params.predictedExhaustionDay}`,
      description: `At the current spending velocity of ${sym}${params.averageDailySpend.toFixed(0)}/day, the group will exhaust its budget before the end of the month.`,
      icon: 'TrendingDown',
      tag: 'Pacing Warning',
    });
  }
  // 3. Healthy Pacing / Projected Surplus (active/future months only)
  else if (params.daysRemaining > 0 && params.status === 'healthy' && params.projectedVariance < 0) {
    const projectedSavings = Math.abs(params.projectedVariance);
    list.push({
      id: 'healthy-pacing',
      type: 'success',
      title: `On Track for ${sym}${projectedSavings.toLocaleString('en-IN', { maximumFractionDigits: 0 })} Surplus`,
      description: `Excellent pace! At current velocity, the group will finish ${params.monthName} well under budget with ~${sym}${projectedSavings.toLocaleString('en-IN', { maximumFractionDigits: 0 })} remaining.`,
      icon: 'TrendingUp',
      tag: 'On Track',
    });
  }

  // 4. Safe Daily Allowance Guidance
  if (params.remainingBudget > 0 && params.daysRemaining > 0) {
    list.push({
      id: 'daily-safe-limit',
      type: 'info',
      title: `Safe Daily Allowance: ${sym}${params.dailySafeLimit.toFixed(0)}/day`,
      description: `To finish within budget for the remaining ${params.daysRemaining} days, keep group expenditures under ${sym}${params.dailySafeLimit.toFixed(0)} daily.`,
      icon: 'ShieldCheck',
      tag: 'Daily Allowance',
    });
  }

  // 5. Category Spike Detection (>40% of spend)
  if (params.categoryBreakdowns.length > 0) {
    const dominantCat = params.categoryBreakdowns[0];
    if (dominantCat.percentageOfSpend >= 40 && dominantCat.amount > 0) {
      list.push({
        id: `dominant-cat-${dominantCat.category}`,
        type: 'warning',
        title: `${dominantCat.category} Dominates ${dominantCat.percentageOfSpend.toFixed(0)}% of Spend`,
        description: `${dominantCat.category} accounts for ${sym}${dominantCat.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} across ${dominantCat.expenseCount} expenses this month. Reviewing shared alternatives here offers the highest savings.`,
        icon: 'PieChart',
        tag: 'Category Spike',
      });
    }

    // Category Overlimit Alert
    const overLimitCat = params.categoryBreakdowns.find((c) => c.isOverLimit);
    if (overLimitCat && overLimitCat.allocatedLimit) {
      list.push({
        id: `cat-overlimit-${overLimitCat.category}`,
        type: 'danger',
        title: `${overLimitCat.category} Exceeded Allocated Limit`,
        description: `Spent ${sym}${overLimitCat.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} out of the ${sym}${overLimitCat.allocatedLimit.toLocaleString('en-IN', { maximumFractionDigits: 0 })} allocated ceiling for ${overLimitCat.category}.`,
        icon: 'TrendingDown',
        tag: 'Category Limit',
      });
    }
  }

  return list;
}
