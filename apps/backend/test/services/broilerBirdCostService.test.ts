import { assembleBirdCost, parseMarketRate, type BirdCostInput } from "../../src/services/broilerBirdCostService";

/** Day `n` of the batch (1 = placement), as a UTC-midnight Date (how the app saves dates). */
const day = (n: number) => new Date(Date.UTC(2026, 9, n));
/** Midday Nepal time on batch day `n`. */
const nowOn = (n: number) => new Date(Date.UTC(2026, 9, n, 6, 0));

/**
 * 1,000 chicks placed day 1. Today is day 30.
 * Costs: chicks 60,000 · feed 50,000 (day 5) + 50,000 (day 20) · medicine 5,000 (day 3)
 *        · water 1,000 (day 10, "Other") · labour 15,000 (day 30) = 1,81,000.
 * Deaths: 20 (day 5) + 10 (day 15). Sale day 28: 300 birds, 600 kg real, रू 1,50,000.
 * Manure sold day 25: रू 2,000. Weight day 27: 1.8 kg. Market rate रू 240/kg.
 * Alive = 1,000 − 300 − 30 = 670 → 670 × 1.8 = 1,206 kg. Kg produced = 600 + 1,206 = 1,806.
 */
function baseInput(): BirdCostInput {
  return {
    batch: { startDate: day(1), endDate: null, status: "ACTIVE", initialChicks: 1000, marketRatePerKg: 240, marketRateDate: day(30) },
    expenses: [
      { date: day(1), amount: 60000, category: "Chicks" },
      { date: day(3), amount: 5000, category: "Medicine" },
      { date: day(5), amount: 50000, category: "Feed" },
      { date: day(10), amount: 1000, category: "Water" },
      { date: day(20), amount: 50000, category: "Feed" },
      { date: day(30), amount: 15000, category: "Labour" },
    ],
    birdSales: [{ date: day(28), quantity: 300, weightKg: 600, amount: 150000 }],
    otherSales: [{ date: day(25), amount: 2000 }],
    deaths: [
      { date: day(5), count: 20 },
      { date: day(15), count: 10 },
    ],
    leftAtClose: 0,
    weights: [{ date: day(27), avgWeight: 1.8 }],
    feed: [
      { date: day(5), quantityKg: 800 },
      { date: day(20), quantityKg: 800 },
    ],
  };
}

describe("assembleBirdCost", () => {
  it("works out cost per kg from sold kg + birds in the shed", () => {
    const v = assembleBirdCost(baseInput(), nowOn(30));
    expect(v.birds).toMatchObject({ placed: 1000, sold: 300, died: 30, alive: 670 });
    expect(v.kg).toMatchObject({ soldKg: 600, aliveKg: 1206, totalKg: 1806, latestWeightKg: 1.8, weightAgeDays: 3, weightOld: false });
    expect(v.cost.total).toBe(181000);
    expect(v.cost.perKg).toBe(100.22); // 1,81,000 ÷ 1,806
    expect(v.cost.breakEvenPerKg).toBe(99.11); // (1,81,000 − 2,000 manure) ÷ 1,806
    expect(v.cost.perBird).toBe(186.6); // 1,81,000 ÷ (300 sold + 670 alive)
    expect(v.cost.feedCostPerKg).toBe(55.37); // 1,00,000 ÷ 1,806
    expect(v.cost.feedSharePercent).toBe(55.2);
    expect(v.cost.chickPrice).toBe(60);
    expect(v.sales.saleRatePerKg).toBe(250); // 1,50,000 ÷ 600 real kg
    expect(v.sales.marginPerKg).toBe(150.89); // 250 − 99.11
    expect(v.sales.profitPerKg).toBeNull(); // only when closed
  });

  it("values the birds in the shed at the market rate", () => {
    const v = assembleBirdCost(baseInput(), nowOn(30));
    expect(v.market).toMatchObject({
      ratePerKg: 240,
      aliveKg: 1206,
      birdsWorth: 289440, // 1,206 × 240
      profitIfSoldToday: 260440, // 1,50,000 + 2,000 + 2,89,440 − 1,81,000
      marginPerKg: 140.89,
    });
  });

  it("counts the loss from dead birds (chick + share of costs for the days lived)", () => {
    // Bird-days: 5×1000 + 10×980 + 13×970 + 2×670 = 28,750. Other costs 1,21,000 → 4.2087/bird-day.
    // 20 × (60 + 5 × 4.2087) + 10 × (60 + 15 × 4.2087) = 2,852.17
    const v = assembleBirdCost(baseInput(), nowOn(30));
    expect(v.cost.deathLoss).toBeCloseTo(2852.17, 1);
  });

  it("groups costs and lists other names", () => {
    const v = assembleBirdCost(baseInput(), nowOn(30));
    expect(v.groups.map((g) => g.group)).toEqual(["Chicks", "Feed", "Medicine", "Labour", "Other"]);
    const other = v.groups.find((g) => g.group === "Other")!;
    expect(other).toMatchObject({ amount: 1000, names: ["Water"] });
    const plain = baseInput();
    plain.expenses.push({ date: day(11), amount: 500, category: "Other" });
    expect(assembleBirdCost(plain, nowOn(30)).groups.find((g) => g.group === "Other")!.names).toEqual(["Water"]);
    expect(v.groups.find((g) => g.group === "Feed")!.perKg).toBe(55.37);
  });

  it("builds week rows with cost per kg when a weight exists that week", () => {
    const v = assembleBirdCost(baseInput(), nowOn(30));
    expect(v.weekly).toHaveLength(5);
    expect(v.weekly[0]).toMatchObject({ week: 1, cost: 115000, deaths: 20, birdsEnd: 980, costPerKgSoFar: null });
    // Week 4 (days 22–28): cost so far 1,66,000; kg = 600 + 670 × 1.8 = 1,806 → 91.92
    expect(v.weekly[3]).toMatchObject({ week: 4, avgWeightKg: 1.8, costSoFar: 166000, costPerKgSoFar: 91.92 });
    expect(v.weekly[4]).toMatchObject({ week: 5, cost: 15000, partial: true });
  });

  it("closed batch: all birds sold, final cost and profit per kg, no market card", () => {
    const input = baseInput();
    input.batch = { ...input.batch, status: "COMPLETED", endDate: day(30) };
    input.birdSales.push({ date: day(30), quantity: 670, weightKg: 1300, amount: 312000 });
    const v = assembleBirdCost(input, nowOn(40));
    expect(v.closed).toBe(true);
    expect(v.birds.alive).toBe(0);
    expect(v.kg.totalKg).toBe(1900);
    expect(v.cost.perKg).toBe(95.26); // 1,81,000 ÷ 1,900
    expect(v.sales.profit).toBe(283000);
    expect(v.sales.profitPerKg).toBe(148.95);
    expect(v.market).toBeNull();
    expect(v.warnings).toEqual([]);
  });

  it("closed with birds left: they count as lost, not as kg", () => {
    const input = baseInput();
    input.batch = { ...input.batch, status: "COMPLETED", endDate: day(30) };
    input.leftAtClose = 670;
    const v = assembleBirdCost(input, nowOn(40));
    expect(v.kg.totalKg).toBe(600);
    expect(v.cost.perKg).toBe(301.67);
    expect(v.birds.deathPercent).toBe(70);
    expect(v.cost.deathLoss).toBeGreaterThan(670 * 60);
  });

  it("asks for a weight when there is none, and warns when it is old", () => {
    const none = baseInput();
    none.weights = [];
    const a = assembleBirdCost(none, nowOn(30));
    expect(a.cost.perKg).toBeNull();
    expect(a.kg.totalKg).toBeNull();
    expect(a.market!.birdsWorth).toBeNull();
    expect(a.warnings[0]).toMatch(/average bird weight/);

    const b = assembleBirdCost(baseInput(), nowOn(35));
    expect(b.kg.weightOld).toBe(true);
    expect(b.warnings[0]).toMatch(/8 days old/);
  });

  it("warns about sales without weight, missing chick cost and missing market rate", () => {
    const input = baseInput();
    input.birdSales.push({ date: day(29), quantity: 50, weightKg: null, amount: 20000 });
    input.expenses = input.expenses.filter((e) => e.category !== "Chicks");
    input.batch.marketRatePerKg = null;
    const v = assembleBirdCost(input, nowOn(30));
    expect(v.sales.saleRatePerKg).toBe(250); // the sale without weight is left out
    expect(v.warnings.join(" ")).toMatch(/1 bird sale has no weight/);
    expect(v.warnings.join(" ")).toMatch(/Chick cost is not in this batch/);
    expect(v.warnings.join(" ")).toMatch(/market rate/);
    expect(v.market!.birdsWorth).toBeNull();
  });

  it("ignores rows after today", () => {
    const input = baseInput();
    input.expenses.push({ date: day(31), amount: 9999, category: "Feed" });
    expect(assembleBirdCost(input, nowOn(30)).cost.total).toBe(181000);
  });
});

describe("parseMarketRate", () => {
  it("accepts a rate and stamps the date", () => {
    const now = new Date("2026-11-29T05:00:00Z");
    expect(parseMarketRate({ marketRatePerKg: "245.5" }, now)).toEqual({ data: { marketRatePerKg: 245.5, marketRateDate: now } });
  });
  it("clears with null or empty", () => {
    expect(parseMarketRate({ marketRatePerKg: null })).toEqual({ data: { marketRatePerKg: null, marketRateDate: null } });
  });
  it("refuses 0, negative, text and too high", () => {
    for (const bad of [0, -5, "abc", 5000]) expect(parseMarketRate({ marketRatePerKg: bad })).toHaveProperty("error");
  });
});
