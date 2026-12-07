import { UserRole } from "@prisma/client";
import { z } from "zod";
import { DealerNotFoundError } from "../../../dealerProfitService";
import {
  getInventorySnapshot,
  type InventorySnapshot,
} from "../../../dealerInventoryService";
import { registerTool } from "../registry";
import type { Tool, ToolResult } from "../types";

/**
 * Current inventory levels for the dealer: product list (top 40 by urgency),
 * counts, and total inventory value.
 */

const SCHEMA = z.object({}).optional().default({});

export const getInventorySnapshotTool: Tool<{}, InventorySnapshot> = {
  name: "get_inventory_snapshot",
  description:
    "Current inventory for the dealer: total products, out-of-stock and low-stock " +
    "counts, total inventory value, and a list of up to 40 products (out-of-stock " +
    "first, then low-stock, then in-stock) with their current quantity.",
  roles: [UserRole.DEALER],
  schema: SCHEMA,

  async handler(ctx): Promise<ToolResult<InventorySnapshot>> {
    try {
      const data = await getInventorySnapshot(ctx.userId);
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

registerTool(getInventorySnapshotTool);
