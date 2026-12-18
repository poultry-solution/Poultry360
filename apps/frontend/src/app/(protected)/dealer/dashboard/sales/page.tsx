"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Eye, Calendar as CalendarIcon, User, Phone, Package, FileText, Trash2, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { DateDisplay } from "@/common/components/ui/date-display";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { Input } from "@/common/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/common/components/ui/dialog";
import { DataTable, Column } from "@/common/components/ui/data-table";
import { Badge } from "@/common/components/ui/badge";
import {
  useGetDealerSales,
  useGetDealerSaleById,
  useDeleteDealerSale,
  useGetSalesStatistics,
  type DealerSale,
} from "@/fetchers/dealer/dealerSaleQueries";
import { useI18n } from "@/i18n/useI18n";
import { DealerSaleBill } from "@/app/(protected)/dealer/dashboard/sales/_components/DealerSaleBill";
import { useAuthStore } from "@/common/store/store";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { convertADtoBS } from "@/common/lib/nepali-date";
import { formatPaymentMethod } from "@/common/lib/paymentMethod";

/** BS "YYYY-MM-DD" for the download date column, matching the on-screen BS table. */
const bsDay = (date: unknown): string => {
  try { return convertADtoBS(date as Date | string); } catch { return ""; }
};
import { DealerSalesTabs } from "@/components/dealer/sales/DealerSalesTabs";
import { NewSaleMenuButton } from "@/components/dealer/sales/NewSaleMenuButton";

export default function DealerSalesPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [billSaleId, setBillSaleId] = useState<string | null>(null);
  const user = useAuthStore((state) => state.user);
  const canViewFinancialSummaries = !user?.isStaff || user.permissions?.includes("DEALER_VIEW_FINANCIAL_SUMMARIES");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null);
  const [deleteSaleId, setDeleteSaleId] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState("");
  const deleteSaleMutation = useDeleteDealerSale();
  const { data: salesStatsData, isLoading: salesStatsLoading } = useGetSalesStatistics(undefined, { enabled: canViewFinancialSummaries });

  // Get sales
  const { data: salesData, isLoading } = useGetDealerSales(
    {
      page,
      limit: 10,
      search,
    },
    { enabled: true }
  );

  // Get selected sale details
  const { data: saleDetailData, isLoading: detailLoading } = useGetDealerSaleById(selectedSaleId || "");

  const sales: DealerSale[] = salesData?.data || [];
  const pagination = salesData?.pagination;
  const sale = saleDetailData?.data;
  const emptyTableMessage = t("dealer.sales.table.empty");
  const lifetimeSalesAmount = salesStatsData?.data?.totalRevenue || 0;

  const downloadSales = async (range: { startDate?: string; endDate?: string }) => {
    const rows = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/dealer/sales", {
        params: { page: downloadPage, limit, search: search || undefined, ...range },
      });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    return {
      columns: [
        { label: "Date", value: (row: any) => bsDay(row.date) },
        { label: "Invoice", value: (row: any) => row.invoiceNumber || row.id?.slice(0, 8) },
        { label: "Customer", value: (row: any) => row.customer?.name || row.manualCompany?.name || row.sourceFarmer?.name || "—" },
        { label: "Type", value: (row: any) => row.isSupplierSettlementSale ? "Supplier settlement" : row.isChickenSale ? "Broiler sale" : "Sale" },
        { label: "Total", value: (row: any) => Number(row.totalAmount || 0).toFixed(2) },
        { label: "Paid", value: (row: any) => Number(row.paidAmount || 0).toFixed(2) },
        { label: "Due", value: (row: any) => Number(row.dueAmount || 0).toFixed(2) },
        { label: "Note", value: (row: any) => row.notes || "" },
      ],
      rows,
      summary: [{ label: "Total sales", value: rows.length }, { label: "Sales value", value: `Rs ${(Math.round(rows.reduce((sum: number, row: any) => sum + Number(row.totalAmount || 0), 0) * 100) / 100).toFixed(2)}` }],
    };
  };

  const formatCurrency = (amount: number) => {
    return `रू ${amount.toFixed(2)}`;
  };

  // Derived values for the detail modal
  const totalAmount = sale ? Number(sale.totalAmount) : 0;
  const paidAmount = sale ? Number(sale.paidAmount) : 0;
  const hasDiscount = sale?.subtotalAmount != null && sale?.discount;
  const subtotalAmount = sale?.subtotalAmount != null ? Number(sale.subtotalAmount) : totalAmount;
  const discountLabel = sale?.discount
    ? sale.discount.type === "PERCENT"
      ? `${Number(sale.discount.value)}%`
      : `रू ${Number(sale.discount.value).toFixed(2)}`
    : "";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{t("dealer.sales.title")}</h1>
          <p className="text-sm md:text-base text-muted-foreground">
            {t("dealer.sales.subtitle")}
          </p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-2 sm:flex-row">
          <BusinessDownloadDialog title="sales" fileName="dealer-sales" getData={downloadSales} className="w-full sm:w-auto" />
          <NewSaleMenuButton label={t("dealer.sales.buttons.newSale")} />
        </div>
      </div>

      <DealerSalesTabs />

      {/* Search */}
      <div className="max-w-md">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder={t("dealer.sales.filters.searchPlaceholder")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="pl-10"
          />
        </div>
      </div>

      {/* Sales Table - Unified DataTable */}
        <Card>
          <CardHeader className="p-3 md:p-6">
            <CardTitle className="text-base md:text-lg">{t("dealer.sales.table.title")}</CardTitle>
            <CardDescription className="text-xs md:text-sm">
              {t("dealer.sales.table.description", {
                count: pagination?.total ?? 0,
              })}
              {canViewFinancialSummaries && <><span className="mx-2">,</span><span className="font-medium text-foreground">Total sales: {salesStatsLoading ? "..." : formatCurrency(lifetimeSalesAmount)}</span></>}
            </CardDescription>
          </CardHeader>
        <CardContent className="p-0">
          <DataTable
            data={sales}
            loading={isLoading}
            emptyMessage={emptyTableMessage}
            columns={[
              {
                key: 'invoiceNumber',
                label: t("dealer.sales.table.invoice"),
                width: '100px',
                render: (val, row) => (
                  <span className="font-medium">
                    {val || `#${row.id.slice(0, 8)}`}
                  </span>
                )
              },
              {
                key: 'date',
                label: t("dealer.sales.table.date"),
                width: '110px',
                render: (val) => (
                  <div className="flex items-center gap-1.5">
                    <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground" />
                    <DateDisplay date={val} />
                  </div>
                )
              },
              {
                key: 'customer',
                label: t("dealer.sales.table.customer"),
                width: '140px',
                render: (val, row) => {
                  const party = row.isSupplierSettlementSale ? row.manualCompany : val;
                  return party ? (
                    <div>
                      <div className="font-medium truncate max-w-[120px]">{party.name}</div>
                      <div className="text-xs text-muted-foreground">{row.isSupplierSettlementSale ? "Manual Company supplier" : party.phone}</div>
                    </div>
                  ) : '-';
                }
              },
              {
                key: 'sourceFarmer',
                label: 'Sale type',
                width: '150px',
                render: (_val, row) => row.isSupplierSettlementSale ? (
                  <div>
                    <Badge variant="outline" className="border-blue-300 bg-blue-50 text-blue-800">Supplier settlement sale</Badge>
                    <div className="mt-1 truncate text-xs text-muted-foreground max-w-[140px]">
                      Settles: {row.manualCompany?.name || "Manual Company supplier"}
                    </div>
                  </div>
                ) : row.isChickenSale ? (
                  <div>
                    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800">Broiler sale</Badge>
                    <div className="mt-1 truncate text-xs text-muted-foreground max-w-[140px]">
                      Source: {row.sourceFarmer?.name || '—'}
                    </div>
                  </div>
                ) : <span className="text-xs text-muted-foreground">Feed / regular</span>
              },
              {
                key: 'totalAmount',
                label: t("dealer.sales.table.amount"),
                align: 'right',
                width: '120px',
                render: (val, row) => {
                  const hasDisc = row.subtotalAmount != null && row.discount;
                  const sub = hasDisc ? Number(row.subtotalAmount) : 0;
                  const total = Number(val);
                  const dLabel = row.discount
                    ? row.discount.type === "PERCENT"
                      ? t("dealer.sales.table.off", { amount: `${row.discount.value}%` })
                      : t("dealer.sales.table.off", { amount: `रू ${Number(row.discount.value || 0).toFixed(2)}` })
                    : "";
                  return (
                    <div className="flex flex-col items-end gap-0.5">
                      <span className="font-medium">{formatCurrency(total)}</span>
                      {hasDisc && (
                        <span className="text-[10px] text-muted-foreground leading-tight">
                          {t("dealer.sales.table.was", { amount: formatCurrency(sub) })}
                          {dLabel && ` · ${dLabel}`}
                        </span>
                      )}
                    </div>
                  );
                }
              },
              {
                key: 'isCredit',
                label: t("dealer.sales.table.type"),
                width: '100px',
                render: (_val, row) => {
                  if (row.isSupplierSettlementSale) {
                    return <Badge variant="outline" className="border-blue-300 text-blue-800">Settled</Badge>;
                  }
                  // Based on what was paid when the sale was made.
                  const paid = Number(row.paidAmount) || 0;
                  const total = Number(row.totalAmount) || 0;
                  if (paid > 0 && paid >= total) {
                    return <Badge className="bg-green-100 text-xs text-green-800 hover:bg-green-100">{t("dealer.sales.badges.cash")}</Badge>;
                  }
                  if (paid > 0) {
                    return <Badge className="bg-amber-100 text-xs text-amber-800 hover:bg-amber-100">{t("dealer.sales.badges.partlyPaid")}</Badge>;
                  }
                  return <Badge className="bg-red-100 text-xs text-red-800 hover:bg-red-100">{t("dealer.sales.badges.credit")}</Badge>;
                }
              },
              {
                key: 'actions',
                label: t("dealer.sales.table.actions"),
                align: 'right',
                width: '110px',
                render: (_, row) => (
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 cursor-pointer"
                      onClick={() => setSelectedSaleId(row.id)}
                      title="View details"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        setBillSaleId(row.id);
                      }}
                      title={t("bills.openBill")}
                      aria-label={t("bills.openBill")}
                    >
                      <ReceiptText className="h-3.5 w-3.5" />
                    </Button>
                    <WriteButton
                      variant="ghost"
                      size="sm"
                      className="h-7 w-7 p-0 cursor-pointer text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteSaleId(row.id);
                        setDeletePassword("");
                      }}
                      title="Delete sale"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </WriteButton>
                  </div>
                )
              }
            ] as Column[]}
          />

          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between p-3 md:p-4 border-t">
              <span className="text-xs md:text-sm text-muted-foreground">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setPage(page - 1)}
                  disabled={page === 1}
                >
                  <span className="hidden sm:inline">Previous</span>
                  <span className="sm:hidden">Prev</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setPage(page + 1)}
                  disabled={page === pagination.totalPages}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Sale Confirmation */}
      <Dialog open={!!deleteSaleId} onOpenChange={(open) => { if (!open) { setDeleteSaleId(null); setDeletePassword(""); } }}>
        <DialogContent className="max-w-sm bg-white">
          <DialogHeader>
            <DialogTitle>Delete Sale</DialogTitle>
            <DialogDescription>
              This will permanently delete this sale, revert inventory, and undo the initial payment. Enter your password to confirm.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <Input
              type="password"
              placeholder="Enter your password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => { setDeleteSaleId(null); setDeletePassword(""); }}
              >
                Cancel
              </Button>
              <WriteButton
                variant="destructive"
                size="sm"
                disabled={!deletePassword || deleteSaleMutation.isPending}
                onClick={() => {
                  if (!deleteSaleId) return;
                  deleteSaleMutation.mutate(
                    { saleId: deleteSaleId, password: deletePassword },
                    {
                      onSuccess: () => {
                        toast.success("Sale deleted successfully");
                        setDeleteSaleId(null);
                        setDeletePassword("");
                        setSelectedSaleId(null);
                      },
                      onError: (err: any) => {
                        toast.error(err?.response?.data?.message || "Failed to delete sale");
                      },
                    }
                  );
                }}
              >
                {deleteSaleMutation.isPending ? "Deleting..." : "Delete Sale"}
              </WriteButton>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Sale Detail Modal */}
      <Dialog open={!!selectedSaleId} onOpenChange={(open) => { if (!open) setSelectedSaleId(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white">
          <DialogHeader>
            <DialogTitle className="text-xl">
              Invoice #{sale?.invoiceNumber || sale?.id?.slice(0, 8) || "..."}
            </DialogTitle>
            <DialogDescription>
              {sale ? <span>Sale created on <DateDisplay date={sale.date} format="long" /></span> : "Loading..."}
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground">
              Loading sale details...
            </div>
          ) : sale ? (
            <div className="space-y-5 pt-2">
              {/* Summary Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {hasDiscount && (
                  <>
                    <div className="p-3 bg-muted/50 rounded-lg">
                      <div className="text-xs text-muted-foreground">Subtotal</div>
                      <div className="text-lg font-bold">{formatCurrency(subtotalAmount)}</div>
                    </div>
                    <div className="p-3 bg-green-50 rounded-lg">
                      <div className="text-xs text-muted-foreground">Discount ({discountLabel})</div>
                      <div className="text-lg font-bold text-green-600">- {formatCurrency(subtotalAmount - totalAmount)}</div>
                    </div>
                  </>
                )}
                <div className="p-3 bg-muted/50 rounded-lg">
                  <div className="text-xs text-muted-foreground">Total Amount</div>
                  <div className="text-lg font-bold">{formatCurrency(totalAmount)}</div>
                </div>
                {paidAmount > 0 && (
                  <div className="p-3 bg-green-50 rounded-lg">
                    <div className="text-xs text-muted-foreground">Paid at Sale</div>
                    <div className="text-lg font-bold text-green-600">{formatCurrency(paidAmount)}</div>
                  </div>
                )}
              </div>

              {/* Customer & Payment Info */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 border rounded-lg space-y-2">
                  <h4 className="font-semibold text-sm">{sale.isSupplierSettlementSale ? "Supplier Information" : sale.isChickenSale ? "Buyer Information" : "Customer Information"}</h4>
                  <div className="flex items-center gap-2 text-sm">
                    <User className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{sale.isSupplierSettlementSale ? sale.manualCompany?.name || "Manual Company supplier" : sale.customer?.name || "N/A"}</span>
                  </div>
                  {!sale.isSupplierSettlementSale && <div className="flex items-center gap-2 text-sm">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>{sale.customer?.phone || "N/A"}</span>
                  </div>}
                  {(sale.isSupplierSettlementSale ? sale.manualCompany?.address : sale.customer?.address) && (
                    <div className="flex items-start gap-2 text-sm">
                      <Package className="h-3.5 w-3.5 text-muted-foreground mt-0.5" />
                      <span>{sale.isSupplierSettlementSale ? sale.manualCompany.address : sale.customer.address}</span>
                    </div>
                  )}
                </div>
                {sale.isChickenSale && (
                  <div className="p-4 border border-amber-200 bg-amber-50 rounded-lg space-y-2">
                    <h4 className="font-semibold text-sm text-amber-900">Source Farmer</h4>
                    <div className="flex items-center gap-2 text-sm text-amber-900">
                      <User className="h-3.5 w-3.5" />
                      <span>{sale.sourceFarmer?.name || "N/A"}</span>
                    </div>
                    <p className="text-xs text-amber-800">Tentative only — no farmer balance or settlement has been applied.</p>
                  </div>
                )}
                <div className="p-4 border rounded-lg space-y-2">
                  <h4 className="font-semibold text-sm">Payment Information</h4>
                  {sale.isSupplierSettlementSale ? (
                    <p className="text-sm text-blue-800">Supplier settlement sale — no cash payment or customer transaction was recorded.</p>
                  ) : <>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Method</span>
                    <span className="font-medium">
                      {/* `DealerSale` has no paymentMethod column of its own —
                       * it lives per-payment on `DealerSalePayment.paymentMethod`.
                       * Pull it from the initial payment so the user sees
                       * the Cash/Bank/etc. choice they made at sale time. */}
                      {formatPaymentMethod(
                        sale.payments?.[0]?.paymentMethod ||
                        (sale.payments?.[0] as any)?.method
                      )}
                    </span>
                  </div>
                  {paidAmount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Paid at Sale</span>
                      <span className="font-medium text-green-600">{formatCurrency(paidAmount)}</span>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground mt-2">
                    Payments are tracked at the customer account level.
                  </p>
                  </>}
                </div>
              </div>

              {/* Notes */}
              {sale.notes && (
                <div className="p-3 bg-muted/30 rounded-lg">
                  <div className="flex items-start gap-2 text-sm">
                    <FileText className="h-3.5 w-3.5 text-muted-foreground mt-0.5" />
                    <span className="text-muted-foreground">{sale.notes}</span>
                  </div>
                </div>
              )}

              {/* Items Table */}
              <div className="border rounded-lg overflow-hidden">
                <div className="p-3 border-b bg-muted/30">
                  <h4 className="font-semibold text-sm">Items Purchased ({sale.items?.length || 0})</h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/20">
                        <th className="text-left p-2 pl-3 font-medium">Product</th>
                        <th className="text-right p-2 font-medium">Unit Price</th>
                        <th className="text-right p-2 font-medium">{sale.isChickenSale ? "Weight" : "Qty"}</th>
                        {sale.isChickenSale && <th className="text-right p-2 font-medium">Broiler Count</th>}
                        {sale.isChickenSale && <th className="text-right p-2 font-medium">Avg. Wt./Broiler</th>}
                        <th className="text-right p-2 pr-3 font-medium">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(sale.items || []).map((item: any, idx: number) => (
                        <tr key={item.id || idx} className="border-b last:border-0">
                          <td className="p-2 pl-3 font-medium">{item.dealerProduct?.name || item.product?.name || (sale.isChickenSale ? "Broiler" : "Product")}</td>
                          <td className="p-2 text-right">{formatCurrency(Number(item.unitPrice))}</td>
                          <td className="p-2 text-right whitespace-nowrap">
                            {Number(item.quantity).toFixed(2)}
                            {item.unit ? ` ${item.unit}` : ""}
                          </td>
                          {sale.isChickenSale && <td className="p-2 text-right">{item.broilerCount == null ? "—" : Number(item.broilerCount).toLocaleString()}</td>}
                          {sale.isChickenSale && (
                            <td className="p-2 text-right">
                              {Number(item.broilerCount) > 0
                                ? `${(Number(item.quantity) / Number(item.broilerCount)).toFixed(3)} kg`
                                : "—"}
                            </td>
                          )}
                          <td className="p-2 pr-3 text-right font-medium">{formatCurrency(Number(item.totalAmount))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-3 border-t space-y-1">
                  {hasDiscount && (
                    <>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Subtotal</span>
                        <span>{formatCurrency(subtotalAmount)}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Discount ({discountLabel})</span>
                        <span className="text-green-600">- {formatCurrency(subtotalAmount - totalAmount)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-center pt-1">
                    <span className="font-semibold text-sm">Total Amount</span>
                    <span className="text-lg font-bold">{formatCurrency(totalAmount)}</span>
                  </div>
                </div>
              </div>

              {/* Initial Payment at Sale */}
              {sale.payments && sale.payments.length > 0 && (
                <div className="border rounded-lg overflow-hidden">
                  <div className="p-3 border-b bg-muted/30">
                    <h4 className="font-semibold text-sm">
                      Initial Payment at Sale
                    </h4>
                  </div>
                  <div className="p-3 space-y-2">
                    {sale.payments.map((payment: any) => (
                      <div key={payment.id} className="flex justify-between items-start p-2 bg-muted/20 rounded">
                        <div>
                          <div className="font-medium text-sm">{formatCurrency(Number(payment.amount))}</div>
                          <div className="text-xs text-muted-foreground"><DateDisplay date={payment.paymentDate ?? payment.date} format="long" /></div>
                          {payment.notes && <div className="text-xs text-muted-foreground mt-1">{payment.notes}</div>}
                        </div>
                        <Badge variant="secondary" className="text-xs">
                          {formatPaymentMethod(payment.method ?? payment.paymentMethod)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      <DealerSaleBill saleId={billSaleId} onClose={() => setBillSaleId(null)} />
    </div>
  );
}
