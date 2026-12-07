import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  computeDealerPurchaseSummary,
  type DealerPurchaseSummary,
} from "../../../dealerPurchaseSummaryService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Purchase total + count + top-5 suppliers for an optional AD date window.
 * Matches the purchase filter used by `get_profit_loss`.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getPurchaseSummaryTool: Tool<z.infer<typeof SCHEMA>, DealerPurchaseSummary> = {
  name: "get_purchase_summary",
  description:
    "Dealer purchase summary for an optional date window: total amount paid, " +
    "transaction count, average per transaction, and top 5 suppliers by total. " +
    "Use resolve_date_range first for relative dates. Omit both dates for all-time.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<DealerPurchaseSummary>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await computeDealerPurchaseSummary(ctx.userId, parsed.range);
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

registerTool(getPurchaseSummaryTool);
