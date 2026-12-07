import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { DealerNotFoundError } from "./dealerProfitService";

/**
 * Pure aggregation of a dealer's normal sales for an optional Nepal-day
 * window. Matches the same sale filter `computeDealerProfitSummary` uses
 * (`isChickenSale:false`, `farmerId:null`, `accountId:null`) so numbers stay
 * consistent across both tools / endpoints.
 *
 * Returns top-5 customers by total amount within the same filter; walk-ins
 * (customerId null) collapse to a single "Walk-in" row so the LLM can still
 * render the result.
 */

export type DealerSalesDateRange = { gte: Date; lte: Date } | null;

export interface DealerSalesSummary {
  totalAmount: number;
  count: number;
  averagePerTxn: number;
  topCustomers: Array<{
    customerId: string | null;
    name: string;
    amount: number;
  }>;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export async function computeDealerSalesSummary(
  userId: string,
  range: DealerSalesDateRange,
): Promise<DealerSalesSummary> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const dateFilter = range ? { date: range } : {};
  const where: Prisma.DealerSaleWhereInput = {
    dealerId: dealer.id,
    farmerId: null,
    accountId: null,
    isChickenSale: false,
    ...dateFilter,
  };

  const [aggregate, grouped] = await Promise.all([
    prisma.dealerSale.aggregate({
      where,
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    prisma.dealerSale.groupBy({
      by: ["customerId"],
      where,
      _sum: { totalAmount: true },
      orderBy: { _sum: { totalAmount: "desc" } },
      take: 5,
    }),
  ]);

  const customerIds = grouped.map((g) => g.customerId).filter((id): id is string => !!id);
  // Tenant isolation: scope by this owner's manual customers so a leaked id
  // from another dealer cannot surface another business's customer name.
  const customers = customerIds.length
    ? await prisma.customer.findMany({
        where: { id: { in: customerIds }, userId, farmerId: null },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(customers.map((c) => [c.id, c.name]));

  const totalAmount = round2(Number(aggregate._sum.totalAmount || 0));
  const count = aggregate._count._all;
  const averagePerTxn = count > 0 ? round2(totalAmount / count) : 0;

  const topCustomers = grouped.map((row) => ({
    customerId: row.customerId,
    name: row.customerId ? nameById.get(row.customerId) ?? "Unknown" : "Walk-in",
    amount: round2(Number(row._sum.totalAmount || 0)),
  }));

  return { totalAmount, count, averagePerTxn, topCustomers };
}
