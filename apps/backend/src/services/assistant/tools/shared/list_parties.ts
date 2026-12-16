import { UserRole } from "@prisma/client";
import { z } from "zod";
import {
  listCustomers,
  type CustomerListResult,
} from "../../../dealerCustomerService";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  listSuppliers,
  type SupplierListResult,
} from "../../../dealerSupplierService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Unified party-list tool. Replaces the earlier `find_customer_by_name`,
 * `find_supplier_by_name`, and `get_pending_dues` tools. The LLM picks
 * party_role + optional filters; the service picks the sensible default
 * sort (balance for owing, name for a search query, most-recent otherwise).
 */

const SCHEMA = z.object({
  party_role: z.enum(["customer", "supplier"]),
  query: z.string().min(1).max(100).optional(),
  only_owing: z.boolean().optional(),
});

type Result = CustomerListResult | SupplierListResult;

export const listPartiesTool: Tool<z.infer<typeof SCHEMA>, Result> = {
  name: "list_parties",
  description:
    "List the dealer's customers or suppliers. Returns up to 25 rows with id, " +
    "name, phone, and current balance, plus totalCount and totalBalance " +
    "(summed over EVERY matching row, not just the returned 25). " +
    "party_role=\"customer\" → customers (balance > 0 means customer owes dealer). " +
    "party_role=\"supplier\" → suppliers (balance > 0 means dealer owes supplier). " +
    "Optional query filters by partial name or phone match. " +
    "Optional only_owing=true restricts to parties with balance > 0, " +
    "sorted by balance descending. " +
    "Without filters, sorted by most recently updated. " +
    "Use this before get_customer_statement or get_supplier_statement to " +
    "resolve a party id when the user names someone. If multiple matches, " +
    "ask the user which one.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<Result>> {
    try {
      const data =
        args.party_role === "customer"
          ? await listCustomers(ctx.userId, {
              query: args.query,
              onlyOwing: args.only_owing,
            })
          : await listSuppliers(ctx.userId, {
              query: args.query,
              onlyOwing: args.only_owing,
            });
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

registerTool(listPartiesTool);
