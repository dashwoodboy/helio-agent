/**
 * Billing-cycle period math. Users configure when their electricity bill
 * runs: a start day of month (e.g. a 26th-to-26th bill), a cycle length in
 * months (1 = monthly, 3 = quarterly, 12 = yearly…) and, for multi-month
 * cycles, a month in which some period starts (the phase anchor). The
 * defaults (day 1, 1 month) reproduce the plain calendar month.
 */

export interface BillingCycleSettings {
  /** Day of month a billing period starts (1-31; 29-31 clamp in short months). */
  billingCycleDay: number;
  /** Period length in months (1-12). */
  billingCycleMonths: number;
  /** A month (1-12) in which some billing period starts; the phase anchor. */
  billingCycleMonth: number;
}

const daysInMonth = (year: number, month: number): number =>
  // `month` is 1-based; day 0 of the next month is this month's last day.
  new Date(Date.UTC(year, month, 0)).getUTCDate();

const dateKey = (year: number, month: number, day: number): string =>
  `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Period start date for the period at `monthIndex` months since year 0. */
function startOfPeriod(monthIndex: number, startDay: number): { y: number; m: number; d: number } {
  const y = Math.floor(monthIndex / 12);
  const m = (monthIndex % 12) + 1;
  return { y, m, d: Math.min(startDay, daysInMonth(y, m)) };
}

interface Cycle {
  startDay: number;
  months: number;
  anchorMonth: number;
}

function cycleOf(s: BillingCycleSettings): Cycle {
  return {
    startDay: Math.max(1, Math.min(31, Math.floor(s.billingCycleDay) || 1)),
    months: Math.max(1, Math.min(12, Math.floor(s.billingCycleMonths) || 1)),
    anchorMonth: Math.max(1, Math.min(12, Math.floor(s.billingCycleMonth) || 1)),
  };
}

/** Start-month index (months since year 0) of the period containing `dateKey`. */
function startIndexFor(key: string, c: Cycle): number {
  const [y, m, d] = key.split("-").map(Number);
  // Months since year 0 of the date's month and of the anchor phase.
  let monthIndex = y * 12 + (m - 1);
  // Before the start day (clamped for this month), the running period began
  // in an earlier month.
  if (d < Math.min(c.startDay, daysInMonth(y, m))) monthIndex -= 1;
  const anchorIndex = c.anchorMonth - 1; // January of year 0 + phase
  return anchorIndex + Math.floor((monthIndex - anchorIndex) / c.months) * c.months;
}

/** Inclusive from/to range of the period starting at `startIndex`. */
function periodAt(startIndex: number, c: Cycle): { from: string; to: string } {
  const start = startOfPeriod(startIndex, c.startDay);
  const next = startOfPeriod(startIndex + c.months, c.startDay);
  // Inclusive end: the day before the next period starts.
  const endMs = Date.UTC(next.y, next.m - 1, next.d) - 86_400_000;
  const end = new Date(endMs);
  return {
    from: dateKey(start.y, start.m, start.d),
    to: dateKey(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate()),
  };
}

/**
 * The billing period containing `todayKey` ("YYYY-MM-DD"), as an inclusive
 * from/to date-key range (matching how /savings consumes ranges).
 *
 * Periods are `billingCycleMonths` apart, phased so that one starts on
 * `billingCycleDay` of `billingCycleMonth` — stepping from a fixed anchor,
 * so even lengths that don't divide 12 (e.g. 5 months) stay continuous
 * across year boundaries instead of drifting or resetting.
 */
export function billingPeriod(
  todayKey: string,
  s: BillingCycleSettings,
): { from: string; to: string } {
  const c = cycleOf(s);
  return periodAt(startIndexFor(todayKey, c), c);
}

/**
 * The `count` consecutive billing periods ending with the one that contains
 * `anchorKey`, oldest first (so the anchor's own period is the last entry).
 * Consecutive: each period's `from` is the day after the previous one's `to`.
 */
export function previousBillingPeriods(
  anchorKey: string,
  s: BillingCycleSettings,
  count: number,
): { from: string; to: string }[] {
  const c = cycleOf(s);
  const last = startIndexFor(anchorKey, c);
  const out: { from: string; to: string }[] = [];
  for (let i = count - 1; i >= 0; i--) out.push(periodAt(last - i * c.months, c));
  return out;
}
