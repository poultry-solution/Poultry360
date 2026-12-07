import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";

/**
 * Pure computation of a dealer's profit summary for an optional Nepal-day
 * date window. Extracted from `dealerManualCompanyController.getDealerProfitSummary`
 * so it can be reused by the AI assistant tool pipeline without round-tripping
 * through HTTP. The HTTP controller is now a thin wrapper around this function.
 *
 * Profit definition: product sales − cost of goods sold + settled Broiler margin.
 */

export type DealerProfitDateRange = { gte: Date; lte: Date } | null;

export interface DealerProfitSummary {
  totalPurchases: number;
  totalSales: number;
  normalSales: number;
  costOfGoodsSold: number;
  broilerMargin: number;
  profit: number;
  itemsMissingCost: number;
}

export class DealerNotFoundError extends Error {
  constructor() {
    super("Dealer not found");
    this.name = "DealerNotFoundError";
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function computeDealerProfitSummary(
  userId: string,
  range: DealerProfitDateRange
): Promise<DealerProfitSummary> {
  const dateFilter = range ? { date: range } : {};

  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });

  if (!dealer) throw new DealerNotFoundError();

  // Broiler proceeds belong to the farmer. Only the settled margin is dealer income.
  const saleWhere: Prisma.DealerSaleWhereInput = {
    dealerId: dealer.id,
    farmerId: null,
    accountId: null,
    isChickenSale: false,
    ...dateFilter,
  };

  const [saleAggregate, costAggregate, itemsMissingCost, marginAggregate, purchaseAggregate] =
    await Promise.all([
      prisma.dealerSale.aggregate({
        where: saleWhere,
        _sum: { totalAmount: true },
      }),
      prisma.dealerSaleItem.aggregate({
        where: { sale: saleWhere },
        _sum: { costAmount: true },
      }),
      prisma.dealerSaleItem.count({
        where: { sale: saleWhere, OR: [{ productId: null }, { costAmount: null }] },
      }),
      prisma.dealerLedgerEntry.aggregate({
        where: { dealerId: dealer.id, type: "BROILER_SALE_MARGIN", ...dateFilter },
        _sum: { amount: true },
      }),
      // What was bought, after trade discount, without voided bills.
      prisma.dealerManualPurchase.aggregate({
        where: {
          manualCompany: { dealerId: dealer.id },
          voidedAt: null,
          ...dateFilter,
        },
        _sum: { totalAmount: true },
      }),
    ]);

  const normalSales = round2(Number(saleAggregate._sum.totalAmount || 0));
  const costOfGoodsSold = round2(Number(costAggregate._sum.costAmount || 0));
  const broilerMargin = round2(Number(marginAggregate._sum.amount || 0));
  const totalPurchases = round2(Number(purchaseAggregate._sum.totalAmount || 0));
  const totalSales = round2(normalSales + broilerMargin);
  const profit = round2(normalSales - costOfGoodsSold + broilerMargin);

  return {
    totalPurchases,
    totalSales,
    normalSales,
    costOfGoodsSold,
    broilerMargin,
    profit,
    itemsMissingCost,
  };
}
