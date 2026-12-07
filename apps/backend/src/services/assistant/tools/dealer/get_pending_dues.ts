import { UserRole } from "@prisma/client";
import { z } from "zod";
import {
  listCustomerPendingDues,
  type PendingDuesResult,
} from "../../../dealerCustomerService";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  listSupplierPendingDues,
  type SupplierDuesResult,
} from "../../../dealerSupplierService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Lists parties with non-zero outstanding balances.
 *
 * `party_role = "customer"` → customers who owe the dealer money.
 * `party_role = "supplier"` → suppliers the dealer owes money to.
 *
 * Capped at 25 rows; `omittedCount` reports the remainder.
 */

const SCHEMA = z.object({
  party_role: z.enum(["customer", "supplier"]),
});

type Result = PendingDuesResult | SupplierDuesResult;

export const getPendingDuesTool: Tool<z.infer<typeof SCHEMA>, Result> = {
  name: "get_pending_dues",
  description:
    "List parties with outstanding balances. Set party_role=\"customer\" for " +
    "customers who owe the dealer, or party_role=\"supplier\" for suppliers " +
    "the dealer owes. Returns up to 25 rows sorted by balance descending; " +
    "omittedCount reports any beyond that.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<Result>> {
    try {
      const data =
        args.party_role === "customer"
          ? await listCustomerPendingDues(ctx.userId)
          : await listSupplierPendingDues(ctx.userId);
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

registerTool(getPendingDuesTool);
