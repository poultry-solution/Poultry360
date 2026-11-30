jest.mock("../../src/utils/prisma", () => ({ __esModule: true, default: {} }));

import {
  assembleChickCost,
  costGroupsOf,
  type ChickCostExpense,
  type ChickCostInput,
} from "../../src/services/hatcheryChickCostService";

// Hatchery dates are saved as UTC midnight of the chosen day.
const d = (day: string) => new Date(`${day}T00:00:00.000Z`);

const exp = (over: Partial<ChickCostExpense>): ChickCostExpense => ({
  date: d("2026-01-01"),
  type: "INVENTORY",
  category: "FEED",
  itemName: "Feed",
  amount: 0,
  quantity: null,
  unit: null,
  feedTarget: null,
  maleFeedQuantity: null,
  femaleFeedQuantity: null,
  ...over,
});

/**
 * Worked example (all by hand):
 * - Placed 2026-01-01, 100 females + 10 males, sell at 10 weeks → planned end 2026-03-12 (day 70).
 * - Flock cost: parent birds 7,000 + rearing feed 3,000 = 10,000. Expected spent birds 2,200
 *   → 7,800 to spread. Laying starts 2026-02-01 (day 31) → 39 days → रू 200 a day.
 * - Running: feed 390 (Feb 1), electricity 100 (Feb 3).
 * - Eggs: Feb 1 = 100 (90 hatchable + 10 table), Feb 2 = none, Feb 3 = 100 hatchable. Today = Feb 3.
 *   Day costs: Feb 1 → run 390 + flock 200; Feb 2 has no eggs, its 200 moves to Feb 3;
 *   Feb 3 → run 100 + flock 400. Totals: 200 eggs, running 490, flock 600.
 *   Cost per egg: running 2.45, full 5.45.
 * - IN-1 set Feb 3: 100 eggs, 10 lost at candling, hatched A 80 · B 5 · cull 5, cull sold for 50,
 *   60 A/B chicks sold for 1,800 (रू 30), 25 A still in stock.
 *   Cost per chick running = (100 × 2.45 − 50) ÷ 85 = 2.29; full = (545 − 50) ÷ 85 = 5.82.
 * - IN-2 set Feb 3: 50 eggs, still running.
 */
function input(over: Partial<ChickCostInput> = {}): ChickCostInput {
  return {
    now: d("2026-02-03"),
    batch: {
      status: "ACTIVE",
      startDate: d("2026-01-01"),
      endDate: null,
      initialFemaleParents: 100,
      initialMaleParents: 10,
      plannedSellAgeWeeks: 10,
      expectedSpentBirdValue: 2200,
    },
    expenses: [
      exp({ category: "CHICKS", itemName: "Parent birds", amount: 7000 }),
      exp({ date: d("2026-01-10"), amount: 3000, quantity: 300, unit: "kg", feedTarget: "BOTH", femaleFeedQuantity: 270, maleFeedQuantity: 30 }),
      exp({ date: d("2026-02-01"), amount: 390, quantity: 390, unit: "kg", feedTarget: "FEMALE" }),
      exp({ date: d("2026-02-03"), type: "MANUAL", category: "Electricity", itemName: "Light bill", amount: 100 }),
    ],
    eggs: [
      { date: d("2026-02-01"), count: 90, isHatchable: true },
      { date: d("2026-02-01"), count: 10, isHatchable: false },
      { date: d("2026-02-03"), count: 100, isHatchable: true },
    ],
    eggsInStock: 40,
    eggSalesAmount: 100,
    parentSales: [],
    femaleDeaths: [],
    incubations: [
      {
        id: "inc-1",
        code: "IN-1",
        name: null,
        stage: "COMPLETED",
        startDate: d("2026-02-03"),
        eggsSetCount: 100,
        candlingLoss: 10,
        hatch: { a: 80, b: 5, cull: 5 },
        abSales: { count: 60, amount: 1800 },
        cullSalesAmount: 50,
        stock: { a: 25, b: 0, cull: 0 },
      },
      {
        id: "inc-2",
        code: "IN-2",
        name: null,
        stage: "SETTER",
        startDate: d("2026-02-03"),
        eggsSetCount: 50,
        candlingLoss: 0,
        hatch: null,
        abSales: { count: 0, amount: 0 },
        cullSalesAmount: 0,
        stock: { a: 0, b: 0, cull: 0 },
      },
    ],
    ...over,
  };
}

describe("cost groups", () => {
  it("splits feed by sex, maps medicine, parent birds and manual types", () => {
    expect(costGroupsOf(exp({ amount: 1000, feedTarget: "BOTH", femaleFeedQuantity: 90, maleFeedQuantity: 10 }))).toEqual([
      { group: "Female feed", amount: 900 },
      { group: "Male feed", amount: 100 },
    ]);
    expect(costGroupsOf(exp({ amount: 50, feedTarget: "BOTH" }))).toEqual([{ group: "Feed (not split)", amount: 50 }]);
    expect(costGroupsOf(exp({ category: "MEDICINE", amount: 5 }))[0].group).toBe("Medicine & vaccine");
    expect(costGroupsOf(exp({ category: "CHICKS", amount: 5 }))[0].group).toBe("Parent birds");
    expect(costGroupsOf(exp({ category: "Labour", amount: 5 }))[0].group).toBe("Labour");
    expect(costGroupsOf(exp({ category: "manual", itemName: "Rent", amount: 5 }))).toEqual([{ group: "Other", amount: 5, name: "Rent" }]);
  });
});

describe("assembleChickCost (worked example)", () => {
  const r = assembleChickCost(input()) as any;

  it("splits flock and running cost and spreads the flock cost per day", () => {
    expect(r.status).toBe("OK");
    expect(r.layingStartDate).toBe("2026-02-01");
    expect(r.rearing).toEqual({ days: 31, totalCost: 10000 });
    expect(r.flock).toMatchObject({ flockCost: 10000, depreciable: 7800, perWeek: 1400, spreadWeeks: 5.6, countedSoFar: 600, left: 7200 });
  });

  it("gives every egg the same cost and moves a no-egg day's cost to the next egg day", () => {
    expect(r.perEgg).toMatchObject({ running: 2.45, full: 5.45, final: null, feedCostPerEgg: 1.95, feedGramsPerEgg: 1950 });
  });

  it("works out cost per chick on A + B chicks, taking off cull sales", () => {
    expect(r.perChick).toMatchObject({ running: 2.29, full: 5.82, final: null, chicks: 85, avgSalePrice: 30, marginPerChick: 24.18, breakEvenPrice: 5.82 });
    const in1 = r.incubations.find((i: any) => i.code === "IN-1");
    expect(in1).toMatchObject({ hatchingEggCostRunning: 2.45, hatchingEggCostFull: 5.45, costPerChickRunning: 2.29, costPerChickFull: 5.82, marginPerChick: 24.18 });
    const in2 = r.incubations.find((i: any) => i.code === "IN-2");
    expect(in2).toMatchObject({ hatched: false, hatchingEggCostFull: 5.45, costPerChickFull: null });
    expect(r.warnings.join(" ")).toMatch(/1 incubation is still running/);
  });

  it("shows breeder numbers, payback and stock worth", () => {
    expect(r.breeder).toMatchObject({ eggsPerHen: 2, hatchingEggsPerHen: 1.9, chicksPerHen: 0.9, layPercent: 66.7, hatchOfFertile: 100 });
    // income 100 eggs + 1,800 chicks + 50 cull − running 490 = 1,460 of 10,000
    expect(r.payback).toMatchObject({ flockCost: 10000, recovered: 1460, percent: 14.6, paidBack: false });
    expect(r.stockWorth).toMatchObject({ eggsInStock: 40, eggsWorth: 218, unsoldChicks: 25, unsoldChicksWorth: 145.59 });
  });

  it("breaks the money down by group, rearing vs running", () => {
    const g = Object.fromEntries(r.breakdown.map((x: any) => [x.group, x]));
    expect(g["Parent birds"]).toMatchObject({ rearing: 7000, running: 0 });
    expect(g["Female feed"]).toMatchObject({ rearing: 2700, running: 390, cost: 3090 });
    expect(g["Male feed"]).toMatchObject({ rearing: 300, running: 0 });
    expect(g["Electricity"]).toMatchObject({ running: 100 });
    expect(r.breakdown[0].group).toBe("Parent birds");
  });

  it("builds week and month rows", () => {
    expect(r.trend.weekly.map((w: any) => w.label)).toEqual(["Week 5"]); // Feb 1 – 3 is week 5 of the flock
    expect(r.trend.weekly[0]).toMatchObject({ eggs: 200, costPerEggFull: 5.45, partial: true });
    expect(r.trend.monthly.length).toBeGreaterThanOrEqual(1);
    expect(r.trend.monthly.reduce((s: number, m: any) => s + m.eggs, 0)).toBe(200);
  });
});

describe("assembleChickCost edge cases", () => {
  it("closed batch: final uses real laying days and real spent-bird sales", () => {
    const r = assembleChickCost(
      input({
        batch: { ...input().batch, status: "CLOSED", endDate: d("2026-02-03") },
        parentSales: [{ date: d("2026-02-03"), amount: 1000, femaleCount: 0 }],
      }),
    ) as any;
    // 10,000 − 1,000 = 9,000 over the 3 real laying days → full per egg (490 + 9,000) ÷ 200 = 47.45
    expect(r.perEgg.final).toBe(47.45);
    // (100 × 47.45 − 50) ÷ 85 = 55.24
    expect(r.perChick.final).toBe(55.24);
    expect(r.perChick.breakEvenPrice).toBe(55.24);
    expect(r.payback.recovered).toBe(2460);
    // Every other number on a closed batch is final too (no mix of guess and final).
    expect(r.perEgg.full).toBe(47.45);
    expect(r.perChick.full).toBe(55.24);
    expect(r.periods.whole.costPerChickFull).toBe(55.24);
    expect(r.incubations.find((i: any) => i.costPerChickFull != null).costPerChickFull).toBe(55.24);
    expect(r.flock.depreciable).toBe(9000);
    expect(r.flock.left).toBe(0);
  });

  it("stops spreading the flock cost after the planned sell age (no double count)", () => {
    const r = assembleChickCost(
      input({
        now: d("2026-02-10"),
        batch: { ...input().batch, plannedSellAgeWeeks: 5 }, // planned end Feb 5 → 4 laying days
        eggs: [...input().eggs, { date: d("2026-02-10"), count: 100, isHatchable: true }],
      }),
    ) as any;
    expect(r.flock.countedSoFar).toBe(7800);
    expect(r.flock.left).toBe(0);
  });

  it("warns when the sell age is before laying started", () => {
    const r = assembleChickCost(input({ batch: { ...input().batch, plannedSellAgeWeeks: 4 } })) as any;
    expect(r.warnings.join(" ")).toMatch(/sell age is before laying/);
    expect(r.perEgg.full).not.toBeNull();
  });

  it("uses 65 weeks by default and says so", () => {
    const r = assembleChickCost(input({ batch: { ...input().batch, plannedSellAgeWeeks: null } })) as any;
    expect(r.settings).toMatchObject({ plannedSellAgeWeeks: 65, isDefault: true });
    expect(r.warnings.join(" ")).toMatch(/65 weeks/);
  });

  it("rearing only (no eggs yet)", () => {
    const r = assembleChickCost(input({ eggs: [], incubations: [] })) as any;
    expect(r.status).toBe("REARING");
    expect(r.layingStartDate).toBeNull();
    expect(r.rearing.totalCost).toBe(10490);
  });

  it("laying but no hatch yet", () => {
    const r = assembleChickCost(input({ incubations: [input().incubations[1]] })) as any;
    expect(r.status).toBe("LAYING");
    expect(r.perChick.full).toBeNull();
    expect(r.perEgg.full).toBe(5.45);
  });

  it("no females: no per-hen numbers, nothing divides by zero", () => {
    const r = assembleChickCost(input({ batch: { ...input().batch, initialFemaleParents: 0 } })) as any;
    expect(r.breeder.eggsPerHen).toBeNull();
    expect(r.breeder.layPercent).toBeNull();
  });

  it("hatch with no A or B chicks shows no cost per chick", () => {
    const inc = { ...input().incubations[0], hatch: { a: 0, b: 0, cull: 90 }, abSales: { count: 0, amount: 0 } };
    const r = assembleChickCost(input({ incubations: [inc] })) as any;
    expect(r.incubations[0].costPerChickFull).toBeNull();
    expect(r.perChick.full).toBeNull();
  });
});
