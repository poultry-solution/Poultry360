import { UserRole } from "@prisma/client";
import { z } from "zod";
import {
  computeDealerProfitSummary,
  DealerNotFoundError,
  type DealerProfitSummary,
} from "../../../dealerProfitService";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Dealer profit/loss tool. Wraps `computeDealerProfitSummary` — the exact
 * same computation the existing `/dealer/manual-companies/profit/summary`
 * endpoint uses. Takes AD day-key strings, delegates date-window building
 * to `parseDealerDateRange` for perfect parity with the HTTP endpoint.
 *
 * Omit both `from` and `to` for an all-time summary.
 */

const ISO_DAY = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getProfitLossTool: Tool<z.infer<typeof SCHEMA>, DealerProfitSummary> = {
  name: "get_profit_loss",
  description:
    "Dealer profit/loss summary for an optional date window: " +
    "total purchases, total sales, broiler margin, cost of goods sold, " +
    "and net profit. Dates are AD YYYY-MM-DD (use resolve_date_range first). " +
    "Omit both dates for all-time.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<DealerProfitSummary>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return {
        ok: false,
        error: { code: "INVALID_DATE_RANGE", message: parsed.message },
      };
    }

    try {
      const data = await computeDealerProfitSummary(ctx.userId, parsed.range);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof DealerNotFoundError) {
        return {
          ok: false,
          error: {
            code: "DEALER_NOT_FOUND",
            message: "This account is not set up as a dealer.",
          },
        };
      }
      throw error; // executor normalises other failures
    }
  },
};

registerTool(getProfitLossTool);
