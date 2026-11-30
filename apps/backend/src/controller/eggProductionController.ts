import { Request, Response } from "express";
import prisma from "../utils/prisma";
import { parseNepalRange } from "../utils/dealerSaleDateRange";
import {
  CreateEggProductionSchema,
  UpdateEggProductionSchema,
} from "@myapp/shared-types";
import { EggStockError, takeEggStock } from "../utils/eggStock";

/** Updates per-batch egg inventory (BatchEggInventory) for production create/update/delete. */
async function updateBatchEggInventoryForProduction(
  tx: any,
  batchId: string,
  delta: Record<string, number>
) {
  for (const [eggTypeId, count] of Object.entries(delta)) {
    if (count === 0) continue;
    if (count > 0) {
      const existing = await tx.batchEggInventory.findUnique({
        where: { batchId_eggTypeId: { batchId, eggTypeId } },
      });
      if (existing) {
        await tx.batchEggInventory.update({
          where: { id: existing.id },
          data: { quantity: { increment: count } },
        });
      } else {
        await tx.batchEggInventory.create({
          data: { batchId, eggTypeId, quantity: count },
        });
      }
    } else {
      // Removing eggs that were already sold would make stock negative.
      await takeEggStock(tx, batchId, eggTypeId, Math.abs(count), "remove");
    }
  }
}

/** Clear status codes for errors thrown inside the transactions below. */
function sendEggProductionError(res: Response, error: any) {
  const message: string = error?.message || "Internal server error";
  const status =
    error instanceof EggStockError
      ? 400
      : /not found/i.test(message)
        ? 404
        : message === "Access denied"
          ? 403
          : /only for Layers/i.test(message)
            ? 400
            : 500;
  return res.status(status).json({ message: status === 500 ? "Internal server error" : message });
}

// GET /batches/:id/egg-production
export const getEggProductionByBatch = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id: batchId } = req.params;
    const { startDate, endDate } = req.query;
    const currentUserId = req.userId as string;

    const batch = await prisma.batch.findUnique({
      where: { id: batchId },
      include: {
        farm: {
          select: {
            id: true,
            ownerId: true,
          },
        },
      },
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }
    if (batch.batchType !== "LAYERS") {
      return res.status(400).json({
        message: "Egg production is only available for Layers batches",
      });
    }

    if (batch.farm.ownerId !== currentUserId) {
      return res.status(403).json({ message: "Access denied to this batch" });
    }

    const where: any = { batchId };
    const rangeResult = parseNepalRange(startDate, endDate);
    if (!rangeResult.ok) {
      return res.status(400).json({ message: rangeResult.message });
    }
    if (Object.keys(rangeResult.filter).length) {
      where.date = rangeResult.filter;
    }

    const include = {
      entries: {
        include: { eggType: { select: { id: true, name: true, code: true } } },
      },
    };

    // Optional paging (?page=1&limit=10). Without `page` the reply is exactly as before
    // (every record), so other callers do not change. With it: one page of rows plus
    // totals of ALL matching records, so the totals row never depends on the page.
    if (req.query.page !== undefined) {
      const page = Number(req.query.page);
      const limit = req.query.limit === undefined ? 10 : Number(req.query.limit);
      if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
        return res.status(400).json({ message: "page must be 1 or more and limit between 1 and 100" });
      }
      const [total, rows, byType] = await Promise.all([
        prisma.eggProduction.count({ where }),
        prisma.eggProduction.findMany({
          where,
          // id breaks ties so rows never jump between pages.
          orderBy: [{ date: "desc" }, { createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * limit,
          take: limit,
          include,
        }),
        prisma.eggProductionEntry.groupBy({
          by: ["eggTypeId"],
          where: { eggProduction: where },
          _sum: { count: true },
        }),
      ]);
      const totalsByType = byType.map((row) => ({ eggTypeId: row.eggTypeId, count: Number(row._sum.count ?? 0) }));
      return res.json({
        success: true,
        data: rows,
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
        totals: { byType: totalsByType, total: totalsByType.reduce((s, r) => s + r.count, 0) },
      });
    }

    const records = await prisma.eggProduction.findMany({
      where,
      orderBy: { date: "desc" },
      include,
    });

    return res.json({
      success: true,
      data: records,
    });
  } catch (error) {
    console.error("Get egg production error:", error);
    return res
      .status(500)
      .json({ message: (error as Error)?.message || "Internal server error" });
  }
};

// POST /batches/:id/egg-production
export const createEggProduction = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id: batchId } = req.params;
    const currentUserId = req.userId as string;

    const parsed = CreateEggProductionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.message });
    }
    const { date, countByType } = parsed.data;

    const record = await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: { farm: { select: { ownerId: true } } },
      });
      if (!batch) throw new Error("Batch not found");
      if (batch.batchType !== "LAYERS")
        throw new Error("Egg production is only for Layers batches");

      const hasAccess = batch.farm.ownerId === currentUserId;
      if (!hasAccess) throw new Error("Access denied");

      const created = await tx.eggProduction.create({
        data: {
          batchId,
          date: new Date(date),
        },
      });

      const counts = countByType ?? {};
      for (const [eggTypeId, count] of Object.entries(counts)) {
        if (Number(count) > 0) {
          await tx.eggProductionEntry.create({
            data: {
              eggProductionId: created.id,
              eggTypeId,
              count: Number(count),
            },
          });
        }
      }

      await updateBatchEggInventoryForProduction(tx, batchId, {
        ...Object.fromEntries(
          Object.entries(counts).map(([k, v]) => [k, Number(v) || 0])
        ),
      });

      return tx.eggProduction.findUnique({
        where: { id: created.id },
        include: {
          entries: {
            include: { eggType: { select: { id: true, name: true, code: true } } },
          },
        },
      });
    });

    return res.status(201).json({ success: true, data: record });
  } catch (error: any) {
    console.error("Create egg production error:", error);
    return sendEggProductionError(res, error);
  }
};

// PUT /batches/:id/egg-production/:recordId
export const updateEggProduction = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id: batchId, recordId } = req.params;
    const currentUserId = req.userId as string;

    const parsed = UpdateEggProductionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.message });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: { farm: { select: { ownerId: true } } },
      });
      if (!batch) throw new Error("Batch not found");
      if (batch.batchType !== "LAYERS")
        throw new Error("Egg production is only for Layers batches");
      if (batch.farm.ownerId !== currentUserId) throw new Error("Access denied");

      const existing = await tx.eggProduction.findFirst({
        where: { id: recordId, batchId },
        include: { entries: true },
      });
      if (!existing) throw new Error("Egg production record not found");

      const oldByType: Record<string, number> = {};
      for (const e of existing.entries) {
        oldByType[e.eggTypeId] = e.count;
      }
      const newByType = parsed.data.countByType ?? oldByType;

      const allTypeIds = new Set([...Object.keys(oldByType), ...Object.keys(newByType)]);
      const delta: Record<string, number> = {};
      for (const tid of allTypeIds) {
        const oldVal = oldByType[tid] ?? 0;
        const newVal = newByType[tid] ?? 0;
        delta[tid] = newVal - oldVal;
      }

      if (parsed.data.date) {
        await tx.eggProduction.update({
          where: { id: recordId },
          data: { date: new Date(parsed.data.date) },
        });
      }

      await tx.eggProductionEntry.deleteMany({ where: { eggProductionId: recordId } });
      for (const [eggTypeId, count] of Object.entries(newByType)) {
        if (Number(count) > 0) {
          await tx.eggProductionEntry.create({
            data: {
              eggProductionId: recordId,
              eggTypeId,
              count: Number(count),
            },
          });
        }
      }

      await updateBatchEggInventoryForProduction(tx, batchId, delta);

      return tx.eggProduction.findUnique({
        where: { id: recordId },
        include: {
          entries: {
            include: { eggType: { select: { id: true, name: true, code: true } } },
          },
        },
      });
    });

    return res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error("Update egg production error:", error);
    return sendEggProductionError(res, error);
  }
};

// DELETE /batches/:id/egg-production/:recordId
export const deleteEggProduction = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id: batchId, recordId } = req.params;
    const currentUserId = req.userId as string;

    await prisma.$transaction(async (tx) => {
      const batch = await tx.batch.findUnique({
        where: { id: batchId },
        include: { farm: { select: { ownerId: true } } },
      });
      if (!batch) throw new Error("Batch not found");
      if (batch.batchType !== "LAYERS")
        throw new Error("Egg production is only for Layers batches");
      if (batch.farm.ownerId !== currentUserId) throw new Error("Access denied");

      const existing = await tx.eggProduction.findFirst({
        where: { id: recordId, batchId },
        include: { entries: true },
      });
      if (!existing) throw new Error("Egg production record not found");

      const delta: Record<string, number> = {};
      for (const e of existing.entries) {
        delta[e.eggTypeId] = -e.count;
      }
      await updateBatchEggInventoryForProduction(tx, batchId, delta);

      await tx.eggProduction.delete({ where: { id: recordId } });
    });

    return res.json({ success: true, message: "Record deleted" });
  } catch (error: any) {
    console.error("Delete egg production error:", error);
    return sendEggProductionError(res, error);
  }
};
