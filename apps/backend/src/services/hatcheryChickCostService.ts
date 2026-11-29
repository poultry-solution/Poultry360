import { HatcheryBatchStatus, HatcheryBatchType } from "@prisma/client";
import prisma from "../utils/prisma";
import { nepalBatchDay, toNepalDayKey } from "../utils/nepalBsDate";
import { dayKeyFromNumber, dayNumber, periodStartOf } from "./farmerAnalytics/period";

/**
 * Hatchery "Chick cost" for one parent batch.
 *
 * How we count (same idea big poultry companies use for breeder flocks):
 *  1. Laying starts on the first day with eggs.
 *  2. Flock cost = parent birds + everything spent before laying started.
 *     Running cost = everything spent from the first egg day.
 *  3. The flock cost (minus what the spent birds will sell for) is spread evenly
 *     over the laying days, from the first egg day to the planned sell age.
 *     After the planned sell age it is already fully counted, so nothing is
 *     counted twice.
 *  4. Every egg laid (hatchable, table, cracked) carries the same cost per egg.
 *     A day with no eggs passes its cost to the next egg day.
 *  5. Eggs set in an incubation carry the cost per egg of the 7 days before
 *     they were set. Cost per chick = (eggs set × that cost − cull chick sales)
 *     ÷ saleable chicks (grade A + B).
 *  6. When the batch is closed we count again with the real laying days and
 *     the real spent-bird sales: that is the final number.
 * Egg, parent and chick sales are income only — their cost is already split
 * per egg above, so nothing is taken off twice.
 */

export const DEFAULT_SELL_AGE_WEEKS = 65;
export const MIN_SELL_AGE_WEEKS = 30;
export const MAX_SELL_AGE_WEEKS = 120;
const HATCH_WINDOW_DAYS = 7;
const MAX_LOOKBACK_WINDOWS = 8;

export class ChickCostError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "ChickCostError";
  }
}

const round = (value: number, places = 2) => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
const money = (v: number | null) => (v == null || !Number.isFinite(v) ? null : round(v, 2));
const pct = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100, 1) : null);
const per = (total: number, count: number) => (count > 0 ? round(total / count, 2) : null);
const dayOf = (date: Date) => dayNumber(toNepalDayKey(date));

// ==================== Cost groups ====================

export const COST_GROUPS = [
  "Female feed",
  "Male feed",
  "Feed (not split)",
  "Medicine & vaccine",
  "Parent birds",
  "Electricity",
  "Labour",
  "Transport",
  "Repairs",
  "Other",
] as const;
export type CostGroup = (typeof COST_GROUPS)[number];

/** Manual expense types the hatchery form offers. Stored as the category text. */
export const MANUAL_EXPENSE_TYPES = ["Electricity", "Labour", "Medicine & vaccine", "Transport", "Repairs", "Other"] as const;

export interface ChickCostExpense {
  date: Date;
  type: string; // INVENTORY | MANUAL
  category: string;
  itemName: string;
  amount: number;
  quantity: number | null;
  unit: string | null;
  feedTarget: string | null;
  maleFeedQuantity: number | null;
  femaleFeedQuantity: number | null;
}

const isParentBirds = (e: ChickCostExpense) => e.category.trim().toUpperCase() === "CHICKS";
const isFeed = (e: ChickCostExpense) => ["FEED", "SELF_MADE"].includes(e.category.trim().toUpperCase());

/** Splits one expense into groups (feed can be part female, part male). */
export function costGroupsOf(e: ChickCostExpense): Array<{ group: CostGroup; amount: number; name?: string }> {
  const cat = e.category.trim();
  const up = cat.toUpperCase();
  if (isParentBirds(e)) return [{ group: "Parent birds", amount: e.amount }];
  if (isFeed(e)) {
    if (e.feedTarget === "FEMALE") return [{ group: "Female feed", amount: e.amount }];
    if (e.feedTarget === "MALE") return [{ group: "Male feed", amount: e.amount }];
    const f = e.femaleFeedQuantity;
    const m = e.maleFeedQuantity;
    if (f !== null && m !== null && f + m > 0) {
      const female = round((e.amount * f) / (f + m), 2);
      return [
        { group: "Female feed", amount: female },
        { group: "Male feed", amount: round(e.amount - female, 2) },
      ];
    }
    return [{ group: "Feed (not split)", amount: e.amount }];
  }
  if (up === "MEDICINE") return [{ group: "Medicine & vaccine", amount: e.amount }];
  const lower = cat.toLowerCase();
  if (lower === "electricity") return [{ group: "Electricity", amount: e.amount }];
  if (lower === "labour" || lower === "labor") return [{ group: "Labour", amount: e.amount }];
  if (lower === "transport") return [{ group: "Transport", amount: e.amount }];
  if (lower === "repairs" || lower === "repair") return [{ group: "Repairs", amount: e.amount }];
  if (lower === "medicine & vaccine" || lower === "vaccine" || lower === "medicine") {
    return [{ group: "Medicine & vaccine", amount: e.amount }];
  }
  // Old "manual" rows and anything else: Other, named by what was written.
  const name = lower === "manual" || lower === "other" ? e.itemName?.trim() || "Other" : cat;
  return [{ group: "Other", amount: e.amount, name }];
}

// ==================== Input ====================

export interface ChickCostIncubation {
  id: string;
  code: string;
  name: string | null;
  stage: string;
  startDate: Date;
  eggsSetCount: number;
  candlingLoss: number;
  /** null until the hatch result is saved. */
  hatch: { a: number; b: number; cull: number } | null;
  /** Chick sales of grade A and B (money and count) and of cull chicks (money). */
  abSales: { count: number; amount: number };
  cullSalesAmount: number;
  stock: { a: number; b: number; cull: number };
}

export interface ChickCostInput {
  now: Date;
  batch: {
    status: HatcheryBatchStatus;
    startDate: Date;
    endDate: Date | null;
    initialFemaleParents: number;
    initialMaleParents: number;
    plannedSellAgeWeeks: number | null;
    expectedSpentBirdValue: number | null;
  };
  expenses: ChickCostExpense[];
  eggs: Array<{ date: Date; count: number; isHatchable: boolean }>;
  eggsInStock: number;
  eggSalesAmount: number;
  parentSales: Array<{ date: Date; amount: number; femaleCount: number }>;
  femaleDeaths: Array<{ date: Date; femaleCount: number }>;
  incubations: ChickCostIncubation[];
}

// ==================== Engine ====================

interface SpreadParams {
  layStart: number;
  /** Days the flock cost is spread over (from layStart). */
  spreadDays: number;
  depreciable: number;
}

/**
 * Day-by-day cost for one way of spreading the flock cost. Returns cost
 * assigned to egg days (running and flock separately) after the carry-forward.
 */
function buildDays(input: ChickCostInput, layStart: number, endDay: number, spread: SpreadParams) {
  const n = Math.max(0, endDay - layStart + 1);
  const eggs = new Array<number>(n).fill(0);
  const running = new Array<number>(n).fill(0);
  for (const e of input.eggs) {
    const i = dayOf(e.date) - layStart;
    if (i >= 0 && i < n) eggs[i] += e.count;
  }
  let runningAfterEnd = 0;
  for (const x of input.expenses) {
    if (isParentBirds(x)) continue;
    const i = dayOf(x.date) - layStart;
    if (i < 0) continue; // rearing — part of the flock cost
    if (i < n) running[i] += x.amount;
    else runningAfterEnd += x.amount; // dated after the end day: count on the last day
  }
  if (n > 0) running[n - 1] += runningAfterEnd;
  const share = spread.spreadDays > 0 ? spread.depreciable / spread.spreadDays : 0;

  const runAssigned = new Array<number>(n).fill(0);
  const flockAssigned = new Array<number>(n).fill(0);
  let pendingRun = 0;
  let pendingFlock = 0;
  let flockCountedSoFar = 0;
  for (let i = 0; i < n; i++) {
    const flockToday = i < spread.spreadDays ? share : 0;
    flockCountedSoFar += flockToday;
    pendingRun += running[i];
    pendingFlock += flockToday;
    if (eggs[i] > 0) {
      runAssigned[i] = pendingRun;
      flockAssigned[i] = pendingFlock;
      pendingRun = 0;
      pendingFlock = 0;
    }
  }
  return { n, eggs, running, runAssigned, flockAssigned, pendingRun, pendingFlock, share, flockCountedSoFar };
}

type Days = ReturnType<typeof buildDays>;

/** Cost per egg (running and full) over days [from, to] (indexes into the day arrays). */
function windowCost(days: Days, from: number, to: number) {
  let eggs = 0;
  let run = 0;
  let flock = 0;
  for (let i = Math.max(0, from); i <= Math.min(days.n - 1, to); i++) {
    eggs += days.eggs[i];
    run += days.runAssigned[i];
    flock += days.flockAssigned[i];
  }
  return { eggs, run, flock };
}

/** Cost per egg for eggs set on `setIndex`: the 7 days up to it, else earlier weeks with eggs. */
function hatchingEggCost(days: Days, setIndex: number) {
  for (let w = 0; w < MAX_LOOKBACK_WINDOWS; w++) {
    const to = setIndex - w * HATCH_WINDOW_DAYS;
    const c = windowCost(days, to - HATCH_WINDOW_DAYS + 1, to);
    if (c.eggs > 0) return { running: c.run / c.eggs, full: (c.run + c.flock) / c.eggs };
  }
  const all = windowCost(days, 0, Math.min(setIndex, days.n - 1));
  if (all.eggs > 0) return { running: all.run / all.eggs, full: (all.run + all.flock) / all.eggs };
  return null;
}

function incubationCosts(input: ChickCostInput, days: Days, layStart: number) {
  return input.incubations.map((inc) => {
    const egg = hatchingEggCost(days, dayOf(inc.startDate) - layStart);
    const ab = inc.hatch ? inc.hatch.a + inc.hatch.b : 0;
    const runNum = egg ? inc.eggsSetCount * egg.running - inc.cullSalesAmount : null;
    const fullNum = egg ? inc.eggsSetCount * egg.full - inc.cullSalesAmount : null;
    return {
      inc,
      egg,
      ab,
      runNum: inc.hatch ? runNum : null,
      fullNum: inc.hatch ? fullNum : null,
    };
  });
}

function totals(rows: ReturnType<typeof incubationCosts>) {
  const hatched = rows.filter((r) => r.inc.hatch && r.runNum !== null && r.ab > 0);
  const ab = hatched.reduce((s, r) => s + r.ab, 0);
  return {
    ab,
    running: per(hatched.reduce((s, r) => s + (r.runNum ?? 0), 0), ab),
    full: per(hatched.reduce((s, r) => s + (r.fullNum ?? 0), 0), ab),
  };
}

export function assembleChickCost(input: ChickCostInput) {
  const { batch, now } = input;
  const closed = batch.status === HatcheryBatchStatus.CLOSED && !!batch.endDate;
  const startDay = dayOf(batch.startDate);
  const endDay = Math.max(startDay, dayOf(closed && batch.endDate ? batch.endDate : now));
  const todayDay = dayOf(now);
  const sellAgeWeeks = batch.plannedSellAgeWeeks ?? DEFAULT_SELL_AGE_WEEKS;
  const expectedSpent = Math.max(0, batch.expectedSpentBirdValue ?? 0);
  const females = Math.max(0, batch.initialFemaleParents);
  const warnings: string[] = [];

  const settings = {
    plannedSellAgeWeeks: sellAgeWeeks,
    expectedSpentBirdValue: round(expectedSpent, 2),
    isDefault: batch.plannedSellAgeWeeks == null,
  };

  const eggDays = input.eggs.filter((e) => e.count > 0).map((e) => dayOf(e.date));
  const layStart = eggDays.length ? Math.min(...eggDays) : null;

  // ---- Flock vs running cost, and the breakdown
  const breakdown = new Map<CostGroup, { rearing: number; running: number; names: Map<string, number> }>();
  let flockCost = 0;
  let runningCost = 0;
  for (const x of input.expenses) {
    const rearing = isParentBirds(x) || layStart === null || dayOf(x.date) < layStart;
    if (rearing) flockCost += x.amount;
    else runningCost += x.amount;
    for (const part of costGroupsOf(x)) {
      const g = breakdown.get(part.group) ?? { rearing: 0, running: 0, names: new Map() };
      if (rearing) g.rearing += part.amount;
      else g.running += part.amount;
      if (part.name) g.names.set(part.name, (g.names.get(part.name) ?? 0) + part.amount);
      breakdown.set(part.group, g);
    }
  }
  const totalCost = flockCost + runningCost;
  const breakdownRows = COST_GROUPS.filter((g) => breakdown.has(g)).map((group) => {
    const g = breakdown.get(group)!;
    const cost = g.rearing + g.running;
    return {
      group,
      rearing: round(g.rearing, 2),
      running: round(g.running, 2),
      cost: round(cost, 2),
      percent: pct(cost, totalCost),
      names: [...g.names.entries()].sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, amount: round(amount, 2) })),
    };
  }).sort((a, b) => b.cost - a.cost);

  const base = {
    closed,
    settings,
    startDate: dayKeyFromNumber(startDay),
    endDate: dayKeyFromNumber(endDay),
    today: dayKeyFromNumber(todayDay),
    ageWeek: Math.ceil(nepalBatchDay(batch.startDate, closed && batch.endDate ? batch.endDate : now) / 7),
    plannedEndDate: dayKeyFromNumber(startDay + sellAgeWeeks * 7),
    breakdown: breakdownRows,
  };

  if (layStart === null) {
    return {
      status: "REARING" as const,
      ...base,
      layingStartDate: null,
      rearing: { days: endDay - startDay + 1, totalCost: round(totalCost, 2) },
      warnings,
    };
  }

  // ---- Spread of the flock cost (estimate), and final when closed
  const plannedEnd = startDay + sellAgeWeeks * 7;
  let plannedSpreadDays = plannedEnd - layStart;
  if (plannedSpreadDays <= 0) {
    plannedSpreadDays = Math.max(1, endDay - layStart + 1);
    warnings.push("The planned sell age is before laying started. Please change the sell age.");
  }
  // Closed batches use the real laying weeks, so the planned age no longer matters.
  if (settings.isDefault && !closed) warnings.push(`We used a sell age of ${DEFAULT_SELL_AGE_WEEKS} weeks. Change it if you will sell the flock at another age.`);
  const actualSpent = input.parentSales.reduce((s, p) => s + p.amount, 0);
  // Closed batch: the real laying days and real parent sales replace the guesses
  // everywhere (periods, each incubation, trend), so every number is final.
  if (closed) plannedSpreadDays = endDay - layStart + 1;
  const depreciable = Math.max(0, flockCost - (closed ? actualSpent : expectedSpent));
  const estimateDays = buildDays(input, layStart, endDay, { layStart, spreadDays: plannedSpreadDays, depreciable });

  const finalDays = closed
    ? buildDays(input, layStart, endDay, {
        layStart,
        spreadDays: endDay - layStart + 1,
        depreciable: Math.max(0, flockCost - actualSpent),
      })
    : null;

  // ---- Per egg
  const totalEggs = estimateDays.eggs.reduce((s, v) => s + v, 0);
  const hatchableEggs = input.eggs.filter((e) => e.isHatchable).reduce((s, e) => s + e.count, 0);
  const flockCounted = Math.min(depreciable, estimateDays.flockCountedSoFar);
  const perEggOf = (d: Days, from: number, to: number) => {
    const c = windowCost(d, from, to);
    // Costs not yet passed to an egg day (no eggs since) count in the whole-batch view.
    const tail = to >= d.n - 1 ? { run: d.pendingRun, flock: d.pendingFlock } : { run: 0, flock: 0 };
    return {
      eggs: c.eggs,
      running: per(c.run + tail.run, c.eggs),
      full: per(c.run + c.flock + tail.run + tail.flock, c.eggs),
    };
  };

  const feedRunning = input.expenses
    .filter((x) => isFeed(x) && dayOf(x.date) >= layStart)
    .reduce((s, x) => s + x.amount, 0);
  const feedKgRunning = input.expenses
    .filter((x) => isFeed(x) && dayOf(x.date) >= layStart && (x.unit ?? "").trim().toLowerCase() === "kg")
    .reduce((s, x) => s + (x.quantity ?? 0), 0);
  if (feedKgRunning === 0 && feedRunning > 0) warnings.push("Feed is not in kg, so feed grams per egg can't be shown.");

  // ---- Females alive per day (for lay %)
  const femaleRemoved = new Map<number, number>();
  for (const r of [...input.femaleDeaths, ...input.parentSales]) {
    const d = dayOf(r.date);
    femaleRemoved.set(d, (femaleRemoved.get(d) ?? 0) + r.femaleCount);
  }
  const femaleAlive: number[] = [];
  {
    let f = females;
    for (const [d, c] of femaleRemoved) if (d < layStart) f -= c; // gone before laying started
    // Hens alive in the morning: a hen that dies or is sold on a day still
    // laid that day, so she leaves the count from the next day.
    for (let d = layStart; d <= endDay; d++) {
      femaleAlive.push(Math.max(0, f));
      f -= femaleRemoved.get(d) ?? 0;
    }
  }
  const femaleDaysIn = (from: number, to: number) => {
    let s = 0;
    for (let i = Math.max(0, from); i <= Math.min(femaleAlive.length - 1, to); i++) s += femaleAlive[i];
    return s;
  };

  // ---- Incubations
  const rows = incubationCosts(input, estimateDays, layStart);
  const finalRows = finalDays ? incubationCosts(input, finalDays, layStart) : null;
  const est = totals(rows);
  const fin = finalRows ? totals(finalRows) : null;
  const running = input.incubations.filter((i) => !i.hatch);
  if (running.length > 0) {
    warnings.push(`${running.length} incubation${running.length === 1 ? " is" : "s are"} still running and not counted in cost per chick yet.`);
  }
  const abSold = input.incubations.reduce((s, i) => s + i.abSales.count, 0);
  const abSalesAmount = input.incubations.reduce((s, i) => s + i.abSales.amount, 0);
  const avgSalePrice = per(abSalesAmount, abSold);
  const headlineFull = fin?.full ?? est.full;

  const hatchedIncs = input.incubations.filter((i) => i.hatch);
  const fertile = hatchedIncs.reduce((s, i) => s + (i.eggsSetCount - i.candlingLoss), 0);
  const hatchedAll = hatchedIncs.reduce((s, i) => s + (i.hatch!.a + i.hatch!.b + i.hatch!.cull), 0);

  // ---- Periods: this month, last month, whole
  const idx = (dayKeyNum: number) => dayKeyNum - layStart;
  const monthStartOf = (d: number) => dayNumber(periodStartOf(dayKeyFromNumber(d), "monthly"));
  const thisMonthStart = monthStartOf(endDay);
  const lastMonthStart = monthStartOf(thisMonthStart - 1);
  const incubationsSetIn = (from: number, to: number) =>
    rows.filter((r) => {
      const d = dayOf(r.inc.startDate);
      return d >= from && d <= to;
    });
  const summarize = (from: number, to: number) => {
    const lo = Math.max(from, layStart);
    const e = perEggOf(estimateDays, idx(lo), idx(to));
    const f = finalDays ? perEggOf(finalDays, idx(lo), idx(to)) : null;
    const set = totals(incubationsSetIn(from, to));
    return {
      from: dayKeyFromNumber(lo),
      to: dayKeyFromNumber(to),
      eggs: e.eggs,
      layPercent: pct(e.eggs, femaleDaysIn(idx(lo), idx(to))),
      costPerEggRunning: e.running,
      costPerEggFull: f?.full ?? e.full,
      costPerChickRunning: set.running,
      costPerChickFull: set.full,
      chicks: set.ab,
    };
  };

  // ---- Trend: BS months and flock-age weeks
  const trendRows = (kind: "monthly" | "weekly") => {
    const out: Array<ReturnType<typeof summarize> & { label: string; week?: number; partial: boolean }> = [];
    let from = kind === "monthly" ? monthStartOf(layStart) : startDay + (Math.ceil((layStart - startDay + 1) / 7) - 1) * 7;
    while (from <= endDay) {
      const next = kind === "monthly" ? dayNumber(periodStartOf(dayKeyFromNumber(from + 32), "monthly")) : from + 7;
      const to = Math.min(endDay, next - 1);
      const week = kind === "weekly" ? Math.floor((from - startDay) / 7) + 1 : undefined;
      out.push({
        ...summarize(from, to),
        label: kind === "monthly" ? dayKeyFromNumber(from) : `Week ${week}`,
        week,
        partial: !closed && to === endDay && next - 1 > endDay,
      });
      from = next;
    }
    return out;
  };

  // ---- Payback of the flock cost
  const income =
    input.eggSalesAmount + abSalesAmount + input.incubations.reduce((s, i) => s + i.cullSalesAmount, 0) + actualSpent;
  const recovered = income - runningCost;

  // ---- Stock worth at cost
  const latestEggCost = perEggOf(estimateDays, idx(endDay) - HATCH_WINDOW_DAYS + 1, idx(endDay)).full ?? perEggOf(estimateDays, 0, idx(endDay)).full;
  const unsoldChicksWorth = rows.reduce((s, r) => {
    if (!r.inc.hatch || r.ab <= 0 || r.fullNum === null) return s;
    return s + (r.inc.stock.a + r.inc.stock.b) * (r.fullNum / r.ab);
  }, 0);

  const pick = (rowsArr: typeof rows, i: number) => rowsArr[i];
  const incubationRows = rows
    .map((r, i) => {
      const f = finalRows ? pick(finalRows, i) : null;
      const abSalePrice = per(r.inc.abSales.amount, r.inc.abSales.count);
      const fullPerChick = r.inc.hatch && r.ab > 0 && (f ?? r).fullNum !== null ? per((f ?? r).fullNum!, r.ab) : null;
      return {
        id: r.inc.id,
        code: r.inc.code,
        name: r.inc.name,
        stage: r.inc.stage,
        setDate: toNepalDayKey(r.inc.startDate),
        eggsSet: r.inc.eggsSetCount,
        hatchingEggCostRunning: money(r.egg?.running ?? null),
        hatchingEggCostFull: money((f ?? r).egg?.full ?? null),
        hatched: !!r.inc.hatch,
        chicksAB: r.ab,
        cull: r.inc.hatch?.cull ?? 0,
        cullSales: round(r.inc.cullSalesAmount, 2),
        costPerChickRunning: r.inc.hatch && r.ab > 0 && r.runNum !== null ? per(r.runNum, r.ab) : null,
        costPerChickFull: fullPerChick,
        avgSalePrice: abSalePrice,
        marginPerChick: abSalePrice !== null && fullPerChick !== null ? round(abSalePrice - fullPerChick, 2) : null,
      };
    })
    .sort((a, b) => (a.setDate < b.setDate ? 1 : -1));

  const whole = summarize(layStart, endDay);
  return {
    status: (est.ab > 0 ? "OK" : "LAYING") as "OK" | "LAYING",
    ...base,
    layingStartDate: dayKeyFromNumber(layStart),
    rearing: { days: layStart - startDay, totalCost: round(flockCost, 2) },
    flock: {
      flockCost: round(flockCost, 2),
      expectedSpentBirdValue: round(expectedSpent, 2),
      depreciable: round(depreciable, 2),
      spreadWeeks: round(plannedSpreadDays / 7, 1),
      perWeek: money(estimateDays.share * 7),
      countedSoFar: round(flockCounted, 2),
      left: round(Math.max(0, depreciable - flockCounted), 2),
      actualSpentBirdSales: round(actualSpent, 2),
    },
    periods: {
      whole,
      thisMonth: summarize(thisMonthStart, endDay),
      lastMonth: thisMonthStart > layStart ? summarize(lastMonthStart, thisMonthStart - 1) : null,
    },
    perEgg: {
      running: whole.costPerEggRunning,
      full: perEggOf(estimateDays, 0, idx(endDay)).full,
      final: finalDays ? perEggOf(finalDays, 0, idx(endDay)).full : null,
      feedCostPerEgg: per(feedRunning, totalEggs),
      feedGramsPerEgg: feedKgRunning > 0 && totalEggs > 0 ? round((feedKgRunning * 1000) / totalEggs, 0) : null,
    },
    perChick: {
      running: est.running,
      full: est.full,
      final: fin?.full ?? null,
      chicks: est.ab,
      avgSalePrice,
      marginPerChick: avgSalePrice !== null && headlineFull !== null ? round(avgSalePrice - headlineFull, 2) : null,
      breakEvenPrice: headlineFull,
    },
    breeder: {
      femalesPlaced: females,
      eggsPerHen: females > 0 ? round(totalEggs / females, 1) : null,
      hatchingEggsPerHen: females > 0 ? round(hatchableEggs / females, 1) : null,
      chicksPerHen: females > 0 ? round(est.ab / females, 1) : null,
      layPercent: whole.layPercent,
      hatchOfFertile: pct(hatchedAll, fertile),
    },
    payback: {
      flockCost: round(flockCost, 2),
      recovered: round(recovered, 2),
      percent: flockCost > 0 ? round(Math.max(0, Math.min(recovered / flockCost, 9.99)) * 100, 1) : null,
      paidBack: flockCost > 0 && recovered >= flockCost,
    },
    incubations: incubationRows,
    trend: { monthly: trendRows("monthly"), weekly: trendRows("weekly") },
    stockWorth: {
      eggsInStock: input.eggsInStock,
      eggsWorth: latestEggCost !== null ? round(input.eggsInStock * latestEggCost, 2) : null,
      unsoldChicks: rows.reduce((s, r) => s + (r.inc.hatch ? r.inc.stock.a + r.inc.stock.b : 0), 0),
      unsoldChicksWorth: round(unsoldChicksWorth, 2),
    },
    warnings,
  };
}

export type HatcheryChickCost = ReturnType<typeof assembleChickCost>;

// ==================== Loading from the database ====================

const n = (v: unknown) => {
  const x = Number(v ?? 0);
  return Number.isFinite(x) ? x : 0;
};

export async function loadChickCostInput(batchId: string, ownerId: string, now = new Date()): Promise<ChickCostInput> {
  const batch = await prisma.hatcheryBatch.findFirst({
    where: { id: batchId, hatcheryOwnerId: ownerId },
    select: {
      type: true,
      status: true,
      startDate: true,
      endDate: true,
      initialFemaleParents: true,
      initialMaleParents: true,
      plannedSellAgeWeeks: true,
      expectedSpentBirdValue: true,
    },
  });
  if (!batch) throw new ChickCostError("Batch not found", 404);
  if (batch.type !== HatcheryBatchType.PARENT_FLOCK) {
    throw new ChickCostError("Chick cost is only for parent batches", 400);
  }

  const [expenses, productions, stock, eggSales, parentSales, mortalities, incubations] = await Promise.all([
    prisma.hatcheryBatchExpense.findMany({
      where: { batchId },
      select: {
        date: true,
        type: true,
        category: true,
        itemName: true,
        amount: true,
        quantity: true,
        unit: true,
        feedTarget: true,
        maleFeedQuantity: true,
        femaleFeedQuantity: true,
      },
    }),
    prisma.hatcheryEggProduction.findMany({
      where: { batchId },
      select: { date: true, lines: { select: { count: true, eggType: { select: { isHatchable: true } } } } },
    }),
    prisma.hatcheryEggStock.aggregate({ where: { batchId }, _sum: { currentStock: true } }),
    prisma.hatcheryEggSale.aggregate({ where: { batchId }, _sum: { amount: true } }),
    prisma.hatcheryParentSale.findMany({ where: { batchId }, select: { date: true, amount: true, femaleCount: true } }),
    prisma.hatcheryBatchMortality.findMany({ where: { batchId }, select: { date: true, femaleCount: true } }),
    prisma.hatcheryIncubationBatch.findMany({
      where: { parentBatchId: batchId, hatcheryOwnerId: ownerId },
      select: {
        id: true,
        code: true,
        name: true,
        stage: true,
        startDate: true,
        eggsSetCount: true,
        losses: { select: { type: true, count: true } },
        hatchResults: { select: { hatchedA: true, hatchedB: true, cull: true } },
        chickSales: { select: { grade: true, count: true, amount: true } },
        chickStocks: { select: { grade: true, currentStock: true } },
      },
    }),
  ]);

  return {
    now,
    batch: {
      status: batch.status,
      startDate: batch.startDate,
      endDate: batch.endDate,
      initialFemaleParents: batch.initialFemaleParents ?? 0,
      initialMaleParents: batch.initialMaleParents ?? 0,
      plannedSellAgeWeeks: batch.plannedSellAgeWeeks,
      expectedSpentBirdValue: batch.expectedSpentBirdValue === null ? null : n(batch.expectedSpentBirdValue),
    },
    expenses: expenses.map((e) => ({
      date: e.date,
      type: e.type,
      category: e.category,
      itemName: e.itemName,
      amount: n(e.amount),
      quantity: e.quantity === null ? null : n(e.quantity),
      unit: e.unit,
      feedTarget: e.feedTarget,
      maleFeedQuantity: e.maleFeedQuantity === null ? null : n(e.maleFeedQuantity),
      femaleFeedQuantity: e.femaleFeedQuantity === null ? null : n(e.femaleFeedQuantity),
    })),
    eggs: productions.flatMap((p) => p.lines.map((l) => ({ date: p.date, count: l.count, isHatchable: l.eggType.isHatchable }))),
    eggsInStock: stock._sum.currentStock ?? 0,
    eggSalesAmount: n(eggSales._sum.amount),
    parentSales: parentSales.map((p) => ({ date: p.date, amount: n(p.amount), femaleCount: p.femaleCount })),
    femaleDeaths: mortalities.map((m) => ({ date: m.date, femaleCount: m.femaleCount })),
    incubations: incubations.map((inc) => {
      const hr = inc.hatchResults;
      const grade = (g: string) => inc.chickStocks.filter((s) => s.grade === g).reduce((s, x) => s + x.currentStock, 0);
      const abSales = inc.chickSales.filter((s) => s.grade === "A" || s.grade === "B");
      return {
        id: inc.id,
        code: inc.code,
        name: inc.name,
        stage: inc.stage,
        startDate: inc.startDate,
        eggsSetCount: inc.eggsSetCount,
        candlingLoss: inc.losses
          .filter((l) => l.type === "INFERTILE" || l.type === "EARLY_DEAD")
          .reduce((s, l) => s + l.count, 0),
        hatch: hr.length
          ? {
              a: hr.reduce((s, r) => s + r.hatchedA, 0),
              b: hr.reduce((s, r) => s + r.hatchedB, 0),
              cull: hr.reduce((s, r) => s + r.cull, 0),
            }
          : null,
        abSales: { count: abSales.reduce((s, x) => s + x.count, 0), amount: abSales.reduce((s, x) => s + n(x.amount), 0) },
        cullSalesAmount: inc.chickSales.filter((s) => s.grade === "CULL").reduce((s, x) => s + n(x.amount), 0),
        stock: { a: grade("A"), b: grade("B"), cull: grade("CULL") },
      };
    }),
  };
}

export async function getChickCost(batchId: string, ownerId: string, now = new Date()) {
  return assembleChickCost(await loadChickCostInput(batchId, ownerId, now));
}

export async function updateCostSettings(
  batchId: string,
  ownerId: string,
  body: { plannedSellAgeWeeks?: unknown; expectedSpentBirdValue?: unknown },
) {
  const batch = await prisma.hatcheryBatch.findFirst({
    where: { id: batchId, hatcheryOwnerId: ownerId },
    select: { id: true, type: true },
  });
  if (!batch) throw new ChickCostError("Batch not found", 404);
  if (batch.type !== HatcheryBatchType.PARENT_FLOCK) throw new ChickCostError("Chick cost is only for parent batches", 400);

  const data: { plannedSellAgeWeeks?: number | null; expectedSpentBirdValue?: number | null } = {};
  if (body.plannedSellAgeWeeks !== undefined) {
    if (body.plannedSellAgeWeeks === null || body.plannedSellAgeWeeks === "") data.plannedSellAgeWeeks = null;
    else {
      const w = Number(body.plannedSellAgeWeeks);
      if (!Number.isInteger(w) || w < MIN_SELL_AGE_WEEKS || w > MAX_SELL_AGE_WEEKS) {
        throw new ChickCostError(`Sell age must be a whole number of weeks from ${MIN_SELL_AGE_WEEKS} to ${MAX_SELL_AGE_WEEKS}`);
      }
      data.plannedSellAgeWeeks = w;
    }
  }
  if (body.expectedSpentBirdValue !== undefined) {
    if (body.expectedSpentBirdValue === null || body.expectedSpentBirdValue === "") data.expectedSpentBirdValue = null;
    else {
      const v = Number(body.expectedSpentBirdValue);
      if (!Number.isFinite(v) || v < 0 || v > 1e11) throw new ChickCostError("Spent bird value must be 0 or more");
      data.expectedSpentBirdValue = round(v, 2);
    }
  }
  if (Object.keys(data).length === 0) throw new ChickCostError("Nothing to change");
  await prisma.hatcheryBatch.update({ where: { id: batchId }, data });
}
