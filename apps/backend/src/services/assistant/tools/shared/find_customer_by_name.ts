import { UserRole } from "@prisma/client";
import { z } from "zod";
import {
  searchCustomers,
  type CustomerSearchHit,
} from "../../../dealerCustomerService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Finds a dealer's manual customers by partial name or phone match (max 10).
 * The LLM uses this before `get_customer_statement` when the user names a
 * customer in natural language ("Ram ko statement").
 */

const SCHEMA = z.object({
  query: z.string().min(1, "query is required").max(100),
});

interface Result {
  matches: CustomerSearchHit[];
  count: number;
}

export const findCustomerByNameTool: Tool<z.infer<typeof SCHEMA>, Result> = {
  name: "find_customer_by_name",
  description:
    "Search the dealer's customers by partial name or phone match. Returns up " +
    "to 10 matches with id, name, phone, and current balance. Use this to " +
    "resolve a customer the user mentioned before calling get_customer_statement. " +
    "If there are multiple matches, ask the user which one.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx, args): Promise<ToolResult<Result>> {
    const matches = await searchCustomers(ctx.userId, args.query);
    return { ok: true, data: { matches, count: matches.length } };
  },
};

registerTool(findCustomerByNameTool);
