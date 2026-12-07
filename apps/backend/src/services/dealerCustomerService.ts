import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import { DealerNotFoundError } from "./dealerProfitService";

/**
 * Dealer-side customer lookups for the AI assistant tools.
 *
 * - `searchCustomers` finds manual customers by name/phone fragment (no
 *   farmers — the dealer's product customers only).
 * - `getCustomerStatement` returns a summary + last-20 movements for one
 *   customer in an optional date window.
 * - `listPendingDues` returns customers who owe the dealer money.
 *
 * All three enforce scope via `Customer.userId === userId` plus a
 * `farmerId: null` filter (which identifies manual, non-farmer customers).
 */

export class CustomerNotFoundError extends Error {
  constructor() {
    super("Customer not found");
    this.name = "CustomerNotFoundError";
  }
}

const SEARCH_LIMIT = 10;
const DUES_LIMIT = 25;
const STATEMENT_ROW_LIMIT = 20;

const round2 = (value: number) => Math.round(value * 100) / 100;

// ─── search ──────────────────────────────────────────────────────────────────

export interface CustomerSearchHit {
  id: string;
  name: string;
  phone: string | null;
  category: string | null;
  address: string | null;
  balance: number;
}

export async function searchCustomers(
  userId: string,
  query: string,
): Promise<CustomerSearchHit[]> {
  const q = query.trim();
  if (!q) return [];

  const rows = await prisma.customer.findMany({
    where: {
      userId,
      farmerId: null,
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      name: true,
      phone: true,
      category: true,
      address: true,
      balance: true,
    },
    take: SEARCH_LIMIT,
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    category: r.category,
    address: r.address,
    balance: round2(Number(r.balance)),
  }));
}

// ─── pending dues (customer side) ────────────────────────────────────────────

export interface PendingDuesRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
}

export interface PendingDuesResult {
  parties: PendingDuesRow[];
  totalCount: number;
  /** Sum of `balance` across EVERY owing party, not just the returned top-25. */
  totalBalance: number;
  omittedCount: number;
}

export async function listCustomerPendingDues(userId: string): Promise<PendingDuesResult> {
  const where: Prisma.CustomerWhereInput = {
    userId,
    farmerId: null,
    archivedAt: null,
    balance: { gt: 0 },
  };

  const [rows, totalCount, aggregate] = await Promise.all([
    prisma.customer.findMany({
      where,
      select: { id: true, name: true, phone: true, balance: true },
      orderBy: { balance: "desc" },
      take: DUES_LIMIT,
    }),
    prisma.customer.count({ where }),
    prisma.customer.aggregate({ where, _sum: { balance: true } }),
  ]);

  const parties: PendingDuesRow[] = rows.map((r) => ({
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

// ─── statement (summary + last 20 movements) ─────────────────────────────────

export type CustomerStatementDateRange = { gte: Date; lte: Date } | null;

export interface StatementMovement {
  date: string; // ISO
  type: string; // LedgerEntryType enum value — direction is encoded in the type name
  amount: number;
  reference: string | null;
  description: string | null;
}

export interface CustomerStatement {
  party: { id: string; name: string; phone: string | null; category: string | null };
  currentBalance: number;
  /**
   * Per-type aggregates over EVERY movement in the window, not just the
   * returned latest-20 slice. Keys are `LedgerEntryType` enum values; values
   * are { amount, count }. The LLM reads these directly instead of summing
   * `latestMovements` (which would miss anything past the 20-row cap).
   */
  totalsByType: Record<string, { amount: number; count: number }>;
  movementCount: number;
  latestMovements: StatementMovement[];
  omittedCount: number;
}

export async function getCustomerStatement(
  userId: string,
  customerId: string,
  range: CustomerStatementDateRange,
): Promise<CustomerStatement> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const customer = await prisma.customer.findFirst({
    where: { id: customerId, userId, farmerId: null },
    select: { id: true, name: true, phone: true, category: true, balance: true },
  });
  if (!customer) throw new CustomerNotFoundError();

  const dateFilter = range ? { date: range } : {};
  const where: Prisma.DealerLedgerEntryWhereInput = {
    dealerId: dealer.id,
    partyId: customerId,
    partyType: "CUSTOMER",
    ...dateFilter,
  };

  const [count, byType, latest] = await Promise.all([
    prisma.dealerLedgerEntry.count({ where }),
    prisma.dealerLedgerEntry.groupBy({
      by: ["type"],
      where,
      _sum: { amount: true },
      _count: { _all: true },
    }),
    prisma.dealerLedgerEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: STATEMENT_ROW_LIMIT,
      select: {
        date: true,
        type: true,
        amount: true,
        reference: true,
        description: true,
      },
    }),
  ]);

  const totalsByType: CustomerStatement["totalsByType"] = {};
  for (const row of byType) {
    totalsByType[row.type] = {
      amount: round2(Number(row._sum.amount || 0)),
      count: row._count._all,
    };
  }

  const movements: StatementMovement[] = latest.map((e) => ({
    date: e.date.toISOString(),
    type: e.type,
    amount: round2(Number(e.amount)),
    reference: e.reference,
    description: e.description,
  }));

  return {
    party: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      category: customer.category,
    },
    currentBalance: round2(Number(customer.balance)),
    totalsByType,
    movementCount: count,
    latestMovements: movements,
    omittedCount: Math.max(0, count - movements.length),
  };
}
