"use client";

import { useState } from "react";
import { AlertTriangle, Bird, ChevronRight, HandCoins, Loader2, Scale, Settings2, Skull, Tag, TrendingUp, Weight, Wheat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { useIsViewOnly } from "@/common/store/store";
import { Input } from "@/common/components/ui/input";
import { Modal, ModalContent, ModalFooter } from "@/common/components/ui/modal";
import { convertADtoBS, BS_MONTH_NAMES } from "@/common/lib/nepali-date";
import { StatTile } from "@/components/dashboard/StatsCards";
import { useGetBatchBirdCost, useUpdateBatchMarketRate, type BatchBirdCost } from "@/fetchers/batches/batchQueries";
import { Block } from "../eggCost/EggCostParts";
import { count, percentText, rupeesWhole } from "../eggCost/format";

const GROUP_COLORS: Record<string, string> = {
  Feed: "bg-amber-500",
  Chicks: "bg-green-600",
  Medicine: "bg-purple-500",
  Labour: "bg-blue-500",
  Electricity: "bg-yellow-400",
  Equipment: "bg-slate-500",
  Other: "bg-gray-400",
};
const grey = "text-gray-400";

const inr = (n: number, digits: number) => n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** "रू 172.40" (2 decimals) or "—". */
export const perKgMoney = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "−" : ""}रू ${inr(Math.abs(v), 2)}`);
const signedPerKg = (v: number | null | undefined) => (v == null ? "—" : `${v > 0 ? "+" : ""}${perKgMoney(v)}`);
const signedWhole = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}रू ${inr(Math.abs(Math.round(v)), 0)}`;
const kg = (v: number | null | undefined) => (v == null ? "—" : `${inr(v, v < 100 ? 2 : 0)} kg`);
const moneyClass = (v: number | null | undefined) => (v == null ? grey : v > 0 ? "text-green-600" : v < 0 ? "text-red-600" : "");
/** "Mangsir 13" for an AD Nepal day key. */
function bsDay(dayKey: string | null) {
  if (!dayKey) return "";
  try {
    const [, m, d] = convertADtoBS(dayKey).split("-").map(Number);
    return `${BS_MONTH_NAMES[m - 1]} ${d}`;
  } catch {
    return dayKey;
  }
}

/** Cost per kg for a broiler batch: cost, sale rate, margin, birds in shed, where money goes, week by week. */
export function BirdCostTab({ batchId, onGoToGrowth }: { batchId: string; onGoToGrowth?: () => void }) {
  const { data, isLoading, isError, refetch } = useGetBatchBirdCost(batchId);

  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-[74px] animate-pulse rounded-lg bg-gray-100" />
          ))}
        </div>
        <div className="h-60 animate-pulse rounded-lg bg-gray-100" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="rounded-lg border border-dashed border-red-200 bg-red-50 p-6 text-center">
        <p className="text-sm text-red-700">Could not load bird cost.</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!data.closed ? <MarketRateStrip key={`${data.market?.ratePerKg}`} batchId={batchId} view={data} /> : null}
      <Warnings view={data} onGoToGrowth={onGoToGrowth} />
      <Tiles view={data} />
      <div className="grid gap-4 md:grid-cols-2">
        {data.closed ? <ResultCard view={data} /> : <ShedCard view={data} />}
        <GroupsCard view={data} />
      </div>
      <WeeksCard view={data} />
      <HowWeCount />
    </div>
  );
}

function Warnings({ view, onGoToGrowth }: { view: BatchBirdCost; onGoToGrowth?: () => void }) {
  if (view.warnings.length === 0) return null;
  const weightIssue = !view.closed && (view.kg.weightOld || view.kg.latestWeightKg == null);
  return (
    <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
      {view.warnings.map((w) => (
        <p key={w} className="flex gap-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {w}
        </p>
      ))}
      {weightIssue && onGoToGrowth ? (
        <button type="button" className="font-medium underline" onClick={onGoToGrowth}>
          Add a weight
        </button>
      ) : null}
    </div>
  );
}

function MarketRateStrip({ batchId, view }: { batchId: string; view: BatchBirdCost }) {
  const rate = view.market?.ratePerKg ?? null;
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(rate ? String(rate) : "");
  const save = useUpdateBatchMarketRate(batchId);
  const isViewOnly = useIsViewOnly();

  const submit = async () => {
    if (isViewOnly) return;
    try {
      await save.mutateAsync({ marketRatePerKg: value.trim() === "" ? null : Number(value) });
      toast.success("Saved");
      setOpen(false);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not save. Please try again.");
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
        <p className="text-gray-700">
          Market rate today:{" "}
          {rate ? (
            <>
              <b>{perKgMoney(rate)} per kg</b>
              {view.market?.rateDate ? <span className="text-gray-500"> · set {bsDay(view.market.rateDate)}</span> : null}
            </>
          ) : (
            <span className="text-gray-500">not entered</span>
          )}
        </p>
        <WriteButton size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Settings2 className="mr-1.5 h-4 w-4" />
          {rate ? "Change" : "Enter rate"}
        </WriteButton>
      </div>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Market rate">
        <ModalContent>
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Today&apos;s live broiler rate (रू per kg)</span>
            <Input type="number" inputMode="decimal" min={1} value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 240" />
            <span className="block text-xs text-gray-500">
              Used only to show what the birds in the shed are worth today. It does not change any sale.
            </span>
          </label>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <WriteButton onClick={submit} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save
          </WriteButton>
        </ModalFooter>
      </Modal>
    </>
  );
}

function Tiles({ view }: { view: BatchBirdCost }) {
  const { cost, sales, kg: k, birds } = view;
  const kgSub =
    k.totalKg == null
      ? "Needs a bird weight"
      : view.closed
        ? `${count(birds.sold)} birds sold`
        : `${kg(k.soldKg)} sold + ${kg(k.aliveKg)} in shed`;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: view.closed ? "Final cost per kg" : "Cost per kg (so far)",
            icon: Scale,
            value: perKgMoney(cost.perKg),
            valueClass: cost.perKg == null ? grey : "",
            sub: "All costs ÷ kg of birds",
          }}
        />
        <StatTile
          tile={{
            label: "Break-even rate",
            icon: HandCoins,
            value: cost.breakEvenPerKg == null ? "—" : `${perKgMoney(cost.breakEvenPerKg)}/kg`,
            valueClass: cost.breakEvenPerKg == null ? grey : "",
            sub: "Sell above this to make a profit",
          }}
        />
        <StatTile
          tile={{
            label: "Sale rate per kg",
            icon: Tag,
            value: perKgMoney(sales.saleRatePerKg),
            valueClass: sales.saleRatePerKg == null ? grey : "",
            sub: sales.saleRatePerKg == null ? "No bird sales yet" : `${kg(k.soldKg)} sold · after weight discount`,
          }}
        />
        <StatTile
          tile={{
            label: "Margin per kg",
            icon: TrendingUp,
            value: signedPerKg(sales.marginPerKg),
            valueClass: moneyClass(sales.marginPerKg),
            sub: sales.marginPerKg == null ? "Needs bird sales" : "Sale rate − break-even rate",
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: "Feed cost per kg",
            icon: Wheat,
            value: perKgMoney(cost.feedCostPerKg),
            valueClass: cost.feedCostPerKg == null ? grey : "",
            sub: cost.feedSharePercent == null ? "No feed cost entered" : `${cost.feedSharePercent.toFixed(0)}% of all cost`,
          }}
        />
        <StatTile
          tile={{
            label: "Kg of birds",
            icon: Weight,
            value: kg(k.totalKg),
            valueClass: k.totalKg == null ? grey : "",
            sub: kgSub,
          }}
        />
        <StatTile
          tile={{
            label: view.closed ? "Cost per bird sold" : "Cost per bird",
            icon: Bird,
            value: cost.perBird == null ? "—" : rupeesWhole(cost.perBird),
            valueClass: cost.perBird == null ? grey : "",
            sub: view.closed ? `÷ ${count(birds.sold)} birds sold` : `÷ ${count(birds.sold + birds.alive)} sold + in shed`,
          }}
        />
        <StatTile
          tile={{
            label: "Lost to deaths",
            icon: Skull,
            value: rupeesWhole(cost.deathLoss),
            valueClass: cost.deathLoss > 0 ? "text-red-600" : "",
            sub: `${count(birds.died + birds.leftAtClose)} birds · ${percentText(birds.deathPercent)}${cost.deathLossPerKg ? ` · ${perKgMoney(cost.deathLossPerKg)}/kg` : ""}`,
          }}
        />
      </div>
    </div>
  );
}

function Row({ label, value, strong, valueClass }: { label: string; value: string; strong?: boolean; valueClass?: string }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "border-t pt-2 font-semibold" : ""}`}>
      <span className={strong ? "" : "text-gray-600"}>{label}</span>
      <span className={`font-medium ${valueClass ?? ""}`}>{value}</span>
    </div>
  );
}

/** Running batch: what the birds in the shed are worth today and the profit if all were sold. */
function ShedCard({ view }: { view: BatchBirdCost }) {
  const m = view.market;
  const { birds, kg: k, cost, sales } = view;
  return (
    <Block title="If you sell all birds today" sub="Birds in the shed at today's market rate">
      <div className="space-y-2 text-sm">
        <Row label="Birds in shed" value={count(birds.alive)} />
        <Row
          label={`Average weight${k.latestWeightDate ? ` (${bsDay(k.latestWeightDate)})` : ""}`}
          value={k.latestWeightKg == null ? "—" : `${k.latestWeightKg} kg`}
        />
        <Row label="Kg in shed" value={kg(m?.aliveKg ?? null)} />
        <Row label="Worth at market rate" value={m?.birdsWorth == null ? "—" : rupeesWhole(m.birdsWorth)} />
        <Row label="Money already received" value={rupeesWhole(sales.birdMoney + sales.otherIncome)} />
        <Row label="All costs so far" value={`−${rupeesWhole(cost.total)}`} />
        <Row
          label="Profit if sold today"
          value={m?.profitIfSoldToday == null ? "—" : signedWhole(m.profitIfSoldToday)}
          valueClass={moneyClass(m?.profitIfSoldToday)}
          strong
        />
        {m?.marginPerKg != null ? (
          <p className="text-xs text-gray-500">
            At {perKgMoney(m.ratePerKg)}/kg you make {signedPerKg(m.marginPerKg)} on each kg.
          </p>
        ) : (
          <p className="text-xs text-gray-500">Enter the market rate and a recent weight to see this.</p>
        )}
      </div>
    </Block>
  );
}

/** Closed batch: the final result. */
function ResultCard({ view }: { view: BatchBirdCost }) {
  const { sales, cost, birds, kg: k } = view;
  return (
    <Block title="Final result" sub="Batch is closed, these are the true numbers">
      <div className="space-y-2 text-sm">
        <Row label="Bird sales" value={rupeesWhole(sales.birdMoney)} />
        {sales.otherIncome > 0 ? <Row label="Other sales" value={rupeesWhole(sales.otherIncome)} /> : null}
        <Row label="All costs" value={`−${rupeesWhole(cost.total)}`} />
        <Row label="Profit" value={signedWhole(sales.profit)} valueClass={moneyClass(sales.profit)} strong />
        <Row label="Profit per kg" value={signedPerKg(sales.profitPerKg)} valueClass={moneyClass(sales.profitPerKg)} />
        <Row label="Profit per bird sold" value={birds.sold > 0 ? signedWhole(sales.profit / birds.sold) : "—"} valueClass={moneyClass(sales.profit)} />
        <Row label="Average weight sold" value={k.avgSoldWeightKg == null ? "—" : `${k.avgSoldWeightKg} kg`} />
      </div>
    </Block>
  );
}

function GroupsCard({ view }: { view: BatchBirdCost }) {
  return (
    <Block title="Where the money goes" sub="Each cost per kg of birds">
      {view.groups.length === 0 ? (
        <p className="text-sm text-gray-500">No costs entered yet.</p>
      ) : (
        <div className="space-y-2.5">
          {view.groups.map((row) => (
            <div key={row.group} className="space-y-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-gray-700">
                  {row.group}
                  {row.names.length > 0 ? <span className="text-xs text-gray-400"> · {row.names.join(", ")}</span> : null}
                </span>
                <span className="whitespace-nowrap font-medium text-gray-900">
                  {row.perKg == null ? rupeesWhole(row.amount) : `${perKgMoney(row.perKg)}/kg`}
                  <span className="ml-1.5 text-xs font-normal text-gray-500">{percentText(row.percent)}</span>
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-gray-100">
                <div className={`h-full ${GROUP_COLORS[row.group] ?? "bg-gray-400"}`} style={{ width: `${Math.max(2, row.percent)}%` }} />
              </div>
            </div>
          ))}
          <p className="pt-1 text-xs text-gray-500">Total {rupeesWhole(view.cost.total)}</p>
        </div>
      )}
    </Block>
  );
}

function WeeksCard({ view }: { view: BatchBirdCost }) {
  const rows = [...view.weekly].reverse();
  return (
    <Block title="Week by week" sub="Cost per kg shows in weeks that have a bird weight">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-sm">
          <thead>
            <tr className="border-y bg-gray-50 text-left text-xs text-gray-500">
              <th className="sticky left-0 bg-gray-50 px-2 py-2 font-medium">Week</th>
              <th className="px-2 py-2 text-right font-medium">Costs</th>
              <th className="px-2 py-2 text-right font-medium">Feed</th>
              <th className="px-2 py-2 text-right font-medium">Deaths</th>
              <th className="px-2 py-2 text-right font-medium">Birds left</th>
              <th className="px-2 py-2 text-right font-medium">Weight</th>
              <th className="px-2 py-2 text-right font-medium">Cost so far</th>
              <th className="px-2 py-2 text-right font-medium">Cost per kg so far</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.week} className="border-b last:border-0">
                <td className="sticky left-0 whitespace-nowrap bg-white px-2 py-2 text-gray-800">
                  Week {w.week}
                  <span className="ml-1.5 text-xs text-gray-400">{bsDay(w.start)}</span>
                  {w.partial ? <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-500">so far</span> : null}
                </td>
                <td className="px-2 py-2 text-right">{rupeesWhole(w.cost)}</td>
                <td className="px-2 py-2 text-right">{w.feedKg > 0 ? `${count(w.feedKg)} kg` : "—"}</td>
                <td className="px-2 py-2 text-right">{count(w.deaths)}</td>
                <td className="px-2 py-2 text-right">{count(w.birdsEnd)}</td>
                <td className="px-2 py-2 text-right">{w.avgWeightKg == null ? "—" : `${w.avgWeightKg} kg`}</td>
                <td className="px-2 py-2 text-right">{rupeesWhole(w.costSoFar)}</td>
                <td className="px-2 py-2 text-right font-medium">{perKgMoney(w.costPerKgSoFar)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Block>
  );
}

function HowWeCount() {
  const lines = [
    ["Cost per kg", "Every cost of this batch (chicks, feed, medicine, labour, everything) ÷ kg of birds. Kg = weighed kg of birds sold + birds in the shed × the latest average weight."],
    ["Break-even rate", "The lowest rate per kg that covers all costs. Money from other sales (like manure) is taken off first."],
    ["Sale rate per kg", "Money from bird sales ÷ the real weighed kg. If the buyer takes a weight discount, your real rate is lower, and this shows it."],
    ["Lost to deaths", "Each dead bird's chick price + its share of feed and other costs for the days it lived."],
    ["Birds in shed", "Uses your latest weight. Birds grow every day, so add a new weight often. An old weight makes the cost per kg look too high."],
    ["Closed batch", "All birds are sold, so every number is final."],
  ];
  return (
    <details className="group rounded-lg border border-gray-200 bg-white p-3 sm:p-4">
      <summary className="cursor-pointer list-none text-sm font-semibold text-gray-900">
        How we count <span className="text-xs font-normal text-gray-500 group-open:hidden">(tap to open)</span>
      </summary>
      <dl className="mt-3 space-y-2 text-sm">
        {lines.map(([term, text]) => (
          <div key={term}>
            <dt className="font-medium text-gray-800">{term}</dt>
            <dd className="text-gray-600">{text}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/** Overview money card row for broilers: cost per kg instead of "per bird". Opens the Bird cost tab. */
export function BroilerMoneyRow({ birdCost, loading, onOpen }: { birdCost: BatchBirdCost | undefined; loading?: boolean; onOpen?: () => void }) {
  let value = "Open Bird cost";
  let note: string | null = null;
  if (loading) value = "…";
  else if (birdCost) {
    if (birdCost.cost.perKg == null) value = birdCost.kg.latestWeightKg == null && birdCost.birds.alive > 0 ? "Add a weight" : "—";
    else {
      value = `${perKgMoney(birdCost.cost.perKg)}/kg`;
      note = birdCost.closed ? "final" : birdCost.kg.weightOld ? "old weight" : "so far";
    }
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="-mx-2 flex w-[calc(100%+1rem)] flex-wrap items-center justify-between gap-x-4 gap-y-0.5 rounded-md px-2 py-1 text-left hover:bg-gray-50"
    >
      <span className="text-muted-foreground">
        Cost per kg
        {note ? <span className="ml-1.5 text-xs text-gray-400">{note}</span> : null}
      </span>
      <span className="inline-flex items-center gap-1 font-medium text-gray-900">
        {value}
        <ChevronRight className="h-4 w-4 text-gray-400" />
      </span>
    </button>
  );
}
