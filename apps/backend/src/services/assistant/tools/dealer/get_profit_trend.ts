import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  computeProfitTrend,
  type ProfitTrendResult,
} from "../../../dealerTrendService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Dealer profit (sales − COGS + broiler margin) over time, bucketed by
 * day / week / BS month. Up to 24 buckets + full-window total.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  granularity: z.enum(["day", "week", "month"]),
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getProfitTrendTool: Tool<z.infer<typeof SCHEMA>, ProfitTrendResult> = {
  name: "get_profit_trend",
  description:
    "Dealer profit over time (normal sales − cost of goods sold + settled " +
    "broiler margin), bucketed by day, week, or BS month. Returns up to 24 " +
    "most recent buckets plus a window total. Use for 'how has profit " +
    "changed' / 'month-to-month profit' questions.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<ProfitTrendResult>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await computeProfitTrend(ctx.userId, parsed.range, args.granularity);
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

registerTool(getProfitTrendTool);
