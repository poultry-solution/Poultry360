import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/common/components/ui/card";
import { Egg, Percent, Receipt, Scale, TrendingUp, Wallet } from "lucide-react";
import { StatTile, rupees } from "@/components/dashboard/StatsCards";
import type { BatchBirdCost, BatchEggCost } from "@/fetchers/batches/batchQueries";
import { perKgMoney } from "@/components/batches/tabs/BirdCostTab";
import { LayerPaybackBlock, LayerStandingCard, fairProfitNote } from "@/components/batches/eggCost/LayerSummary";

interface ProfitLossTabProps {
  /** Running layer batches show hen cost payback instead of "per bird". */
  isLayers?: boolean;
  eggCost?: BatchEggCost;
  onOpenEggCost?: () => void;
  salesTotal: number;
  expensesTotal: number;
  profit: number;
  analytics: any;
  perBroilerExpenseData: {
    netExpenses: number;
    initialBroilers: number;
    remainingBroilers: number;
    totalMortality: number;
    leftAtClose: number;
    totalSold: number;
    perBroilerExpense: number;
    displayValue: number;
    isProfit: boolean;
  };
  batch: any;
  isBatchClosed: boolean;
  perBirdRevenue: number;
  /** Full expense list of the batch (not the paged Expenses tab list). */
  expenses: any[];
  /** Broilers: cost per kg numbers (same as the Bird cost tab). */
  birdCost?: BatchBirdCost;
  onOpenBirdCost?: () => void;
}

/** Signed money: loss "−रू 2,94,010", profit "+रू 45", zero "रू 0". */
const signedRupees = (value: number) => {
  const rounded = Math.round(value);
  if (rounded === 0) return rupees(0);
  return `${rounded < 0 ? "−" : "+"}${rupees(Math.abs(rounded))}`;
};

const count = (value: number) => Number(value || 0).toLocaleString("en-IN");

/** Same names the Expenses tab filter uses; Hatchery counts as Chicks. */
const costGroup = (name?: string | null) => {
  if (!name) return "Other";
  return name === "Hatchery" ? "Chicks" : name;
};

const BAR_COLORS: Record<string, string> = {
  Feed: "bg-blue-500",
  Chicks: "bg-green-500",
  Medicine: "bg-purple-500",
};

export function ProfitLossTab({
  salesTotal,
  expensesTotal,
  profit,
  analytics,
  perBroilerExpenseData,
  batch,
  isBatchClosed,
  perBirdRevenue,
  expenses,
  birdCost,
  onOpenBirdCost,
  isLayers: isLayersProp,
  eggCost,
  onOpenEggCost,
}: ProfitLossTabProps) {
  const isLayers = isLayersProp ?? batch?.batchType === "LAYERS";
  const bird = isLayers ? "hen" : "bird";
  const roundedProfit = Math.round(profit);
  const profitClass = roundedProfit > 0 ? "text-green-600" : roundedProfit < 0 ? "text-red-600" : "text-gray-900";
  const initialBirds = Number(batch?.initialChicks || 0);

  const margin = Number(analytics?.profitMargin);
  const hasSales = salesTotal > 0 && Number.isFinite(margin);

  // Per bird: always shared over the birds the batch started with (same as Analytics).
  const perBirdRounded = Math.round(perBroilerExpenseData.displayValue);
  const divisor = initialBirds > 0 ? { birds: initialBirds, label: `${bird}s started` } : null;

  // Layers: margin is not useful early on (hens cost money before eggs pay it back),
  // so the 4th tile shows egg sales instead.
  const eggs = analytics?.layers as
    | { eggsCollected: number; eggsInStock: number; eggsSold: number; eggSalesAmount: number }
    | null
    | undefined;
  const perBirdLabel = !divisor || perBirdRounded === 0
    ? `Per ${bird}`
    : perBroilerExpenseData.isProfit ? `Profit per ${bird}` : `Loss per ${bird}`;
  const perBirdValue = !divisor
    ? "—"
    : perBirdRounded === 0
      ? rupees(0)
      : `${perBroilerExpenseData.isProfit ? "+" : "−"}${rupees(perBirdRounded)}`;
  const perBirdClass = !divisor || perBirdRounded === 0
    ? "text-gray-900"
    : perBroilerExpenseData.isProfit ? "text-green-600" : "text-red-600";

  const costRows = React.useMemo(() => {
    const totals = new Map<string, number>();
    for (const ex of expenses || []) {
      const key = costGroup(ex?.category?.name);
      totals.set(key, (totals.get(key) || 0) + Number(ex?.amount || 0));
    }
    return [...totals.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [expenses]);

  // Broilers: a running batch still has birds in the shed, so "sales − costs" is not the result.
  // Show profit if all were sold today (market rate × weight) and per kg numbers instead.
  const isBroiler = batch?.batchType === "BROILER";
  // Layers: the egg cost view (hen cost shared over laying weeks) gives a fair profit.
  const ec = isLayers && eggCost?.status === "OK" ? eggCost : null;
  const layerRunning = isLayers && !isBatchClosed && !!ec;
  const tray = (perEgg: number | null | undefined) => (perEgg == null ? null : perEgg * 30);
  const bc = isBroiler ? birdCost : undefined;
  const running = isBroiler && !isBatchClosed;
  const ifToday = running ? bc?.market?.profitIfSoldToday ?? null : null;
  const totalKg = bc?.kg.totalKg ?? null;
  const signedPerKg = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${perKgMoney(v)}`);
  const colorOf = (v: number | null | undefined) =>
    v == null || Math.round(v) === 0 ? "text-gray-900" : v > 0 ? "text-green-600" : "text-red-600";

  const birdSteps: Array<[string, number]> = [
    ["Started with", initialBirds],
    ["Died", perBroilerExpenseData.totalMortality],
    ["Sold", perBroilerExpenseData.totalSold],
    // Birds still alive when the batch was closed (not deaths).
    ...(perBroilerExpenseData.leftAtClose > 0
      ? ([["Left at close", perBroilerExpenseData.leftAtClose]] as Array<[string, number]>)
      : []),
  ];

  return (
    <div className="space-y-6">
      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: "Sales",
            icon: TrendingUp,
            value: rupees(salesTotal),
            sub: "",
          }}
        />
        <StatTile
          tile={{
            label: "Costs",
            icon: Receipt,
            value: rupees(expensesTotal),
            sub: `${count((expenses || []).length)} ${(expenses || []).length === 1 ? "entry" : "entries"}`,
          }}
        />
        {layerRunning && ec ? (
          <StatTile
            tile={{
              label: "Fair profit so far",
              icon: Wallet,
              value: signedRupees(ec.standing.fairProfit),
              valueClass: colorOf(ec.standing.fairProfit),
              sub: fairProfitNote(ec),
            }}
          />
        ) : running ? (
          <StatTile
            tile={
              ifToday != null
                ? {
                    label: "Profit if sold today",
                    icon: Wallet,
                    value: signedRupees(ifToday),
                    valueClass: colorOf(ifToday),
                    sub: `At ${perKgMoney(bc?.market?.ratePerKg)}/kg · not final`,
                  }
                : {
                    label: "Money so far",
                    icon: Wallet,
                    value: signedRupees(profit),
                    valueClass: "text-gray-900",
                    sub: "Birds still in shed · not final",
                  }
            }
          />
        ) : (
          <StatTile
            tile={{
              label: roundedProfit < 0 ? "Loss" : "Profit",
              icon: Wallet,
              value: signedRupees(profit),
              valueClass: profitClass,
              sub: isBatchClosed ? "Final" : "So far",
            }}
          />
        )}
        {ec ? (
          <StatTile
            tile={{
              label: isBatchClosed ? "Final cost per tray" : "Full cost per tray",
              icon: Egg,
              value: (() => {
                const v = tray(isBatchClosed ? ec.full.finalPerEgg : ec.full.fullPerEgg);
                return v == null ? "—" : rupees(Math.round(v));
              })(),
              sub:
                ec.prices.averagePrice != null
                  ? `Sold at ${rupees(Math.round(ec.prices.averagePrice * 30))} per tray`
                  : "No egg sales yet",
            }}
          />
        ) : isLayers ? (
          <StatTile
            tile={{
              label: "Egg sales",
              icon: Egg,
              value: eggs ? rupees(eggs.eggSalesAmount) : "—",
              sub: eggs ? `${count(eggs.eggsSold)} eggs sold` : "",
            }}
          />
        ) : running ? (
          <StatTile
            tile={{
              label: "Cost per kg",
              icon: Scale,
              value: bc?.cost.perKg != null ? perKgMoney(bc.cost.perKg) : "—",
              valueClass: bc?.cost.perKg != null ? "" : "text-gray-400",
              sub: bc?.cost.perKg != null ? "So far" : "Needs a bird weight",
            }}
          />
        ) : (
          <StatTile
            tile={{
              label: "Margin",
              icon: Percent,
              value: hasSales ? `${margin.toFixed(1)}%` : "—",
              valueClass: !hasSales ? "text-gray-400" : margin < 0 ? "text-red-600" : "",
              sub: hasSales ? "of sales" : "No sales yet",
            }}
          />
        )}
      </div>

      {/* Per bird (broiler, closed layer) · hen cost payback (running layer) */}
      {layerRunning && ec ? (
        <div className="grid gap-4 md:grid-cols-2">
          <LayerStandingCard eggCost={ec} onOpen={onOpenEggCost} />
          <LayerPaybackBlock eggCost={eggCost} onOpen={onOpenEggCost} />
        </div>
      ) : isLayers && !isBatchClosed ? (
        <div className="grid gap-4 md:grid-cols-2">
          <LayerPaybackBlock eggCost={eggCost} onOpen={onOpenEggCost} />
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Hens</CardTitle>
              <CardDescription>Where the hens went</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2 text-sm">
                {birdSteps.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium">{count(value)}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-4 border-t pt-2">
                  <span className="font-medium">Left</span>
                  <span className="font-semibold">{count(perBroilerExpenseData.remainingBroilers)}</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : isBroiler ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{running ? "If you sell all birds today" : "Per kg and per bird"}</CardTitle>
            <CardDescription>
              {running ? "Birds in the shed at today's market rate" : "Final result of this batch"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-2 text-sm">
                {running && ifToday == null ? (
                  <p className="text-muted-foreground">
                    {bc?.kg.latestWeightKg == null ? "Add a bird weight and today's market rate" : "Enter today's market rate"} to see
                    this.{" "}
                    {onOpenBirdCost ? (
                      <button type="button" className="font-medium text-primary underline" onClick={onOpenBirdCost}>
                        Open Bird cost
                      </button>
                    ) : null}
                  </p>
                ) : (
                  <>
                    <div>
                      <p className="text-muted-foreground">Profit per kg</p>
                      <p className={`mt-1 text-3xl font-bold ${colorOf(running ? ifToday : bc?.sales.profit)}`}>
                        {signedPerKg(
                          running
                            ? ifToday != null && totalKg
                              ? ifToday / totalKg
                              : null
                            : bc?.sales.profitPerKg ?? null,
                        )}
                      </p>
                    </div>
                    {running ? (
                      <div className="flex justify-between gap-4 pt-2">
                        <span className="text-muted-foreground">Profit per bird (sold + in shed)</span>
                        <span className={`font-medium ${colorOf(ifToday)}`}>
                          {ifToday != null && bc && bc.birds.sold + bc.birds.alive > 0
                            ? signedRupees(ifToday / (bc.birds.sold + bc.birds.alive))
                            : "—"}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between gap-4 pt-2">
                          <span className="text-muted-foreground">Profit per bird sold</span>
                          <span className={`font-medium ${colorOf(profit)}`}>
                            {bc && bc.birds.sold > 0 ? signedRupees(profit / bc.birds.sold) : "—"}
                          </span>
                        </div>
                        <div className="flex justify-between gap-4">
                          <span className="text-muted-foreground">Profit per bird started</span>
                          <span className={`font-medium ${colorOf(profit)}`}>
                            {initialBirds > 0 ? signedRupees(profit / initialBirds) : "—"}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">Cost per kg</span>
                      <span className="font-medium">{bc?.cost.perKg != null ? perKgMoney(bc.cost.perKg) : "—"}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-muted-foreground">{running ? "Market rate today" : "Sale rate per kg"}</span>
                      <span className="font-medium">
                        {perKgMoney(running ? bc?.market?.ratePerKg ?? null : bc?.sales.saleRatePerKg ?? null)}
                      </span>
                    </div>
                  </>
                )}
              </div>
              <div className="space-y-2 text-sm">
                {birdSteps.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium">{count(value)}</span>
                  </div>
                ))}
                <div className="flex justify-between gap-4 border-t pt-2">
                  <span className="font-medium">Left</span>
                  <span className="font-semibold">{count(perBroilerExpenseData.remainingBroilers)}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{isLayers ? "Per hen (final)" : "Per bird"}</CardTitle>
          <CardDescription>Sales minus costs, shared over the {bird}s</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <p className="text-sm text-muted-foreground">{perBirdLabel}</p>
              <p className={`mt-1 text-3xl font-bold ${perBirdClass}`}>{perBirdValue}</p>
              {divisor && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {signedRupees(-perBroilerExpenseData.netExpenses)} ÷ {count(divisor.birds)} {divisor.label}
                </p>
              )}
              {ec && isBatchClosed ? (
                <div className="mt-4 space-y-2 border-t pt-3 text-sm">
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Profit per tray</span>
                    <span className={`font-medium ${colorOf(ec.standing.profitPerTray)}`}>
                      {ec.standing.profitPerTray == null ? "—" : signedRupees(ec.standing.profitPerTray)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Final cost per tray</span>
                    <span className="font-medium">
                      {ec.full.finalPerEgg == null ? "—" : rupees(Math.round(ec.full.finalPerEgg * 30))}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Egg price per tray</span>
                    <span className="font-medium">
                      {ec.prices.averagePrice == null ? "—" : rupees(Math.round(ec.prices.averagePrice * 30))}
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="space-y-2 text-sm">
              {birdSteps.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium">{count(value)}</span>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t pt-2">
                <span className="font-medium">Left</span>
                <span className="font-semibold">{count(perBroilerExpenseData.remainingBroilers)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* Sales */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sales</CardTitle>
            <CardDescription>Money from this batch</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-muted-foreground">Total sales</span>
                <span className="font-medium">{rupees(salesTotal)}</span>
              </div>
              {isBroiler ? (
                <div className="flex justify-between gap-4 border-t pt-3">
                  <span className="text-muted-foreground">
                    Sale rate per kg
                    {bc && bc.kg.soldKg > 0 ? (
                      <span className="ml-1.5 text-xs text-gray-400">
                        {bc.kg.soldKg.toLocaleString("en-IN", { maximumFractionDigits: 0 })} kg sold
                      </span>
                    ) : null}
                  </span>
                  <span className="font-medium">{bc?.sales.saleRatePerKg != null ? perKgMoney(bc.sales.saleRatePerKg) : "—"}</span>
                </div>
              ) : ec ? (
                <div className="flex justify-between gap-4 border-t pt-3">
                  <span className="text-muted-foreground">
                    Egg price per tray
                    <span className="ml-1.5 text-xs text-gray-400">average, all eggs sold</span>
                  </span>
                  <span className="font-medium">
                    {ec.prices.averagePrice == null ? "—" : rupees(Math.round(ec.prices.averagePrice * 30))}
                  </span>
                </div>
              ) : (
              <div className="flex justify-between gap-4 border-t pt-3">
                <span className="text-muted-foreground">
                  Sales per {bird}
                  {initialBirds > 0 && (
                    <span className="ml-1.5 text-xs text-gray-400">÷ {count(initialBirds)} {bird}s started</span>
                  )}
                </span>
                <span className="font-medium">{initialBirds > 0 ? rupees(perBirdRevenue) : "—"}</span>
              </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Costs */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Costs</CardTitle>
            <CardDescription>By type, biggest first</CardDescription>
          </CardHeader>
          <CardContent>
            {costRows.length === 0 ? (
              <p className="text-sm text-muted-foreground">No costs recorded yet.</p>
            ) : (
              <div className="space-y-3 text-sm">
                {ec ? (
                  <div className="space-y-1.5 rounded-md bg-gray-50 p-2.5">
                    {(
                      [
                        ["Hens + rearing (one time)", ec.standing.flockCost],
                        ["Running (from first egg)", ec.standing.runningCost],
                      ] as Array<[string, number]>
                    ).map(([label, amount]) => (
                      <div key={label} className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{label}</span>
                        <span className="font-medium">
                          {rupees(amount)}
                          {/* Running batch: whole hen cost ÷ eggs so far would mislead, so per tray only on running costs. */}
                          {ec.full.totalEggs > 0 && (isBatchClosed || label.startsWith("Running")) ? (
                            <span className="ml-1.5 text-xs font-normal text-gray-400">
                              {rupees(Math.round((amount * 30) / ec.full.totalEggs))}/tray
                            </span>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
                {costRows.map((row) => {
                  const share = expensesTotal > 0 ? (row.amount / expensesTotal) * 100 : 0;
                  return (
                    <div key={row.name}>
                      <div className="flex justify-between gap-4">
                        <span className="text-muted-foreground">{row.name}</span>
                        <span className="font-medium">
                          {rupees(row.amount)}
                          <span className="ml-1.5 text-xs font-normal text-gray-400">
                            {share.toFixed(0)}%{isBroiler && totalKg ? ` · ${perKgMoney(row.amount / totalKg)}/kg` : ""}
                          </span>
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                        <div
                          className={`h-full rounded-full ${BAR_COLORS[row.name] ?? "bg-gray-400"}`}
                          style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="flex justify-between gap-4 border-t pt-3 font-semibold">
                  <span>Total costs</span>
                  <span>
                    {rupees(expensesTotal)}
                    {isBroiler && totalKg ? (
                      <span className="ml-1.5 text-xs font-normal text-gray-400">{perKgMoney(expensesTotal / totalKg)}/kg</span>
                    ) : null}
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
