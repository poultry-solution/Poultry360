import { assembleEggCost, costGroupOf, parseEggCostSettings, type EggCostInput } from "../../src/services/layerEggCostService";
import { bsMonthStartDayKey } from "../../src/utils/nepalBsDate";
import { dayKeyFromNumber, dayNumber } from "../../src/services/farmerAnalytics/period";

// Nepali months of 2083: Ashwin (6), Kartik (7), Mangsir (8).
const ASHWIN = bsMonthStartDayKey(2083, 6);
const KARTIK = bsMonthStartDayKey(2083, 7);
const MANGSIR = bsMonthStartDayKey(2083, 8);
const KARTIK_DAYS = dayNumber(MANGSIR) - dayNumber(KARTIK);
/** Day `n` (1 = first day) of a BS month, as a UTC-midnight Date (how the app saves dates). */
const on = (monthStart: string, n: number) => new Date(`${dayKeyFromNumber(dayNumber(monthStart) + n - 1)}T00:00:00.000Z`);
const L = "large";
const C = "cracked";

/**
 * 100 pullets from Ashwin 1. Laying starts Ashwin 20. Today is Mangsir 5.
 * Flock cost: chicks 65,000 + rearing feed 5,000 (Ashwin 10) + late "Hatchery" 1,000 = 71,000.
 * Running: Ashwin 2,000 · Kartik 13,000 (feed 9,000, labour 3,000, water 600, medicine 400) · Mangsir 3,000.
 * Eggs: Ashwin 160 · Kartik 900 (10 days × 90) · Mangsir 340 (4 days × 85) = 1,400.
 */
function baseInput(): EggCostInput {
  return {
    batch: { startDate: on(ASHWIN, 1), endDate: null, status: "ACTIVE", initialChicks: 100 },
    expenses: [
      { date: on(ASHWIN, 1), amount: 65000, category: "Chicks" },
      { date: on(ASHWIN, 10), amount: 5000, category: "Feed" },
      { date: on(ASHWIN, 25), amount: 2000, category: "Feed" },
      { date: on(KARTIK, 5), amount: 9000, category: "Feed" },
      { date: on(KARTIK, 10), amount: 3000, category: "Labour" },
      { date: on(KARTIK, 12), amount: 600, category: "Water" },
      { date: on(KARTIK, 15), amount: 400, category: "Medicine" },
      { date: on(MANGSIR, 2), amount: 3000, category: "Feed" },
      { date: on(MANGSIR, 3), amount: 1000, category: "Hatchery" },
    ],
    eggs: [
      { date: on(ASHWIN, 20), count: 80, eggTypeId: L },
      { date: on(ASHWIN, 25), count: 80, eggTypeId: L },
      ...Array.from({ length: 10 }, (_, i) => [
        { date: on(KARTIK, i + 1), count: 80, eggTypeId: L },
        { date: on(KARTIK, i + 1), count: 10, eggTypeId: C },
      ]).flat(),
      ...Array.from({ length: 4 }, (_, i) => ({ date: on(MANGSIR, i + 1), count: 85, eggTypeId: L })),
    ],
    eggSales: [
      // 5% bill discount: 9,800 → 9,310, so each line keeps 95% of its money.
      {
        date: on(KARTIK, 11),
        amount: 9310,
        subtotalAmount: 9800,
        quantity: 700,
        eggTypeId: null,
        lines: [
          { eggTypeId: L, quantity: 600, unitPrice: 15 },
          { eggTypeId: C, quantity: 100, unitPrice: 8 },
        ],
      },
      { date: on(MANGSIR, 4), amount: 3000, subtotalAmount: null, quantity: 200, eggTypeId: L, lines: [] },
    ],
    henSales: [{ date: on(KARTIK, 20), quantity: 10, amount: 4000 }],
    deaths: [{ date: on(KARTIK, 5), count: 5 }],
    feed: [
      { date: on(ASHWIN, 10), quantityKg: 250 },
      { date: on(ASHWIN, 25), quantityKg: 100 },
      { date: on(KARTIK, 5), quantityKg: 450 },
      { date: on(MANGSIR, 2), quantityKg: 150 },
    ],
    stock: [
      { eggTypeId: L, quantity: 500 },
      { eggTypeId: C, quantity: 0 },
    ],
    eggTypes: [
      { id: L, name: "Large" },
      { id: C, name: "Cracked" },
    ],
  };
}
const NOW = new Date(`${dayKeyFromNumber(dayNumber(MANGSIR) + 4)}T06:00:00.000Z`); // Mangsir 5, midday Nepal
const LAY_START = dayNumber(ASHWIN) + 19;
const LAID_DAYS = dayNumber(MANGSIR) + 4 - LAY_START + 1; // Ashwin 20 to Mangsir 5
const round2 = (v: number) => Math.round(v * 100) / 100;

describe("costGroupOf", () => {
  it("groups by category name", () => {
    expect(costGroupOf("Hatchery")).toBe("Chicks");
    expect(costGroupOf(" feed ")).toBe("Feed");
    expect(costGroupOf("Labor")).toBe("Labour");
    expect(costGroupOf("Water")).toBe("Other");
    expect(costGroupOf(null)).toBe("Other");
  });
});

describe("assembleEggCost", () => {
  const view: any = assembleEggCost(baseInput(), NOW);

  it("splits flock cost (chicks + before laying) from running costs", () => {
    expect(view.status).toBe("OK");
    expect(view.layingStartDay).toBe(dayKeyFromNumber(dayNumber(ASHWIN) + 19));
    expect(view.payback).toMatchObject({ flockCost: 71000, chicks: 66000, rearing: 5000 });
    expect(view.periods.whole.runningCost).toBe(18000);
    // Hen cost 71,000 is spread over 541 laying days (80 weeks − 19 rearing days), not put on the first eggs.
    const counted = (71000 / 541) * LAID_DAYS;
    expect(view.full).toMatchObject({
      totalCost: 89000,
      totalEggs: 1400,
      fullPerEgg: round2((18000 + counted) / 1400),
      allCostSoFarPerEgg: 63.57, // old way: every cost ÷ every egg
      finalPerEgg: null,
      eggsPerHen: 14,
    });
    expect(view.hensNow).toBe(85);
  });

  it("works out the current (part) month", () => {
    const m = view.periods.current;
    expect(m.monthStart).toBe(MANGSIR);
    expect(m.partial).toBe(true);
    expect(m.days).toBe(5);
    expect(m).toMatchObject({
      eggs: 340,
      runningCost: 3000, // the late Hatchery 1,000 is flock cost, not running
      runningPerEgg: 8.82,
      feedPerEgg: 8.82,
      feedSharePercent: 100,
      feedGramsPerEgg: 441, // 150 kg ÷ 340
      feedGramsPerHenDay: 353, // 150 kg ÷ (5 days × 85 hens)
      layingPercent: 100,
      salePrice: 15,
      marginPerEgg: 6.18,
      breakEvenPerTray: 265,
      costPerHenDay: 7.06,
    });
  });

  it("works out the full previous month, with a negative margin and a bill discount", () => {
    const m = view.periods.previous;
    expect(m.monthStart).toBe(KARTIK);
    expect(m.partial).toBe(false);
    expect(m).toMatchObject({
      eggs: 900,
      eggsSold: 700,
      eggMoney: 9310,
      runningCost: 13000,
      runningPerEgg: 14.44,
      feedPerEgg: 10,
      feedSharePercent: 69.2,
      feedGramsPerEgg: 500,
      layingPercent: 92.3, // 900 eggs ÷ (5 days × 100 + 5 days × 95)
      salePrice: 13.3,
      marginPerEgg: -1.14,
    });
    const henDays = 5 * 100 + 15 * 95 + (KARTIK_DAYS - 20) * 85;
    expect(m.costPerHenDay).toBeCloseTo(13000 / henDays, 2);
    expect(m.breakdown.map((b: any) => [b.group, b.cost, b.percent])).toEqual([
      ["Feed", 9000, 69.2],
      ["Labour", 3000, 23.1],
      ["Other", 600, 4.6],
      ["Medicine", 400, 3.1],
    ]);
    expect(m.breakdown[2].names).toEqual([{ name: "Water", cost: 600 }]);
  });

  it("includes chick cost in the whole-batch breakdown", () => {
    const w = view.periods.whole;
    expect(w.breakdown.map((b: any) => [b.group, b.cost])).toEqual([
      ["Chicks", 66000],
      ["Feed", 19000],
      ["Labour", 3000],
      ["Other", 600],
      ["Medicine", 400],
    ]);
    expect(w.runningPerEgg).toBe(12.86);
    expect(w.layingPercent).toBe(92.4); // 1,400 ÷ (200 + 975 + 340) hen-days on egg days
  });

  it("gives prices by egg type and the worth of eggs in stock", () => {
    expect(view.prices.averagePrice).toBe(13.68); // 12,310 ÷ 900
    expect(view.prices.byType).toEqual([
      { eggTypeId: L, name: "Large", laid: 1300, sold: 800, avgPrice: 14.44, inStock: 500 },
      { eggTypeId: C, name: "Cracked", laid: 100, sold: 100, avgPrice: 7.6, inStock: 0 },
    ]);
    expect(view.prices.stockWorth).toBe(7218.75); // 500 × 14.4375
  });

  it("gives month and week rows with the running full cost per egg", () => {
    expect(view.monthly.map((m: any) => [m.start, m.eggs, m.cumulativeFullPerEgg, m.partial])).toEqual([
      [ASHWIN, 160, 450, false], // 72,000 ÷ 160
      [KARTIK, 900, 80.19, false], // 85,000 ÷ 1,060
      [MANGSIR, 340, 63.57, true], // 89,000 ÷ 1,400
    ]);
    expect(view.monthly[1].net).toBe(310); // 9,310 eggs + 4,000 hens − 13,000
    expect(view.weekly.length).toBeGreaterThan(5);
    expect(view.weekly.reduce((s: number, w: any) => s + w.eggs, 0)).toBe(1400);
  });

  it("does not show a payback month while running costs are higher than sales", () => {
    expect(view.payback.recovered).toBe(-1690);
    expect(view.payback.percent).toBe(0);
    expect(view.payback.paidBack).toBe(false);
    expect(view.payback.expected.reason).toBe("notPaying");
  });

  it("guesses the payback month from the last full months", () => {
    const input = baseInput();
    input.eggSales.push(
      { date: on(ASHWIN, 26), amount: 20000, subtotalAmount: null, quantity: 1, eggTypeId: L, lines: [] },
      { date: on(KARTIK, 12), amount: 10000, subtotalAmount: null, quantity: 1, eggTypeId: L, lines: [] }
    );
    const v: any = assembleEggCost(input, NOW);
    // Average net of Ashwin (18,000) and Kartik (10,310) = 14,155; 42,690 left → 4 months after Mangsir.
    expect(v.payback.expected).toEqual({ reason: "ok", monthStart: bsMonthStartDayKey(2083, 12), months: 4 });

    const slow = baseInput();
    slow.eggSales.push({ date: on(ASHWIN, 26), amount: 2000, subtotalAmount: null, quantity: 1, eggTypeId: L, lines: [] });
    expect((assembleEggCost(slow, NOW) as any).payback.expected.reason).toBe("tooLong");
  });

  it("shows paid back with extra profit", () => {
    const input = baseInput();
    input.eggSales.push({ date: on(KARTIK, 13), amount: 100000, subtotalAmount: null, quantity: 1, eggTypeId: L, lines: [] });
    const v: any = assembleEggCost(input, NOW);
    expect(v.payback.paidBack).toBe(true);
    expect(v.payback.extraProfit).toBe(98310 - 71000);
    expect(v.payback.expected.reason).toBe("paid");
  });

  it("gives final numbers for a closed batch", () => {
    const input = baseInput();
    input.batch = { ...input.batch, status: "COMPLETED", endDate: on(MANGSIR, 4) };
    const v: any = assembleEggCost(input, NOW);
    expect(v.closed).toBe(true);
    expect(v.full.finalPerEgg).toBe(60.71); // (89,000 − 4,000 hens sold) ÷ 1,400
    expect(v.periods.current.partial).toBe(false);
    expect(v.hensNow).toBe(0);
    expect(v.payback.expected.reason).toBe("closed");
  });

  it("shows rearing costs and no cost per egg before laying starts", () => {
    const input = baseInput();
    input.eggs = [];
    input.eggSales = [];
    const v: any = assembleEggCost(input, NOW);
    expect(v.status).toBe("NO_EGGS");
    expect(v.rearing.totalCost).toBe(89000);
    expect(v.rearing.byGroup.find((g: any) => g.group === "Chicks").cost).toBe(66000);
    expect(v.periods).toBeUndefined();
  });

  it("leaves feed grams and sale price empty when they were not recorded", () => {
    const input = baseInput();
    input.feed = [];
    input.eggSales = [];
    const v: any = assembleEggCost(input, NOW);
    expect(v.periods.current.feedGramsPerEgg).toBeNull();
    expect(v.periods.current.salePrice).toBeNull();
    expect(v.periods.current.marginPerEgg).toBeNull();
    expect(v.prices.stockWorth).toBeNull();
  });

  it("spreads the hen cost evenly over the laying days", () => {
    const f = view.flock;
    expect(f.settings).toEqual({ plannedSellAgeWeeks: 80, expectedSpentBirdValue: 0, isDefault: true });
    expect(f.flockCost).toBe(71000);
    expect(f.depreciable).toBe(71000);
    expect(f.spreadWeeks).toBe(77.3); // 541 days
    expect(f.perDay).toBe(round2(71000 / 541));
    expect(f.countedSoFar).toBe(round2((71000 / 541) * LAID_DAYS));
    expect(f.remaining).toBe(round2(71000 - (71000 / 541) * LAID_DAYS));
    expect(view.warnings.some((w: string) => w.includes("80 weeks"))).toBe(true);
    // Kartik: running 13,000 + a full month of hen share, ÷ 900 eggs.
    const kartik = view.monthly.find((m: any) => m.start === KARTIK);
    expect(kartik.fullPerEgg).toBe(round2((13000 + (71000 / 541) * KARTIK_DAYS) / 900));
    expect(kartik.runningPerEgg).toBe(round2(13000 / 900));
    // Each month gets a share, so the sum of shares = what is counted so far.
    const shares = ["current", "previous"].map((k) => view.periods[k].henShare);
    expect(shares[0] + shares[1]).toBeLessThanOrEqual(f.countedSoFar);
  });

  it("takes the expected hen sale money off before spreading, and uses the chosen sell age", () => {
    const input = baseInput();
    input.batch.plannedSellAgeWeeks = 60;
    input.batch.expectedSpentBirdValue = 11000;
    const v: any = assembleEggCost(input, NOW);
    expect(v.flock.depreciable).toBe(60000);
    expect(v.flock.perDay).toBe(round2(60000 / (420 - 19)));
    expect(v.flock.settings.isDefault).toBe(false);
    expect(v.warnings.some((w: string) => w.includes("80 weeks"))).toBe(false);
    expect(v.full.fullPerEgg).toBe(round2((18000 + (60000 / 401) * LAID_DAYS) / 1400));
  });

  it("stops the hen share after the sell age, so it is never counted twice", () => {
    const input = baseInput();
    input.batch.plannedSellAgeWeeks = 30; // 210 days; laying starts on day 20 → 191 days of share
    const late = new Date(`${dayKeyFromNumber(dayNumber(ASHWIN) + 400)}T06:00:00.000Z`);
    const v: any = assembleEggCost(input, late);
    expect(v.flock.countedSoFar).toBe(71000);
    expect(v.flock.remaining).toBe(0);
    expect(v.warnings.some((w: string) => w.includes("older than the sell age"))).toBe(true);
  });

  it("uses the laying days so far when the sell age is before laying", () => {
    const input = baseInput();
    input.batch.plannedSellAgeWeeks = 30;
    input.batch.startDate = on(ASHWIN, 1);
    // Move laying to after 30 weeks by pushing every egg 300 days later.
    input.eggs = input.eggs.map((e) => ({ ...e, date: new Date(e.date.getTime() + 300 * 864e5) }));
    const late = new Date(`${dayKeyFromNumber(dayNumber(MANGSIR) + 304)}T06:00:00.000Z`);
    const v: any = assembleEggCost(input, late);
    // Every cost is now before laying, so all of it is flock cost and all of it is counted.
    expect(v.flock.flockCost).toBe(89000);
    expect(v.flock.countedSoFar).toBe(89000);
    expect(v.warnings.some((w: string) => w.includes("before laying started"))).toBe(true);
  });

  it("final cost at close = all costs − real hen sales ÷ eggs, whatever the sell age guess", () => {
    const input = baseInput();
    input.batch.status = "COMPLETED";
    input.batch.endDate = NOW;
    input.batch.plannedSellAgeWeeks = 100;
    const v: any = assembleEggCost(input, NOW);
    expect(v.full.finalPerEgg).toBe(60.71);
    expect(v.warnings).toEqual([]);
    // Months use the real hen sales and real laying days, so the whole-batch full cost = final.
    expect(v.flock.depreciable).toBe(67000); // 71,000 − 4,000 hens sold
    expect(v.flock.countedSoFar).toBe(67000);
    expect(v.full.fullPerEgg).toBe(60.71);
  });
});

describe("parseEggCostSettings", () => {
  // Egg money 12,310 (9,310 + 3,000) · hen money 4,000 · running 18,000 · flock 71,000 · eggs 1,400.
  it("fair profit so far: sales − running costs − hen cost used so far (not the whole hen cost)", () => {
    const v: any = assembleEggCost(baseInput(), NOW);
    const used = v.flock.countedSoFar;
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThan(71000);
    expect(v.standing).toMatchObject({
      final: false,
      eggMoney: 12310,
      henMoney: 4000,
      henMoneyCounted: true, // no expected old-hen money set, so real hen money counts
      runningCost: 18000,
      flockCost: 71000,
      henCostUsed: used,
      henCostLeft: v.flock.remaining,
      settingsDefault: true,
    });
    expect(v.standing.fairProfit).toBe(round2(12310 + 4000 - 18000 - used));
    // Much better than the plain "sales − all costs" (−72,690), because most hen cost is still ahead.
    expect(v.standing.fairProfit).toBeGreaterThan(12310 + 4000 - 89000);
  });

  it("fair profit: hen money is not counted twice when expected old-hen money is set", () => {
    const input = baseInput();
    input.batch.expectedSpentBirdValue = 20000;
    input.otherSalesMoney = 1000;
    const v: any = assembleEggCost(input, NOW);
    expect(v.standing.henMoneyCounted).toBe(false);
    expect(v.standing.otherMoney).toBe(1000);
    expect(v.standing.fairProfit).toBe(round2(12310 + 1000 - 18000 - v.flock.countedSoFar));
    expect(v.standing.settingsDefault).toBe(false);
  });

  it("fair profit when closed = all sales − all costs, nothing left to count", () => {
    const input = baseInput();
    input.batch = { ...input.batch, status: "COMPLETED", endDate: on(MANGSIR, 4) };
    const v: any = assembleEggCost(input, NOW);
    expect(v.standing).toMatchObject({ final: true, fairProfit: -72690, henCostLeft: 0, henCostUsed: 67000 });
    expect(v.standing.profitPerTray).toBe(-1557.64); // −72,690 × 30 ÷ 1,400
  });

  it("checks the sell age and hen money", () => {
    expect(parseEggCostSettings({ plannedSellAgeWeeks: 72, expectedSpentBirdValue: "120000" })).toEqual({
      data: { plannedSellAgeWeeks: 72, expectedSpentBirdValue: 120000 },
    });
    expect(parseEggCostSettings({ plannedSellAgeWeeks: null, expectedSpentBirdValue: "" })).toEqual({
      data: { plannedSellAgeWeeks: null, expectedSpentBirdValue: null },
    });
    expect("error" in parseEggCostSettings({ plannedSellAgeWeeks: 20 })).toBe(true);
    expect("error" in parseEggCostSettings({ plannedSellAgeWeeks: 72.5 })).toBe(true);
    expect("error" in parseEggCostSettings({ expectedSpentBirdValue: -1 })).toBe(true);
    expect("error" in parseEggCostSettings({})).toBe(true);
  });
});
