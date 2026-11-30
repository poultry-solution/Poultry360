import { BatchStatus, WeightSource } from "@prisma/client";
import prisma from "../utils/prisma";
import { fcrFreshDays } from "../config/fcr";
import { toNepalDayKey } from "../utils/nepalBsDate";
import { dayKeyFromNumber, dayNumber, round } from "./farmerAnalytics/period";
import { CLOSURE_REASON, isNaturalDeathRow } from "./farmerAnalytics/scope";
import { costGroupOf } from "./layerEggCostService";

/**
 * Cost per kg for one broiler batch (the "Bird cost" tab).
 *
 * Rules, in plain words:
 * - Every cost of the batch counts (chicks, feed, medicine, labour, …). A broiler
 *   batch is short, so nothing is spread over time.
 * - Kg produced = real live weight of birds sold (the weighed kg, not the billed kg)
 *   + birds still in the shed × the latest average weight.
 * - Cost per kg = all costs ÷ kg produced. Break-even rate = (costs − other income) ÷ kg.
 * - Sale rate per kg = money from bird sales ÷ real kg sold, so the buyer's weight
 *   discount lowers the rate.
 * - A running batch also shows what the birds in the shed are worth at the market
 *   rate the farmer enters, and the profit if all were sold today.
 * - Every date is a Nepal day; batch weeks start on the placement day.
 */

export const MAX_MARKET_RATE_PER_KG = 2000;

export type BirdCostInput = {
  batch: {
    startDate: Date;
    endDate: Date | null;
    status: BatchStatus | string;
    initialChicks: number;
    marketRatePerKg?: number | null;
    marketRateDate?: Date | null;
  };
  expenses: Array<{ date: Date; amount: number; category: string | null }>;
  birdSales: Array<{ date: Date; quantity: number; weightKg: number | null; amount: number }>;
  otherSales: Array<{ date: Date; amount: number }>;
  /** Natural deaths only (no sale or closing rows). */
  deaths: Array<{ date: Date; count: number }>;
  /** Birds left in the shed when the batch was closed (written off). */
  leftAtClose: number;
  weights: Array<{ date: Date; avgWeight: number }>;
  feed: Array<{ date: Date; quantityKg: number }>;
};

const GROUP_ORDER = ["Chicks", "Feed", "Medicine", "Labour", "Electricity", "Equipment", "Other"] as const;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const div = (a: number, b: number) => (b > 0 ? a / b : null);
const r2 = (v: number | null) => (v == null ? null : round(v, 2));
const dayN = (d: Date) => dayNumber(toNepalDayKey(d));

/** Builds the whole Bird cost view from raw rows. Pure, so every number is easy to test. */
export function assembleBirdCost(input: BirdCostInput, now: Date = new Date()) {
  const { batch } = input;
  const closed = batch.status === BatchStatus.COMPLETED;
  const startDay = dayN(batch.startDate);
  const endDay = closed && batch.endDate ? dayN(batch.endDate) : dayN(now);
  const upTo = <T extends { date: Date }>(rows: T[]) => rows.filter((r) => dayN(r.date) <= endDay);

  const expenses = upTo(input.expenses);
  const birdSales = upTo(input.birdSales);
  const otherSales = upTo(input.otherSales);
  const deaths = upTo(input.deaths);
  const feed = upTo(input.feed);
  const weights = upTo(input.weights).sort((a, b) => dayN(b.date) - dayN(a.date));

  // ---- Birds
  const placed = batch.initialChicks;
  const sold = sum(birdSales.map((s) => s.quantity));
  const died = sum(deaths.map((d) => d.count));
  const leftAtClose = closed ? Math.max(0, input.leftAtClose) : 0;
  const alive = closed ? 0 : Math.max(0, placed - sold - died);

  // ---- Kg
  const soldWithWeight = birdSales.filter((s) => s.weightKg != null && s.weightKg > 0);
  const soldKg = sum(soldWithWeight.map((s) => s.weightKg!));
  const salesMissingWeight = birdSales.length - soldWithWeight.length;
  const latest = weights[0] ?? null;
  const weightAgeDays = latest ? endDay - dayN(latest.date) : null;
  const aliveKg = alive > 0 && latest ? alive * latest.avgWeight : 0;
  const needsWeight = alive > 0 && !latest;
  const weightOld = !closed && alive > 0 && weightAgeDays != null && weightAgeDays > fcrFreshDays;
  const totalKg = soldKg + aliveKg;
  const kgKnown = !needsWeight && totalKg > 0;

  // ---- Costs
  const byGroup = new Map<string, number>();
  const otherNames = new Map<string, number>();
  for (const e of expenses) {
    const g = costGroupOf(e.category);
    byGroup.set(g, (byGroup.get(g) ?? 0) + e.amount);
    if (g === "Other" && e.category && e.category.trim().toLowerCase() !== "other") otherNames.set(e.category, (otherNames.get(e.category) ?? 0) + e.amount);
  }
  const totalCost = sum(expenses.map((e) => e.amount));
  const chickCost = byGroup.get("Chicks") ?? 0;
  const feedCost = byGroup.get("Feed") ?? 0;
  const feedKg = sum(feed.map((f) => f.quantityKg));
  const otherIncome = sum(otherSales.map((s) => s.amount));
  const birdMoney = sum(birdSales.map((s) => s.amount));
  const birdMoneyWithWeight = sum(soldWithWeight.map((s) => s.amount));
  const birdsOut = sold + alive; // birds that give (or will give) meat

  const perKg = (v: number) => (kgKnown ? r2(div(v, totalKg)) : null);
  const costPerKg = perKg(totalCost);
  const breakEvenPerKg = perKg(Math.max(0, totalCost - otherIncome));
  const saleRatePerKg = r2(div(birdMoneyWithWeight, soldKg));
  const marginPerKg = saleRatePerKg != null && breakEvenPerKg != null ? r2(saleRatePerKg - breakEvenPerKg) : null;

  // ---- Loss from deaths: each dead bird's chick price + its share of the other
  // costs for the days it lived (other costs ÷ all bird-days).
  const deathsByDay = new Map<number, number>();
  for (const d of deaths) deathsByDay.set(dayN(d.date), (deathsByDay.get(dayN(d.date)) ?? 0) + d.count);
  const soldByDay = new Map<number, number>();
  for (const s of birdSales) soldByDay.set(dayN(s.date), (soldByDay.get(dayN(s.date)) ?? 0) + s.quantity);
  let birdDays = 0;
  let pop = placed;
  for (let d = startDay; d <= endDay; d++) {
    birdDays += Math.max(0, pop);
    pop -= (deathsByDay.get(d) ?? 0) + (soldByDay.get(d) ?? 0);
  }
  const chickPrice = div(chickCost, placed) ?? 0;
  const perBirdDay = div(totalCost - chickCost, birdDays) ?? 0;
  const deathLossOf = (day: number, count: number) => count * (chickPrice + Math.max(0, day - startDay + 1) * perBirdDay);
  let deathLoss = 0;
  for (const [day, count] of deathsByDay) deathLoss += deathLossOf(day, count);
  if (leftAtClose > 0) deathLoss += deathLossOf(endDay, leftAtClose);

  // ---- Market value (running batch only)
  const rate = batch.marketRatePerKg != null && batch.marketRatePerKg > 0 ? batch.marketRatePerKg : null;
  const market =
    !closed && alive > 0
      ? {
          ratePerKg: rate,
          rateDate: batch.marketRateDate ? toNepalDayKey(batch.marketRateDate) : null,
          aliveKg: latest ? round(aliveKg, 1) : null,
          birdsWorth: rate != null && latest ? round(aliveKg * rate, 2) : null,
          profitIfSoldToday: rate != null && latest ? round(birdMoney + otherIncome + aliveKg * rate - totalCost, 2) : null,
          marginPerKg: rate != null && breakEvenPerKg != null ? r2(rate - breakEvenPerKg) : null,
        }
      : null;

  // ---- Week by week (batch week 1 = placement day + 6 days)
  const weekCount = Math.max(1, Math.floor((endDay - startDay) / 7) + 1);
  const weekly = [];
  let cumCost = 0;
  let cumSoldKg = 0;
  let cumSold = 0;
  let cumDied = 0;
  for (let w = 0; w < weekCount; w++) {
    const from = startDay + w * 7;
    const to = Math.min(endDay, from + 6);
    const inWeek = <T extends { date: Date }>(rows: T[]) => rows.filter((r) => dayN(r.date) >= from && dayN(r.date) <= to);
    const cost = sum(inWeek(expenses).map((e) => e.amount));
    const weekFeedCost = sum(inWeek(expenses).filter((e) => costGroupOf(e.category) === "Feed").map((e) => e.amount));
    const weekDeaths = sum(inWeek(deaths).map((d) => d.count));
    const weekSales = inWeek(birdSales);
    cumCost += cost;
    cumSold += sum(weekSales.map((s) => s.quantity));
    cumSoldKg += sum(weekSales.filter((s) => s.weightKg != null).map((s) => s.weightKg!));
    cumDied += weekDeaths;
    const aliveEnd = Math.max(0, placed - cumSold - cumDied);
    const wt = weights.find((x) => dayN(x.date) >= from && dayN(x.date) <= to) ?? null;
    const kgEnd = wt ? cumSoldKg + aliveEnd * wt.avgWeight : aliveEnd === 0 && cumSoldKg > 0 ? cumSoldKg : null;
    weekly.push({
      week: w + 1,
      start: dayKeyFromNumber(from),
      end: dayKeyFromNumber(to),
      partial: !closed && to === endDay && to - from < 6,
      cost: round(cost, 2),
      feedCost: round(weekFeedCost, 2),
      feedKg: round(sum(inWeek(feed).map((f) => f.quantityKg)), 1),
      deaths: weekDeaths,
      birdsEnd: aliveEnd,
      avgWeightKg: wt ? round(wt.avgWeight, 3) : null,
      costSoFar: round(cumCost, 2),
      costPerKgSoFar: kgEnd != null && kgEnd > 0 ? r2(cumCost / kgEnd) : null,
    });
  }

  // ---- Where the money goes
  const groups = [...byGroup.entries()]
    .sort((a, b) => GROUP_ORDER.indexOf(a[0] as any) - GROUP_ORDER.indexOf(b[0] as any) || b[1] - a[1])
    .map(([group, amount]) => ({
      group,
      amount: round(amount, 2),
      percent: totalCost > 0 ? round((amount / totalCost) * 100, 1) : 0,
      perKg: perKg(amount),
      perBird: r2(div(amount, birdsOut)),
      names: group === "Other" ? [...otherNames.keys()] : [],
    }));

  // ---- Warnings, plain words
  const warnings: string[] = [];
  if (needsWeight) warnings.push("Add today's average bird weight to see cost per kg.");
  else if (weightOld) warnings.push(`The last weight is ${weightAgeDays} days old. Birds have grown since, so cost per kg looks higher than it is. Add a new weight.`);
  if (salesMissingWeight > 0) warnings.push(`${salesMissingWeight} bird sale${salesMissingWeight > 1 ? "s have" : " has"} no weight, so ${salesMissingWeight > 1 ? "they are" : "it is"} left out of the kg.`);
  if (chickCost <= 0 && totalCost > 0) warnings.push("Chick cost is not in this batch, so the cost is too low.");
  if (!closed && alive > 0 && rate == null) warnings.push("Enter today's market rate to see what the birds in the shed are worth.");

  const profit = birdMoney + otherIncome - totalCost;
  return {
    closed,
    startDate: toNepalDayKey(batch.startDate),
    endDate: dayKeyFromNumber(endDay),
    day: endDay - startDay + 1,
    birds: { placed, sold, died, leftAtClose, alive, deathPercent: placed > 0 ? round(((died + leftAtClose) / placed) * 100, 2) : 0 },
    kg: {
      soldKg: round(soldKg, 1),
      aliveKg: latest ? round(aliveKg, 1) : null,
      totalKg: kgKnown ? round(totalKg, 1) : null,
      latestWeightKg: latest ? round(latest.avgWeight, 3) : null,
      latestWeightDate: latest ? toNepalDayKey(latest.date) : null,
      weightAgeDays,
      weightOld,
      avgSoldWeightKg: r2(div(soldKg, sum(soldWithWeight.map((s) => s.quantity)))),
    },
    cost: {
      total: round(totalCost, 2),
      perKg: costPerKg,
      perBird: r2(div(totalCost, birdsOut)),
      breakEvenPerKg,
      feedCost: round(feedCost, 2),
      feedCostPerKg: perKg(feedCost),
      feedSharePercent: totalCost > 0 ? round((feedCost / totalCost) * 100, 1) : null,
      feedKg: round(feedKg, 1),
      chickPrice: r2(div(chickCost, placed)),
      deathLoss: round(deathLoss, 2),
      deathLossPerKg: perKg(deathLoss),
    },
    sales: {
      birdMoney: round(birdMoney, 2),
      otherIncome: round(otherIncome, 2),
      saleRatePerKg,
      marginPerKg,
      profit: round(profit, 2),
      profitPerKg: closed ? perKg(profit) : null,
    },
    market,
    groups,
    weekly,
    warnings,
  };
}

export type BroilerBirdCost = ReturnType<typeof assembleBirdCost>;

/** Loads one broiler batch's rows. The batch must already be checked for owner and type. */
export async function loadBirdCostInput(batch: {
  id: string;
  startDate: Date;
  endDate: Date | null;
  status: BatchStatus;
  initialChicks: number;
  marketRatePerKg?: unknown;
  marketRateDate?: Date | null;
}): Promise<BirdCostInput> {
  const batchId = batch.id;
  const [expenses, sales, mortalities, weights, feed] = await Promise.all([
    prisma.expense.findMany({ where: { batchId }, select: { date: true, amount: true, category: { select: { name: true } } } }),
    prisma.sale.findMany({ where: { batchId }, select: { date: true, itemType: true, quantity: true, weight: true, amount: true } }),
    prisma.mortality.findMany({ where: { batchId }, select: { date: true, count: true, reason: true, saleId: true } }),
    prisma.birdWeight.findMany({ where: { batchId, source: WeightSource.MANUAL }, select: { date: true, avgWeight: true } }),
    prisma.feedConsumption.findMany({ where: { batchId }, select: { date: true, quantityKg: true } }),
  ]);
  const birdSales = sales.filter((s) => s.itemType === "Chicken_Meat");
  return {
    batch: {
      startDate: batch.startDate,
      endDate: batch.endDate,
      status: batch.status,
      initialChicks: batch.initialChicks,
      marketRatePerKg: batch.marketRatePerKg == null ? null : Number(batch.marketRatePerKg),
      marketRateDate: batch.marketRateDate ?? null,
    },
    expenses: expenses.map((e) => ({ date: e.date, amount: Number(e.amount), category: e.category?.name ?? null })),
    birdSales: birdSales.map((s) => ({
      date: s.date,
      quantity: Number(s.quantity),
      weightKg: s.weight == null ? null : Number(s.weight),
      amount: Number(s.amount),
    })),
    otherSales: sales.filter((s) => s.itemType !== "Chicken_Meat").map((s) => ({ date: s.date, amount: Number(s.amount) })),
    deaths: mortalities.filter(isNaturalDeathRow).map((m) => ({ date: m.date, count: m.count })),
    leftAtClose: sum(mortalities.filter((m) => m.reason === CLOSURE_REASON).map((m) => m.count)),
    weights: weights.map((w) => ({ date: w.date, avgWeight: Number(w.avgWeight) })),
    feed: feed.map((f) => ({ date: f.date, quantityKg: Number(f.quantityKg ?? 0) })),
  };
}

/** Checks the market rate body. Returns the data to save or an error text. */
export function parseMarketRate(body: { marketRatePerKg?: unknown }, now = new Date()) {
  const raw = body.marketRatePerKg;
  if (raw === null || raw === "") return { data: { marketRatePerKg: null, marketRateDate: null } };
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0 || v > MAX_MARKET_RATE_PER_KG) {
    return { error: `Market rate must be more than 0 and at most रू ${MAX_MARKET_RATE_PER_KG} per kg` };
  }
  return { data: { marketRatePerKg: Math.round(v * 100) / 100, marketRateDate: now } };
}
