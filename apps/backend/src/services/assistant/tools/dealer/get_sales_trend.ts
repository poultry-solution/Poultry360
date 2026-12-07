import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  computeSalesTrend,
  type SalesTrendResult,
} from "../../../dealerTrendService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Sales + money-collected trend bucketed by day, Sunday-start week, or BS
 * month. Returns up to 24 buckets (most recent) plus the full-window total.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  granularity: z.enum(["day", "week", "month"]),
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getSalesTrendTool: Tool<z.infer<typeof SCHEMA>, SalesTrendResult> = {
  name: "get_sales_trend",
  description:
    "Dealer sales over time, bucketed by day, week (Sunday-start), or BS " +
    "month. Returns up to 24 most recent buckets (with omittedBuckets for " +
    "any older) and a window total. Use for 'how did sales change this year' " +
    "and similar multi-period questions. Dates are AD YYYY-MM-DD (use " +
    "resolve_date_range for relative windows).",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<SalesTrendResult>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await computeSalesTrend(ctx.userId, parsed.range, args.granularity);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof DealerNotFoundError) {
        return {
          ok: false,
          error: { code: "DEALER_NOT_FOUND", message: "This account is not set up as a dealer." },
        };
      }
      throw error;
    }
  },
};

registerTool(getSalesTrendTool);
