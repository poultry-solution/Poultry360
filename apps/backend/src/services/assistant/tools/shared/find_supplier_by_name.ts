import { UserRole } from "@prisma/client";
import { z } from "zod";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  searchSuppliers,
  type SupplierSearchHit,
} from "../../../dealerSupplierService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Finds a dealer's suppliers (manual companies) by partial name or phone
 * match (max 10, archived suppliers excluded). Use before
 * `get_supplier_statement` to resolve a supplier from natural language.
 */

const SCHEMA = z.object({
  query: z.string().min(1, "query is required").max(100),
});

interface Result {
  matches: SupplierSearchHit[];
  count: number;
}

export const findSupplierByNameTool: Tool<z.infer<typeof SCHEMA>, Result> = {
  name: "find_supplier_by_name",
  description:
    "Search the dealer's suppliers (companies the dealer buys from) by " +
    "partial name or phone match. Returns up to 10 matches with id, name, " +
    "phone, and current balance (positive = dealer owes supplier). Use this " +
    "to resolve a supplier before calling get_supplier_statement. If there " +
    "are multiple matches, ask the user which one.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<Result>> {
    try {
      const matches = await searchSuppliers(ctx.userId, args.query);
      return { ok: true, data: { matches, count: matches.length } };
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

registerTool(findSupplierByNameTool);
