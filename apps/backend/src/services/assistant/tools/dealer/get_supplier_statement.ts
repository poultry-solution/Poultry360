import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  getSupplierStatement,
  SupplierNotFoundError,
  type SupplierStatement,
} from "../../../dealerSupplierService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Returns a dealer's supplier (manual company) statement summary for an
 * optional date window: supplier info, current balance (positive = dealer
 * owes supplier), total purchases/payments/adjustments in window, movement
 * count, and the 20 most recent movements merged across purchases, payments,
 * and adjustments.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  supplier_id: z.string().min(1, "supplier_id is required"),
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getSupplierStatementTool: Tool<z.infer<typeof SCHEMA>, SupplierStatement> = {
  name: "get_supplier_statement",
  description:
    "Dealer supplier statement for an optional date window: supplier info, " +
    "current balance (positive = dealer owes supplier), totals for purchases, " +
    "payments, and adjustments, plus up to 20 most recent merged movements. " +
    "Resolve supplier_id with find_supplier_by_name first. Dates are AD YYYY-MM-DD.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<SupplierStatement>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await getSupplierStatement(ctx.userId, args.supplier_id, parsed.range);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof DealerNotFoundError) {
        return {
          ok: false,
          error: { code: "DEALER_NOT_FOUND", message: "This account is not set up as a dealer." },
        };
      }
      if (error instanceof SupplierNotFoundError) {
        return {
          ok: false,
          error: {
            code: "SUPPLIER_NOT_FOUND",
            message: "No matching supplier for this dealer. Try searching again.",
          },
        };
      }
      throw error;
    }
  },
};

registerTool(getSupplierStatementTool);
