import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { DealerNotFoundError } from "./dealerProfitService";

/**
 * Dealer-side supplier (manual company) lookups for the AI assistant tools.
 *
 * - `searchSuppliers` — manual-company name search, excludes archived.
 * - `getSupplierStatement` — summary + last 20 merged movements (purchases +
 *   payments + adjustments) in an optional date window.
 * - `listSupplierPendingDues` — manual companies the dealer owes money to.
 */

export class SupplierNotFoundError extends Error {
  constructor() {
    super("Supplier not found");
    this.name = "SupplierNotFoundError";
  }
}

const SEARCH_LIMIT = 10;
const DUES_LIMIT = 25;
const STATEMENT_ROW_LIMIT = 20;

const round2 = (value: number) => Math.round(value * 100) / 100;

// ─── search ──────────────────────────────────────────────────────────────────

export interface SupplierSearchHit {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  balance: number;
}

export async function searchSuppliers(
  userId: string,
  query: string,
): Promise<SupplierSearchHit[]> {
  const q = query.trim();
  if (!q) return [];

  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const rows = await prisma.dealerManualCompany.findMany({
    where: {
      dealerId: dealer.id,
      archivedAt: null,
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ],
    },
    select: { id: true, name: true, phone: true, address: true, balance: true },
    take: SEARCH_LIMIT,
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    address: r.address,
    balance: round2(Number(r.balance)),
  }));
}

// ─── pending dues (supplier side — dealer owes supplier) ─────────────────────

export interface SupplierDuesRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
}

export interface SupplierDuesResult {
  parties: SupplierDuesRow[];
  totalCount: number;
  /** Sum of `balance` across EVERY owing supplier, not just the returned top-25. */
  totalBalance: number;
  omittedCount: number;
}

export async function listSupplierPendingDues(userId: string): Promise<SupplierDuesResult> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const where: Prisma.DealerManualCompanyWhereInput = {
    dealerId: dealer.id,
    archivedAt: null,
    balance: { gt: 0 },
  };

  const [rows, totalCount, aggregate] = await Promise.all([
    prisma.dealerManualCompany.findMany({
      where,
      select: { id: true, name: true, phone: true, balance: true },
      orderBy: { balance: "desc" },
      take: DUES_LIMIT,
    }),
    prisma.dealerManualCompany.count({ where }),
    prisma.dealerManualCompany.aggregate({ where, _sum: { balance: true } }),
  ]);

  const parties: SupplierDuesRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    balance: round2(Number(r.balance)),
  }));

  return {
    parties,
    totalCount,
    totalBalance: round2(Number(aggregate._sum.balance || 0)),
    omittedCount: Math.max(0, totalCount - parties.length),
  };
}

// ─── statement ───────────────────────────────────────────────────────────────

export type SupplierStatementDateRange = { gte: Date; lte: Date } | null;

export interface SupplierMovement {
  date: string; // ISO
  type: "PURCHASE" | "PAYMENT" | "ADJUSTMENT";
  amount: number;
  reference: string | null;
  notes: string | null;
}

export interface SupplierStatement {
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    address: string | null;
  };
  currentBalance: number;
  totalPurchases: number;
  totalPayments: number;
  totalAdjustments: number;
  movementCount: number;
  latestMovements: SupplierMovement[];
  omittedCount: number;
}

export async function getSupplierStatement(
  userId: string,
  supplierId: string,
  range: SupplierStatementDateRange,
): Promise<SupplierStatement> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const supplier = await prisma.dealerManualCompany.findFirst({
    where: { id: supplierId, dealerId: dealer.id },
    select: {
      id: true,
      name: true,
      phone: true,
      address: true,
      balance: true,
    },
  });
  if (!supplier) throw new SupplierNotFoundError();

  const purchaseDateFilter = range ? { date: range } : {};
  const paymentDateFilter = range ? { paymentDate: range } : {};
  const adjDateFilter = range ? { date: range } : {};

  const [
    purchasesAgg,
    paymentsAgg,
    adjustmentsAgg,
    recentPurchases,
    recentPayments,
    recentAdjustments,
  ] = await Promise.all([
    prisma.dealerManualPurchase.aggregate({
      where: { manualCompanyId: supplierId, voidedAt: null, ...purchaseDateFilter },
      _sum: { totalAmount: true },
      _count: { _all: true },
    }),
    prisma.dealerManualCompanyPayment.aggregate({
      where: { manualCompanyId: supplierId, voidedAt: null, ...paymentDateFilter },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.dealerManualCompanyAdjustment.aggregate({
      where: { manualCompanyId: supplierId, ...adjDateFilter },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.dealerManualPurchase.findMany({
      where: { manualCompanyId: supplierId, voidedAt: null, ...purchaseDateFilter },
      orderBy: { date: "desc" },
      take: STATEMENT_ROW_LIMIT,
      select: { date: true, totalAmount: true, reference: true, notes: true },
    }),
    prisma.dealerManualCompanyPayment.findMany({
      where: { manualCompanyId: supplierId, voidedAt: null, ...paymentDateFilter },
      orderBy: { paymentDate: "desc" },
      take: STATEMENT_ROW_LIMIT,
      select: { paymentDate: true, amount: true, reference: true, notes: true },
    }),
    prisma.dealerManualCompanyAdjustment.findMany({
      where: { manualCompanyId: supplierId, ...adjDateFilter },
      orderBy: { date: "desc" },
      take: STATEMENT_ROW_LIMIT,
      select: { date: true, amount: true, notes: true },
    }),
  ]);

  const movementCount =
    purchasesAgg._count._all + paymentsAgg._count._all + adjustmentsAgg._count._all;

  const merged: SupplierMovement[] = [
    ...recentPurchases.map((p) => ({
      date: p.date.toISOString(),
      type: "PURCHASE" as const,
      amount: round2(Number(p.totalAmount)),
      reference: p.reference,
      notes: p.notes,
    })),
    ...recentPayments.map((p) => ({
      date: p.paymentDate.toISOString(),
      type: "PAYMENT" as const,
      amount: round2(Number(p.amount)),
      reference: p.reference,
      notes: p.notes,
    })),
    ...recentAdjustments.map((a) => ({
      date: a.date.toISOString(),
      type: "ADJUSTMENT" as const,
      amount: round2(Number(a.amount)),
      reference: null,
      notes: a.notes,
    })),
  ];

  merged.sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));
  const latestMovements = merged.slice(0, STATEMENT_ROW_LIMIT);

  return {
    supplier: {
      id: supplier.id,
      name: supplier.name,
      phone: supplier.phone,
      address: supplier.address,
    },
    currentBalance: round2(Number(supplier.balance)),
    totalPurchases: round2(Number(purchasesAgg._sum.totalAmount || 0)),
    totalPayments: round2(Number(paymentsAgg._sum.amount || 0)),
    totalAdjustments: round2(Number(adjustmentsAgg._sum.amount || 0)),
    movementCount,
    latestMovements,
    omittedCount: Math.max(0, movementCount - latestMovements.length),
  };
}
