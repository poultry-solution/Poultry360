"use client";

import { ChevronRight } from "lucide-react";
import { Button } from "@/common/components/ui/button";
import type { BatchEggCost } from "@/fetchers/batches/batchQueries";
import { PaybackCard } from "./EggCostParts";
import { monthName, percentText, pickDefaultPeriod, rupeesWhole, unitMoney } from "./format";

/** Running layer batch: one money row "Cost per tray · hen cost paid back", opening the Egg cost tab. */
export function LayerMoneyRow({
  eggCost,
  loading,
  onOpen,
}: {
  eggCost: BatchEggCost | undefined;
  loading?: boolean;
  onOpen?: () => void;
}) {
  let label = "Cost per tray";
  let note: string | null = null;
  let value = "Open Egg cost";
  if (loading) {
    value = "…";
  } else if (eggCost?.status === "NO_EGGS") {
    label = "Laying not started";
    value = "Egg cost";
  } else if (eggCost?.status === "OK") {
    const key = pickDefaultPeriod(eggCost);
    const period = eggCost.periods[key] ?? eggCost.periods.whole;
    note = key === "whole" ? "whole batch" : monthName(period.monthStart ?? period.from);
    value = `${unitMoney(period.runningPerEgg, "tray")} · hen cost ${
      eggCost.payback.paidBack ? "paid back" : `${percentText(eggCost.payback.percent)} paid back`
    }`;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="-mx-2 flex w-[calc(100%+1rem)] flex-wrap items-center justify-between gap-x-4 gap-y-0.5 rounded-md px-2 py-1 text-left hover:bg-gray-50"
    >
      <span className="text-muted-foreground">
        {label}
        {note ? <span className="ml-1.5 text-xs text-gray-400">{note}</span> : null}
      </span>
      <span className="inline-flex items-center gap-1 font-medium text-gray-900">
        {value}
        <ChevronRight className="h-4 w-4 text-gray-400" />
      </span>
    </button>
  );
}

/** Running layer batch on Profit & Loss: hen cost payback instead of "loss per bird". */
export function LayerPaybackBlock({ eggCost, onOpen }: { eggCost: BatchEggCost | undefined; onOpen?: () => void }) {
  const button = onOpen ? (
    <Button variant="outline" size="sm" onClick={onOpen}>
      Open Egg cost
      <ChevronRight className="ml-1 h-4 w-4" />
    </Button>
  ) : null;
  if (eggCost?.status === "OK") {
    return (
      <div className="space-y-2">
        <PaybackCard view={eggCost} />
        {button}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
      <p className="font-semibold text-gray-900">Hen cost payback</p>
      <p className="text-sm text-gray-600">
        {eggCost?.status === "NO_EGGS"
          ? `Laying not started. Costs so far ${rupeesWhole(eggCost.rearing.totalCost)}, hens included. Payback starts after the first eggs.`
          : "Open Egg cost to see how much of the hen cost is paid back."}
      </p>
      {button}
    </div>
  );
}

type OkEggCost = Extract<BatchEggCost, { status: "OK" }>;
const signedWhole = (v: number) => {
  const r = Math.round(v);
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}रू ${Math.abs(r).toLocaleString("en-IN")}`;
};
const moneyColor = (v: number) => (Math.round(v) > 0 ? "text-green-600" : Math.round(v) < 0 ? "text-red-600" : "text-gray-900");

/** Short note under the fair profit: how much of the hen cost is counted so far. */
export function fairProfitNote(eggCost: OkEggCost) {
  const s = eggCost.standing;
  if (s.final) return "Final";
  return `Hen cost: ${s.layWeeksSoFar ?? "—"} of ${s.spreadWeeks ?? "—"} weeks · estimate`;
}

/**
 * Running layer batch: where the money stands. Sales − running costs − the part of the
 * hen cost used so far. The rest of the hen cost belongs to the laying weeks still ahead.
 */
export function LayerStandingCard({ eggCost, onOpen }: { eggCost: OkEggCost; onOpen?: () => void }) {
  const s = eggCost.standing;
  const sales = s.eggMoney + (s.henMoneyCounted ? s.henMoney : 0) + s.otherMoney;
  const row = (label: string, value: string, extra?: string) => (
    <div className="flex justify-between gap-4">
      <span className="text-gray-600">
        {label}
        {extra ? <span className="ml-1.5 text-xs text-gray-400">{extra}</span> : null}
      </span>
      <span className="font-medium">{value}</span>
    </div>
  );
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
      <div>
        <p className="font-semibold text-gray-900">Where we stand</p>
        <p className="text-xs text-gray-500">Hen cost is shared over the laying weeks, not all charged now</p>
      </div>
      <div className="space-y-2 text-sm">
        {row("Sales", rupeesWhole(sales), s.henMoney > 0 && !s.henMoneyCounted ? "hen sales are in “old hen money”" : undefined)}
        {row("Running costs", `−${rupeesWhole(s.runningCost)}`, "feed, medicine, labour…")}
        {row("Hen cost used so far", `−${rupeesWhole(s.henCostUsed)}`, `${s.layWeeksSoFar ?? "—"} of ${s.spreadWeeks ?? "—"} weeks`)}
        <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
          <span>Fair profit so far</span>
          <span className={moneyColor(s.fairProfit)}>{signedWhole(s.fairProfit)}</span>
        </div>
        {row("Hen cost still to come", rupeesWhole(s.henCostLeft), "for the weeks ahead")}
        {eggCost.prices.stockWorth ? row("Eggs in stock worth", rupeesWhole(eggCost.prices.stockWorth)) : null}
      </div>
      {s.settingsDefault ? (
        <p className="rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800">
          Using normal sell age and no old-hen money. Set them in Egg cost for a truer number.
          {onOpen ? (
            <button type="button" className="ml-1 font-medium underline" onClick={onOpen}>
              Open Egg cost
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
