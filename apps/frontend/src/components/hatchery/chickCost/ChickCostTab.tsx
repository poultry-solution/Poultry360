"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { CartesianGrid, ComposedChart, Line, XAxis, YAxis, Bar } from "recharts";
import { AlertTriangle, Loader2, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { useIsViewOnly } from "@/common/store/store";
import { Input } from "@/common/components/ui/input";
import { DateDisplay } from "@/common/components/ui/date-display";
import { Modal, ModalContent, ModalFooter } from "@/common/components/ui/modal";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/common/components/ui/chart";
import { SegmentedToggle } from "@/components/charts/chartKit";
import { monthLabel, monthName } from "@/components/batches/eggCost/format";
import {
  useHatcheryChickCost,
  useUpdateHatcheryCostSettings,
  type ChickCostLaying,
  type ChickCostPeriod,
  type HatcheryChickCost,
} from "@/fetchers/hatchery/hatcheryChickCostQueries";

// ─── Formatting (रू, simple English) ──────────────────────────────────────────

const rs = (v: number | null | undefined, digits = 2) =>
  v == null ? "—" : `रू ${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: digits })}`;
const rsWhole = (v: number | null | undefined) => rs(v == null ? v : Math.round(v), 0);
const count = (v: number | null | undefined, digits = 0) =>
  v == null ? "—" : Number(v).toLocaleString("en-IN", { maximumFractionDigits: digits });
const pctText = (v: number | null | undefined) => (v == null ? "—" : `${count(v, 1)}%`);

const STAGE: Record<string, string> = { SETTER: "In setter", CANDLING: "Candled", HATCHER: "In hatcher", COMPLETED: "Hatched" };
const GROUP_COLOR: Record<string, string> = {
  "Female feed": "bg-amber-500",
  "Male feed": "bg-sky-500",
  "Feed (not split)": "bg-amber-300",
  "Medicine & vaccine": "bg-rose-500",
  "Parent birds": "bg-violet-500",
  Electricity: "bg-yellow-400",
  Labour: "bg-emerald-500",
  Transport: "bg-slate-500",
  Repairs: "bg-orange-500",
  Other: "bg-gray-400",
};

function Card({ title, sub, children, right }: { title: string; sub?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{title}</h3>
          {sub && <p className="text-xs text-gray-500">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, sub, tone = "" }: { label: string; value: string; sub?: ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-lg font-semibold ${value === "—" ? "text-gray-400" : tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] text-gray-500">{sub}</p>}
    </div>
  );
}

// ─── Settings ─────────────────────────────────────────────────────────────────

function SettingsStrip({ batchId, data, closed }: { batchId: string; data: HatcheryChickCost; closed: boolean }) {
  const isViewOnly = useIsViewOnly();
  const [open, setOpen] = useState(false);
  const [weeks, setWeeks] = useState(String(data.settings.plannedSellAgeWeeks));
  const [spent, setSpent] = useState(String(data.settings.expectedSpentBirdValue || ""));
  const save = useUpdateHatcheryCostSettings(batchId);

  const submit = async () => {
    if (isViewOnly) return;
    try {
      await save.mutateAsync({
        plannedSellAgeWeeks: weeks.trim() === "" ? null : Number(weeks),
        expectedSpentBirdValue: spent.trim() === "" ? 0 : Number(spent),
      });
      toast.success("Saved");
      setOpen(false);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || "Could not save. Please try again.");
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm">
        <p className="text-gray-700">
          Flock sold at <b>{data.settings.plannedSellAgeWeeks} weeks</b>
          {data.settings.isDefault && <span className="text-gray-500"> (normal age)</span>} · Spent birds expected{" "}
          <b>{rsWhole(data.settings.expectedSpentBirdValue)}</b>
          {closed && <span className="text-gray-500"> · Closed: final numbers use real sales</span>}
        </p>
        <WriteButton size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Settings2 className="mr-1.5 h-4 w-4" />
          Change
        </WriteButton>
      </div>
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Chick cost settings">
        <ModalContent>
          <div className="space-y-4 text-sm">
            <label className="block space-y-1">
              <span className="font-medium">At what age will you sell this flock? (weeks)</span>
              <Input type="number" inputMode="numeric" min={30} max={120} value={weeks} onChange={(e) => setWeeks(e.target.value)} />
              <span className="block text-xs text-gray-500">
                Breeder flocks are usually sold at 64–66 weeks. The cost of the parent birds and rearing is shared over the
                laying weeks until this age.
              </span>
            </label>
            <label className="block space-y-1">
              <span className="font-medium">How much will the spent birds sell for? (रू, all birds)</span>
              <Input type="number" inputMode="decimal" min={0} value={spent} onChange={(e) => setSpent(e.target.value)} placeholder="0" />
              <span className="block text-xs text-gray-500">This is taken off the flock cost. Leave 0 if you don&apos;t know.</span>
            </label>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <WriteButton onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Save
          </WriteButton>
        </ModalFooter>
      </Modal>
    </>
  );
}

// ─── Main tab ─────────────────────────────────────────────────────────────────

type PeriodKey = "thisMonth" | "lastMonth" | "whole";

export function ChickCostTab({ batchId }: { batchId: string }) {
  const { data, isLoading, error, refetch } = useHatcheryChickCost(batchId);

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-16 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Working out the cost…
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="space-y-3 py-12 text-center text-sm text-gray-600">
        <p>{(error as any)?.response?.data?.error || "Could not load the chick cost."}</p>
        <Button size="sm" variant="outline" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <SettingsStrip key={`${data.settings.plannedSellAgeWeeks}-${data.settings.expectedSpentBirdValue}`} batchId={batchId} data={data} closed={data.closed} />
      {data.warnings.length > 0 && (
        <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {data.warnings.map((w) => (
            <p key={w} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}
      {data.status === "REARING" ? <RearingView data={data} /> : <LayingView data={data} />}
      <HowWeCount />
    </div>
  );
}

function RearingView({ data }: { data: Extract<HatcheryChickCost, { status: "REARING" }> }) {
  return (
    <>
      <Card title="Laying has not started yet" sub={`Day ${data.rearing.days} of the flock`}>
        <p className="text-sm text-gray-700">
          Rearing cost so far: <b>{rsWhole(data.rearing.totalCost)}</b>. When the hens start laying, this cost is shared over the
          laying weeks until week {data.settings.plannedSellAgeWeeks}. Cost per egg and per chick show after the first eggs.
        </p>
      </Card>
      <Breakdown rows={data.breakdown} />
    </>
  );
}

function LayingView({ data }: { data: ChickCostLaying }) {
  // Open on a period that has eggs: this month, else last month, else whole batch.
  const [period, setPeriod] = useState<PeriodKey>(() =>
    data.closed
      ? "whole"
      : data.periods.thisMonth.eggs > 0
        ? "thisMonth"
        : data.periods.lastMonth && data.periods.lastMonth.eggs > 0
          ? "lastMonth"
          : "whole",
  );
  const p: ChickCostPeriod | null = period === "whole" ? data.periods.whole : period === "thisMonth" ? data.periods.thisMonth : data.periods.lastMonth;
  const chickFull = data.perChick.final ?? data.perChick.full;
  const margin = data.perChick.marginPerChick;

  return (
    <>
      {/* Key numbers (whole batch) */}
      <Card
        title={data.closed ? "Final cost per chick" : "Cost per chick so far"}
        sub={
          data.status === "LAYING"
            ? "Cost per chick shows after the first hatch result is saved."
            : `From ${count(data.perChick.chicks)} grade A + B chicks hatched`
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Tile
            label={data.closed ? "Cost per chick (final)" : "Cost per chick (full, estimate)"}
            value={rs(chickFull)}
            sub="Eggs + share of parent birds and rearing"
            tone="text-gray-900"
          />
          <Tile label="Cost per chick (running)" value={rs(data.perChick.running)} sub="Without parent birds and rearing" />
          <Tile label="Chick sale price" value={rs(data.perChick.avgSalePrice)} sub="Average, grade A + B" />
          <Tile
            label="Money made per chick"
            value={rs(margin)}
            sub={`Sell above ${rs(data.perChick.breakEvenPrice)} to cover all cost`}
            tone={margin == null ? "" : margin >= 0 ? "text-emerald-700" : "text-red-600"}
          />
          <Tile label="Cost per egg (full)" value={rs(data.perEgg.final ?? data.perEgg.full)} sub={`Running ${rs(data.perEgg.running)}`} />
          <Tile label="Feed cost per egg" value={rs(data.perEgg.feedCostPerEgg)} sub={data.perEgg.feedGramsPerEgg != null ? `${count(data.perEgg.feedGramsPerEgg)} g feed per egg` : undefined} />
          <Tile label="Eggs in stock worth" value={rsWhole(data.stockWorth.eggsWorth)} sub={`${count(data.stockWorth.eggsInStock)} eggs at cost`} />
          <Tile label="Unsold chicks worth" value={rsWhole(data.stockWorth.unsoldChicksWorth)} sub={`${count(data.stockWorth.unsoldChicks)} A + B chicks at cost`} />
        </div>
      </Card>

      {/* Period */}
      <Card
        title="By period"
        right={
          <SegmentedToggle
            value={period}
            onChange={setPeriod}
            options={[
              ...(data.closed ? [] : [{ key: "thisMonth" as const, label: "This month" }]),
              ...(data.periods.lastMonth ? [{ key: "lastMonth" as const, label: data.closed ? "Last month" : "Last month" }] : []),
              { key: "whole" as const, label: "Whole batch" },
            ]}
          />
        }
        sub={p ? <><DateDisplay date={p.from} /> – <DateDisplay date={p.to} /></> : undefined}
      >
        {p ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Tile label="Eggs laid" value={count(p.eggs)} />
            <Tile label="Lay %" value={pctText(p.layPercent)} />
            <Tile label="Cost per egg (running)" value={rs(p.costPerEggRunning)} />
            <Tile label="Cost per egg (full)" value={rs(p.costPerEggFull)} />
            <Tile label="Cost per chick (full)" value={rs(p.costPerChickFull)} sub={p.chicks ? `${count(p.chicks)} chicks from eggs set in this period` : "No hatch from eggs set in this period"} />
          </div>
        ) : (
          <p className="text-sm text-gray-500">No data for this period.</p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Breeder numbers" sub="Per female placed">
          <div className="grid grid-cols-2 gap-3">
            <Tile label="Eggs per hen" value={count(data.breeder.eggsPerHen, 1)} />
            <Tile label="Hatching eggs per hen" value={count(data.breeder.hatchingEggsPerHen, 1)} />
            <Tile label="Chicks per hen (A + B)" value={count(data.breeder.chicksPerHen, 1)} />
            <Tile label="Lay %" value={pctText(data.breeder.layPercent)} sub={`Hatch ${pctText(data.breeder.hatchOfFertile)} of fertile`} />
          </div>
        </Card>
        <Card title="Parent birds and rearing cost" sub={`Shared over ${count(data.flock.spreadWeeks, 1)} ${data.closed ? "real " : ""}laying weeks`}>
          <div className="space-y-1.5 text-sm">
            <Row label="Parent birds + rearing" value={rsWhole(data.flock.flockCost)} />
            {data.closed ? (
              <Row label="Spent birds sold" value={`− ${rsWhole(data.flock.actualSpentBirdSales)}`} />
            ) : (
              <Row label="Spent birds expected" value={`− ${rsWhole(data.flock.expectedSpentBirdValue)}`} />
            )}
            <Row label="Shared each week" value={rsWhole(data.flock.perWeek)} />
            <Row label="Counted so far" value={rsWhole(data.flock.countedSoFar)} />
            <Row label="Still to count" value={rsWhole(data.flock.left)} />
          </div>
          <div className="mt-3">
            <p className="mb-1 text-xs text-gray-500">
              Paid back from sales: <b>{pctText(data.payback.percent)}</b>
              {data.payback.paidBack && <span className="ml-1 text-emerald-700">· fully paid back</span>}
            </p>
            <div className="h-2 overflow-hidden rounded bg-gray-100">
              <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, data.payback.percent ?? 0)}%` }} />
            </div>
          </div>
        </Card>
      </div>

      <Breakdown rows={data.breakdown} />
      <Incubations data={data} />
      <Trend data={data} />
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-dashed border-gray-100 pb-1.5 last:border-0">
      <span className="text-gray-600">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
}

function Breakdown({ rows }: { rows: HatcheryChickCost["breakdown"] }) {
  if (rows.length === 0) return null;
  return (
    <Card title="Where the money goes" sub="Whole batch, rearing and laying">
      <div className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.group} className="text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-gray-700">
                {row.group}
                {row.names.length > 0 && <span className="text-xs text-gray-400"> · {row.names.slice(0, 3).map((n) => n.name).join(", ")}</span>}
              </span>
              <span className="font-medium">
                {rsWhole(row.cost)} <span className="text-xs text-gray-400">{pctText(row.percent)}</span>
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded bg-gray-100">
              <div className={`h-full ${GROUP_COLOR[row.group] ?? "bg-gray-400"}`} style={{ width: `${Math.min(100, row.percent ?? 0)}%` }} />
            </div>
            {row.rearing > 0 && row.running > 0 && (
              <p className="mt-0.5 text-[11px] text-gray-400">
                Rearing {rsWhole(row.rearing)} · Laying {rsWhole(row.running)}
              </p>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Incubations({ data }: { data: ChickCostLaying }) {
  if (data.incubations.length === 0) {
    return (
      <Card title="Each incubation">
        <p className="text-sm text-gray-500">No eggs set from this batch yet.</p>
      </Card>
    );
  }
  return (
    <Card title="Each incubation" sub="Cost of eggs set, and cost per A + B chick">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-gray-500">
              <th className="py-2 pr-2 font-medium">Incubation</th>
              <th className="py-2 pr-2 text-right font-medium">Eggs set</th>
              <th className="py-2 pr-2 text-right font-medium">Cost per egg</th>
              <th className="py-2 pr-2 text-right font-medium">A + B chicks</th>
              <th className="py-2 pr-2 text-right font-medium">Cost per chick</th>
              <th className="py-2 pr-2 text-right font-medium">Sale price</th>
              <th className="py-2 text-right font-medium">Made per chick</th>
            </tr>
          </thead>
          <tbody>
            {data.incubations.map((row) => (
              <tr key={row.id} className="border-b last:border-0">
                <td className="py-2 pr-2">
                  <Link href={`/hatchery/dashboard/incubations/${row.id}`} className="font-medium text-emerald-700 hover:underline">
                    {row.code}
                  </Link>
                  <p className="text-[11px] text-gray-500">
                    <DateDisplay date={row.setDate} /> · {STAGE[row.stage] ?? row.stage}
                  </p>
                </td>
                <td className="py-2 pr-2 text-right">{count(row.eggsSet)}</td>
                <td className="py-2 pr-2 text-right">{rs(row.hatchingEggCostFull)}</td>
                <td className="py-2 pr-2 text-right">{row.hatched ? count(row.chicksAB) : "—"}</td>
                <td className="py-2 pr-2 text-right font-medium">{row.hatched ? rs(row.costPerChickFull) : <span className="text-xs text-gray-400">Not hatched</span>}</td>
                <td className="py-2 pr-2 text-right">{rs(row.avgSalePrice)}</td>
                <td className={`py-2 text-right font-medium ${row.marginPerChick == null ? "" : row.marginPerChick >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                  {rs(row.marginPerChick)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const trendChart = {
  costPerEggFull: { label: "Cost per egg", color: "#d97706" },
  layPercent: { label: "Lay %", color: "#16a34a" },
} satisfies ChartConfig;

function Trend({ data }: { data: ChickCostLaying }) {
  const [kind, setKind] = useState<"monthly" | "weekly">("monthly");
  const rows = data.trend[kind];
  const chartRows = useMemo(
    () => rows.map((r) => ({ ...r, name: kind === "weekly" ? `W${r.week}` : monthName(r.from) })),
    [rows, kind],
  );
  return (
    <Card
      title="Trend"
      sub="Cost per egg (full) and lay %"
      right={
        <SegmentedToggle
          value={kind}
          onChange={setKind}
          options={[
            { key: "monthly" as const, label: "Month" },
            { key: "weekly" as const, label: "Week" },
          ]}
        />
      }
    >
      {rows.length >= 2 && (
        <div className="overflow-x-auto">
          <div style={{ minWidth: Math.max(320, rows.length * 48) }}>
            <ChartContainer config={trendChart} className="h-[220px] w-full">
              <ComposedChart data={chartRows} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} minTickGap={8} />
                <YAxis yAxisId="rs" tickLine={false} axisLine={false} width={44} />
                <YAxis yAxisId="pct" orientation="right" tickLine={false} axisLine={false} width={36} domain={[0, 100]} unit="%" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar isAnimationActive={false} yAxisId="rs" dataKey="costPerEggFull" fill="var(--color-costPerEggFull)" radius={[3, 3, 0, 0]} />
                <Line isAnimationActive={false} yAxisId="pct" dataKey="layPercent" stroke="var(--color-layPercent)" strokeWidth={2} dot={false} connectNulls />
              </ComposedChart>
            </ChartContainer>
          </div>
        </div>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-gray-500">
              <th className="py-2 pr-2 font-medium">{kind === "weekly" ? "Week" : "Month"}</th>
              <th className="py-2 pr-2 text-right font-medium">Eggs</th>
              <th className="py-2 pr-2 text-right font-medium">Lay %</th>
              <th className="py-2 pr-2 text-right font-medium">Cost per egg</th>
              <th className="py-2 text-right font-medium">Cost per chick</th>
            </tr>
          </thead>
          <tbody>
            {[...rows].reverse().map((r) => (
              <tr key={r.from} className="border-b last:border-0">
                <td className="py-2 pr-2">
                  {kind === "weekly" ? r.label : monthLabel(r.from)}
                  {r.partial && <span className="ml-1 text-[11px] text-gray-400">so far</span>}
                </td>
                <td className="py-2 pr-2 text-right">{count(r.eggs)}</td>
                <td className="py-2 pr-2 text-right">{pctText(r.layPercent)}</td>
                <td className="py-2 pr-2 text-right">{rs(r.costPerEggFull)}</td>
                <td className="py-2 text-right">{rs(r.costPerChickFull)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function HowWeCount() {
  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-700">
      <summary className="cursor-pointer font-semibold text-gray-900">How we count</summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5">
        <li>Laying starts on the first day you entered eggs.</li>
        <li>Parent birds and everything spent before laying is the flock cost. It is shared evenly over the laying weeks until the sell age, minus what the spent birds will sell for.</li>
        <li>Every egg (hatchable, table or cracked) gets the same cost. A day with no eggs passes its cost to the next egg day.</li>
        <li>Eggs set in an incubation get the cost per egg of the 7 days before setting.</li>
        <li>Cost per chick = cost of eggs set, minus money from cull chicks, divided by grade A + B chicks.</li>
        <li>Running numbers leave out the parent birds and rearing. Full numbers include their share.</li>
        <li>Incubations still running are not counted until their hatch result is saved.</li>
        <li>When the batch is closed, we count again with the real laying weeks and the real spent-bird sales. That is the final number.</li>
        <li>Hatchery electricity, labour and boxes are only counted if you add them as batch costs.</li>
      </ul>
    </details>
  );
}
