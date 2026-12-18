"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { NepaliDatePicker } from "@/common/components/ui/nepali-date-picker";
import {
  ArrowLeft,
  Bird,
  Package,
  Printer,
  Share2,
  XCircle,
  UserPlus,
} from "lucide-react";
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
import { Label } from "@/common/components/ui/label";
import { Textarea } from "@/common/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { SearchableSelect } from "@/components/common/SearchableSelect";
import { useSearchableCustomerSelect } from "@/hooks/useSearchableCustomerSelect";
import { useSearchableDealerProductSelect } from "@/hooks/useSearchableDealerProductSelect";
import {
  useCreateDealerSale,
  useCreateCustomer,
} from "@/fetchers/dealer/dealerSaleQueries";
import { useGetCashflowAccountOptions } from "@/fetchers/dealer/dealerCashflowQueries";
import { AccountPicker } from "@/components/cashflow/AccountPicker";
import { useI18n } from "@/i18n/useI18n";
import { useIsViewOnly } from "@/common/store/store";
import { ACCOUNT_FEATURE_KEYS, useAccountFeature } from "@/fetchers/accountFeatureQueries";
import { DealerSaleBill, dealerBillPrintHref } from "@/app/(protected)/dealer/dashboard/sales/_components/DealerSaleBill";
import { formatRupeesExact, getTodayLocalDate } from "@/common/lib/utils";
import { convertADtoBS, nepalNoonFromAdDay } from "@/common/lib/nepali-date";

interface UnitConversion {
  unitName: string;
  conversionFactor: number;
}

// Snapshot of the product fields the form needs. Captured at add-time so the
// line can render name/stock/units after the search box has moved on to a
// different search term and the product is no longer in productSelect.products.
interface SaleItemProductSnapshot {
  name: string;
  unit: string;
  currentStock: number;
  unitConversions: UnitConversion[];
}

interface SaleItem {
  productId: string;
  product?: SaleItemProductSnapshot;
  quantity: number;
  unitPrice: number;
  unit?: string;
  baseUnitPrice: number; // original price per base unit, used for recalculation
}

export default function NewSalePage() {
  const router = useRouter();
  const { t } = useI18n();
  const isViewOnly = useIsViewOnly();
  const broilerFeature = useAccountFeature(
    ACCOUNT_FEATURE_KEYS.DEALER_BROILER_SALES_AND_SETTLEMENTS
  );
  const [billSaleId, setBillSaleId] = useState<string | null>(null);

  // Form state
  const [saleDateAd, setSaleDateAd] = useState(getTodayLocalDate());
  const [customerId, setCustomerId] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);
  const [items, setItems] = useState<SaleItem[]>([]);
  const [notes, setNotes] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  // paymentMethod state removed — backend derives it from the AccountPicker.
  const [accountId, setAccountId] = useState("");
  const [paidAmount, setPaidAmount] = useState(0);
  const [discountType, setDiscountType] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [useCustomInvoice, setUseCustomInvoice] = useState(false);
  const [isCreateCustomerOpen, setIsCreateCustomerOpen] = useState(false);
  const [isPrintPromptOpen, setIsPrintPromptOpen] = useState(false);
  const [savedSaleForPrint, setSavedSaleForPrint] = useState<any>(null);
  const [newCustomerData, setNewCustomerData] = useState({
    name: "",
    phone: "",
    address: "",
    category: "",
  });

  // Searchable selects
  const customerSelect = useSearchableCustomerSelect();
  const productSelect = useSearchableDealerProductSelect();

  const createSaleMutation = useCreateDealerSale();
  const accountsQ = useGetCashflowAccountOptions();
  const cashflowAccounts = accountsQ.data ?? [];
  // Pre-select the dealer's Cash account on first load so the picker has a
  // sensible default. The backend also falls back to Cash when accountId is
  // empty, so this is cosmetic; it just saves a click when a dealer has
  // added bank accounts and expects the picker to be pre-set.
  useEffect(() => {
    if (!accountId && cashflowAccounts.length > 0) {
      const cash = cashflowAccounts.find((a) => a.type === "CASH");
      if (cash) setAccountId(cash.id);
    }
  }, [accountId, cashflowAccounts]);
  const createCustomerMutation = useCreateCustomer();

  // Legacy URL: "?type=broiler" used to switch this page into broiler mode.
  // The broiler flow now lives at its own bulk-entry route; redirect bookmarks.
  const appliedTypeFromUrl = useRef(false);
  useEffect(() => {
    if (appliedTypeFromUrl.current) return;
    appliedTypeFromUrl.current = true;
    if (new URLSearchParams(window.location.search).get("type") === "broiler") {
      router.replace("/dealer/dashboard/sales/new/broiler");
    }
  }, [router]);

  /**
   * Nepali datepicker validates defaultDate with string.split — it must be BS YYYY-MM-DD.
   * Typings incorrectly say Date; use `as any` (same as dealer sales list).
   */
  const defaultBsDateForPicker = (draftAd: string): string =>
    convertADtoBS(draftAd || getTodayLocalDate());

  const formatCurrency = (amount: number) => {
    return `रू ${(Math.round(amount * 100) / 100).toFixed(2)}`;
  };

  const handleCustomerChange = (value: string, option?: any) => {
    setCustomerId(value);
    setSelectedCustomer(option?.data || null);
  };

  const handleAddProduct = (productId: string, option?: any) => {
    // Check if product already added
    if (items.some((item) => item.productId === productId)) {
      toast.error(t("dealer.newSale.messages.productExists"));
      return;
    }

    // Get product data from the option
    const selectedProduct = option?.data;

    // Add new item with prefilled price
    const basePrice = Number(selectedProduct?.sellingPrice) || 0;
    const unitConversions: UnitConversion[] =
      selectedProduct?.unitConversions ||
      selectedProduct?.companyProduct?.unitConversions ||
      [];
    const newItem: SaleItem = {
      productId,
      product: {
        name: selectedProduct?.name || "",
        unit: selectedProduct?.unit || "",
        currentStock: Number(selectedProduct?.currentStock) || 0,
        unitConversions,
      },
      quantity: 1, // Default quantity
      unitPrice: basePrice,
      unit: selectedProduct?.unit || undefined,
      baseUnitPrice: basePrice,
    };

    setItems([...items, newItem]);
    setSelectedProductId(""); // Clear selection
    toast.success(t("dealer.newSale.messages.productAdded"));
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: keyof SaleItem, value: any) => {
    const updated = [...items];
    updated[index] = { ...updated[index], [field]: value };
    setItems(updated);
  };

  // Get all available units (base + alternate) for a captured product snapshot.
  const getAvailableUnits = (
    snapshot: SaleItemProductSnapshot | undefined
  ): Array<{ unitName: string; conversionFactor: number }> => {
    if (!snapshot) return [];
    const baseUnit = snapshot.unit || "Unit";
    const units: Array<{ unitName: string; conversionFactor: number }> = [
      { unitName: baseUnit, conversionFactor: 1 },
    ];
    for (const conv of snapshot.unitConversions) {
      if (conv.unitName && conv.conversionFactor && conv.unitName !== baseUnit) {
        units.push({ unitName: conv.unitName, conversionFactor: conv.conversionFactor });
      }
    }
    return units;
  };

  // Handle unit change for a sale item - recalculate unit price
  const handleUnitChange = (index: number, newUnit: string) => {
    const item = items[index];
    const availableUnits = getAvailableUnits(item.product);
    const selectedUnit = availableUnits.find((u) => u.unitName === newUnit);
    const conversionFactor = selectedUnit?.conversionFactor || 1;

    const updated = [...items];
    updated[index] = {
      ...updated[index],
      unit: newUnit,
      unitPrice: Math.round(updated[index].baseUnitPrice * conversionFactor * 100) / 100,
    };
    setItems(updated);
  };

  const handleCreateCustomer = async () => {
    if (isViewOnly) return;
    if (!newCustomerData.name.trim()) {
      toast.error(t("dealer.newSale.messages.customerRequired"));
      return;
    }

    try {
      const result = await createCustomerMutation.mutateAsync(newCustomerData);
      setCustomerId(result.data.id);
      setSelectedCustomer(result.data);
      setIsCreateCustomerOpen(false);
      setNewCustomerData({ name: "", phone: "", address: "", category: "" });
      toast.success(t("dealer.newSale.messages.customerCreated"));
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("dealer.newSale.messages.customerFailed"));
    }
  };

  const handleSubmit = async () => {
    if (isViewOnly) return;
    if (!customerId || items.length === 0) {
      toast.error(t("dealer.newSale.messages.selectRequired"));
      return;
    }

    // Validate items
    for (const item of items) {
      if (!item.productId || item.quantity <= 0 || item.unitPrice <= 0) {
        toast.error(t("dealer.newSale.messages.productInvalid"));
        return;
      }
      if (item.product) {
        const factor =
          getAvailableUnits(item.product).find(
            (u) => u.unitName === (item.unit || item.product?.unit)
          )?.conversionFactor || 1;
        const quantityInBaseUnits = item.quantity * factor;
        if (quantityInBaseUnits > item.product.currentStock) {
          toast.error(
            `Not enough stock for ${item.product.name}: ${item.product.currentStock} ${item.product.unit} available`
          );
          return;
        }
      }
    }

    if (paidAmount < 0 || paidAmount > finalTotal) {
      toast.error(t("dealer.newSale.messages.paidInvalid"));
      return;
    }

    try {
      const result = await createSaleMutation.mutateAsync({
        customerId,
        items: items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          unit: item.unit || undefined,
        })),
        paidAmount,
        accountId: accountId || undefined,
        notes: notes || undefined,
        date: nepalNoonFromAdDay(saleDateAd || getTodayLocalDate()),
        discount:
          discountValue > 0
            ? { type: discountType, value: discountValue }
            : undefined,
        invoiceNumber: invoiceNumber.trim() || undefined,
      });

      toast.success(t("dealer.newSale.messages.success"));

      setSavedSaleForPrint(result?.data ?? result);
      setIsPrintPromptOpen(true);
    } catch (error: any) {
      toast.error(error.response?.data?.message || t("dealer.newSale.messages.failed"));
    }
  };

  const subtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  // Group total quantity by unit so mixed-unit lines (e.g. bags + kg) don't
  // get summed into a meaningless single number on the summary.
  const quantityByUnit = items.reduce<Record<string, number>>((acc, item) => {
    const unit = item.unit || item.product?.unit || "";
    acc[unit] = (acc[unit] || 0) + item.quantity;
    return acc;
  }, {});
  const quantitySummary =
    Object.entries(quantityByUnit)
      .map(([unit, qty]) => `${qty.toFixed(2)}${unit ? ` ${unit}` : ""}`)
      .join(", ") || "0";
  const discountAmount =
    discountValue > 0
      ? discountType === "PERCENT"
        ? Math.round((Math.min(100, discountValue) / 100) * subtotal * 100) / 100
        : Math.min(discountValue, subtotal)
      : 0;
  const finalTotal = Math.round((subtotal - discountAmount) * 100) / 100;
  const totalAmount = finalTotal;
  const dueAmount = totalAmount - paidAmount;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => router.back()}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              {t("dealer.newSale.title")}
            </h1>
            <p className="text-sm md:text-base text-muted-foreground">
              {t("dealer.newSale.subtitle")}
            </p>
          </div>
        </div>
        {broilerFeature.isEnabled && (
          <Link
            href="/dealer/dashboard/sales/new/broiler"
            className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <Bird className="h-4 w-4 text-amber-600" />
            {t("dealer.newSale.switchToBroiler")}
          </Link>
        )}
      </div>

      {/* Main Form */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form Section */}
        <div className="lg:col-span-2 space-y-6">
          {/* Customer Selection */}
          <Card>
            <CardHeader>
              <CardTitle>{t("dealer.newSale.customer.title")}</CardTitle>
              <CardDescription>{t("dealer.newSale.customer.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Date</Label>
                <NepaliDatePicker
                  onChange={({
                    adDate,
                  }: {
                    bsDate: string;
                    adDate: string;
                  }) => {
                    const ymd = adDate.includes("T") ? adDate.split("T")[0] : adDate;
                    setSaleDateAd(ymd);
                  }}
                  defaultDate={defaultBsDateForPicker(saleDateAd) as any}
                  className="w-full rounded-md border border-input"
                  theme="light"
                  language="en"
                />
              </div>

              {/* Custom Invoice Number */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className={`flex items-center gap-2 text-sm px-3 py-1.5 rounded-md border transition-colors ${
                    useCustomInvoice
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "border-dashed border-muted-foreground/30 text-muted-foreground hover:border-muted-foreground/50"
                  }`}
                  onClick={() => {
                    setUseCustomInvoice(!useCustomInvoice);
                    if (useCustomInvoice) setInvoiceNumber("");
                  }}
                >
                  <div className={`h-3.5 w-3.5 rounded-sm border flex items-center justify-center ${
                    useCustomInvoice ? "bg-primary border-primary" : "border-muted-foreground/50"
                  }`}>
                    {useCustomInvoice && <span className="text-white text-[10px] leading-none">✓</span>}
                  </div>
                  Custom invoice number
                </button>
                {useCustomInvoice ? (
                  <Input
                    placeholder="e.g. BILL-001"
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    className="max-w-[200px] h-8 text-sm"
                  />
                ) : null}
              </div>

              <div>
                <Label>{t("dealer.newSale.customer.label")}</Label>
                <SearchableSelect
                  value={customerId}
                  onValueChange={handleCustomerChange}
                  options={customerSelect.options}
                  placeholder={t("dealer.newSale.customer.placeholder")}
                  searchPlaceholder={t("dealer.newSale.customer.searchPlaceholder")}
                  emptyText={t("dealer.newSale.customer.empty")}
                  isLoading={customerSelect.isLoading}
                  onSearch={customerSelect.onSearch}
                />
              </div>

              {/* Customer Info Display */}
              {selectedCustomer && (() => {
                // Normalise balance once. Prisma Decimal serializes to a
                // string over JSON; coerce and defend against missing /
                // malformed values. Treat sub-paisa as zero so float noise
                // doesn't mislabel the row as "Owes you" or "Advance paid".
                const raw = Number(selectedCustomer.balance ?? 0);
                const bal = Number.isFinite(raw) ? raw : 0;
                const rounded = Math.round(bal * 100) / 100;
                const owes = rounded > 0;
                const advance = rounded < 0;
                return (
                  <div className="rounded-lg bg-muted/50 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{selectedCustomer.name}</p>
                        <p className="truncate text-sm text-muted-foreground">
                          {selectedCustomer.phone || "—"}
                        </p>
                        {selectedCustomer.address && (
                          <p className="truncate text-sm text-muted-foreground">
                            {selectedCustomer.address}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          {owes ? "Owes you" : advance ? "Advance paid" : "Balance"}
                        </p>
                        <p
                          className={`tabular-nums font-semibold ${
                            owes ? "text-red-600" : advance ? "text-green-600" : ""
                          }`}
                        >
                          {formatRupeesExact(Math.abs(rounded))}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Create New Customer Button */}
              <WriteButton
                variant="outline"
                onClick={() => setIsCreateCustomerOpen(true)}
                className="w-full"
              >
                <UserPlus className="mr-2 h-4 w-4" />
                {t("dealer.newSale.customer.create")}
              </WriteButton>
            </CardContent>
          </Card>

          {/* Products Section */}
          <Card>
            <CardHeader>
              <CardTitle>{t("dealer.newSale.products.title")}</CardTitle>
              <CardDescription>{t("dealer.newSale.products.description")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Product Search & Add */}
              <div className="flex gap-2">
                <div className="flex-1">
                  <SearchableSelect
                    value={selectedProductId}
                    onValueChange={(value, option) => handleAddProduct(value, option)}
                    options={productSelect.options}
                    placeholder={t("dealer.newSale.products.placeholder")}
                    searchPlaceholder={t("dealer.newSale.products.searchPlaceholder")}
                    emptyText={t("dealer.newSale.products.empty")}
                    isLoading={productSelect.isLoading}
                    onSearch={productSelect.onSearch}
                  />
                </div>
              </div>

              {/* Added Products List */}
              {items.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-base">{t("dealer.newSale.products.added", { 0: items.length })}</Label>
                  </div>

                  {items.map((item, index) => {
                    const availableUnits = getAvailableUnits(item.product);
                    const hasAlternateUnits = availableUnits.length > 1;
                    const currentUnit = item.unit || item.product?.unit || "";
                    const currentUnitFactor =
                      availableUnits.find((u) => u.unitName === currentUnit)
                        ?.conversionFactor || 1;
                    const stockInCurrentUnit =
                      item.product && currentUnitFactor
                        ? item.product.currentStock / currentUnitFactor
                        : undefined;
                    return (
                      <div
                        key={index}
                        className="p-4 border rounded-lg space-y-3 bg-muted/30"
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <h4 className="font-medium">{item.product?.name || t("dealer.newSale.products.unknown")}</h4>
                            <p className="text-sm text-muted-foreground">
                              {t("dealer.newSale.products.stock", { stock: item.product?.currentStock || 0, unit: item.product?.unit || "" })}
                            </p>
                          </div>
                          <WriteButton
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeItem(index)}
                            className="h-8 w-8"
                          >
                            <XCircle className="h-4 w-4 text-destructive" />
                          </WriteButton>
                        </div>

                        <div className={`grid gap-3 ${hasAlternateUnits ? "grid-cols-4" : "grid-cols-3"}`}>
                          {/* Unit selector - only shown when alternate units exist */}
                          {hasAlternateUnits && (
                            <div>
                              <Label htmlFor={`unit-${index}`} className="text-xs">Unit</Label>
                              <Select
                                value={item.unit || item.product?.unit || ""}
                                onValueChange={(value) => handleUnitChange(index, value)}
                              >
                                <SelectTrigger className="h-9 bg-white">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-white">
                                  {availableUnits.map((u) => (
                                    <SelectItem key={u.unitName} value={u.unitName}>
                                      {u.unitName}{u.conversionFactor !== 1 ? ` (${u.conversionFactor} ${item.product?.unit})` : ""}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          )}

                          <div>
                            <Label htmlFor={`quantity-${index}`} className="text-xs">{t("dealer.newSale.products.quantity")}</Label>
                            <Input
                              id={`quantity-${index}`}
                              type="number"
                              min="0.01"
                              step="0.01"
                              max={stockInCurrentUnit != null ? stockInCurrentUnit : undefined}
                              value={item.quantity || ""}
                              onChange={(e) =>
                                updateItem(index, "quantity", parseFloat(e.target.value) || 0)
                              }
                              className="h-9"
                            />
                            {stockInCurrentUnit != null &&
                              item.quantity > stockInCurrentUnit && (
                                <p className="text-xs text-destructive mt-1">
                                  Exceeds stock ({stockInCurrentUnit.toFixed(2)} {currentUnit})
                                </p>
                              )}
                          </div>

                          <div>
                            <Label htmlFor={`unitPrice-${index}`} className="text-xs">
                              {t("dealer.newSale.products.unitPrice")}
                              {item.unit && item.unit !== item.product?.unit ? ` / ${item.unit}` : ""}
                            </Label>
                            <Input
                              id={`unitPrice-${index}`}
                              type="number"
                              min="0"
                              step="0.01"
                              value={item.unitPrice || ""}
                              onChange={(e) =>
                                updateItem(index, "unitPrice", parseFloat(e.target.value) || 0)
                              }
                              className="h-9"
                            />
                          </div>

                          <div>
                            <Label className="text-xs">{t("dealer.newSale.products.total")}</Label>
                            <div className="h-9 flex items-center font-semibold">
                              {formatCurrency(item.quantity * item.unitPrice)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 border-2 border-dashed rounded-lg">
                  <Package className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                  <p className="text-sm text-muted-foreground">
                    {t("dealer.newSale.products.noneAdded")}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Discount Section */}
          {items.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("dealer.newSale.discount.title")}</CardTitle>
                <CardDescription>{t("dealer.newSale.discount.description")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>{t("dealer.newSale.discount.type")}</Label>
                    <Select
                      value={discountType}
                      onValueChange={(v: "PERCENT" | "FLAT") => setDiscountType(v)}
                    >
                      <SelectTrigger className="bg-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-white">
                        <SelectItem value="PERCENT">{t("dealer.newSale.discount.percent")}</SelectItem>
                        <SelectItem value="FLAT">{t("dealer.newSale.discount.flat")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>{t("dealer.newSale.discount.value")}</Label>
                    <Input
                      type="number"
                      min={0}
                      step={discountType === "PERCENT" ? 1 : 0.01}
                      max={discountType === "PERCENT" ? 100 : subtotal}
                      value={discountValue || ""}
                      onChange={(e) =>
                        setDiscountValue(parseFloat(e.target.value) || 0)
                      }
                      placeholder={discountType === "PERCENT" ? "e.g. 10" : "e.g. 100"}
                    />
                  </div>
                </div>
                {discountValue > 0 && (
                  <p className="text-sm text-muted-foreground">
                    {discountType === "PERCENT"
                      ? t("dealer.newSale.discount.label", { amount: discountAmount.toFixed(2), percent: Math.min(100, discountValue) })
                      : t("dealer.newSale.discount.labelFlat", { amount: discountAmount.toFixed(2) })}
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Payment Section */}
          {items.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t("dealer.newSale.payment.title")}</CardTitle>
                <CardDescription>{t("dealer.newSale.payment.description")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Payment Method dropdown removed — the backend derives it
                    from the picked CashAccount in the AccountPicker below. */}
                <div className="space-y-2">
                  <Label htmlFor="paidAmount">{t("dealer.newSale.payment.paid")}</Label>
                  <Input
                    id="paidAmount"
                    type="number"
                    min="0"
                    step="0.01"
                    max={finalTotal}
                    value={paidAmount || ""}
                    onChange={(e) => setPaidAmount(parseFloat(e.target.value) || 0)}
                    placeholder="0.00"
                    className="h-9"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t("dealer.newSale.payment.creditHint")}
                  </p>
                </div>

                {paidAmount > 0 && cashflowAccounts.some((a) => a.type === "BANK" && a.archivedAt === null) && (
                  <div className="space-y-2">
                    <Label>Received into</Label>
                    <AccountPicker
                      accounts={cashflowAccounts}
                      value={accountId}
                      onChange={setAccountId}
                      autoHideSingleCash
                    />
                  </div>
                )}

                {dueAmount > 0 && (
                  <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg">
                    <div className="flex justify-between items-center">
                      <span className="font-medium text-orange-800">{t("dealer.newSale.payment.due")}</span>
                      <span className="font-bold text-lg text-orange-600">
                        {formatCurrency(dueAmount)}
                      </span>
                    </div>
                    <p className="text-sm text-orange-700 mt-1">
                      {t("dealer.newSale.payment.creditNote")}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Notes Section */}
          <Card>
            <CardHeader>
              <CardTitle>{t("dealer.newSale.notes.title")}</CardTitle>
              <CardDescription>{t("dealer.newSale.notes.description")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="notes">{t("dealer.newSale.notes.label")}</Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("dealer.newSale.notes.placeholder")}
                  rows={4}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Summary Section */}
        <div className="lg:col-span-1">
          <div className="sticky top-6 space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>{t("dealer.newSale.summary.title")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t("dealer.newSale.summary.items")}</span>
                    <span className="font-medium">{items.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t("dealer.newSale.summary.quantity")}</span>
                    <span className="font-medium text-right">
                      {quantitySummary}
                    </span>
                  </div>
                  {paidAmount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t("dealer.newSale.summary.paid")}</span>
                      <span className="font-medium text-green-600">
                        {formatCurrency(paidAmount)}
                      </span>
                    </div>
                  )}
                  {dueAmount > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t("dealer.newSale.summary.due")}</span>
                      <span className="font-medium text-orange-600">
                        {formatCurrency(dueAmount)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">{t("dealer.newSale.summary.subtotal")}</span>
                    <span className="font-medium">{formatCurrency(subtotal)}</span>
                  </div>
                  {discountValue > 0 && (
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">{t("dealer.newSale.summary.discount")}</span>
                      <span className="font-medium text-green-600">
                        - {formatCurrency(discountAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between items-center pt-2">
                    <span className="font-medium">{t("dealer.newSale.summary.final")}</span>
                    <span className="text-2xl font-bold">
                      {formatCurrency(finalTotal)}
                    </span>
                  </div>
                </div>

                <div className="pt-4 space-y-2">
                  <WriteButton
                    onClick={handleSubmit}
                    disabled={createSaleMutation.isPending || !customerId || items.length === 0}
                    className="w-full"
                  >
                    {createSaleMutation.isPending ? t("dealer.newSale.summary.creating") : t("dealer.newSale.summary.create")}
                  </WriteButton>
                  <Button
                    variant="outline"
                    onClick={() => router.back()}
                    className="w-full"
                  >
                    {t("dealer.newSale.summary.cancel")}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {items.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("dealer.newSale.summary.bill")}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    {items.map((item, index) => {
                      const lineTotal = item.quantity * item.unitPrice;
                      const displayUnit = item.unit && item.unit !== item.product?.unit ? item.unit : item.product?.unit || "";
                      return (
                        <div key={index} className="text-sm space-y-1">
                          <div className="font-medium">{item.product?.name || "Unknown"}</div>
                          <div className="text-xs text-muted-foreground flex justify-between">
                            <span>
                              {item.quantity} {displayUnit} × रू {item.unitPrice.toFixed(2)}
                            </span>
                            <span className="font-semibold text-foreground">
                              रू {lineTotal.toFixed(2)}
                            </span>
                          </div>
                          {index < items.length - 1 && (
                            <div className="border-b pt-2" />
                          )}
                        </div>
                      );
                    })}

                    {/* Grand Total */}
                    <div className="border-t-2 pt-3 mt-3">
                      {discountValue > 0 && (
                        <>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">{t("dealer.newSale.summary.subtotal")}</span>
                            <span>{formatCurrency(subtotal)}</span>
                          </div>
                          <div className="flex justify-between text-sm">
                            <span className="text-muted-foreground">{t("dealer.newSale.summary.discount")}</span>
                            <span className="text-green-600">- {formatCurrency(discountAmount)}</span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between items-center pt-1">
                        <span className="font-semibold">{t("dealer.newSale.summary.grand")}</span>
                        <span className="text-lg font-bold">
                          {formatCurrency(finalTotal)}
                        </span>
                      </div>
                      {paidAmount > 0 && (
                        <div className="flex justify-between items-center mt-2 text-xs">
                          <span className="text-muted-foreground">{t("dealer.newSale.summary.paid")}</span>
                          <span className="font-medium text-green-600">
                            {formatCurrency(paidAmount)}
                          </span>
                        </div>
                      )}
                      {dueAmount > 0 && (
                        <div className="flex justify-between items-center mt-1 text-xs">
                          <span className="text-muted-foreground">{t("dealer.newSale.summary.due")}</span>
                          <span className="text-orange-600 font-semibold">
                            {formatCurrency(dueAmount)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Create Customer Dialog */}
      <Dialog open={isCreateCustomerOpen} onOpenChange={setIsCreateCustomerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dealer.newSale.createCustomer.title")}</DialogTitle>
            <DialogDescription>
              {t("dealer.newSale.createCustomer.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-customer-name">{t("dealer.newSale.createCustomer.name")}</Label>
              <Input
                id="new-customer-name"
                value={newCustomerData.name}
                onChange={(e) =>
                  setNewCustomerData({ ...newCustomerData, name: e.target.value })
                }
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-customer-phone">{t("dealer.newSale.createCustomer.phone")}</Label>
              <Input
                id="new-customer-phone"
                type="tel"
                value={newCustomerData.phone}
                onChange={(e) =>
                  setNewCustomerData({ ...newCustomerData, phone: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-customer-address">{t("dealer.newSale.createCustomer.address")}</Label>
              <Input
                id="new-customer-address"
                value={newCustomerData.address}
                onChange={(e) =>
                  setNewCustomerData({ ...newCustomerData, address: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-customer-category">{t("dealer.newSale.createCustomer.category")}</Label>
              <Input
                id="new-customer-category"
                value={newCustomerData.category}
                onChange={(e) =>
                  setNewCustomerData({ ...newCustomerData, category: e.target.value })
                }
                placeholder={t("dealer.newSale.createCustomer.placeholder")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsCreateCustomerOpen(false)}
            >
              {t("dealer.newSale.summary.cancel")}
            </Button>
            <WriteButton
              onClick={handleCreateCustomer}
              disabled={createCustomerMutation.isPending}
            >
              {createCustomerMutation.isPending ? t("dealer.newSale.createCustomer.creating") : t("dealer.newSale.createCustomer.create")}
            </WriteButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Print Prompt Dialog */}
      <Dialog
        open={isPrintPromptOpen}
        onOpenChange={(open) => {
          if (open) return;
          // Closing the prompt (Esc / outside click) acts like "Later", so the
          // filled form is never left open to be saved a second time.
          setIsPrintPromptOpen(false);
          setSavedSaleForPrint(null);
          router.push("/dealer/dashboard/sales");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("bills.savedTitle")}</DialogTitle>
            <DialogDescription>{t("bills.savedBody")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setIsPrintPromptOpen(false);
                setSavedSaleForPrint(null);
                router.push("/dealer/dashboard/sales");
              }}
            >
              {t("bills.later")}
            </Button>
            <Button
              variant="outline"
              disabled={!savedSaleForPrint?.id}
              onClick={() => {
                const saleId = savedSaleForPrint?.id;
                setIsPrintPromptOpen(false);
                setSavedSaleForPrint(null);
                router.push(saleId ? `${dealerBillPrintHref(saleId)}?print=1` : "/dealer/dashboard/sales");
              }}
            >
              <Printer className="mr-2 h-4 w-4" />
              {t("bills.print")}
            </Button>
            <Button
              disabled={!savedSaleForPrint?.id}
              onClick={() => {
                const saleId = savedSaleForPrint?.id;
                setIsPrintPromptOpen(false);
                setSavedSaleForPrint(null);
                if (saleId) setBillSaleId(saleId);
              }}
            >
              <Share2 className="mr-2 h-4 w-4" />
              {t("bills.shareBill")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DealerSaleBill
        saleId={billSaleId}
        onClose={() => {
          setBillSaleId(null);
          router.push("/dealer/dashboard/sales");
        }}
      />
    </div>
  );
}
