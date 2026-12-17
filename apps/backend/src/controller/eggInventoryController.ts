import { Request, Response } from "express";
import prisma from "../utils/prisma";

/**
 * GET /egg-inventory?batchId=xxx
 * Egg stock is per batch only. batchId is required for meaningful inventory.
 * - If batchId: returns that batch's egg inventory (BatchEggInventory). Verifies user has access to the batch.
 * - If scope=all: returns the total across all the owner's batches, plus `batches` (per-batch split, only batches with stock).
 * - If no batchId: returns user's egg types with quantities 0 (no batch = no stock).
 */
export const getEggInventory = async (req: Request, res: Response): Promise<any> => {
  try {
    const userId = req.userId as string;
    const batchId = typeof req.query.batchId === "string" ? req.query.batchId : undefined;

    const types = await prisma.eggType.findMany({
      where: { userId },
      orderBy: { displayOrder: "asc" },
      select: { id: true, name: true, code: true },
    });

    if (batchId) {
      const batch = await prisma.batch.findUnique({
        where: { id: batchId },
        include: {
          farm: {
            select: { ownerId: true },
          },
        },
      });
      if (!batch) {
        return res.status(404).json({ message: "Batch not found" });
      }
      if (batch.farm.ownerId !== userId) {
        return res.status(403).json({ message: "Access denied to this batch" });
      }

      const inventories = await prisma.batchEggInventory.findMany({
        where: { batchId },
        select: { eggTypeId: true, quantity: true },
      });

      const quantities: Record<string, number> = {};
      const typesWithQty = types.map((t) => {
        const qty = inventories.find((i) => i.eggTypeId === t.id)?.quantity ?? 0;
        quantities[t.id] = Number(qty);
        return { ...t, quantity: Number(qty) };
      });

      return res.json({
        success: true,
        data: {
          quantities,
          types: typesWithQty,
          batchId,
        },
      });
    }

    // scope=all: combined stock of every batch the owner has (closed batches
    // included while they still hold eggs), plus a per-batch split.
    if (req.query.scope === "all") {
      const inventories = await prisma.batchEggInventory.findMany({
        where: { batch: { farm: { ownerId: userId } }, quantity: { gt: 0 } },
        select: {
          eggTypeId: true,
          quantity: true,
          batch: {
            select: {
              id: true,
              batchNumber: true,
              status: true,
              startDate: true,
              farm: { select: { name: true } },
            },
          },
        },
      });

      const quantities: Record<string, number> = {};
      for (const t of types) quantities[t.id] = 0;
      const byBatch = new Map<
        string,
        {
          batchId: string;
          batchNumber: string;
          farmName: string | null;
          status: string;
          startDate: Date;
          quantities: Record<string, number>;
          total: number;
        }
      >();
      for (const inv of inventories) {
        if (!(inv.eggTypeId in quantities)) continue;
        const qty = Number(inv.quantity);
        quantities[inv.eggTypeId] += qty;
        let row = byBatch.get(inv.batch.id);
        if (!row) {
          row = {
            batchId: inv.batch.id,
            batchNumber: inv.batch.batchNumber,
            farmName: inv.batch.farm?.name ?? null,
            status: inv.batch.status,
            startDate: inv.batch.startDate,
            quantities: {},
            total: 0,
          };
          byBatch.set(inv.batch.id, row);
        }
        row.quantities[inv.eggTypeId] = (row.quantities[inv.eggTypeId] ?? 0) + qty;
        row.total += qty;
      }

      const batches = [...byBatch.values()]
        .sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
        .map(({ startDate: _startDate, ...rest }) => rest);

      return res.json({
        success: true,
        data: {
          quantities,
          types: types.map((t) => ({ ...t, quantity: quantities[t.id] })),
          batches,
        },
      });
    }

    // No batch: egg stock is per batch only, so return types with 0 quantity
    const quantities: Record<string, number> = {};
    const typesWithQty = types.map((t) => {
      quantities[t.id] = 0;
      return { ...t, quantity: 0 };
    });

    return res.json({
      success: true,
      data: {
        quantities,
        types: typesWithQty,
      },
    });
  } catch (error) {
    console.error("Get egg inventory error:", error);
    return res
      .status(500)
      .json({ message: (error as Error)?.message || "Internal server error" });
  }
};
