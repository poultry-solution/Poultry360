"use client";

import { useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Pencil, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { Badge } from "@/common/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/common/components/ui/tabs";
import { DateDisplay } from "@/common/components/ui/date-display";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/common/components/ui/dialog";
import { Input } from "@/common/components/ui/input";
import { Label } from "@/common/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/common/components/ui/select";
import { toast } from "sonner";
import { useI18n } from "@/i18n/useI18n";
import { RemindMeButton } from "@/components/reminders/RemindMeButton";
import { StatTile, rupees } from "@/components/dashboard/StatsCards";
import { LedgerPagination } from "@/common/components/ui/ledger-pagination";
import {
  useGetCustomer,
  useGetSalePayments,
  useGetSales,
  useSetCustomerOpeningBalance,
} from "@/fetchers/sale/saleQueries";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { toNepalDayAd } from "@/common/lib/nepali-date";

const LEDGER_PAGE_LIMIT = 10;

export default function PartyDetailsPage() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useParams();
  const partyId = params.partyId as string;

  const [activeTab, setActiveTab] = useState<"sales" | "payments" | "opening">("sales");
  const [salesPage, setSalesPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);
  const [isEditOpeningOpen, setIsEditOpeningOpen] = useState(false);
  const [openingAmount, setOpeningAmount] = useState("");
  const [openingDirection, setOpeningDirection] = useState<"OWED" | "ADVANCE">("OWED");
  const [openingNotes, setOpeningNotes] = useState("");

  const { data: partyDetail, isLoading: partyLoading } = useGetCustomer(partyId, {
    enabled: !!partyId,
  });
  const party = partyDetail?.data;

  const { data: salesResponse, isLoading: salesLoading } = useGetSales(
    { customerId: partyId, page: salesPage, limit: LEDGER_PAGE_LIMIT },
    { enabled: !!partyId }
  );
  const sales = salesResponse?.data ?? [];

  const { data: paymentsResponse, isLoading: paymentsLoading } = useGetSalePayments(
    { customerId: partyId, page: paymentsPage, limit: LEDGER_PAGE_LIMIT },
    { enabled: !!partyId }
  );
  const payments = paymentsResponse?.data ?? [];

  const setOpeningBalance = useSetCustomerOpeningBalance();

  const formatCurrency = (amount: number) => rupees(amount);

  const openingSnapshot = party?.openingBalance;
  const openingHistory = Array.isArray(party?.openingBalanceHistory)
    ? party.openingBalanceHistory
    : [];

  const openEditOpening = () => {
    const amt = Number(openingSnapshot?.amount ?? 0);
    setOpeningDirection(amt < 0 ? "ADVANCE" : "OWED");
    setOpeningAmount(String(Math.abs(amt || 0)));
    setOpeningNotes(openingSnapshot?.notes ?? "");
    setIsEditOpeningOpen(true);
  };

  const saveOpening = async () => {
    const amt = Number(openingAmount || 0);
    if (!Number.isFinite(amt) || amt < 0) {
      toast.error("Opening balance must be a non-negative number");
      return;
    }
    const signed = amt === 0 ? 0 : openingDirection === "ADVANCE" ? -amt : amt;
    try {
      await setOpeningBalance.mutateAsync({
        customerId: partyId,
        openingBalance: signed,
        notes: openingNotes.trim() || undefined,
      });
      toast.success("Opening balance updated");
      setIsEditOpeningOpen(false);
    } catch (e: any) {
      toast.error(e?.response?.data?.message || "Failed to update opening balance");
    }
  };

  const balance = Number(party?.balance || 0);
  const openingAmountNow = Number(openingSnapshot?.amount ?? 0);

  // Totals come from the server and count every sale and payment, not just this page.
  const totals = useMemo(
    () => ({
      totalSales: Number(salesResponse?.summary?.totalAmount ?? 0),
      salesCount: Number(salesResponse?.summary?.totalCount ?? salesResponse?.pagination?.total ?? 0),
      totalPayments: Number(paymentsResponse?.summary?.totalAmount ?? 0),
      paymentsCount: Number(paymentsResponse?.summary?.totalCount ?? paymentsResponse?.pagination?.total ?? 0),
    }),
    [salesResponse, paymentsResponse]
  );

  const downloadStatement = async (range: { startDate?: string; endDate?: string }) => {
    const [allSales, allPayments] = await Promise.all([
      fetchAllPages(async (page, limit) => {
        const { data } = await axiosInstance.get("/sales", { params: { customerId: partyId, page, limit, ...range } });
        return { rows: data.data || [], totalPages: data.pagination?.totalPages };
      }),
      fetchAllPages(async (page, limit) => {
        const { data } = await axiosInstance.get("/sales/payments", { params: { customerId: partyId, page, limit, ...range } });
        return { rows: data.data || [], totalPages: data.pagination?.totalPages };
      }),
    ]);
    const salesRows = allSales.map((sale: any) => ({ date: sale.date, type: "Sale", amount: Number(sale.amount || sale.totalAmount || 0), note: sale.description || "" }));
    const paymentRows = allPayments.map((payment: any) => ({ date: payment.date, type: "Payment", amount: Number(payment.amount || 0), note: payment.description || "" }));
    const columns = [
        { label: "Date", value: (row: any) => toNepalDayAd(row.date) },
        { label: "Type", value: (row: any) => row.type },
        { label: "Amount", value: (row: any) => row.amount.toFixed(2) },
        { label: "Note", value: (row: any) => row.note },
      ];
    return {
      sections: [
        { title: "Sales", columns, rows: salesRows },
        { title: "Payments", columns, rows: paymentRows },
      ],
      summary: [{ label: "Current balance", value: `Rs ${Number(party.balance || 0).toFixed(2)}` }, { label: "Sales", value: `Rs ${allSales.reduce((sum: number, sale: any) => sum + Number(sale.amount || sale.totalAmount || 0), 0).toFixed(2)}` }, { label: "Payments", value: `Rs ${allPayments.reduce((sum: number, payment: any) => sum + Number(payment.amount || 0), 0).toFixed(2)}` }],
    };
  };

  if (partyLoading) {
    return (
      <div className="py-10 flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
        <span className="ml-2 text-sm text-muted-foreground">Loading...</span>
      </div>
    );
  }

  if (!party) {
    return (
      <div className="py-10 space-y-3">
        <Button variant="ghost" onClick={() => router.push("/farmer/dashboard/sales-ledger")}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back
        </Button>
        <p className="text-sm text-muted-foreground">Party not found.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1">
          <Button variant="ghost" size="sm" onClick={() => router.push("/farmer/dashboard/sales-ledger")}>
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Sales ledger
          </Button>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{party.name}</h1>
          <div className="text-sm text-muted-foreground flex gap-2 flex-wrap">
            {party.phone ? <span>{party.phone}</span> : null}
            {party.category ? (
              <Badge variant="outline">{party.category}</Badge>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BusinessDownloadDialog title={`${party.name} statement`} fileName={`${party.name}-statement`} getData={downloadStatement} />
          <RemindMeButton
            module="farmer"
            link={{ farmerCustomerId: partyId }}
            linkName={party.name}
            defaultTitle={t("farmer.dashboard.reminder.collectFrom", { name: party.name })}
            className="h-9"
          />
        </div>
      </div>

      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: "Balance",
            icon: Wallet,
            value: formatCurrency(Math.abs(balance)),
            valueClass: balance > 0 ? "text-red-600" : "text-green-600",
            sub: balance > 0 ? "Party owes you" : balance < 0 ? "You owe party (advance)" : "Settled",
          }}
        />
        <StatTile
          tile={{
            label: "Total sales",
            icon: TrendingUp,
            iconClass: "text-blue-600",
            value: formatCurrency(totals.totalSales),
            loading: salesLoading,
            sub: `${totals.salesCount} sale(s)`,
          }}
        />
        <StatTile
          tile={{
            label: "Total received",
            icon: TrendingDown,
            iconClass: "text-green-600",
            value: formatCurrency(totals.totalPayments),
            loading: paymentsLoading,
            sub: `${totals.paymentsCount} payment(s)`,
          }}
        />
        <StatTile
          tile={{
            label: "Opening balance",
            icon: Pencil,
            iconClass: "text-primary",
            value: formatCurrency(Math.abs(openingAmountNow)),
            sub:
              openingAmountNow > 0
                ? "Party owed you · tap to change"
                : openingAmountNow < 0
                  ? "Advance · tap to change"
                  : "Not set · tap to set",
            onClick: openEditOpening,
          }}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Party statement</CardTitle>
          <CardDescription>Sales, payments and opening balance changes</CardDescription>
        </CardHeader>
        <CardContent>
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)}>
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="sales">Sales ({totals.salesCount})</TabsTrigger>
              <TabsTrigger value="payments">Payments ({totals.paymentsCount})</TabsTrigger>
              <TabsTrigger value="opening">Opening ({openingHistory.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="sales" className="mt-4">
              {salesLoading ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span className="ml-2 text-sm text-muted-foreground">Loading sales...</span>
                </div>
              ) : sales.length === 0 ? (
                <div className="text-sm text-muted-foreground">No sales for this party yet.</div>
              ) : (
                <div className="space-y-2">
                  {sales.map((s: any) => (
                    <div key={s.id} className="flex items-start justify-between gap-3 border rounded-md p-3">
                      <div className="space-y-1">
                        <div className="text-sm font-medium flex gap-2 flex-wrap items-center">
                          <span>{s.itemType || "Sale"}</span>
                          {s.isCredit ? (
                            <Badge variant="secondary" className="text-xs">Credit</Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs">Cash</Badge>
                          )}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          <DateDisplay date={s.date} format="long" />
                        </div>
                        {s.description ? (
                          <div className="text-xs text-muted-foreground">{s.description}</div>
                        ) : null}
                      </div>
                      <div className="text-sm font-semibold text-right text-red-600">
                        +{formatCurrency(Number(s.amount))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <LedgerPagination
                page={salesPage}
                totalPages={Number(salesResponse?.pagination?.totalPages || 1)}
                totalRows={totals.salesCount}
                pageLimit={LEDGER_PAGE_LIMIT}
                onPageChange={setSalesPage}
                loading={salesLoading}
                className="mt-2"
              />
            </TabsContent>

            <TabsContent value="payments" className="mt-4">
              {paymentsLoading ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span className="ml-2 text-sm text-muted-foreground">Loading payments...</span>
                </div>
              ) : payments.length === 0 ? (
                <div className="text-sm text-muted-foreground">No payments recorded yet.</div>
              ) : (
                <div className="space-y-2">
                  {payments.map((p: any) => (
                    <div
                      key={p.id}
                      className={`flex items-start justify-between gap-3 border rounded-md p-3 ${p.deletedAt ? "opacity-60" : ""}`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-md bg-green-50">
                          <Wallet className="h-4 w-4 text-green-700" />
                        </div>
                        <div className="space-y-1">
                          <div className="text-sm font-medium flex gap-2 items-center flex-wrap">
                            <span>{p.description || "Payment"}</span>
                            {p.reference ? <Badge variant="outline" className="text-xs">{p.reference}</Badge> : null}
                            {/* Deleted payments stay listed but are not counted in Total received. */}
                            {p.deletedAt ? <Badge variant="secondary" className="text-xs">Deleted</Badge> : null}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            <DateDisplay date={p.date} format="long" />
                          </div>
                        </div>
                      </div>
                      <div className={`text-sm font-semibold text-right ${p.deletedAt ? "text-gray-400 line-through" : "text-green-700"}`}>
                        -{formatCurrency(Number(p.amount))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <LedgerPagination
                page={paymentsPage}
                totalPages={Number(paymentsResponse?.pagination?.totalPages || 1)}
                totalRows={totals.paymentsCount}
                pageLimit={LEDGER_PAGE_LIMIT}
                onPageChange={setPaymentsPage}
                loading={paymentsLoading}
                className="mt-2"
              />
            </TabsContent>

            <TabsContent value="opening" className="mt-4">
              {openingHistory.length === 0 ? (
                <div className="text-sm text-muted-foreground">No opening balance changes yet.</div>
              ) : (
                <div className="space-y-2">
                  {openingHistory.map((h: any) => (
                    <div key={h.id} className="flex items-start justify-between gap-3 border rounded-md p-3">
                      <div className="text-xs text-muted-foreground">
                        <div><DateDisplay date={h.date} format="long" /></div>
                        {h.notes ? <div className="mt-1">{h.notes}</div> : null}
                      </div>
                      <div className={Number(h.amount) >= 0 ? "text-red-600 font-medium" : "text-green-600 font-medium"}>
                        {Number(h.amount) >= 0 ? "+" : "-"}
                        {formatCurrency(Math.abs(Number(h.amount)))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={isEditOpeningOpen} onOpenChange={setIsEditOpeningOpen}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader>
            <DialogTitle>Edit opening balance</DialogTitle>
            <DialogDescription>
              This will create a new opening balance entry (history preserved) and update the running balance.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-2">
                <Label>Amount</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={openingAmount}
                  onChange={(e) => setOpeningAmount(e.target.value)}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-2">
                <Label>Direction</Label>
                <Select
                  value={openingDirection}
                  onValueChange={(v) => setOpeningDirection(v as any)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("common.select") || "Select"} />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    <SelectItem value="OWED">Party owes me</SelectItem>
                    <SelectItem value="ADVANCE">I owe party (credit/advance)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Notes (optional)</Label>
              <Input
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                placeholder="Reason / notes"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEditOpeningOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveOpening} disabled={setOpeningBalance.isPending}>
              {setOpeningBalance.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                "Save"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
