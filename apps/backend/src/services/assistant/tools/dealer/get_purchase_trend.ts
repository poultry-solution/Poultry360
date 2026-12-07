import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  computePurchaseTrend,
  type PurchaseTrendResult,
} from "../../../dealerTrendService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Dealer manual purchases over time, bucketed by day / week / BS month. Up
 * to 24 buckets (most recent) + full-window total.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  granularity: z.enum(["day", "week", "month"]),
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getPurchaseTrendTool: Tool<z.infer<typeof SCHEMA>, PurchaseTrendResult> = {
  name: "get_purchase_trend",
  description:
    "Dealer purchases over time, bucketed by day, week (Sunday-start), or " +
    "BS month. Returns up to 24 most recent buckets with amount + count per " +
    "bucket, plus a window total. Use for 'how have purchases changed' " +
    "questions. Dates are AD YYYY-MM-DD (use resolve_date_range for relative " +
    "windows).",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<PurchaseTrendResult>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await computePurchaseTrend(ctx.userId, parsed.range, args.granularity);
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

registerTool(getPurchaseTrendTool);
