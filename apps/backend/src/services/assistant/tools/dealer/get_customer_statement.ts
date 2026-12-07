import { UserRole } from "@prisma/client";
import { z } from "zod";
import { parseDealerDateRange } from "../../../../utils/dealerSaleDateRange";
import {
  CustomerNotFoundError,
  getCustomerStatement,
  type CustomerStatement,
} from "../../../dealerCustomerService";
import { DealerNotFoundError } from "../../../dealerProfitService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Returns a dealer's customer statement summary for an optional date window:
 * party info, current balance, total amount in window, movement count, and
 * the 20 most recent ledger entries. Call find_customer_by_name first to
 * resolve the customer id if the user named a customer.
 */

const ISO_DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD (AD)");

const SCHEMA = z.object({
  customer_id: z.string().min(1, "customer_id is required"),
  from: ISO_DAY.optional(),
  to: ISO_DAY.optional(),
});

export const getCustomerStatementTool: Tool<z.infer<typeof SCHEMA>, CustomerStatement> = {
  name: "get_customer_statement",
  description:
    "Dealer customer statement for an optional date window: party info, current " +
    "balance (positive = customer owes dealer), total amount, movement count, " +
    "and up to 20 most recent movements. Resolve customer_id with " +
    "find_customer_by_name first. Dates are AD YYYY-MM-DD (use resolve_date_range).",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<CustomerStatement>> {
    const parsed = parseDealerDateRange(args.from, args.to);
    if (!parsed.ok) {
      return { ok: false, error: { code: "INVALID_DATE_RANGE", message: parsed.message } };
    }
    try {
      const data = await getCustomerStatement(ctx.userId, args.customer_id, parsed.range);
      return { ok: true, data };
    } catch (error) {
      if (error instanceof DealerNotFoundError) {
        return {
          ok: false,
          error: { code: "DEALER_NOT_FOUND", message: "This account is not set up as a dealer." },
        };
      }
      if (error instanceof CustomerNotFoundError) {
        return {
          ok: false,
          error: {
            code: "CUSTOMER_NOT_FOUND",
            message: "No matching customer for this dealer. Try searching again.",
          },
        };
      }
      throw error;
    }
  },
};

registerTool(getCustomerStatementTool);
