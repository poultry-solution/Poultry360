import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getAccountBalances } from "../../../dealerCashflowService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Dealer's current cash + bank balances. Wraps the existing
 * `dealerCashflowService.getAccountBalances` (already a pure service).
 *
 * No date arg — current balance only. "As-of" questions can come later
 * with a dedicated tool; the common case is "what's my cash?".
 */

const SCHEMA = z.object({}).optional().default({});

interface CashBalanceAccount {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  balance: number;
}

interface CashBalanceResult {
  total: number;
  accounts: CashBalanceAccount[];
}

export const getCashBalanceTool: Tool<{}, CashBalanceResult> = {
  name: "get_cash_balance",
  description:
    "Dealer's current cash and bank account balances (sum + per-account breakdown). " +
    "No date parameter — returns the latest balance now. Use for questions like " +
    "'how much cash do I have?'.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx): Promise<ToolResult<CashBalanceResult>> {
    const accounts = await getAccountBalances(ctx.userId); // excludes archived by default
    const mapped: CashBalanceAccount[] = accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: Math.round(a.balance * 100) / 100,
    }));
    const total = Math.round(mapped.reduce((s, a) => s + a.balance, 0) * 100) / 100;
    return { ok: true, data: { total, accounts: mapped } };
  },
};

registerTool(getCashBalanceTool);
