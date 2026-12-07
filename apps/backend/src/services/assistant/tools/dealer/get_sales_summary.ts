import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import {
  computeDealerSalesSummary,
  type DealerSalesSummary,
} from "../../../dealerSalesSummaryService";
import { DealerNotFoundError } from "../../../dealerProfitService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Sales total + count + top-5 customers for an optional AD date window.
 * Uses the same sale filter as `get_profit_loss` so numbers stay consistent
 * between the two tools.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getSalesSummaryTool: Tool<z.infer<typeof SCHEMA>, DealerSalesSummary> = {
  name: "get_sales_summary",
  description:
    "Dealer sales summary for an optional date window: total sales amount, " +
    "transaction count, average per transaction, and top 5 customers by total. " +
    "Use resolve_date_range first to turn relative dates into AD YYYY-MM-DD. " +
    "Omit both dates for all-time.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<DealerSalesSummary>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await computeDealerSalesSummary(ctx.userId, parsed.range);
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

registerTool(getSalesSummaryTool);
