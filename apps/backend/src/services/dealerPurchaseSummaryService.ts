import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { DealerNotFoundError } from "./dealerProfitService";

/**
 * Pure aggregation of a dealer's manual purchases for an optional Nepal-day
 * window. Mirrors the purchase filter used inside `computeDealerProfitSummary`
 * so `totalAmount` here equals its `totalPurchases`.
 *
 * Returns top-5 suppliers (manual companies) by total amount.
 */

export type DealerPurchasesDateRange = { gte: Date; lte: Date } | null;

export interface DealerPurchaseSummary {
  totalAmount: number;
  count: number;
  averagePerTxn: number;
  topSuppliers: Array<{
    supplierId: string;
    name: string;
    amount: number;
  }>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function computeDealerPurchaseSummary(
  userId: string,
  range: DealerPurchasesDateRange,
): Promise<DealerPurchaseSummary> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const dateFilter = range ? { date: range } : {};
  const where: Prisma.DealerManualPurchaseWhereInput = {
    manualCompany: { dealerId: dealer.id },
    voidedAt: null,
    ...dateFilter,
  };

  const [aggregate, grouped] = await Promise.all([
    prisma.dealerManualPurchase.aggregate({
      where,
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    prisma.dealerManualPurchase.groupBy({
      by: ["manualCompanyId"],
      where,
      _sum: { totalAmount: true },
      orderBy: { _sum: { totalAmount: "desc" } },
      take: 5,
    }),
  ]);

  const supplierIds = grouped.map((g) => g.manualCompanyId);
  // Tenant isolation: scope name lookup by this dealer so a leaked id cannot
  // surface another dealer's supplier name.
  const suppliers = supplierIds.length
    ? await prisma.dealerManualCompany.findMany({
        where: { id: { in: supplierIds }, dealerId: dealer.id },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(suppliers.map((s) => [s.id, s.name]));

  const totalAmount = round2(Number(aggregate._sum.totalAmount || 0));
  const count = aggregate._count._all;
  const averagePerTxn = count > 0 ? round2(totalAmount / count) : 0;

  const topSuppliers = grouped.map((row) => ({
    supplierId: row.manualCompanyId,
    name: nameById.get(row.manualCompanyId) ?? "Unknown",
    amount: round2(Number(row._sum.totalAmount || 0)),
  }));

  return { totalAmount, count, averagePerTxn, topSuppliers };
}
