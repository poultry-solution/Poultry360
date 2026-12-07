import { UserRole } from "@prisma/client";
import { z } from "zod";
import {
  bsMonthStartDayKey,
  getNepalBsMonthWindow,
  toNepalDayKey,
} from "../../../../utils/nepalBsDate";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Shared tool: turn a short natural-language expression into a concrete AD
 * date range that every data tool can consume directly. This is the single
 * source of truth for date parsing in the assistant pipeline — downstream
 * tools accept only pre-resolved `from`/`to` ISO strings (YYYY-MM-DD, AD).
 *
 * Phase 1 supports English keywords + the 12 BS month names. Nepali/Romanized
 * phrases ("yesta mahina", "hijo", …) are deferred to Phase 2 where the LLM
 * will translate them into one of these canonical expressions before calling.
 */

// Case-insensitive, trim + collapse whitespace already done in handler.
const BS_MONTHS = [
  "baisakh", "jestha", "ashadh", "shrawan", "bhadra", "ashwin",
  "kartik", "mangsir", "poush", "magh", "falgun", "chaitra",
] as const;

const BS_MONTH_DISPLAY = [
  "Baisakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin",
  "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra",
];

const SCHEMA = z.object({
  expression: z.string().min(1, "expression is required"),
});

interface DateRangeResult {
  from?: string;
  to?: string;
  label: string;
}

/** Shift an AD day-key "YYYY-MM-DD" by ±N whole calendar days. */
function shiftAdDayKey(dayKey: string, deltaDays: number): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** 0 = Sunday, 6 = Saturday (Nepali week convention: Sunday-start). */
function dayOfWeek(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const resolveDateRangeTool: Tool<z.infer<typeof SCHEMA>, DateRangeResult> = {
  name: "resolve_date_range",
  description:
    "Resolve a short expression (e.g. 'today', 'this week', 'this month', " +
    "'last 7 days', 'Mangsir') into a concrete AD date range. Use before " +
    "any data tool that accepts a date window.",
  // Phase 1 only exposes this to DEALER + SUPER_ADMIN (SUPER_ADMIN is for the
  // dev debug endpoint's own role when invoked without impersonation).
  roles: [UserRole.DEALER, UserRole.SUPER_ADMIN],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<DateRangeResult>> {
    const raw = args.expression.toLowerCase().trim().replace(/\s+/g, " ");

    const today = toNepalDayKey(ctx.now);

    // Keyword table — ordered by specificity.
    switch (raw) {
      case "today":
        return ok({ from: today, to: today, label: "Today" });
      case "yesterday": {
        const y = shiftAdDayKey(today, -1);
        return ok({ from: y, to: y, label: "Yesterday" });
      }
      case "this week": {
        const dow = dayOfWeek(today);
        const start = shiftAdDayKey(today, -dow);
        return ok({ from: start, to: today, label: "This week" });
      }
      case "last week": {
        const dow = dayOfWeek(today);
        const end = shiftAdDayKey(today, -dow - 1);
        const start = shiftAdDayKey(end, -6);
        return ok({ from: start, to: end, label: "Last week" });
      }
      case "this month": {
        const window = getNepalBsMonthWindow(ctx.now);
        const start = toNepalDayKey(window.currentStart);
        return ok({
          from: start,
          to: today,
          label: `This month (${window.monthLabel})`,
        });
      }
      case "last month": {
        const window = getNepalBsMonthWindow(ctx.now);
        const start = toNepalDayKey(window.previousStart);
        const end = shiftAdDayKey(toNepalDayKey(window.currentStart), -1);
        const prevIdx = window.bsMonth === 1 ? 11 : window.bsMonth - 2;
        const prevYr = window.bsMonth === 1 ? window.bsYear - 1 : window.bsYear;
        return ok({
          from: start,
          to: end,
          label: `Last month (${BS_MONTH_DISPLAY[prevIdx]} ${prevYr})`,
        });
      }
      case "all time":
        return ok({ label: "All time" });
    }

    // "last N days" for N ∈ {7, 30, 90}
    const lastN = raw.match(/^last (\d+) days?$/);
    if (lastN) {
      const n = Number(lastN[1]);
      if (n === 7 || n === 30 || n === 90) {
        const from = shiftAdDayKey(today, -(n - 1));
        return ok({ from, to: today, label: `Last ${n} days` });
      }
    }

    // BS month name → resolve to the CURRENT BS year if the month has started,
    // else the previous BS year. "Mangsir" in a year where it's still Kartik
    // means last year's Mangsir.
    const bsIdx = BS_MONTHS.indexOf(raw as (typeof BS_MONTHS)[number]);
    if (bsIdx !== -1) {
      const monthNum = bsIdx + 1;
      const window = getNepalBsMonthWindow(ctx.now);
      const year =
        monthNum <= window.bsMonth ? window.bsYear : window.bsYear - 1;
      const from = bsMonthStartDayKey(year, monthNum);
      const nextMonth = monthNum === 12 ? 1 : monthNum + 1;
      const nextYear = monthNum === 12 ? year + 1 : year;
      const to = shiftAdDayKey(bsMonthStartDayKey(nextYear, nextMonth), -1);
      return ok({
        from,
        to,
        label: `${BS_MONTH_DISPLAY[bsIdx]} ${year}`,
      });
    }

    return {
      ok: false,
      error: {
        code: "UNKNOWN_EXPRESSION",
        message:
          "Try: today, yesterday, this week, last week, this month, last month, " +
          "last 7 days, last 30 days, last 90 days, all time, or a BS month " +
          "name (e.g. Mangsir, Poush).",
      },
    };
  },
};

function ok(data: DateRangeResult): ToolResult<DateRangeResult> {
  return { ok: true, data };
}

registerTool(resolveDateRangeTool);
