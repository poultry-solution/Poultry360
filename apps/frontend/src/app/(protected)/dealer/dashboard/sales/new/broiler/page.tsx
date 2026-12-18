"use client";

/**
 * Broiler-sale entry — single dense table layout, feature-parity with /broiler.
 * Shares the exact same mutation + row payload shape (`BulkBroilerRow` /
 * `BulkBroilerRowInput`). Per-row controls (discount type, payment method,
 * custom invoice, mark paid) live in the ⋮ menu; the shared farmer/date and
 * optional purchase block sit above the table. Cashflow account picker, server
 * error mapping and sessionStorage draft are all wired in — losing EOD entries
 * to a refresh or an unexpected 400 is not acceptable for this page.
 */

import { useEffect, useMemo, useState, KeyboardEvent, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, Bird, CalendarDays, ChevronDown, ChevronRight,
  Coins, MoreVertical, Package, Plus, Scale, Trash2, TrendingUp, Users, Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { Label } from "@/common/components/ui/label";
import { AppLoadingScreen } from "@/common/components/ui/loading-screen";
import { NepaliDatePicker } from "@/common/components/ui/nepali-date-picker";
import { convertADtoBS, getNepalTodayAd } from "@/common/lib/nepali-date";
import { SearchableSelect } from "@/components/common/SearchableSelect";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/common/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import { useSearchableCustomerSelect } from "@/hooks/useSearchableCustomerSelect";
import { ACCOUNT_FEATURE_KEYS, useAccountFeature } from "@/fetchers/accountFeatureQueries";
import { useAuthStore, useIsViewOnly } from "@/common/store/store";
import { useGetCashflowAccountOptions } from "@/fetchers/dealer/dealerCashflowQueries";
import {
  BulkBroilerRowInput,
  useCreateBulkBroilerSales,
} from "@/fetchers/dealer/dealerSaleQueries";
import {
  BulkBroilerPurchase,
  BulkBroilerRow,
  BulkRowBuyer,
  derivePurchase,
  deriveRow,
  formatCurrency,
  hasPurchaseData,
  makeEmptyPurchase,
  makeEmptyRow,
  round2,
} from "./_components/types";

export default function NewBroilerTableSalePage() {
  const router = useRouter();
  const feature = useAccountFeature(ACCOUNT_FEATURE_KEYS.DEALER_BROILER_SALES_AND_SETTLEMENTS);

  useEffect(() => {
    if (!feature.isLoading && !feature.isEnabled) {
      router.replace("/dealer/dashboard/sales");
    }
  }, [feature.isEnabled, feature.isLoading, router]);

  if (feature.isLoading) return <AppLoadingScreen message="Loading..." />;
  if (!feature.isEnabled) return null;
  return <Content />;
}

// Draft survives refresh / tab close — EOD entry is slow, losing it is painful.
// Scoped by userId so swapping accounts in the same browser tab doesn't leak
// one dealer's draft into another's form.
const draftKeyFor = (userId: string | undefined) =>
  userId ? `dealer-broiler-table-draft-v1:${userId}` : null;

interface DraftPayload {
  sourceFarmerId: string;
  sourceFarmer: BulkRowBuyer | null;
  sharedDate: string;
  rows: BulkBroilerRow[];
  purchase: BulkBroilerPurchase;
}

function readDraft(key: string | null): DraftPayload | null {
  if (!key || typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.rows)) return null;
    return parsed as DraftPayload;
  } catch {
    return null;
  }
}

function writeDraft(key: string | null, payload: DraftPayload): void {
  if (!key || typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Quota / disabled sessionStorage — best-effort only.
  }
}

function clearDraft(key: string | null): void {
  if (!key || typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Ignore.
  }
}

function Content() {
  const router = useRouter();
  const bulkCreate = useCreateBulkBroilerSales();
  const userId = useAuthStore((state) => state.user?.id);
  const isViewOnly = useIsViewOnly();
  const draftKey = draftKeyFor(userId);
  const initial = useMemo(() => readDraft(draftKey), [draftKey]);

  const [sourceFarmerId, setSourceFarmerId] = useState(initial?.sourceFarmerId ?? "");
  const [sourceFarmer, setSourceFarmer] = useState<BulkRowBuyer | null>(initial?.sourceFarmer ?? null);
  const [sharedDate, setSharedDate] = useState(initial?.sharedDate || getNepalTodayAd());
  const [rows, setRows] = useState<BulkBroilerRow[]>(
    () => (initial?.rows && initial.rows.length > 0 ? initial.rows : [makeEmptyRow()])
  );
  const [purchase, setPurchase] = useState<BulkBroilerPurchase>(
    () => initial?.purchase ?? makeEmptyPurchase()
  );
  const [attemptedSave, setAttemptedSave] = useState(false);
  const addRowBtnRef = useRef<HTMLButtonElement>(null);

  // Account choice happens per-row via the ⋮ menu. Default for every row is
  // Cash (the backend falls back to the owner's Cash account when a row has
  // no accountId). We still fetch the account list to populate the per-row
  // picker — hiding it when the dealer has <2 usable accounts.
  const accountsQ = useGetCashflowAccountOptions();
  const cashflowAccounts = accountsQ.data ?? [];

  // Server-reported errors, keyed by rowId so reorders/removals keep the
  // mapping correct. Cleared per-row on any edit so the red doesn't linger.
  const [serverRowErrors, setServerRowErrors] = useState<Record<string, string[]>>({});
  const [serverPurchaseErrors, setServerPurchaseErrors] = useState<string[]>([]);

  const sourceSelect = useSearchableCustomerSelect();
  const buyerSelect = useSearchableCustomerSelect();

  // Persist draft on every form-state change.
  useEffect(() => {
    writeDraft(draftKey, { sourceFarmerId, sourceFarmer, sharedDate, rows, purchase });
  }, [draftKey, sourceFarmerId, sourceFarmer, sharedDate, rows, purchase]);

  const derived = useMemo(
    () => rows.map((r) => deriveRow(r, sourceFarmerId)),
    [rows, sourceFarmerId],
  );
  const purchaseDerived = useMemo(() => derivePurchase(purchase), [purchase]);
  const anyRowErrors = derived.some((d) => d.errors.length > 0);
  const canSave =
    !!sourceFarmerId && rows.length > 0 && !anyRowErrors && purchaseDerived.errors.length === 0;
  const saving = bulkCreate.isPending;

  const totals = useMemo(() => {
    const revenue = derived.reduce((s, d) => s + d.lineTotal, 0);
    const paid = rows.reduce((s, r) => s + r.paidAmount, 0);
    const weight = rows.reduce((s, r) => s + r.weightKg, 0);
    const birds = rows.reduce((s, r) => s + (r.broilerCount ?? 0), 0);
    const profit = purchaseDerived.hasData && purchase.totalCost > 0
      ? round2(revenue - purchase.totalCost)
      : null;
    return { revenue, paid, due: Math.max(0, revenue - paid), weight, birds, profit };
  }, [derived, rows, purchase, purchaseDerived]);

  const changePurchase = (patch: Partial<BulkBroilerPurchase>) => {
    setPurchase((prev) => {
      const next = { ...prev, ...patch };
      if (!next.totalCostTouched &&
        !Object.prototype.hasOwnProperty.call(patch, "totalCost") &&
        !Object.prototype.hasOwnProperty.call(patch, "totalCostTouched")) {
        if (next.weightKg > 0 && next.ratePerKg > 0) {
          next.totalCost = round2(next.weightKg * next.ratePerKg);
        }
      }
      return next;
    });
    if (serverPurchaseErrors.length > 0) setServerPurchaseErrors([]);
  };

  const clearRowServerErrors = (id: string) => {
    setServerRowErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const changeRow = (id: string, patch: Partial<BulkBroilerRow>) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
    clearRowServerErrors(id);
  };

  const addRow = () => setRows((prev) => [...prev, makeEmptyRow()]);
  // If it's the last remaining row the user still gets a reset — the table
  // can never be row-less, but "clear" is the obvious intent of hitting trash.
  const removeRow = (id: string) => {
    setRows((prev) => {
      if (prev.length <= 1) return [makeEmptyRow()];
      return prev.filter((r) => r.id !== id);
    });
    clearRowServerErrors(id);
  };

  const handleSourceChange = (value: string, opt?: any) => {
    const data: any = opt?.data || null;
    setSourceFarmerId(value);
    setSourceFarmer(
      data ? { id: data.id, name: data.name, phone: data.phone ?? null, address: data.address ?? null } : null,
    );
  };

  const handleBuyerChange = (rowId: string, value: string, opt?: any) => {
    const data: any = opt?.data || null;
    const buyer: BulkRowBuyer | null = data
      ? { id: data.id, name: data.name, phone: data.phone ?? null, address: data.address ?? null }
      : null;
    changeRow(rowId, { buyerId: value, buyer });
  };

  const buildPayload = (): BulkBroilerRowInput[] =>
    rows.map((r) => ({
      buyerId: r.buyerId,
      weightKg: r.weightKg,
      broilerCount: r.broilerCount,
      ratePerKg: r.ratePerKg,
      discount: r.discountValue > 0
        ? { type: r.discountType, value: r.discountValue }
        : null,
      paidAmount: r.paidAmount,
      paymentMethod: r.paymentMethod,
      // Per-row override of the batch account. Backend treats `undefined` as
      // "use batch default".
      accountId: r.accountId ?? undefined,
      notes: undefined,
      // Only send custom invoice when the dealer typed one; otherwise let the
      // backend auto-generate. Entered per-row via the ⋮ menu.
      invoiceNumber: r.invoiceNumber.trim() || undefined,
      date: sharedDate,
    }));

  const handleSave = async () => {
    if (isViewOnly) return;
    if (!canSave) {
      setAttemptedSave(true);
      toast.error("Fix the highlighted rows before saving.");
      return;
    }
    // Server returns per-row errors indexed by position; we remap to rowIds so
    // row reorders/removals between save and error-display stay consistent.
    const indexToId = rows.map((r) => r.id);
    try {
      setServerRowErrors({});
      setServerPurchaseErrors([]);
      await bulkCreate.mutateAsync({
        sourceFarmerId,
        rows: buildPayload(),
        // No batch-level account — each row either carries its own override
        // or relies on the backend Cash default.
        ...(hasPurchaseData(purchase)
          ? {
              purchase: {
                weightKg: purchase.weightKg,
                ratePerKg: purchase.ratePerKg,
                totalCost: purchase.totalCost,
                broilerCount: purchase.broilerCount,
                notes: purchase.notes.trim() || undefined,
              },
            }
          : {}),
      });
      // Only clear the draft after a confirmed success. Every error path below
      // leaves rows / purchase / accountId untouched so the dealer's entries
      // survive to retry.
      clearDraft(draftKey);
      toast.success(`Saved ${rows.length} broiler sale${rows.length === 1 ? "" : "s"}`);
      router.push("/dealer/dashboard/sales");
    } catch (err: any) {
      const resp = err?.response?.data;
      const code = resp?.code;
      const status = err?.response?.status;

      if (code === "ACCOUNT_FEATURE_DISABLED") {
        toast.error("Broiler sales were turned off for this account.");
        router.replace("/dealer/dashboard/sales");
        return;
      }

      if (status === 400 && (resp?.errors?.rows || resp?.errors?.purchase)) {
        if (resp.errors.rows) {
          const mapped: Record<string, string[]> = {};
          for (const [i, msgs] of Object.entries(resp.errors.rows)) {
            const rowId = indexToId[Number(i)];
            if (rowId && Array.isArray(msgs)) mapped[rowId] = msgs as string[];
          }
          setServerRowErrors(mapped);
        }
        if (Array.isArray(resp.errors.purchase)) {
          setServerPurchaseErrors(resp.errors.purchase as string[]);
        }
        setAttemptedSave(true);
        toast.error(resp.message || "Fix the highlighted fields — your entries are kept.");
        return;
      }

      if (code === "INVOICE_CONFLICT") {
        toast.error(`${resp.message || "Invoice number conflict."} Your entries are kept.`);
        return;
      }

      if (code === "SERIALIZATION_FAILURE") {
        toast.error(`${resp.message || "Please try again."} Your entries are kept.`);
        return;
      }

      toast.error(
        `${resp?.message || err?.message || "Failed to save broiler sales."} Your entries are kept — fix and retry.`,
      );
    }
  };

  // Enter in the last input of a row → add a new row and focus it.
  const onCellKeyDown = (e: KeyboardEvent<HTMLInputElement>, rowIdx: number, colIdx: number, lastCol: number) => {
    if (e.key === "Enter" && colIdx === lastCol && rowIdx === rows.length - 1) {
      e.preventDefault();
      addRow();
    }
  };

  const showErrors = attemptedSave;

  return (
    <div className="flex min-h-full flex-col gap-3 px-2 py-3 md:px-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/dealer/dashboard/sales">
            <Button variant="ghost" size="icon" className="h-9 w-9">
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl font-semibold leading-tight md:text-2xl">New broiler sales</h1>
            <p className="text-xs text-muted-foreground">
              Table entry · Experimental
            </p>
          </div>
        </div>
      </div>

      {/* Shared controls — stacked on mobile; farmer gets 2/3, date 1/3 on desktop */}
      <div className="grid grid-cols-1 gap-3 rounded-lg border bg-gradient-to-br from-amber-50/60 to-white p-3 md:grid-cols-[2fr_1fr]">
        <Field
          icon={<Bird className="h-3.5 w-3.5" />}
          label="Source farmer (whose birds are these)"
          error={!sourceFarmerId && showErrors ? "Required" : undefined}
        >
          <SearchableSelect
            value={sourceFarmerId}
            onValueChange={handleSourceChange}
            options={sourceSelect.options}
            isLoading={sourceSelect.isLoading}
            onSearch={sourceSelect.onSearch}
            placeholder="Search farmer…"
            displayValue={sourceFarmer?.name}
            className={!sourceFarmerId && showErrors ? "border-red-400" : ""}
          />
        </Field>
        <Field icon={<CalendarDays className="h-3.5 w-3.5" />} label="Sale date">
          <NepaliDatePicker
            defaultDate={convertADtoBS(sharedDate)}
            onChange={({ adDate }) => setSharedDate(adDate.split("T")[0])}
            className="w-full rounded-md border border-input"
            theme="light"
            language="en"
          />
        </Field>
      </div>

      {!sourceFarmerId ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-amber-200 bg-amber-50/40 p-8 text-center">
          <Bird className="h-8 w-8 text-amber-600" />
          <div className="mt-2 text-base font-medium">Pick a source farmer above</div>
          <p className="mt-1 max-w-xs text-sm text-muted-foreground">
            Every broiler sale needs to know whose birds they are — select the farmer to start recording sales.
          </p>
        </div>
      ) : (
      <>
      {/* Purchase (optional) — what the dealer paid the farmer; drives rough profit */}
      <PurchaseBlock
        purchase={purchase}
        derived={purchaseDerived}
        serverErrors={serverPurchaseErrors}
        showErrors={showErrors}
        onChange={changePurchase}
        profit={totals.profit}
        revenue={totals.revenue}
      />

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border bg-white shadow-sm">
        <table className="w-full min-w-[1080px] table-fixed text-base">
          <thead className="bg-gradient-to-b from-slate-100 to-slate-50 text-xs font-semibold uppercase tracking-wide text-foreground">
            <tr>
              <th className="w-10 px-2 py-2 text-left">#</th>
              <th className="w-[160px] px-2 py-2 text-left">Buyer</th>
              <th className="w-24 px-2 py-2 text-right">Birds</th>
              <th className="w-28 px-2 py-2 text-right">Weight (kg)</th>
              <th className="w-28 px-2 py-2 text-right">Rate (रू)</th>
              <th className="w-24 px-2 py-2 text-right">Disc</th>
              <th className="w-32 px-2 py-2 text-right">Line total</th>
              <th className="w-28 px-2 py-2 text-right">Paid</th>
              <th className="w-28 px-2 py-2 text-right">Due</th>
              <th className="w-10 px-2 py-2" />
              <th className="w-10 px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, idx) => {
              const d = derived[idx];
              const srvErrs = serverRowErrors[r.id] || [];
              // Server errors always surface (they happened). Client errors
              // only after an attempted save, to avoid shouting at an in-flight
              // row.
              const clientErrs = showErrors ? d.errors : [];
              const invalid = clientErrs.length > 0 || srvErrs.length > 0;
              return (
                <tr key={r.id} className={invalid ? "bg-red-50" : "hover:bg-muted/20"}>
                  <td className="px-2 py-1 text-sm text-muted-foreground">{idx + 1}</td>
                  <td className="w-[160px] max-w-[160px] overflow-hidden px-2 py-1">
                    <SearchableSelect
                      value={r.buyerId}
                      onValueChange={(v, o) => handleBuyerChange(r.id, v, o)}
                      options={buyerSelect.options}
                      isLoading={buyerSelect.isLoading}
                      onSearch={buyerSelect.onSearch}
                      placeholder="Buyer…"
                      displayValue={r.buyer?.name}
                      className="w-full truncate"
                    />
                  </td>
                  <GridNumCell
                    value={r.broilerCount ?? ""}
                    onChange={(v) => changeRow(r.id, { broilerCount: v === "" ? null : Math.max(0, Math.round(Number(v))) })}
                    step={1}
                    placeholder=""
                    onKeyDown={(e) => onCellKeyDown(e, idx, 2, 7)}
                    disabled={!r.buyerId}
                  />
                  <GridNumCell
                    value={r.weightKg || ""}
                    onChange={(v) => changeRow(r.id, { weightKg: Number(v) || 0 })}
                    step={0.01}
                    onKeyDown={(e) => onCellKeyDown(e, idx, 3, 7)}
                    disabled={!r.buyerId}
                  />
                  <GridNumCell
                    value={r.ratePerKg || ""}
                    onChange={(v) => changeRow(r.id, { ratePerKg: Number(v) || 0 })}
                    step={0.01}
                    onKeyDown={(e) => onCellKeyDown(e, idx, 4, 7)}
                    disabled={!r.buyerId}
                  />
                  <td className="px-2 py-1">
                    <div className={`flex items-center rounded border border-input bg-background focus-within:ring-1 focus-within:ring-primary ${!r.buyerId ? "bg-muted/40 opacity-60" : ""}`}>
                      <input
                        inputMode="decimal"
                        step={0.1}
                        disabled={!r.buyerId}
                        className="w-full bg-transparent px-2 py-1 text-right text-base tabular-nums focus:outline-none disabled:cursor-not-allowed"
                        value={r.discountValue || ""}
                        placeholder={!r.buyerId ? "—" : "0"}
                        onChange={(e) => {
                          const raw = Number(e.target.value) || 0;
                          const capped = r.discountType === "PERCENT" ? Math.max(0, Math.min(100, raw)) : Math.max(0, raw);
                          changeRow(r.id, { discountValue: capped });
                        }}
                        onKeyDown={(e) => onCellKeyDown(e, idx, 5, 7)}
                      />
                      <span className="pr-2 text-[11px] font-medium text-muted-foreground">
                        {r.discountType === "PERCENT" ? "%" : "रू"}
                      </span>
                    </div>
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-1 text-right font-medium tabular-nums">
                    {d.lineTotal > 0 ? formatCurrency(d.lineTotal) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-2 py-1">
                    <input
                      inputMode="decimal"
                      disabled={!r.buyerId}
                      className="w-full rounded border border-input bg-background px-2 py-1 text-right text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:bg-muted/40 disabled:opacity-60"
                      value={r.paidAmount || ""}
                      placeholder={!r.buyerId ? "—" : "0"}
                      onChange={(e) => changeRow(r.id, { paidAmount: Number(e.target.value) || 0 })}
                      onKeyDown={(e) => onCellKeyDown(e, idx, 7, 7)}
                    />
                  </td>
                  <td className="overflow-hidden whitespace-nowrap px-2 py-1 text-right text-base tabular-nums text-orange-700">
                    {d.dueAmount > 0 ? formatCurrency(d.dueAmount) : <span className="text-muted-foreground">—</span>}
                  </td>
                  <td className="px-2 py-1 text-right">
                    <RowActionsMenu
                      row={r}
                      lineTotal={d.lineTotal}
                      disabled={!r.buyerId}
                      accounts={cashflowAccounts}
                      onMarkPaidFull={() => changeRow(r.id, { paidAmount: d.lineTotal })}
                      onSetDiscountType={(type) => {
                        // Cap existing value if switching to %; leave as-is for FLAT.
                        const nextValue = type === "PERCENT" ? Math.min(100, r.discountValue) : r.discountValue;
                        changeRow(r.id, { discountType: type, discountValue: nextValue });
                      }}
                      onSetInvoice={(invoiceNumber) => changeRow(r.id, { invoiceNumber })}
                      onSetAccountId={(id) => changeRow(r.id, { accountId: id })}
                    />
                  </td>
                  <td className="px-2 py-1 text-right">
                    <button
                      type="button"
                      className="rounded p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-700"
                      onClick={() => removeRow(r.id)}
                      title={rows.length <= 1 ? "Clear this row" : "Remove row"}
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={11} className="px-2 py-2">
                <button
                  ref={addRowBtnRef}
                  type="button"
                  onClick={addRow}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-muted-foreground/40 py-2 text-sm font-medium text-muted-foreground transition hover:border-foreground/60 hover:bg-muted/60 hover:text-foreground"
                >
                  <Plus className="h-3.5 w-3.5" /> Add buyer row
                  <span className="hidden text-muted-foreground/70 md:inline"> · or press Enter in the last cell</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Per-row errors (compact summary) — union of client-side derivation
          and anything the server rejected on the last attempt. */}
      {(() => {
        const anyServerRowErrors = Object.values(serverRowErrors).some((x) => x.length > 0);
        if (!showErrors && !anyServerRowErrors) return null;
        return (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <div className="font-medium">Fix these rows to save:</div>
            <ul className="mt-1 list-inside list-disc space-y-0.5">
              {rows.map((r, i) => {
                const client = showErrors ? derived[i].errors : [];
                const server = serverRowErrors[r.id] || [];
                const merged = [...client, ...server];
                if (merged.length === 0) return null;
                return (
                  <li key={r.id}>
                    Row {i + 1}: {merged.join(", ")}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })()}

      </>
      )}

      {/* Footer: totals + save.
          Mobile/small screens → sits at the end of the page content normally.
          md+ → sticks to the bottom of the viewport while scrolling. */}
      <div className="z-20 mt-auto -mx-2 rounded-t-lg border border-b-0 bg-gradient-to-br from-white to-slate-50 p-3 shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.08)] backdrop-blur supports-[backdrop-filter]:from-white/90 supports-[backdrop-filter]:to-slate-50/80 md:sticky md:bottom-0 md:-mx-4 md:p-4 lg:p-5">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-x-5">
          {/* Mobile: 3-col grid so chips stay equal-width (no "one chip alone" wrap).
              Rough profit spans all 3 columns as the bottom-line row.
              Desktop: inline flex-wrap. */}
          <div className="grid grid-cols-3 gap-x-3 gap-y-2 md:flex md:flex-wrap md:items-center md:gap-x-5 md:gap-y-1">
            <Stat icon={<Users className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Buyers" value={String(rows.length)} />
            <Stat icon={<Bird className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Birds" value={totals.birds > 0 ? String(totals.birds) : "—"} />
            <Stat icon={<Scale className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Weight" value={totals.weight > 0 ? `${totals.weight.toFixed(2)} kg` : "—"} />
            <Stat icon={<TrendingUp className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Revenue" value={formatCurrency(totals.revenue)} valueClass="font-semibold" />
            <Stat icon={<Coins className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Paid" value={formatCurrency(totals.paid)} valueClass="text-emerald-700" />
            <Stat icon={<Wallet className="h-3 w-3 md:h-3.5 md:w-3.5" />} label="Due" value={formatCurrency(totals.due)} valueClass="text-orange-700" />
            {totals.profit !== null && (
              <div className="col-span-3 md:col-auto">
                <Stat
                  icon={<TrendingUp className="h-3 w-3 md:h-3.5 md:w-3.5" />}
                  label={totals.profit >= 0 ? "Rough profit" : "Rough loss"}
                  value={formatCurrency(Math.abs(totals.profit))}
                  valueClass={totals.profit >= 0 ? "text-emerald-700 font-semibold" : "text-red-600 font-semibold"}
                />
              </div>
            )}
          </div>
          {/* Buttons: full-width stacked on mobile, larger inline on md+. */}
          <div className="flex items-center gap-2 md:ml-auto md:gap-3">
            <Button
              variant="outline"
              onClick={() => router.push("/dealer/dashboard/sales")}
              disabled={saving}
              className="flex-1 md:h-11 md:flex-initial md:px-6 md:text-base lg:h-12 lg:px-8 lg:text-lg"
            >
              Cancel
            </Button>
            <WriteButton
              onClick={handleSave}
              disabled={saving || (attemptedSave && !canSave)}
              className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700 md:h-11 md:flex-initial md:px-6 md:text-base lg:h-12 lg:px-8 lg:text-lg"
            >
              {saving ? "Saving…" : `Save ${rows.length} sale${rows.length === 1 ? "" : "s"}`}
            </WriteButton>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ icon, label, error, children }: { icon?: React.ReactNode; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2">
        <Label className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {icon}
          {label}
        </Label>
        {error && <span className="text-xs font-medium text-red-600">{error}</span>}
      </div>
      {children}
    </div>
  );
}

function PurchaseBlock({
  purchase,
  derived,
  serverErrors,
  showErrors,
  onChange,
  profit,
  revenue,
}: {
  purchase: BulkBroilerPurchase;
  derived: ReturnType<typeof derivePurchase>;
  serverErrors: string[];
  showErrors: boolean;
  onChange: (patch: Partial<BulkBroilerPurchase>) => void;
  profit: number | null;
  revenue: number;
}) {
  const filled = hasPurchaseData(purchase);
  const clientErrors = showErrors ? derived.errors : [];
  const errors = [...clientErrors, ...serverErrors];
  // Auto-open when the server flagged something — otherwise the user can't see
  // what to fix.
  const [open, setOpen] = useState(filled || serverErrors.length > 0);
  const roi = profit !== null && purchase.totalCost > 0
    ? Math.round((profit / purchase.totalCost) * 1000) / 10
    : null;
  return (
    <div className="rounded-lg border bg-gradient-to-br from-emerald-50/50 to-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
      >
        <div className="flex items-center gap-2">
          <div className="rounded-md bg-emerald-100 p-1.5 text-emerald-700">
            <Package className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">Purchase (optional)</div>
            <div className="text-xs text-muted-foreground">
              {filled
                ? `रू ${purchase.totalCost.toFixed(0)} for ${purchase.weightKg || 0} kg${purchase.broilerCount ? ` · ${purchase.broilerCount} birds` : ""}`
                : "What you paid the farmer for these birds — unlocks rough profit"}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {profit !== null && (
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${
                profit >= 0 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"
              }`}
            >
              {profit >= 0 ? "+" : "−"} रू {Math.abs(profit).toFixed(0)}
              {roi !== null && <span className="ml-1 font-normal opacity-80">· {roi}%</span>}
            </span>
          )}
          {open ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
        </div>
      </button>
      {open && (
        <div className="space-y-2 border-t bg-white/60 p-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Field label="Weight (kg)">
              <input
                inputMode="decimal"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary"
                value={purchase.weightKg || ""}
                placeholder="0"
                onChange={(e) => onChange({ weightKg: Number(e.target.value) || 0 })}
              />
            </Field>
            <Field label="Rate (रू/kg)">
              <input
                inputMode="decimal"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary"
                value={purchase.ratePerKg || ""}
                placeholder="0"
                onChange={(e) => onChange({ ratePerKg: Number(e.target.value) || 0 })}
              />
            </Field>
            <Field label="Total cost (रू)">
              <input
                inputMode="decimal"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary"
                value={purchase.totalCost || ""}
                placeholder="0"
                onChange={(e) => {
                  const raw = e.target.value;
                  onChange({ totalCost: Number(raw) || 0, totalCostTouched: raw.trim() !== "" });
                }}
              />
            </Field>
            <Field label="Birds (optional)">
              <input
                inputMode="numeric"
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary"
                value={purchase.broilerCount ?? ""}
                placeholder="—"
                onChange={(e) => {
                  const v = e.target.value.trim();
                  onChange({ broilerCount: v === "" ? null : Math.max(0, Math.round(Number(v))) });
                }}
              />
            </Field>
          </div>
          {filled && revenue > 0 && (
            <div className="rounded-md border bg-white px-3 py-1.5 text-xs text-muted-foreground">
              Revenue <span className="font-medium text-foreground">रू {revenue.toFixed(0)}</span>
              {" − "}
              Cost <span className="font-medium text-foreground">रू {purchase.totalCost.toFixed(0)}</span>
              {" = "}
              <span className={`font-semibold tabular-nums ${profit !== null && profit < 0 ? "text-red-600" : "text-emerald-700"}`}>
                रू {profit?.toFixed(0) ?? 0}
              </span>
            </div>
          )}
          {errors.length > 0 && (
            <div className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
              {errors.join(" · ")}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const ACCOUNT_DEFAULT_SENTINEL = "__DEFAULT_CASH__";

function RowActionsMenu({
  row,
  lineTotal,
  disabled,
  accounts,
  onMarkPaidFull,
  onSetDiscountType,
  onSetInvoice,
  onSetAccountId,
}: {
  row: BulkBroilerRow;
  lineTotal: number;
  disabled?: boolean;
  accounts: Array<{ id: string; name: string; type: "CASH" | "BANK"; archivedAt: string | null }>;
  onMarkPaidFull: () => void;
  onSetDiscountType: (type: BulkBroilerRow["discountType"]) => void;
  onSetInvoice: (invoiceNumber: string) => void;
  onSetAccountId: (id: string | null) => void;
}) {
  const hasInvoice = row.invoiceNumber.trim() !== "";
  // Row overrides the default (= Cash) when accountId is explicitly set.
  const hasAccountOverride = row.accountId !== null;
  // Only show the picker when there's actually something to pick between —
  // a dealer with a single Cash account has nothing to route to.
  const usableAccounts = accounts.filter((a) => a.archivedAt === null);
  const showAccountPicker = usableAccounts.length > 1;
  const chosenAccount = row.accountId
    ? usableAccounts.find((a) => a.id === row.accountId)
    : null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={`relative rounded p-1 hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${
            hasInvoice || hasAccountOverride ? "text-primary" : "text-muted-foreground"
          }`}
          title={
            disabled
              ? "Pick a buyer first"
              : hasAccountOverride
                ? `Paid into: ${chosenAccount?.name ?? "custom account"}`
                : hasInvoice
                  ? `Custom invoice: ${row.invoiceNumber}`
                  : "Row options"
          }
        >
          <MoreVertical className="h-3.5 w-3.5" />
          {hasAccountOverride && (
            <span className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-primary" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-3 text-base">
        <MenuSection label="Discount is">
          <SegmentedTwo
            value={row.discountType}
            onChange={onSetDiscountType}
            left={{ value: "PERCENT", label: "Percent %" }}
            right={{ value: "FLAT", label: "Flat रू" }}
          />
        </MenuSection>

        {showAccountPicker && (
          <MenuSection label="Paid into">
            <Select
              value={row.accountId ?? ACCOUNT_DEFAULT_SENTINEL}
              onValueChange={(v) =>
                onSetAccountId(v === ACCOUNT_DEFAULT_SENTINEL ? null : v)
              }
            >
              <SelectTrigger className="h-9 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ACCOUNT_DEFAULT_SENTINEL}>
                  <span className="text-muted-foreground">Cash (default)</span>
                </SelectItem>
                {usableAccounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                    <span className="ml-1 text-xs text-muted-foreground">
                      ({a.type === "BANK" ? "Bank" : "Cash"})
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1 text-xs text-muted-foreground">
              Only applies when Paid &gt; 0.
            </p>
          </MenuSection>
        )}

        <MenuSection label="Custom invoice no.">
          <input
            type="text"
            value={row.invoiceNumber}
            onChange={(e) => onSetInvoice(e.target.value)}
            placeholder="Leave blank to auto-generate"
            className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </MenuSection>

        <button
          type="button"
          onClick={onMarkPaidFull}
          disabled={lineTotal <= 0 || row.paidAmount === lineTotal}
          className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-40"
        >
          Mark paid in full
        </button>
      </PopoverContent>
    </Popover>
  );
}

function MenuSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      {children}
    </div>
  );
}

function SegmentedTwo<T extends string>({
  value,
  onChange,
  left,
  right,
}: {
  value: T;
  onChange: (v: T) => void;
  left: { value: T; label: string; icon?: React.ReactNode };
  right: { value: T; label: string; icon?: React.ReactNode };
}) {
  const btn = (opt: { value: T; label: string; icon?: React.ReactNode }) => (
    <button
      type="button"
      onClick={() => onChange(opt.value)}
      className={`flex items-center justify-center gap-1 rounded border px-2 py-1 text-sm ${
        value === opt.value
          ? "border-primary bg-primary/10 text-primary"
          : "border-input hover:bg-muted"
      }`}
    >
      {opt.icon} {opt.label}
    </button>
  );
  return <div className="grid grid-cols-2 gap-1">{btn(left)} {btn(right)}</div>;
}

function GridNumCell({ value, onChange, step, placeholder, onKeyDown, disabled }: {
  value: string | number;
  onChange: (v: string) => void;
  step?: number;
  placeholder?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  disabled?: boolean;
}) {
  return (
    <td className="px-2 py-1">
      <input
        inputMode="decimal"
        step={step}
        disabled={disabled}
        className="w-full rounded border border-input bg-background px-2 py-1 text-right text-base tabular-nums focus:outline-none focus:ring-1 focus:ring-primary disabled:cursor-not-allowed disabled:bg-muted/40 disabled:opacity-60"
        value={value}
        placeholder={disabled ? "—" : (placeholder ?? "0")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
    </td>
  );
}

function Stat({ icon, label, value, valueClass }: { icon?: React.ReactNode; label: string; value: string; valueClass?: string }) {
  return (
    <div className="min-w-0 overflow-hidden">
      <div className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-muted-foreground md:gap-1.5 md:text-xs">
        {icon}
        <span className="truncate">{label}</span>
      </div>
      <div className={`truncate tabular-nums text-base md:text-lg ${valueClass ?? ""}`} title={value}>
        {value}
      </div>
    </div>
  );
}
