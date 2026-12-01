import { describe, expect, it } from "vitest";
import { billingPeriod, previousBillingPeriods } from "../src/lib/billing.js";

const cycle = (day: number, months = 1, month = 1) => ({
  billingCycleDay: day,
  billingCycleMonths: months,
  billingCycleMonth: month,
});

describe("billingPeriod", () => {
  it("defaults (day 1, monthly) reproduce the calendar month", () => {
    expect(billingPeriod("2026-06-15", cycle(1))).toEqual({
      from: "2026-06-01",
      to: "2026-06-30",
    });
    expect(billingPeriod("2026-02-01", cycle(1))).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  it("a 26th-to-26th bill wraps across the month boundary", () => {
    // On the 25th the running bill started on the 26th of LAST month…
    expect(billingPeriod("2026-01-25", cycle(26))).toEqual({
      from: "2025-12-26",
      to: "2026-01-25",
    });
    // …and on the 26th a new bill starts.
    expect(billingPeriod("2026-01-26", cycle(26))).toEqual({
      from: "2026-01-26",
      to: "2026-02-25",
    });
  });

  it("start days 29-31 clamp to the last day of short months", () => {
    // Mid-February: the bill started on Jan 31; the next starts Feb 28.
    expect(billingPeriod("2026-02-10", cycle(31))).toEqual({
      from: "2026-01-31",
      to: "2026-02-27",
    });
    // On the clamped day itself a new period starts.
    expect(billingPeriod("2026-02-28", cycle(31))).toEqual({
      from: "2026-02-28",
      to: "2026-03-30",
    });
  });

  it("quarterly bills follow the anchor month", () => {
    // Quarterly, anchored at Feb 26: periods start Feb/May/Aug/Nov 26.
    expect(billingPeriod("2026-07-01", cycle(26, 3, 2))).toEqual({
      from: "2026-05-26",
      to: "2026-08-25",
    });
    expect(billingPeriod("2026-02-25", cycle(26, 3, 2))).toEqual({
      from: "2025-11-26",
      to: "2026-02-25",
    });
  });

  it("5-month cycles stay continuous across year boundaries", () => {
    // Anchored at Jan (of some year): …Jun 2025, Nov 2025, Apr 2026, Sep 2026…
    expect(billingPeriod("2026-01-10", cycle(1, 5, 1))).toEqual({
      from: "2025-11-01",
      to: "2026-03-31",
    });
    // The next period picks up exactly where the previous ended.
    expect(billingPeriod("2026-04-01", cycle(1, 5, 1))).toEqual({
      from: "2026-04-01",
      to: "2026-08-31",
    });
  });

  it("previousBillingPeriods ends with the anchor's period and is gap-free", () => {
    const periods = previousBillingPeriods("2026-12-01", cycle(26), 12);
    expect(periods).toHaveLength(12);
    // Last entry is the running bill…
    expect(periods[11]).toEqual(billingPeriod("2026-12-01", cycle(26)));
    // …and every period starts the day after the previous one ends.
    for (let i = 1; i < periods.length; i++) {
      const prevEnd = new Date(`${periods[i - 1].to}T00:00:00Z`).getTime();
      const nextStart = new Date(`${periods[i].from}T00:00:00Z`).getTime();
      expect(nextStart - prevEnd).toBe(86_400_000);
    }
    // 12 monthly bills from a 26th cycle reach back exactly one year.
    expect(periods[0].from).toBe("2025-12-26");
  });

  it("previousBillingPeriods stays gap-free on day-31 and quarterly cycles", () => {
    for (const c of [cycle(31), cycle(26, 3, 2), cycle(1, 5, 1)]) {
      const periods = previousBillingPeriods("2026-03-10", c, 8);
      for (let i = 1; i < periods.length; i++) {
        const prevEnd = new Date(`${periods[i - 1].to}T00:00:00Z`).getTime();
        const nextStart = new Date(`${periods[i].from}T00:00:00Z`).getTime();
        expect(nextStart - prevEnd).toBe(86_400_000);
      }
    }
  });

  it("yearly bills anchored mid-year", () => {
    expect(billingPeriod("2026-03-15", cycle(1, 12, 7))).toEqual({
      from: "2025-07-01",
      to: "2026-06-30",
    });
    expect(billingPeriod("2026-07-01", cycle(1, 12, 7))).toEqual({
      from: "2026-07-01",
      to: "2027-06-30",
    });
  });
});
