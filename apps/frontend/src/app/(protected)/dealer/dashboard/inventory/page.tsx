"use client";

import { useState, useRef, useEffect } from "react";
import { Search, Package, AlertTriangle, TrendingUp, Check, X, ArrowRightLeft, Repeat, Eye, EyeOff } from "lucide-react";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import { DataTable, Column } from "@/common/components/ui/data-table";
import { Badge } from "@/common/components/ui/badge";
import {
  useGetDealerProducts,
  useGetInventorySummary,
  useHideDealerProduct,
  useUnhideDealerProduct,
  useUpdateDealerProduct,
} from "@/fetchers/dealer/dealerProductQueries";
import { useI18n } from "@/i18n/useI18n";
import { toast } from "sonner";
import BulkReorderDialog from "./BulkReorderDialog";
import { useAuthStore, useIsViewOnly } from "@/common/store/store";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";
import { getNepalTodayAd, toNepalDayAd } from "@/common/lib/nepali-date";

type ExpiryState = "none" | "expired" | "soon" | "valid";

function expiryState(expiryDateKey?: string | null): ExpiryState {
  if (!expiryDateKey || expiryDateKey === "NO_EXPIRY") return "none";
  const todayKey = getNepalTodayAd();
  const soonEndKey = toNepalDayAd(new Date(Date.now() + 15 * 86_400_000));
  if (expiryDateKey < todayKey) return "expired";
  if (expiryDateKey <= soonEndKey) return "soon";
  return "valid";
}

function expiryLabel(row: any): string {
  const state = expiryState(row.expiryDateKey);
  if (state === "none") return "No expiry";
  return row.expiryDateKey;
}

// Inline editable price cell component
function EditablePriceCell({ value, productId }: { value: number; productId: string }) {
  const { t } = useI18n();
  const isViewOnly = useIsViewOnly();
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(String(value));
  const inputRef = useRef<HTMLInputElement>(null);
  const updateMutation = useUpdateDealerProduct();

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const handleSave = () => {
    const newPrice = parseFloat(editValue);
    if (isNaN(newPrice) || newPrice < 0) {
      setEditValue(String(value));
      setIsEditing(false);
      return;
    }
    if (newPrice === value) {
      setIsEditing(false);
      return;
    }
    updateMutation.mutate(
      { id: productId, sellingPrice: newPrice },
      {
        onSuccess: () => {
          toast.success(t("dealer.inventory.messages.priceUpdated"));
          setIsEditing(false);
        },
        onError: () => {
          toast.error(t("dealer.inventory.messages.updateFailed"));
          setEditValue(String(value));
          setIsEditing(false);
        },
      }
    );
  };

  const handleCancel = () => {
    setEditValue(String(value));
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSave();
    if (e.key === "Escape") handleCancel();
  };

  if (isEditing) {
    return (
      <div className="flex items-center gap-1">
        <span className="text-xs text-muted-foreground">रू</span>
        <input
          ref={inputRef}
          type="number"
          step="0.01"
          min="0"
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={handleSave}
          className="w-20 h-7 px-1.5 text-sm border rounded text-right focus:outline-none focus:ring-1 focus:ring-primary"
          disabled={updateMutation.isPending}
        />
      </div>
    );
  }

  return (
    <button
      onClick={() => !isViewOnly && setIsEditing(true)}
      disabled={isViewOnly}
      className="font-medium text-primary hover:underline cursor-pointer bg-transparent border-none p-0 disabled:cursor-not-allowed disabled:opacity-60 disabled:no-underline"
      title={isViewOnly ? "View-only access — this login cannot make changes" : t("dealer.inventory.table.sell")}
    >
      रू {Number(value).toFixed(2)}
    </button>
  );
}

export default function DealerInventoryPage() {
  const { t } = useI18n();
  const user = useAuthStore((state) => state.user);
  const canViewFinancialSummaries = !user?.isStaff || user.permissions?.includes("DEALER_VIEW_FINANCIAL_SUMMARIES");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [expiryFilter, setExpiryFilter] = useState<"" | "EXPIRED">("");
  const [showHidden, setShowHidden] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const hideMutation = useHideDealerProduct();
  const unhideMutation = useUnhideDealerProduct();

  // Queries
  const { data: summaryData, isLoading: summaryLoading } = useGetInventorySummary();
  const { data: productsData, isLoading } = useGetDealerProducts({
    page,
    limit: 10,
    search,
    type: typeFilter || undefined,
    includeHidden: showHidden,
    expiryStatus: expiryFilter || undefined,
  });

  const summary = summaryData?.data;
  const products = productsData?.data || [];
  const pagination = productsData?.pagination;
  const downloadInventory = async () => {
    const allProducts = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/dealer/products", { params: { page: downloadPage, limit, includeHidden: false } });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    const rows = allProducts.filter((product: any) => Number(product.currentStock || 0) > 0);
    const columns = [
      { label: "Product", value: (row: any) => row.name || "" },
      { label: "Type", value: (row: any) => row.type || "" },
      { label: "Company", value: (row: any) => row.manualCompany?.name || row.supplierCompany?.name || "" },
      { label: "Stock", value: (row: any) => `${Number(row.currentStock || 0).toFixed(2)} ${row.unit || ""}` },
      { label: "Expiry date", value: (row: any) => expiryLabel(row) },
      { label: "Min stock", value: (row: any) => Number(row.minStock || 0).toFixed(2) },
      { label: "Selling price", value: (row: any) => Number(row.sellingPrice || 0).toFixed(2) },
    ];
    if (canViewFinancialSummaries) columns.push({ label: "Cost price", value: (row: any) => Number(row.costPrice || 0).toFixed(2) });
    return { columns, rows, summary: [{ label: "Products with stock", value: rows.length }] };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{t("dealer.inventory.title")}</h1>
          <p className="text-sm md:text-base text-muted-foreground">
            {t("dealer.inventory.subtitle")}
          </p>
        </div>
        <BusinessDownloadDialog title="inventory" fileName="dealer-inventory" getData={downloadInventory} hasDateFilter={false} buttonLabel="Download inventory" />
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Card className="p-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 md:p-4 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium">
              {t("dealer.inventory.stats.products")}
            </CardTitle>
            <Package className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="p-3 md:p-4 pt-0">
            <div className="text-xl md:text-2xl font-bold">
              {summaryLoading ? "..." : summary?.totalProducts || 0}
            </div>
            <p className="text-[10px] md:text-xs text-muted-foreground">
              {t("dealer.inventory.stats.inInventory")}
            </p>
          </CardContent>
        </Card>

        {canViewFinancialSummaries && <Card className="p-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 md:p-4 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium">
              {t("dealer.inventory.stats.value")}
            </CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent className="p-3 md:p-4 pt-0">
            <div className="text-xl md:text-2xl font-bold">
              रू {summaryLoading ? "..." : (summary?.totalInventoryValue?.toFixed(2) || "0.00")}
            </div>
            <p className="text-[10px] md:text-xs text-muted-foreground">
              {t("dealer.inventory.stats.totalCost")}
            </p>
          </CardContent>
        </Card>}

        <Card className="p-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 md:p-4 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium">
              {t("dealer.inventory.stats.lowStock")}
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-yellow-600" />
          </CardHeader>
          <CardContent className="p-3 md:p-4 pt-0">
            <div className="text-xl md:text-2xl font-bold text-yellow-600">
              {summaryLoading ? "..." : summary?.lowStockProducts || 0}
            </div>
            <p className="text-[10px] md:text-xs text-muted-foreground">
              {t("dealer.inventory.stats.belowMin")}
            </p>
          </CardContent>
        </Card>

        <Card className="p-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 md:p-4 pb-1 md:pb-2">
            <CardTitle className="text-xs md:text-sm font-medium">
              {t("dealer.inventory.stats.outOfStock")}
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </CardHeader>
          <CardContent className="p-3 md:p-4 pt-0">
            <div className="text-xl md:text-2xl font-bold text-red-600">
              {summaryLoading ? "..." : summary?.outOfStockProducts || 0}
            </div>
            <p className="text-[10px] md:text-xs text-muted-foreground">
              {t("dealer.inventory.stats.zeroStock")}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Products Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative sm:w-[220px] md:w-[280px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder={t("dealer.inventory.filters.searchPlaceholder")}
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className="pl-10"
              />
            </div>
            <WriteButton
              size="sm"
              className="gap-1.5"
              onClick={() => setReorderOpen(true)}
            >
              <Repeat className="h-4 w-4" />
              Reorder
            </WriteButton>
            <Select
              value={typeFilter}
              onValueChange={(value) => { setTypeFilter(value === "ALL" ? "" : value); setPage(1); }}
            >
              <SelectTrigger className="w-full sm:w-[140px] bg-white">
                <SelectValue placeholder={t("dealer.inventory.filters.allTypes")} />
              </SelectTrigger>
              <SelectContent className="bg-white">
                <SelectItem value="ALL">{t("dealer.inventory.filters.allTypes")}</SelectItem>
                <SelectItem value="FEED">{t("dealer.inventory.filters.feed")}</SelectItem>
                <SelectItem value="CHICKS">Chicks</SelectItem>
                <SelectItem value="MEDICINE">Medicine</SelectItem>
                <SelectItem value="EQUIPMENT">Equipment</SelectItem>
                <SelectItem value="OTHER">{t("dealer.inventory.filters.other")}</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={expiryFilter}
              onValueChange={(value) => { setExpiryFilter(value === "ALL" ? "" : value as "EXPIRED"); setPage(1); }}
            >
              <SelectTrigger className="w-full sm:w-[160px] bg-white">
                <SelectValue placeholder="All expiry dates" />
              </SelectTrigger>
              <SelectContent className="bg-white">
                <SelectItem value="ALL">All expiry dates</SelectItem>
                <SelectItem value="EXPIRED">Expired items</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant={showHidden ? "default" : "outline"}
              className="h-9 gap-1.5 whitespace-nowrap"
              aria-pressed={showHidden}
              onClick={() => {
                setShowHidden((value) => !value);
                setPage(1);
              }}
            >
              {showHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
              {showHidden ? "Showing hidden" : "Show hidden"}
            </Button>
          </div>
          <CardDescription className="text-xs md:text-sm">
            {pagination?.total || 0} {t("dealer.inventory.stats.products")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <DataTable
            data={products}
            loading={isLoading}
            emptyMessage={t("dealer.inventory.table.empty")}
            rowClassName={(row: any) => {
              const state = expiryState(row.expiryDateKey);
              if (state === "expired") return "bg-red-50 hover:bg-red-100 text-red-950";
              if (state === "soon") return "bg-amber-50 hover:bg-amber-100";
              return "";
            }}
            columns={[
              {
                key: 'name',
                label: t("dealer.inventory.table.name"),
                width: '180px',
                render: (val, row) => (
                  <div>
                    <span className="font-medium">{val}</span>
                    {row.sku && (
                      <span className="text-xs text-muted-foreground ml-1">({row.sku})</span>
                    )}
                  </div>
                )
              },
              {
                key: "supplier",
                label: "Company",
                width: "160px",
                render: (_val, row: any) => {
                  const supplierName =
                    row.manualCompany?.name || row.supplierCompany?.name || "—";
                  return <span className="text-sm">{supplierName}</span>;
                },
              },
              {
                key: 'type',
                label: t("dealer.inventory.table.type"),
                width: '80px',
                render: (val) => (
                  <Badge variant="secondary" className="text-xs">
                    {val}
                  </Badge>
                )
              },
              {
                key: 'unit',
                label: t("dealer.inventory.table.unit"),
                width: '120px',
                render: (val: string, row: any) => {
                  const conversions: Array<{ unitName: string; conversionFactor: number }> =
                    row.unitConversions || row.companyProduct?.unitConversions || [];
                  if (conversions.length === 0) {
                    return <span>{val}</span>;
                  }
                  return (
                    <div>
                      <span className="font-medium">{val}</span>
                      <div className="mt-0.5 space-y-0.5">
                        {conversions.map((conv: any, idx: number) => (
                          <div key={idx} className="flex items-center gap-1 text-[10px] text-muted-foreground">
                            <ArrowRightLeft className="h-2.5 w-2.5 shrink-0" />
                            <span>1 {conv.unitName} = {conv.conversionFactor} {val}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
              },
              {
                key: 'costPrice',
                label: t("dealer.inventory.table.cost"),
                type: 'currency',
                align: 'right',
                width: '100px',
                render: (val) => `रू ${Number(val).toFixed(2)}`
              },
              {
                key: 'sellingPrice',
                label: t("dealer.inventory.table.sell"),
                align: 'right',
                width: '120px',
                render: (val, row) => (
                  <EditablePriceCell value={Number(val)} productId={row.id} />
                )
              },
              {
                key: 'currentStock',
                label: t("dealer.inventory.table.stock"),
                align: 'right',
                width: '100px',
                render: (val, row) => (
                  <div className={
                    row.minStock && Number(val) <= Number(row.minStock)
                      ? "text-red-600 font-semibold"
                      : ""
                  }>
                    <span>{Number(val).toFixed(2)}</span>
                    <span className="text-[10px] text-muted-foreground ml-1">{row.unit}</span>
                  </div>
                )
              },
              {
                key: "expiryDateKey",
                label: "Expiry date",
                width: "130px",
                render: (_val, row: any) => {
                  const state = expiryState(row.expiryDateKey);
                  if (state === "none") return <span className="text-muted-foreground">No expiry</span>;
                  if (state === "expired") {
                    return <span className="font-semibold text-red-700">{row.expiryDateKey} · Expired</span>;
                  }
                  if (state === "soon") {
                    return <span className="font-semibold text-amber-800">{row.expiryDateKey} · Soon</span>;
                  }
                  return <span>{row.expiryDateKey}</span>;
                },
              },
              {
                key: 'minStock',
                label: t("dealer.inventory.table.min"),
                align: 'right',
                width: '70px',
                render: (val) => val ? Number(val).toFixed(2) : '-'
              },
              {
                key: "actions",
                label: "Actions",
                width: "120px",
                align: "right",
                render: (_val, row: any) => {
                  const stock = Number(row.currentStock || 0);
                  const isZeroStock = stock === 0;
                  const isHidden = !!row.hiddenAt;

                  return (
                    <div className="flex items-center justify-end gap-1">
                      {isZeroStock && !isHidden && (
                        <WriteButton
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground hover:text-primary"
                          disabled={hideMutation.isPending || unhideMutation.isPending}
                          onClick={() => hideMutation.mutateAsync(row.id)}
                          title="Hide this zero-stock product"
                        >
                          Hide
                        </WriteButton>
                      )}

                      {isZeroStock && isHidden && showHidden && (
                        <WriteButton
                          variant="ghost"
                          size="sm"
                          className="text-muted-foreground hover:text-primary"
                          disabled={hideMutation.isPending || unhideMutation.isPending}
                          onClick={() => unhideMutation.mutateAsync(row.id)}
                          title="Unhide this product"
                        >
                          Unhide
                        </WriteButton>
                      )}
                    </div>
                  );
                },
              },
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

      <BulkReorderDialog open={reorderOpen} onOpenChange={setReorderOpen} />
    </div>
  );
}
