import { nepalBatchDay } from "../utils/nepalBsDate";
import { Request, Response } from "express";
import bcrypt from "bcrypt";
import prisma from "../utils/prisma";
import {
  BatchStatus,
  BatchType,
  InventoryItemType,
  InventoryTransactionType,
  UserRole,
} from "@prisma/client";
import {
  CreateBatchSchema,
  UpdateBatchSchema,
  BatchSchema,
} from "@myapp/shared-types";
import { getFarmerInventoryUnitCosts } from "../services/farmerInventoryDomain";
import {
  calculateFarmerBatchFcr,
  endOfNepalDay,
  getFarmerBatchFcrHistory,
  withoutCfcr,
  refreshFarmerFcrHistorySafely,
  startOfNepalDay,
} from "../services/farmerFcrService";
import { CloseBatchFcrSchema } from "../validation/fcrSchemas";
import { closureLeftWhere, naturalDeathWhere } from "../services/farmerAnalytics/scope";
import { assembleEggCost, loadEggCostInput, parseEggCostSettings } from "../services/layerEggCostService";
import { assembleBirdCost, loadBirdCostInput, parseMarketRate } from "../services/broilerBirdCostService";
import {
  batchScopedBy,
  farmScopedBy,
  userOwnsFarm,
} from "../services/ownershipService";
import { ACCOUNT_FEATURE_KEYS, isAccountFeatureEnabled } from "../services/accountFeatureService";

// cFCR target and correction are set once per account in Settings (FarmerFcrSettings),
// not per batch, so these old per-batch fields are refused.
function hasCfcrFields(body: unknown) {
  const input = (body || {}) as Record<string, unknown>;
  return "cfcrTargetWeightKg" in input || "cfcrCorrectionFactorPerKg" in input;
}

// ==================== GET ALL BATCHES ====================
export const getAllBatches = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { page = 1, limit = 10, farmId, status, search, batchType } = req.query;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    const currentPage = Math.max(1, Number(page) || 1);
    const pageSize = Math.max(1, Number(limit) || 10);
    const skip = (currentPage - 1) * pageSize;

    // Build where clause
    const where: any = {};

    Object.assign(where, batchScopedBy(currentUserId!, currentUserRole));

    if (farmId) {
      if (!(await userOwnsFarm(farmId as string, currentUserId!, currentUserRole))) {
        return res.status(404).json({ message: "Farm not found" });
      }
      where.farmId = farmId as string;
    }

    if (status) {
      where.status = status as BatchStatus;
    }

    if (batchType) {
      where.batchType = batchType as BatchType;
    }

    if (search) {
      where.batchNumber = { contains: search as string, mode: "insensitive" };
    }

    const [batches, total, allMatchingBatches] = await Promise.all([
      prisma.batch.findMany({
        where,
        skip,
        take: pageSize,
        include: {
          farm: {
            select: {
              id: true,
              name: true,
              capacity: true,
              owner: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          },
          _count: {
            select: {
              expenses: true,
              sales: true,
              mortalities: true,
              vaccinations: true,
              feedConsumptions: true,
              birdWeights: true,
            },
          },
        },
        orderBy: { startDate: "desc" },
      }),
      prisma.batch.count({ where }),
      prisma.batch.findMany({
        where,
        select: {
          id: true,
          status: true,
          initialChicks: true,
        },
      }),
    ]);

    const allBatchIds = allMatchingBatches.map((batch) => batch.id);
    const groupedMortalityTotals =
      allBatchIds.length > 0
        ? await prisma.mortality.groupBy({
            by: ["batchId"],
            where: {
              batchId: {
                in: allBatchIds,
              },
            },
            _sum: {
              count: true,
            },
          })
        : [];

    const mortalityMap = new Map(
      groupedMortalityTotals.map((entry) => [
        entry.batchId,
        Number(entry._sum.count || 0),
      ])
    );

    const batchesWithCurrentChicks = batches.map((batch) => {
      const totalMortality = mortalityMap.get(batch.id) || 0;
      const currentChicks = batch.initialChicks - totalMortality;

      return {
        ...batch,
        currentChicks: Math.max(0, currentChicks),
      };
    });

    const summary = allMatchingBatches.reduce(
      (acc, batch) => {
        const totalMortality = mortalityMap.get(batch.id) || 0;
        const currentChicks = Math.max(0, batch.initialChicks - totalMortality);

        acc.totalBatches += 1;
        acc.totalInitialChicks += batch.initialChicks;
        acc.totalCurrentChicks += currentChicks;

        if (batch.status === BatchStatus.ACTIVE) {
          acc.activeBatches += 1;
        } else {
          acc.closedBatches += 1;
        }

        return acc;
      },
      {
        totalBatches: 0,
        activeBatches: 0,
        closedBatches: 0,
        totalInitialChicks: 0,
        totalCurrentChicks: 0,
      }
    );

    return res.json({
      success: true,
      data: batchesWithCurrentChicks,
      pagination: {
        page: currentPage,
        limit: pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
      summary,
    });
  } catch (error) {
    console.error("Get all batches error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== GET BATCH BY ID ====================
export const getBatchById = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    // Embed ownership in the query so non-owners get 404 (not 403) to prevent enumeration.
    let ownershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      ownershipWhere = { farm: { ownerId: currentUserId } };
    }
    const batch = await prisma.batch.findFirst({
      where: { id, ...ownershipWhere },
      include: {
        farm: {
          select: {
            id: true,
            name: true,
            capacity: true,
            owner: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        expenses: {
          select: {
            id: true,
            date: true,
            amount: true,
            description: true,
            quantity: true,
            unitPrice: true,
            category: {
              select: {
                id: true,
                name: true,
                type: true,
              },
            },
          },
          orderBy: { date: "desc" },
        },
        sales: {
          select: {
            id: true,
            date: true,
            amount: true,
            quantity: true,
            unitPrice: true,
            description: true,
            isCredit: true,
            paidAmount: true,
            dueAmount: true,
            category: {
              select: {
                id: true,
                name: true,
                type: true,
              },
            },
          },
          orderBy: { date: "desc" },
        },
        mortalities: {
          select: {
            id: true,
            date: true,
            count: true,
            reason: true,
            createdAt: true,
          },
          orderBy: { date: "desc" },
        },
        vaccinations: {
          select: {
            id: true,
            vaccineName: true,
            scheduledDate: true,
            completedDate: true,
            status: true,
            notes: true,
            createdAt: true,
          },
          orderBy: { scheduledDate: "asc" },
        },
        feedConsumptions: {
          select: {
            id: true,
            date: true,
            quantity: true,
            feedType: true,
            createdAt: true,
          },
          orderBy: { date: "desc" },
        },
        birdWeights: {
          select: {
            id: true,
            date: true,
            avgWeight: true,
            sampleCount: true,
            createdAt: true,
          },
          orderBy: { date: "desc" },
        },
        _count: {
          select: {
            expenses: true,
            sales: true,
            mortalities: true,
            vaccinations: true,
            feedConsumptions: true,
            birdWeights: true,
          },
        },
      },
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    // Calculate current chicks
    const totalMortality = await prisma.mortality.aggregate({
      where: { batchId: batch.id },
      _sum: { count: true },
    });

    const currentChicks =
      batch.initialChicks - Number(totalMortality._sum.count || 0);

    return res.json({
      success: true,
      data: {
        ...batch,
        currentChicks: Math.max(0, currentChicks),
      },
    });
  } catch (error) {
    console.error("Get batch by ID error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== GET FARM BATCHES ====================
export const getFarmBatches = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { farmId } = req.params;
    const { status, page = 1, limit = 10 } = req.query;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    const skip = (Number(page) - 1) * Number(limit);

    // Check if user has access to this farm
    const farm = await prisma.farm.findUnique({
      where: { id: farmId },
    });

    if (!farm) {
      return res.status(404).json({ message: "Farm not found" });
    }

    if (farm.ownerId !== currentUserId) {
      return res.status(403).json({ message: "Access denied" });
    }

    const where: any = { farmId };

    if (status) {
      where.status = status as BatchStatus;
    }

    const [batches, total] = await Promise.all([
      prisma.batch.findMany({
        where,
        skip,
        take: Number(limit),
        include: {
          _count: {
            select: {
              expenses: true,
              sales: true,
              mortalities: true,
              vaccinations: true,
              feedConsumptions: true,
              birdWeights: true,
            },
          },
        },
        orderBy: { startDate: "desc" },
      }),
      prisma.batch.count({ where }),
    ]);

    // Calculate current chicks for each batch
    const batchesWithCurrentChicks = await Promise.all(
      batches.map(async (batch) => {
        const totalMortality = await prisma.mortality.aggregate({
          where: { batchId: batch.id },
          _sum: { count: true },
        });

        const currentChicks =
          batch.initialChicks - Number(totalMortality._sum.count || 0);

        return {
          ...batch,
          currentChicks: Math.max(0, currentChicks),
        };
      })
    );

    return res.json({
      success: true,
      data: batchesWithCurrentChicks,
      pagination: {
        page: Number(page),
        limit: Number(limit),
        total,
        totalPages: Math.ceil(total / Number(limit)),
      },
    });
  } catch (error) {
    console.error("Get farm batches error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== CREATE BATCH ====================
export const createBatch = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    // Validate request body
    const { success, data, error } = CreateBatchSchema.safeParse(req.body);
    if (!success) {
      return res.status(400).json({ message: error?.message });
    }
    if (hasCfcrFields(req.body)) {
      return res.status(400).json({ message: "cFCR is set once for all batches in Settings." });
    }

    // Check if farm exists and user has access
    const farm = await prisma.farm.findUnique({
      where: { id: data.farmId },
    });

    if (!farm || farm.ownerId !== currentUserId) {
      return res.status(404).json({ message: "Farm not found" });
    }

    // Check if batch number already exists for this farm
    const existingBatch = await prisma.batch.findUnique({
      where: {
        farmId_batchNumber: {
          farmId: data.farmId,
          batchNumber: data.batchNumber,
        },
      },
    });

    if (existingBatch) {
      return res.status(400).json({
        message: "Batch number already exists for this farm",
      });
    }

    // Create batch and deduct chicks from inventory in a transaction (supports multiple allocations)
    const result = await prisma.$transaction(async (tx) => {
      const { chicksInventory } = data as any;

      if (!Array.isArray(chicksInventory) || chicksInventory.length === 0) {
        throw new Error(
          "chicksInventory array with at least one allocation is required"
        );
      }

      // Validate each allocation, ensure sufficient stock per item, and compute pricing (effective rate = total cost / total qty, handles paid + free)
      const itemIds = chicksInventory.map((allocation: any) => allocation.itemId);
      const effectiveCosts = await getFarmerInventoryUnitCosts(tx, itemIds);
      const allocations = await Promise.all(
        chicksInventory.map(async (alloc: any) => {
          const item = await tx.inventoryItem.findFirst({
            where: {
              id: alloc.itemId,
              userId: farm.ownerId,
              itemType: InventoryItemType.CHICKS,
              deletedAt: null,
            },
          });
          if (!item) {
            throw new Error(`Chicks inventory item not found: ${alloc.itemId}`);
          }
          const available = Number(item.currentStock);
          const requested = Number(alloc.quantity);
          if (available < requested) {
            throw new Error(
              `Insufficient chicks stock for item ${alloc.itemId}. Available: ${available}, Required: ${requested}`
            );
          }
          const effectiveRate = Number(
            effectiveCosts.get(alloc.itemId) ?? item.unitPrice ?? 0
          );
          const totalAmount = effectiveRate * requested;
          return {
            itemId: alloc.itemId,
            requested,
            unitPrice: effectiveRate,
            totalAmount,
            notes: alloc.notes,
            item,
          };
        })
      );

      const totalChicks = allocations.reduce((sum, a) => sum + a.requested, 0);

      // 1) Create batch using total requested chicks
      const batch = await tx.batch.create({
        data: {
          batchNumber: data.batchNumber,
          startDate: new Date(data.startDate),
          endDate: data.endDate ? new Date(data.endDate) : null,
          status: data.status || BatchStatus.ACTIVE,
          batchType: (data as any).batchType || "BROILER",
          initialChicks: totalChicks,
          initialChickWeightKg: Number(data.initialChickWeight || 0.045),
          currentWeight: null, // Will be set when first weight is recorded
          farmId: data.farmId,
        },
        include: {
          farm: {
            select: {
              id: true,
              name: true,
              owner: {
                select: { id: true, name: true },
              },
            },
          },
        },
      });

      // 2) For each allocation: record usage, decrement stock, and create transaction.
      // Dated on the batch start day (not "now") so a backdated batch keeps its chick
      // cost inside the batch dates (close summary, reports and the expense list).
      const allocationDate = batch.startDate;
      const usages = [] as any[];
      for (const alloc of allocations) {
        const usage = await tx.inventoryUsage.create({
          data: {
            date: allocationDate,
            quantity: alloc.requested,
            unitPrice: alloc.unitPrice,
            totalAmount: alloc.totalAmount,
            notes: alloc.notes || `Allocated to batch ${batch.batchNumber}`,
            itemId: alloc.itemId,
            farmId: data.farmId,
            batchId: batch.id,
          },
        });

        const expense = await tx.expense.create({
          data: {
            date: allocationDate,
            amount: alloc.totalAmount,
            description: `Purchase of ${alloc.item.name} for batch creation ${batch.batchNumber}`,
            quantity: alloc.requested,
            unitPrice: alloc.unitPrice,
            farmId: data.farmId, // No specific farm - this is general inventory
            batchId: batch.id, // No specific batch - this is general inventory
            categoryId: alloc.item.categoryId,
          },
        });

        const updated = await tx.inventoryItem.updateMany({
          where: {
            id: alloc.itemId,
            userId: farm.ownerId,
            itemType: InventoryItemType.CHICKS,
            currentStock: { gte: alloc.requested },
            deletedAt: null,
          },
          data: { currentStock: { decrement: alloc.requested } },
        });
        if (updated.count !== 1) {
          throw new Error(
            `Inventory stock changed for ${alloc.item.name}. Please try again.`
          );
        }

        await tx.inventoryTransaction.create({
          data: {
            type: InventoryTransactionType.USAGE,
            quantity: alloc.requested,
            unitPrice: alloc.unitPrice,
            totalAmount: alloc.totalAmount,
            date: allocationDate,
            description: `Chicks allocated to batch ${batch.batchNumber}`,
            itemId: alloc.itemId,
            batchId: batch.id,
          },
        });

        usages.push(usage);
      }

      return { batch, usages };
    });

    return res.status(201).json({
      success: true,
      data: {
        ...result.batch,
        inventoryUsages: result.usages,
      },
      message: "Batch created successfully",
    });
  } catch (error) {
    console.error("Create batch error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== UPDATE BATCH ====================
export const updateBatch = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    // Validate request body
    const { success, data, error } = UpdateBatchSchema.safeParse(req.body);
    if (!success) {
      return res.status(400).json({ message: error?.message });
    }

    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const existingBatch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: {
        farm: true,
      },
    });

    if (!existingBatch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    if (hasCfcrFields(req.body)) {
      return res.status(400).json({ message: "cFCR is set once for all batches in Settings." });
    }

    // Check if batch number already exists for this farm (if being updated)
    if (data.batchNumber && data.batchNumber !== existingBatch.batchNumber) {
      const existingBatchNumber = await prisma.batch.findUnique({
        where: {
          farmId_batchNumber: {
            farmId: existingBatch.farmId,
            batchNumber: data.batchNumber,
          },
        },
      });

      if (existingBatchNumber) {
        return res.status(400).json({
          message: "Batch number already exists for this farm",
        });
      }
    }

    // Update batch
    const { initialChickWeight, ...batchData } = data;
    const updateData: any = { ...batchData };

    if (initialChickWeight !== undefined) {
      updateData.initialChickWeightKg = initialChickWeight;
    }

    if (data.startDate) {
      updateData.startDate = new Date(data.startDate);
    }

    if (data.endDate !== undefined) {
      updateData.endDate = data.endDate ? new Date(data.endDate) : null;
    }

    const updatedBatch = await prisma.batch.update({
      where: { id },
      data: updateData,
      include: {
        farm: {
          select: {
            id: true,
            name: true,
            owner: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });

    if (existingBatch.batchType === BatchType.BROILER) {
      await refreshFarmerFcrHistorySafely(id);
    }

    return res.json({
      success: true,
      data: updatedBatch,
      message: "Batch updated successfully",
    });
  } catch (error) {
    console.error("Update batch error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== DELETE BATCH ====================
export const deleteBatch = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const existingBatch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: {
        farm: true,
        _count: {
          select: {
            expenses: true,
            sales: true,
            mortalities: true,
            vaccinations: true,
            feedConsumptions: true,
            birdWeights: true,
          },
        },
      },
    });

    if (!existingBatch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    // Identify initial, system-generated records to allow safe rollback
    const initialUsageNotes = `Allocated to batch ${existingBatch.batchNumber}`;
    const initialUsageDescContains = `batch ${existingBatch.batchNumber}`;
    const initialExpenseDescContains = `batch creation ${existingBatch.batchNumber}`;

    // Fetch all expenses linked to batch
    const expenses = await prisma.expense.findMany({
      where: { batchId: id },
      select: { id: true, description: true },
    });
    const initialExpenseIds = expenses
      .filter((e) => (e.description || "").includes(initialExpenseDescContains))
      .map((e) => e.id);
    const nonInitialExpenseExists = expenses.length > initialExpenseIds.length;

    // Count usages for batch and fetch initial usages
    const [usageCount, initialUsages] = await Promise.all([
      prisma.inventoryUsage.count({ where: { batchId: id } }),
      prisma.inventoryUsage.findMany({
        where: {
          batchId: id,
          OR: [
            { notes: { contains: initialUsageNotes } },
            // Fallback: usages created without the exact note, but still tied to batch
            { notes: { equals: null } },
          ],
        },
        select: { id: true, itemId: true, quantity: true },
      }),
    ]);

    const onlyInitialUsagesPresent = initialUsages.length === usageCount;

    // Mortalities with reason `BATCH_CLOSURE` are auto-created by the
    // `closeBatch` controller for any remaining birds — the dealer didn't
    // record them, the app did. A batch that has ONLY this system mortality
    // (and no user-recorded deaths) is still cleanly rollback-able. Cascade
    // delete on the Mortality → Batch relation removes them with the batch.
    //
    // SQL note: `reason` is nullable and users can record mortality without
    // a reason. A plain `NOT reason = 'BATCH_CLOSURE'` filter would evaluate
    // to NULL for NULL rows and silently drop them — making a batch with a
    // real-but-reasonless user mortality look deletable. We must explicitly
    // cover the NULL case too.
    const nonSystemMortalityCount = await prisma.mortality.count({
      where: {
        batchId: id,
        OR: [
          { reason: null },
          { reason: { not: "BATCH_CLOSURE" } },
        ],
      },
    });

    // Block deletion if there is any non-initial data present.
    // Note: `feedConsumptions` and `birdWeights` are derived/auxiliary records
    // and are safely removed when the batch is deleted (Prisma relation
    // `onDelete: Cascade`).
    if (
      existingBatch._count.sales > 0 ||
      nonSystemMortalityCount > 0 ||
      existingBatch._count.vaccinations > 0 ||
      existingBatch._count.feedConsumptions > 0 ||
      nonInitialExpenseExists ||
      (!onlyInitialUsagesPresent && usageCount > 0)
    ) {
      return res.status(400).json({
        message:
          "Cannot delete batch: non-initial records exist. Remove related data first.",
      });
    }

    // Rollback initial allocations and delete batch atomically
    await prisma.$transaction(async (tx) => {
      // 1) Restore inventory for initial usages
      for (const usage of initialUsages) {
        await tx.inventoryItem.update({
          where: { id: usage.itemId },
          data: { currentStock: { increment: Number(usage.quantity || 0) } },
        });
      }

      if (initialUsages.length > 0) {
        await tx.inventoryUsage.deleteMany({
          where: { id: { in: initialUsages.map((u) => u.id) } },
        });
      }

      // 2) Remove related inventory transactions created for initial allocation.
      //    Post-migration rows: scoped by FK. (Also handled by onDelete:Cascade
      //    on tx.batch.delete below, but the explicit call keeps intent clear
      //    and the restore->delete ordering tidy.)
      await tx.inventoryTransaction.deleteMany({
        where: { batchId: id, type: InventoryTransactionType.USAGE },
      });

      //    Legacy fallback for pre-migration rows (batchId IS NULL). Narrowing
      //    on `batchId: null` means that after the backfill completes this
      //    clause matches nothing, and even today it only touches rows that
      //    predate the FK. Remove once backfill is verified complete.
      await tx.inventoryTransaction.deleteMany({
        where: {
          type: InventoryTransactionType.USAGE,
          batchId: null,
          description: { contains: initialUsageDescContains },
          itemId: { in: initialUsages.map((u) => u.itemId) },
        },
      });

      // 3) Remove initial expenses created during batch creation
      if (initialExpenseIds.length > 0) {
        await tx.expense.deleteMany({
          where: { id: { in: initialExpenseIds } },
        });
      }

      // 4) Finally, delete the batch
      await tx.batch.delete({ where: { id } });
    });

    return res.json({ success: true, message: "Batch deleted successfully" });
  } catch (error) {
    console.error("Delete batch error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

/**
 * Closing a batch is checked with the signed-in user's own password, so a
 * wrong tap cannot change the batch. 403 (not 401) so the app does not log out.
 */
async function passwordProblem(userId: string | undefined, password: unknown): Promise<string | null> {
  if (typeof password !== "string" || password.length === 0) return "Enter your password";
  if (!userId) return "Enter your password";
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  if (!user?.password) return "Wrong password";
  return (await bcrypt.compare(password, user.password)) ? null : "Wrong password";
}

// ==================== CLOSE BATCH ====================
export const closeBatch = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    // Validate request body
    const { success, data, error } = CloseBatchFcrSchema.safeParse(req.body);
    if (!success) {
      return res.status(400).json({ message: error?.message });
    }

    const { endDate, finalNotes, confirmRemainingAsDead } = data;

    const badPassword = await passwordProblem(currentUserId, req.body?.password);
    if (badPassword) {
      return res.status(403).json({ message: badPassword, code: "PASSWORD_REQUIRED" });
    }

    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const existingBatch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: {
        farm: true,
      },
    });

    if (!existingBatch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    // Validate that batch is currently active
    if (existingBatch.status === BatchStatus.COMPLETED) {
      return res.status(400).json({ message: "Batch is already closed" });
    }

    // Validate end date
    const endDatePart = endDate?.slice(0, 10);
    const batchEndDate = endDatePart
      ? new Date(`${endDatePart}T00:00:00.000Z`)
      : new Date();
    const rangeStart = startOfNepalDay(existingBatch.startDate);
    const rangeEnd = endOfNepalDay(batchEndDate);
    if (rangeEnd < rangeStart) {
      return res.status(400).json({
        message: "End date cannot be before start date",
      });
    }

    // Calculate current statistics for the batch
    const [
      totalNonSaleMortality,
      totalChickenSales,
      totalSales,
      totalExpenses,
      totalSalesQuantity,
      totalSalesWeight,
    ] = await Promise.all([
      // Non-sale mortality (natural deaths, diseases, etc.)
      prisma.mortality.aggregate({
        where: {
          batchId: id,
          date: { gte: rangeStart, lte: rangeEnd },
          reason: { notIn: ["SLAUGHTERED_FOR_SALE", "BATCH_CLOSURE"] },
          saleId: null,
        },
        _sum: { count: true },
      }),
      // Sales are the source of truth for birds sold.
      prisma.sale.aggregate({
        where: {
          batchId: id,
          itemType: "Chicken_Meat",
          date: { gte: rangeStart, lte: rangeEnd },
        },
        _sum: { quantity: true },
      }),
      prisma.sale.aggregate({
        where: { batchId: id, date: { gte: rangeStart, lte: rangeEnd } },
        _sum: { amount: true, quantity: true, weight: true },
      }),
      prisma.expense.aggregate({
        where: { batchId: id, date: { gte: rangeStart, lte: rangeEnd } },
        _sum: { amount: true },
      }),
      prisma.sale.count({
        where: { batchId: id, date: { gte: rangeStart, lte: rangeEnd } },
      }),
      prisma.sale.aggregate({
        where: { batchId: id, date: { gte: rangeStart, lte: rangeEnd } },
        _sum: { weight: true },
      }),
    ]);

    const totalDeadChicks = Number(totalNonSaleMortality._sum.count || 0);
    const totalSoldChicks = Number(totalChickenSales._sum.quantity || 0);
    if (!Number.isInteger(totalSoldChicks) || totalSoldChicks < 0) {
      return res.status(400).json({
        message: "Chicken sale quantities must be whole bird counts",
      });
    }
    const remainingChicks =
      existingBatch.initialChicks - totalDeadChicks - totalSoldChicks;
    if (remainingChicks < 0) {
      return res.status(400).json({
        message: "Sold birds and deaths are greater than the initial bird count",
      });
    }
    if (remainingChicks > 0 && !confirmRemainingAsDead) {
      return res.status(400).json({
        message: `${remainingChicks} birds remain. Confirm that they should be treated as dead before closing the batch`,
        code: "REMAINING_BIRDS_CONFIRMATION_REQUIRED",
        remainingBirds: remainingChicks,
      });
    }

    // Perform batch closure in a transaction
    const result = await prisma.$transaction(async (tx) => {
      // If there are remaining chicks, record them as mortality (batch closure)
      if (remainingChicks > 0) {
        await tx.mortality.create({
          data: {
            date: batchEndDate,
            count: remainingChicks,
            reason: "BATCH_CLOSURE",
            batchId: id,
          },
        });
      }

      // Update batch status and end date
      const closedBatch = await tx.batch.update({
        where: { id },
        data: {
          status: BatchStatus.COMPLETED,
          endDate: batchEndDate,
          closureBirdCount: remainingChicks,
          closureAverageWeightKg: null,
          closureWeightSampleCount: null,
          notes: finalNotes
            ? existingBatch.notes
              ? `${existingBatch.notes}\n\nClosure Notes: ${finalNotes}`
              : `Closure Notes: ${finalNotes}`
            : existingBatch.notes,
        },
        include: {
          farm: {
            select: {
              id: true,
              name: true,
              owner: {
                select: { id: true, name: true },
              },
            },
          },
        },
      });

      return {
        batch: closedBatch,
        summary: {
          initialChicks: existingBatch.initialChicks,
          finalChicks: 0, // All chicks are now accounted for (sold or dead)
          soldChicks: totalSoldChicks,
          naturalMortality: totalDeadChicks,
          remainingAtClosure: remainingChicks,
          totalMortality: totalDeadChicks + remainingChicks,
          totalSales: Number(totalSales._sum.amount || 0),
          totalExpenses: Number(totalExpenses._sum.amount || 0),
          profit:
            Number(totalSales._sum.amount || 0) -
            Number(totalExpenses._sum.amount || 0),
          totalSalesQuantity: Number(totalSales._sum.quantity || 0),
          totalSalesWeight: Number(totalSales._sum.weight || 0),
          daysActive: nepalBatchDay(existingBatch.startDate, batchEndDate),
        },
      };
    });

    await refreshFarmerFcrHistorySafely(id);

    return res.json({
      success: true,
      data: result.batch,
      summary: result.summary,
      message: "Batch closed successfully",
    });
  } catch (error) {
    console.error("Close batch error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== UPDATE BATCH STATUS ====================
export const updateBatchStatus = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    // Validate status
    if (!Object.values(BatchStatus).includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    // Scoped find — non-owner (or admin-bypassed) gets null -> 404.
    const existingBatch = await prisma.batch.findFirst({
      where: { id, ...batchScopedBy(currentUserId!, currentUserRole) },
      include: {
        farm: true,
      },
    });

    if (!existingBatch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    // If trying to close batch via status update, recommend using closeBatch endpoint
    if (
      status === BatchStatus.COMPLETED &&
      existingBatch.status === BatchStatus.ACTIVE
    ) {
      return res.status(400).json({
        message:
          "To close a batch, please use the /close endpoint for proper batch closure process",
      });
    }

    // Update batch status
    const updatedBatch = await prisma.batch.update({
      where: { id },
      data: { status },
      select: {
        id: true,
        batchNumber: true,
        status: true,
        startDate: true,
        endDate: true,
        updatedAt: true,
      },
    });

    return res.json({
      success: true,
      data: updatedBatch,
      message: "Batch status updated successfully",
    });
  } catch (error) {
    console.error("Update batch status error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== GET BATCH CLOSURE SUMMARY ====================
export const getBatchClosureSummary = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const batch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: {
        farm: true,
      },
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    // Only provide closure summary for completed batches
    if (batch.status !== BatchStatus.COMPLETED) {
      return res.status(400).json({
        message: "Batch closure summary is only available for completed batches"
      });
    }

    // Get comprehensive closure data
    const [
      totalNonSaleMortality,
      totalSaleMortality,
      closureMortality,
      totalSales,
      totalExpenses,
      expensesByCategory,
    ] = await Promise.all([
      // Natural deaths (excluding sales and closure)
      prisma.mortality.aggregate({
        where: {
          batchId: id,
          reason: {
            notIn: ["SLAUGHTERED_FOR_SALE", "BATCH_CLOSURE"],
          },
        },
        _sum: { count: true },
      }),
      // Birds sold
      prisma.mortality.aggregate({
        where: {
          batchId: id,
          reason: "SLAUGHTERED_FOR_SALE",
        },
        _sum: { count: true },
      }),
      // Birds remaining at closure
      prisma.mortality.aggregate({
        where: {
          batchId: id,
          reason: "BATCH_CLOSURE",
        },
        _sum: { count: true },
      }),
      // Sales data
      prisma.sale.aggregate({
        where: { batchId: id },
        _sum: { amount: true, quantity: true, weight: true },
        _count: true,
      }),
      // Expenses data
      prisma.expense.aggregate({
        where: { batchId: id },
        _sum: { amount: true },
        _count: true,
      }),
      // Expenses by category
      prisma.expense.groupBy({
        by: ["categoryId"],
        where: { batchId: id },
        _sum: { amount: true },
        _count: { categoryId: true },
      }),
    ]);

    // Calculate final statistics
    const naturalDeaths = Number(totalNonSaleMortality._sum.count || 0);
    const birdsSold = Number(totalSaleMortality._sum.count || 0);
    const remainingAtClosure = Number(closureMortality._sum.count || 0);
    const totalMortality = naturalDeaths + remainingAtClosure;

    const revenue = Number(totalSales._sum.amount || 0);
    const expenses = Number(totalExpenses._sum.amount || 0);
    const profit = revenue - expenses;

    const daysActive = batch.endDate && batch.startDate
      ? nepalBatchDay(batch.startDate, batch.endDate)
      : 0;

    // Calculate efficiency metrics
    const mortalityRate = batch.initialChicks > 0
      ? (naturalDeaths / batch.initialChicks) * 100
      : 0;

    const profitMargin = revenue > 0 ? (profit / revenue) * 100 : 0;
    const roi = expenses > 0 ? (profit / expenses) * 100 : 0;

    const revenuePerBird = batch.initialChicks > 0 ? revenue / batch.initialChicks : 0;
    const costPerBird = batch.initialChicks > 0 ? expenses / batch.initialChicks : 0;
    const profitPerBird = batch.initialChicks > 0 ? profit / batch.initialChicks : 0;

    return res.json({
      success: true,
      data: {
        batchId: id,
        batchNumber: batch.batchNumber,
        status: batch.status,

        // Timeline
        startDate: batch.startDate,
        endDate: batch.endDate,
        daysActive,

        // Bird tracking
        initialChicks: batch.initialChicks,
        birdsSold,
        naturalDeaths,
        remainingAtClosure,
        totalMortality,
        mortalityRate,

        // Financial summary
        totalRevenue: revenue,
        totalExpenses: expenses,
        netProfit: profit,
        profitMargin,
        roi,

        // Per-bird metrics
        revenuePerBird,
        costPerBird,
        profitPerBird,

        // Sales details
        totalSalesCount: totalSales._count,
        totalSalesQuantity: Number(totalSales._sum.quantity || 0),
        totalSalesWeight: Number(totalSales._sum.weight || 0),

        // Expense breakdown
        totalExpenseCount: totalExpenses._count,
        expensesByCategory: await Promise.all(
          expensesByCategory.map(async (cat: any) => {
            const category = await prisma.category.findUnique({
              where: { id: cat.categoryId },
              select: { name: true, type: true },
            });
            return {
              categoryId: cat.categoryId,
              categoryName: category?.name || "Unknown",
              amount: Number(cat._sum.amount || 0),
              count: cat._count.categoryId,
            };
          })
        ),

        // Closure notes
        closureNotes: batch.notes,
      },
    });
  } catch (error) {
    console.error("Get batch closure summary error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};

// ==================== GET EGG COST (layers) ====================
export const getBatchEggCost = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const ownership =
      req.role === UserRole.SUPER_ADMIN ? {} : { farm: { ownerId: req.userId } };
    const batch = await prisma.batch.findFirst({
      where: { id, ...ownership },
      select: {
        id: true,
        batchType: true,
        startDate: true,
        endDate: true,
        status: true,
        initialChicks: true,
        plannedSellAgeWeeks: true,
        expectedSpentBirdValue: true,
        farm: { select: { ownerId: true } },
      },
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    if (batch.batchType !== BatchType.LAYERS) {
      return res.status(400).json({ message: "Egg cost is only for layer batches" });
    }
    const input = await loadEggCostInput(batch);
    return res.json({ success: true, data: assembleEggCost(input) });
  } catch (error) {
    console.error("Get batch egg cost error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== EGG COST SETTINGS (layers) ====================
export const patchBatchEggCostSettings = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const ownership =
      req.role === UserRole.SUPER_ADMIN ? {} : { farm: { ownerId: req.userId } };
    const batch = await prisma.batch.findFirst({ where: { id, ...ownership }, select: { id: true, batchType: true } });
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    if (batch.batchType !== BatchType.LAYERS) {
      return res.status(400).json({ message: "Egg cost is only for layer batches" });
    }
    const parsed = parseEggCostSettings(req.body ?? {});
    if ("error" in parsed) return res.status(400).json({ message: parsed.error });
    await prisma.batch.update({ where: { id }, data: parsed.data });
    return res.json({ success: true, data: parsed.data });
  } catch (error) {
    console.error("Patch batch egg cost settings error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== BIRD COST (broilers) ====================
export const getBatchBirdCost = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const ownership =
      req.role === UserRole.SUPER_ADMIN ? {} : { farm: { ownerId: req.userId } };
    const batch = await prisma.batch.findFirst({
      where: { id, ...ownership },
      select: {
        id: true,
        batchType: true,
        startDate: true,
        endDate: true,
        status: true,
        initialChicks: true,
        marketRatePerKg: true,
        marketRateDate: true,
      },
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    if (batch.batchType !== BatchType.BROILER) {
      return res.status(400).json({ message: "Bird cost is only for broiler batches" });
    }
    const input = await loadBirdCostInput(batch);
    return res.json({ success: true, data: assembleBirdCost(input) });
  } catch (error) {
    console.error("Get batch bird cost error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

export const patchBatchMarketRate = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const ownership =
      req.role === UserRole.SUPER_ADMIN ? {} : { farm: { ownerId: req.userId } };
    const batch = await prisma.batch.findFirst({ where: { id, ...ownership }, select: { id: true, batchType: true } });
    if (!batch) return res.status(404).json({ message: "Batch not found" });
    if (batch.batchType !== BatchType.BROILER) {
      return res.status(400).json({ message: "Market rate is only for broiler batches" });
    }
    const parsed = parseMarketRate(req.body ?? {});
    if ("error" in parsed) return res.status(400).json({ message: parsed.error });
    await prisma.batch.update({ where: { id }, data: parsed.data });
    return res.json({ success: true, data: parsed.data });
  } catch (error) {
    console.error("Patch batch market rate error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET FCR HISTORY ====================
export const getBatchFcrHistory = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;
    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const batch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: { farm: true },
    });
    if (!batch) return res.status(404).json({ message: "Batch not found" });

    const history = await getFarmerBatchFcrHistory(id);
    const cfcrOn = await isAccountFeatureEnabled(batch.farm.ownerId, ACCOUNT_FEATURE_KEYS.FARMER_CFCR);
    return res.json({ success: true, data: cfcrOn ? history : history.map(withoutCfcr) });
  } catch (error) {
    console.error("Get FCR history error:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
};

// ==================== GET BATCH ANALYTICS ====================
export const getBatchAnalytics = async (
  req: Request,
  res: Response
): Promise<any> => {
  try {
    const { id } = req.params;
    const currentUserId = req.userId;
    const currentUserRole = req.role;

    let batchOwnershipWhere: any = {};
    if (currentUserRole !== UserRole.SUPER_ADMIN) {
      batchOwnershipWhere = { farm: { ownerId: currentUserId } };
    }
    const batch = await prisma.batch.findFirst({
      where: { id, ...batchOwnershipWhere },
      include: {
        farm: true,
      },
    });

    if (!batch) {
      return res.status(404).json({ message: "Batch not found" });
    }

    await refreshFarmerFcrHistorySafely(id);
    const [totalExpenses, totalSales, fcrResult, fcrHistory] = await Promise.all([
      prisma.expense.aggregate({
        where: { batchId: id },
        _sum: { amount: true },
      }),
      prisma.sale.aggregate({
        where: { batchId: id },
        _sum: { amount: true },
      }),
      calculateFarmerBatchFcr(id),
      getFarmerBatchFcrHistory(id, new Date(), false),
    ]);

    if (!fcrResult) {
      return res.status(404).json({ message: "Batch not found" });
    }

    const isLayers = batch.batchType === BatchType.LAYERS;
    // Deaths = natural rows only; birds still alive at closing are shown apart.
    // Layers have no FCR, so their feed kg is read straight from the feed rows.
    const [naturalDeaths, closureLeft, layerFeed, eggProduced, eggStock, eggSales] =
      await Promise.all([
        prisma.mortality.aggregate({ where: { batchId: id, ...naturalDeathWhere }, _sum: { count: true } }),
        prisma.mortality.aggregate({ where: { batchId: id, ...closureLeftWhere }, _sum: { count: true } }),
        batch.batchType === BatchType.BROILER
          ? null
          : prisma.feedConsumption.aggregate({ where: { batchId: id }, _sum: { quantityKg: true } }),
        isLayers
          ? prisma.eggProductionEntry.aggregate({ where: { eggProduction: { batchId: id } }, _sum: { count: true } })
          : null,
        isLayers ? prisma.batchEggInventory.aggregate({ where: { batchId: id }, _sum: { quantity: true } }) : null,
        isLayers
          ? prisma.sale.aggregate({
              where: { batchId: id, itemType: "EGGS" },
              _sum: { quantity: true, amount: true },
            })
          : null,
      ]);
    const totalDeaths = Number(naturalDeaths._sum.count || 0);
    const leftAtClose = Number(closureLeft._sum.count || 0);
    const feedKg = layerFeed ? Number(layerFeed._sum.quantityKg || 0) : fcrResult.feedKg;

    const currentChicks =
      batch.status === BatchStatus.COMPLETED ? 0 : fcrResult.currentBirds;
    const mortalityRate =
      batch.initialChicks > 0 ? (totalDeaths / batch.initialChicks) * 100 : 0;

    const totalExpensesAmount = Number(totalExpenses._sum.amount || 0);
    const totalSalesAmount = Number(totalSales._sum.amount || 0);
    const profit = totalSalesAmount - totalExpensesAmount;
    const profitMargin =
      totalSalesAmount > 0 ? (profit / totalSalesAmount) * 100 : 0;

    const fcr = fcrResult.currentFcr;
    const latestHistoricalFcr = fcrHistory.length > 0
      ? fcrHistory[fcrHistory.length - 1]
      : null;
    // cFCR shows only for accounts that turned it on.
    const cfcrOn = await isAccountFeatureEnabled(batch.farm.ownerId, ACCOUNT_FEATURE_KEYS.FARMER_CFCR);
    const fcrResultShown = cfcrOn ? fcrResult : withoutCfcr(fcrResult);
    const fcrData = {
      initialTotalWeight: fcrResult.initialBiomassKg,
      currentTotalWeight: fcrResult.remainingLiveWeightKg,
      totalWeightGained: fcrResult.weightGainKg,
      initialWeightPerChick: fcrResult.initialChickWeightKg,
      ...fcrResultShown,
      totalFeedConsumed: feedKg,
    };

    // Kept for old API users. The UI uses the single correct FCR value.
    const fcrAfterSales =
      fcrResult.freshnessStatus === "FINAL" ? fcrResult.fcr : null;
    const fcrAfterSalesData = fcrAfterSales == null
      ? null
      : {
          totalSalesWeight: fcrResult.soldLiveWeightKg,
          totalWeightGained: fcrResult.weightGainKg,
          message: "Use the final FCR value",
        };

    // Batch age in Nepal days (arrival day = Day 1), same as Analytics and share links.
    const daysActive = nepalBatchDay(batch.startDate, batch.endDate || new Date());
    const batchAge = daysActive;

    // also include total sales quantity
    const totalSalesQuantity = fcrResult.currentSoldBirds;

    return res.json({
      success: true,
      data: {
        batchId: id,
        batchNumber: batch.batchNumber,
        currentChicks: Math.max(0, currentChicks),
        initialChicks: batch.initialChicks,
        totalMortality: totalDeaths,
        leftAtClose,
        mortalityRate,
        totalExpenses: totalExpensesAmount,
        totalSales: totalSalesAmount,
        totalSalesQuantity,
        profit,
        profitMargin,
        totalFeedConsumption: feedKg,
        currentAvgWeight: fcrResult.remainingAverageWeightKg,
        // Egg numbers for the whole life of a layer batch (null for broilers).
        layers: isLayers
          ? {
              eggsCollected: Number(eggProduced?._sum.count || 0),
              eggsInStock: Number(eggStock?._sum.quantity || 0),
              eggsSold: Number(eggSales?._sum.quantity || 0),
              eggSalesAmount: Number(eggSales?._sum.amount || 0),
            }
          : null,
        // FCR (Feed Conversion Ratio) data — Broiler only
        fcr,
        rawFcr: fcrResult.fcr,
        cfcr: cfcrOn ? fcrResult.currentCfcr : null,
        cfcrStatus: fcrResult.cfcrStatus,
        lastKnownFcr: latestHistoricalFcr?.fcr ?? null,
        lastKnownFcrDate: latestHistoricalFcr?.calculationDate ?? null,
        fcrDisplayStatus: fcrResult.displayStatus,
        fcrData,
        fcrAfterSales,
        fcrAfterSalesData,
        daysActive,
        batchAge,
        status: batch.status,
        batchType: batch.batchType,
        startDate: batch.startDate,
        endDate: batch.endDate,
      },
    });
  } catch (error) {
    console.error("Get batch analytics error:", error);
    const message = (error as any)?.message || "Internal server error";
    return res.status(500).json({ message });
  }
};
