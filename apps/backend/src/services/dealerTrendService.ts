import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";
import {
  bsMonthStartDayKey,
  getNepalBsMonthWindow,
  toNepalDayKey,
} from "../utils/nepalBsDate";
import { DealerNotFoundError } from "./dealerProfitService";
import { getDealerSalesTrend } from "./dealerSalesTrendService";

/**
 * Bucketed trend services for sales / purchases / profit. Called by the
 * Phase 6 trend tools. Aligns the granularity with how the dealer home
 * dashboard already groups ("by Nepali month"), reuses the existing daily
 * `getDealerSalesTrend` service for sales, and computes purchases + profit
 * fresh (using the same filters as `computeDealerProfitSummary` so the
 * numbers are consistent across tools).
 *
 * Every function obeys §10a of ai_implemtation_plan.md: the returned
 * `points` array is capped at MAX_BUCKETS; the `total` field is a DB
 * aggregate over the WHOLE window, not a sum of the returned buckets.
 */

const MAX_BUCKETS = 24;
const BS_MONTH_NAMES = [
  "Baisakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin",
  "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra",
];

const round2 = (n: number) => Math.round(n * 100) / 100;

export type Granularity = "day" | "week" | "month";
export type TrendRange = { gte: Date; lte: Date } | null;

interface BucketRaw {
  /** Short display label, e.g. "Mangsir 2083" or "2026-12-07" or "Week of 2026-11-30". */
  label: string;
  /** Inclusive AD day key — matches the daily rows from getDealerSalesTrend. */
  fromKey: string;
  /** Inclusive AD day key. */
  toKey: string;
}

/**
 * Generate ordered, non-overlapping buckets over the range (or the last 2
 * years if range is null). Only the newest `MAX_BUCKETS` are returned;
 * `omittedBuckets` reports any older ones that were dropped.
 */
export function bucketWindow(
  range: TrendRange,
  granularity: Granularity,
  now: Date = new Date(),
): { buckets: BucketRaw[]; omittedBuckets: number } {
  const effectiveTo = range?.lte ?? now;
  const effectiveFrom =
    range?.gte ?? new Date(effectiveTo.getTime() - 2 * 365 * 24 * 60 * 60 * 1000);

  const allBuckets = granularity === "day"
    ? dayBuckets(effectiveFrom, effectiveTo)
    : granularity === "week"
      ? weekBuckets(effectiveFrom, effectiveTo)
      : monthBuckets(effectiveFrom, effectiveTo);

  if (allBuckets.length <= MAX_BUCKETS) {
    return { buckets: allBuckets, omittedBuckets: 0 };
  }
  // Keep the newest MAX_BUCKETS (end of array).
  return {
    buckets: allBuckets.slice(-MAX_BUCKETS),
    omittedBuckets: allBuckets.length - MAX_BUCKETS,
  };
}

function dayBuckets(from: Date, to: Date): BucketRaw[] {
  const out: BucketRaw[] = [];
  const startKey = toNepalDayKey(from);
  const endKey = toNepalDayKey(to);
  let cursor = startKey;
  while (cursor <= endKey) {
    out.push({ label: cursor, fromKey: cursor, toKey: cursor });
    cursor = shiftDayKey(cursor, 1);
  }
  return out;
}

function weekBuckets(from: Date, to: Date): BucketRaw[] {
  const out: BucketRaw[] = [];
  const endKey = toNepalDayKey(to);
  // Align end to that week's Sunday→Saturday range.
  const endDow = dayOfWeek(endKey); // 0 Sun ... 6 Sat
  const startKey = toNepalDayKey(from);

  // Walk backwards from the end-week's start, stepping -7 days each time, as
  // long as we're not past the window's start.
  let weekStart = shiftDayKey(endKey, -endDow);
  while (weekStart >= startKey) {
    const weekEnd = shiftDayKey(weekStart, 6);
    out.unshift({
      label: `Week of ${weekStart}`,
      fromKey: weekStart,
      toKey: weekEnd,
    });
    weekStart = shiftDayKey(weekStart, -7);
  }
  return out;
}

function monthBuckets(from: Date, to: Date): BucketRaw[] {
  const out: BucketRaw[] = [];
  const endWindow = getNepalBsMonthWindow(to);
  let bsYear = endWindow.bsYear;
  let bsMonth = endWindow.bsMonth;
  const fromKey = toNepalDayKey(from);

  // Walk backwards month-by-month.
  for (let i = 0; i < 48; i++) {
    const startKey = bsMonthStartDayKey(bsYear, bsMonth);
    if (startKey < fromKey && out.length > 0) break;

    const nextMonth = bsMonth === 12 ? 1 : bsMonth + 1;
    const nextYear = bsMonth === 12 ? bsYear + 1 : bsYear;
    const nextStartKey = bsMonthStartDayKey(nextYear, nextMonth);
    const endKey = shiftDayKey(nextStartKey, -1);
    const label = `${BS_MONTH_NAMES[bsMonth - 1]} ${bsYear}`;

    out.unshift({ label, fromKey: startKey, toKey: endKey });

    if (startKey <= fromKey) break;

    // Step to previous BS month.
    if (bsMonth === 1) {
      bsYear -= 1;
      bsMonth = 12;
    } else {
      bsMonth -= 1;
    }
  }
  return out;
}

// ─── shared day-key helpers ──────────────────────────────────────────────────

function shiftDayKey(key: string, deltaDays: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function dayOfWeek(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// ─── Sales trend ─────────────────────────────────────────────────────────────

export interface SalesTrendPoint {
  label: string;
  from: string;
  to: string;
  sales: number;
  collected: number;
}
export interface SalesTrendResult {
  granularity: Granularity;
  points: SalesTrendPoint[];
  total: { sales: number; collected: number };
  omittedBuckets: number;
}

export async function computeSalesTrend(
  userId: string,
  range: TrendRange,
  granularity: Granularity,
): Promise<SalesTrendResult> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const { buckets, omittedBuckets } = bucketWindow(range, granularity);

  // Pull daily rows over the full window the buckets cover, then sum into each.
  const effectiveRange: TrendRange =
    buckets.length === 0
      ? range
      : {
          gte: new Date(`${buckets[0].fromKey}T00:00:00.000+05:45`),
          lte: new Date(`${buckets[buckets.length - 1].toKey}T23:59:59.999+05:45`),
        };
  const dailyRows = await getDealerSalesTrend(dealer.id, effectiveRange);

  const points: SalesTrendPoint[] = buckets.map((b) => {
    let sales = 0;
    let collected = 0;
    for (const row of dailyRows) {
      if (row.day >= b.fromKey && row.day <= b.toKey) {
        sales += row.sales;
        collected += row.collected;
      }
    }
    return { label: b.label, from: b.fromKey, to: b.toKey, sales: round2(sales), collected: round2(collected) };
  });

  // Total covers the FULL requested window via one DB aggregate — not a sum
  // of returned buckets. Falls back to all-time when range is null.
  const totalRows = await getDealerSalesTrend(dealer.id, range);
  const total = totalRows.reduce(
    (acc, r) => ({
      sales: acc.sales + r.sales,
      collected: acc.collected + r.collected,
    }),
    { sales: 0, collected: 0 },
  );

  return {
    granularity,
    points,
    total: { sales: round2(total.sales), collected: round2(total.collected) },
    omittedBuckets,
  };
}

// ─── Purchase trend ──────────────────────────────────────────────────────────

export interface PurchaseTrendPoint {
  label: string;
  from: string;
  to: string;
  amount: number;
  count: number;
}
export interface PurchaseTrendResult {
  granularity: Granularity;
  points: PurchaseTrendPoint[];
  total: { amount: number; count: number };
  omittedBuckets: number;
}

export async function computePurchaseTrend(
  userId: string,
  range: TrendRange,
  granularity: Granularity,
): Promise<PurchaseTrendResult> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const { buckets, omittedBuckets } = bucketWindow(range, granularity);

  const effectiveRange: TrendRange =
    buckets.length === 0
      ? range
      : {
          gte: new Date(`${buckets[0].fromKey}T00:00:00.000+05:45`),
          lte: new Date(`${buckets[buckets.length - 1].toKey}T23:59:59.999+05:45`),
        };

  const where: Prisma.DealerManualPurchaseWhereInput = {
    manualCompany: { dealerId: dealer.id },
    voidedAt: null,
    ...(effectiveRange ? { date: effectiveRange } : {}),
  };

  // One raw query → per-Nepal-day rows → bucket in JS.
  const dailyRows = await prisma.$queryRaw<
    Array<{ day: string; amount: unknown; cnt: unknown }>
  >`
    SELECT to_char((p."date" + interval '5 hours 45 minutes'), 'YYYY-MM-DD') AS day,
           SUM(p."totalAmount") AS amount,
           COUNT(*) AS cnt
    FROM "public"."DealerManualPurchase" p
    JOIN "public"."DealerManualCompany" c ON c."id" = p."manualCompanyId"
    WHERE c."dealerId" = ${dealer.id}
      AND p."voidedAt" IS NULL
      ${
        effectiveRange
          ? Prisma.sql`AND p."date" >= ${effectiveRange.gte} AND p."date" <= ${effectiveRange.lte}`
          : Prisma.empty
      }
    GROUP BY 1
  `;

  const points: PurchaseTrendPoint[] = buckets.map((b) => {
    let amount = 0;
    let count = 0;
    for (const row of dailyRows) {
      if (row.day >= b.fromKey && row.day <= b.toKey) {
        amount += Number(row.amount) || 0;
        count += Number(row.cnt) || 0;
      }
    }
    return { label: b.label, from: b.fromKey, to: b.toKey, amount: round2(amount), count };
  });

  const totalAggregate = await prisma.dealerManualPurchase.aggregate({
    where: {
      manualCompany: { dealerId: dealer.id },
      voidedAt: null,
      ...(range ? { date: range } : {}),
    },
    _sum: { totalAmount: true },
    _count: { _all: true },
  });

  return {
    granularity,
    points,
    total: {
      amount: round2(Number(totalAggregate._sum.totalAmount || 0)),
      count: totalAggregate._count._all,
    },
    omittedBuckets,
  };
}

// ─── Profit trend ────────────────────────────────────────────────────────────

export interface ProfitTrendPoint {
  label: string;
  from: string;
  to: string;
  normalSales: number;
  costOfGoodsSold: number;
  broilerMargin: number;
  profit: number;
}
export interface ProfitTrendResult {
  granularity: Granularity;
  points: ProfitTrendPoint[];
  total: {
    normalSales: number;
    costOfGoodsSold: number;
    broilerMargin: number;
    profit: number;
  };
  omittedBuckets: number;
}

export async function computeProfitTrend(
  userId: string,
  range: TrendRange,
  granularity: Granularity,
): Promise<ProfitTrendResult> {
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  const { buckets, omittedBuckets } = bucketWindow(range, granularity);

  const effectiveRange: TrendRange =
    buckets.length === 0
      ? range
      : {
          gte: new Date(`${buckets[0].fromKey}T00:00:00.000+05:45`),
          lte: new Date(`${buckets[buckets.length - 1].toKey}T23:59:59.999+05:45`),
        };

  // Three parallel day-grain queries, then bucket in JS. Same filters as
  // computeDealerProfitSummary so the aggregates are consistent.
  const rangeSql = effectiveRange
    ? Prisma.sql`AND "date" >= ${effectiveRange.gte} AND "date" <= ${effectiveRange.lte}`
    : Prisma.empty;
  const entryRangeSql = effectiveRange
    ? Prisma.sql`AND e."date" >= ${effectiveRange.gte} AND e."date" <= ${effectiveRange.lte}`
    : Prisma.empty;
  const itemRangeSql = effectiveRange
    ? Prisma.sql`AND s."date" >= ${effectiveRange.gte} AND s."date" <= ${effectiveRange.lte}`
    : Prisma.empty;

  const [salesRows, cogsRows, marginRows] = await Promise.all([
    prisma.$queryRaw<Array<{ day: string; amount: unknown }>>`
      SELECT to_char(("date" + interval '5 hours 45 minutes'), 'YYYY-MM-DD') AS day,
             SUM("totalAmount") AS amount
      FROM "public"."DealerSale"
      WHERE "dealerId" = ${dealer.id}
        AND "farmerId" IS NULL
        AND "accountId" IS NULL
        AND "isChickenSale" = false
        ${rangeSql}
      GROUP BY 1`,
    prisma.$queryRaw<Array<{ day: string; amount: unknown }>>`
      SELECT to_char((s."date" + interval '5 hours 45 minutes'), 'YYYY-MM-DD') AS day,
             SUM(i."costAmount") AS amount
      FROM "public"."DealerSaleItem" i
      JOIN "public"."DealerSale" s ON s."id" = i."saleId"
      WHERE s."dealerId" = ${dealer.id}
        AND s."farmerId" IS NULL
        AND s."accountId" IS NULL
        AND s."isChickenSale" = false
        ${itemRangeSql}
      GROUP BY 1`,
    prisma.$queryRaw<Array<{ day: string; amount: unknown }>>`
      SELECT to_char((e."date" + interval '5 hours 45 minutes'), 'YYYY-MM-DD') AS day,
             SUM(e."amount") AS amount
      FROM "public"."DealerLedgerEntry" e
      WHERE e."dealerId" = ${dealer.id}
        AND e."type" = 'BROILER_SALE_MARGIN'
        ${entryRangeSql}
      GROUP BY 1`,
  ]);

  type DayFacts = { sales: number; cogs: number; margin: number };
  const byDay = new Map<string, DayFacts>();
  const getDay = (day: string): DayFacts => {
    let row = byDay.get(day);
    if (!row) {
      row = { sales: 0, cogs: 0, margin: 0 };
      byDay.set(day, row);
    }
    return row;
  };
  for (const r of salesRows) getDay(r.day).sales = Number(r.amount) || 0;
  for (const r of cogsRows) getDay(r.day).cogs = Number(r.amount) || 0;
  for (const r of marginRows) getDay(r.day).margin = Number(r.amount) || 0;

  const points: ProfitTrendPoint[] = buckets.map((b) => {
    let sales = 0;
    let cogs = 0;
    let margin = 0;
    for (const [day, facts] of byDay) {
      if (day >= b.fromKey && day <= b.toKey) {
        sales += facts.sales;
        cogs += facts.cogs;
        margin += facts.margin;
      }
    }
    return {
      label: b.label,
      from: b.fromKey,
      to: b.toKey,
      normalSales: round2(sales),
      costOfGoodsSold: round2(cogs),
      broilerMargin: round2(margin),
      profit: round2(sales - cogs + margin),
    };
  });

  // Totals over the FULL requested window from the same aggregates
  // computeDealerProfitSummary uses — one query apiece for parity.
  const totalFilter = range ? { date: range } : {};
  const [saleAgg, costAgg, marginAgg] = await Promise.all([
    prisma.dealerSale.aggregate({
      where: {
        dealerId: dealer.id,
        farmerId: null,
        accountId: null,
        isChickenSale: false,
        ...totalFilter,
      },
      _sum: { totalAmount: true },
    }),
    prisma.dealerSaleItem.aggregate({
      where: {
        sale: {
          dealerId: dealer.id,
          farmerId: null,
          accountId: null,
          isChickenSale: false,
          ...totalFilter,
        },
      },
      _sum: { costAmount: true },
    }),
    prisma.dealerLedgerEntry.aggregate({
      where: { dealerId: dealer.id, type: "BROILER_SALE_MARGIN", ...totalFilter },
      _sum: { amount: true },
    }),
  ]);
  const normalSalesTotal = round2(Number(saleAgg._sum.totalAmount || 0));
  const cogsTotal = round2(Number(costAgg._sum.costAmount || 0));
  const marginTotal = round2(Number(marginAgg._sum.amount || 0));

  return {
    granularity,
    points,
    total: {
      normalSales: normalSalesTotal,
      costOfGoodsSold: cogsTotal,
      broilerMargin: marginTotal,
      profit: round2(normalSalesTotal - cogsTotal + marginTotal),
    },
    omittedBuckets,
  };
}
