"use client";

import { BroilerWeightDiscountField } from "@/components/sales/BroilerWeightDiscountField";
import { computeBroilerSaleAmount, parseWeightDiscountPercent, previewBillDiscount, type BillDiscountType } from "@/fetchers/sale/broilerSaleAmount";
import { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { useIsViewOnly } from "@/common/store/store";
import { Input } from "@/common/components/ui/input";
import { Badge } from "@/common/components/ui/badge";
import { Modal, ModalContent, ModalFooter } from "@/common/components/ui/modal";
import { Label } from "@/common/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/common/components/ui/alert-dialog";
import { DataTable } from "@/common/components/ui/data-table";
import {
  Plus,
  Search,

  Users,

  CreditCard,

  Loader2,
  Eye,
  Edit,
  Printer,
  ReceiptText,
  Share2,
  Trash2,
  UserPlus,
  Receipt,
  ChevronLeft,
  ChevronRight,
  X,
  MoreHorizontal,
  CalendarDays,
} from "lucide-react";
import {
  useSalesManagement,
  useGetCustomersForSales,
  useGetCustomersForSalesPage,
  useGetEggInventory,
  useCreateCustomer,
  useUpdateCustomer,
  useDeleteCustomer,
  useGetSalePayments,
  useGetCustomer,
  useAddCustomerPayment,
  useSoftDeleteCustomerPayment,
} from "@/fetchers/sale/saleQueries";

import { useGetAllBatches } from "@/fetchers/batches/batchQueries";
import { useGetUserFarms } from "@/fetchers/farms/farmQueries";
import { useGetCashflowAccountOptions } from "@/fetchers/farmer/farmerCashflowQueries";
import { AccountPicker } from "@/components/cashflow/AccountPicker";
import { DeleteSaleDialog } from "@/components/sales/DeleteSaleDialog";
import { FarmerSaleBill, farmerBillPrintHref } from "./_components/FarmerSaleBill";
import { useGetEggTypes } from "@/fetchers/eggTypes/eggTypeQueries";
import { toast } from "sonner";
import { DateDisplay } from "@/common/components/ui/date-display";
import { DateInput } from "@/common/components/ui/date-input";
import { ImageUpload } from "@/common/components/ui/image-upload";
import { useI18n } from "@/i18n/useI18n";
import { formatRupeesExact, getTodayLocalDate } from "@/common/lib/utils";
import { getNepalTodayAd, toNepalDayAd } from "@/common/lib/nepali-date";
import { StatTile, rupees } from "@/components/dashboard/StatsCards";
import { Popover, PopoverContent, PopoverTrigger } from "@/common/components/ui/popover";
import axiosInstance from "@/common/lib/axios";
import { BusinessDownloadDialog, fetchAllPages } from "@/components/downloads/BusinessDownloadDialog";

// Types
type TabType = "sales" | "parties" | "payments";

interface SalesFilters {
  search: string;
  itemType: string;
  isCredit: string;
  startDate: string;
  endDate: string;
  customerId: string;
}

interface PartyFilters {
  search: string;
  category: string;
  hasBalance: string;
}

interface PaymentFilters {
  search: string;
  startDate: string;
  endDate: string;
}

const OPEN_MODAL_PARAM = "openModal";
const LEDGER_PAGE_LIMIT = 10;

export default function SalesLedgerPage() {
  const { t } = useI18n();
  const isViewOnly = useIsViewOnly();
  const searchParams = useSearchParams();
  const router = useRouter();
  // State management
  const [activeTab, setActiveTab] = useState<TabType>("sales");
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [isPrintPromptOpen, setIsPrintPromptOpen] = useState(false);
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  // Party details is now a dedicated page (see /sales-ledger/party/[partyId])
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState<any | null>(null);
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [partyToDelete, setPartyToDelete] = useState<string | null>(null);
  const [selectedParty, setSelectedParty] = useState<any>(null);
  const [salesPage, setSalesPage] = useState(1);
  const [partyPage, setPartyPage] = useState(1);
  const [paymentsPage, setPaymentsPage] = useState(1);

  // Payment delete mode
  const [showDeletedPayments, setShowDeletedPayments] = useState(false);
  const [isPaymentDeleteMode, setIsPaymentDeleteMode] = useState(false);
  const [selectedPaymentIds, setSelectedPaymentIds] = useState<Set<string>>(new Set());
  const [isConfirmPaymentDeleteOpen, setIsConfirmPaymentDeleteOpen] = useState(false);
  const [isPaymentPasswordModalOpen, setIsPaymentPasswordModalOpen] = useState(false);
  const [paymentDeletePasswordForm, setPaymentDeletePasswordForm] = useState({ password: "" });
  const [paymentDeleteError, setPaymentDeleteError] = useState<{ message: string } | null>(null);
  const [savedSaleForPrint, setSavedSaleForPrint] = useState<any>(null);
  const [billSaleId, setBillSaleId] = useState<string | null>(null);
  const softDeletePayment = useSoftDeleteCustomerPayment();

  // Filters
  const [salesFilters, setSalesFilters] = useState<SalesFilters>({
    search: "",
    itemType: "",
    isCredit: "",
    startDate: "",
    endDate: "",
    customerId: "",
  });

  const [partyFilters, setPartyFilters] = useState<PartyFilters>({
    search: "",
    category: "",
    hasBalance: "",
  });

  const [paymentFilters, setPaymentFilters] = useState<PaymentFilters>({
    search: "",
    startDate: "",
    endDate: "",
  });

  type EggLineRow = { eggTypeId: string; quantity: string; unitPrice: string };
  // Form states
  const [saleForm, setSaleForm] = useState<{
    farmId: string;
    batchId: string;
    itemType: string;
    eggTypeId: string;
    eggLineItems: EggLineRow[];
    rate: string;
    quantity: string;
    weight: string;
    weightDiscountEnabled: boolean;
    weightDiscountPercent: string;
    discountType: BillDiscountType;
    discountValue: string;
    date: string;
    remaining: boolean;
    customerId: string;
    customerName: string;
    contact: string;
    customerCategory: string;
    balance: string;
    accountId: string;
  }>({
    farmId: "",
    batchId: "",
    itemType: "Chicken_Meat",
    eggTypeId: "",
    eggLineItems: [{ eggTypeId: "", quantity: "", unitPrice: "" }],
    rate: "",
    quantity: "",
    weight: "",
    weightDiscountEnabled: false,
    weightDiscountPercent: "",
    discountType: "FLAT",
    discountValue: "",
    date: getTodayLocalDate(),
    remaining: false,
    customerId: "",
    customerName: "",
    contact: "",
    customerCategory: "Chicken",
    balance: "",
    accountId: "",
  });

  // Bill before the bill discount (after any weight discount), then the discount preview.
  // The server works out the same numbers when the sale is saved.
  const saleSubtotal = (() => {
    if (saleForm.itemType === "EGGS") {
      return saleForm.eggLineItems.reduce(
        (s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0),
        0
      );
    }
    if (saleForm.itemType === "Chicken_Meat") {
      return computeBroilerSaleAmount(
        Number(saleForm.weight || 0),
        Number(saleForm.rate || 0),
        parseWeightDiscountPercent(saleForm.weightDiscountEnabled, saleForm.weightDiscountPercent)
      ).amount;
    }
    return Number(saleForm.rate || 0) * Number(saleForm.quantity || 0);
  })();
  const billPreview = previewBillDiscount(saleSubtotal, saleForm.discountType, saleForm.discountValue);

  const [useCustomInvoice, setUseCustomInvoice] = useState(false);
  const [showSaleMoreOptions, setShowSaleMoreOptions] = useState(false);
  useEffect(() => {
    if (!isSaleModalOpen) setShowSaleMoreOptions(false);
  }, [isSaleModalOpen]);
  const [invoiceNumber, setInvoiceNumber] = useState("");

  const [partyForm, setPartyForm] = useState({
    name: "",
    phone: "",
    category: "Chicken",
    address: "",
    openingBalanceAmount: "",
    openingBalanceDirection: "OWED" as "OWED" | "ADVANCE",
  });

  const [paymentForm, setPaymentForm] = useState({
    amount: "",
    date: getTodayLocalDate(),
    description: "",
    reference: "",
    receiptUrl: "",
    accountId: "",
  });

  // Farmer cashflow accounts — needed by the "Received into" picker.
  const { data: cashflowAccounts } = useGetCashflowAccountOptions();
  const cashflowHasBanks = (cashflowAccounts ?? []).some(
    (a) => a.type === "BANK" && !a.archivedAt,
  );
  // Explicit Cash default so every mutation ships an accountId even when the
  // user doesn't touch the picker — avoids relying on the server fallback.
  const cashAccountId =
    (cashflowAccounts ?? []).find((a) => a.type === "CASH")?.id ?? "";
  const effectiveSaleAccountId = saleForm.accountId || cashAccountId;
  const effectivePaymentAccountId = paymentForm.accountId || cashAccountId;

  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>(
    {}
  );

  const [errors, setErrors] = useState<Record<string, string>>({});

  // Customer search for sales (same as home page)
  const [customerSearch, setCustomerSearch] = useState("");

  // Open Add Sale modal when navigating from home quick action (?openModal=sale)
  useEffect(() => {
    const openModal = searchParams.get(OPEN_MODAL_PARAM);
    if (openModal === "sale") {
      setIsSaleModalOpen(true);
      router.replace("/farmer/dashboard/sales-ledger", { scroll: false });
    }
  }, [searchParams, router]);

  // Ensure default date when modal opens (same as home page)
  useEffect(() => {
    if (isSaleModalOpen) {
      if (!saleForm.date) {
        const today = getTodayLocalDate();
        setSaleForm((p) => ({ ...p, date: today }));
      }
    }
  }, [isSaleModalOpen, saleForm.date]);

  // Data fetching
  const {
    sales,
    pagination,
    summary: salesSummary,
    categories,
    isLoading,
    error,
    createSale,
    deleteSale,
    isCreating,
  } = useSalesManagement({
    ...salesFilters,
    isCredit: salesFilters.isCredit
      ? salesFilters.isCredit === "true"
      : undefined,
    page: salesPage,
    limit: LEDGER_PAGE_LIMIT,
  });

  const { data: customers } =
    useGetCustomersForSales(customerSearch, {
      enabled: true,
    });

  const { data: partyResponse, isLoading: partiesLoading } =
    useGetCustomersForSalesPage({
      page: partyPage,
      limit: LEDGER_PAGE_LIMIT,
      search: partyFilters.search || undefined,
      category: partyFilters.category || undefined,
      hasBalance: partyFilters.hasBalance || undefined,
    }, {
      enabled: true,
    });

  const parties = partyResponse?.data || [];
  const partyPagination = partyResponse?.pagination;
  const partySummary = partyResponse?.summary;

  const { data: eggTypesData } = useGetEggTypes({ enabled: true });
  const eggTypes = eggTypesData?.data ?? [];
  const { data: eggInventoryResponse } = useGetEggInventory({
    batchId: saleForm.batchId || null,
    enabled: isSaleModalOpen && saleForm.itemType === "EGGS",
  });
  const eggInventory = eggInventoryResponse?.data;

  // Fetch farms and batches for sale form (same as home page)
  const { data: batchesResponse } = useGetAllBatches();
  const { data: farmsResponse } = useGetUserFarms("all");

  const activeBatches = batchesResponse?.data || [];
  const farms = farmsResponse?.data || [];

  // Customer management mutations
  const createCustomerMutation = useCreateCustomer();
  const updateCustomerMutation = useUpdateCustomer();
  const deleteCustomerMutation = useDeleteCustomer();
  const addCustomerPayment = useAddCustomerPayment();
  const paymentSubmittingRef = useRef(false);

  const selectedPartyId = selectedParty?.id as string | undefined;

  const { data: editingPartyDetail } = useGetCustomer(editingPartyId || "", {
    enabled: isPartyModalOpen && !!editingPartyId,
  });
  const editingPartyFull = editingPartyDetail?.data;

  // Fetch payments
  const { data: paymentsResponse, isLoading: paymentsLoading } = useGetSalePayments({
    page: paymentsPage,
    limit: LEDGER_PAGE_LIMIT,
    search: paymentFilters.search,
    startDate: paymentFilters.startDate,
    endDate: paymentFilters.endDate,
  }, {
    enabled: activeTab === "payments",
  });
  const payments = paymentsResponse?.data || [];
  const paymentsPagination = paymentsResponse?.pagination;
  const paymentsSummary = paymentsResponse?.summary;

  const downloadSales = async (range: { startDate?: string; endDate?: string }) => {
    const rows = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/sales", {
        params: {
          page: downloadPage,
          limit,
          search: salesFilters.search || undefined,
          itemType: salesFilters.itemType || undefined,
          isCredit: salesFilters.isCredit || undefined,
          customerId: salesFilters.customerId || undefined,
          ...range,
        },
      });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    return {
      columns: [
        { label: "Date", value: (row: any) => toNepalDayAd(row.date) },
        { label: "Invoice", value: (row: any) => row.invoiceNumber || "" },
        { label: "Customer", value: (row: any) => row.customer?.name || "—" },
        { label: "Item", value: (row: any) => row.itemType || row.description || "—" },
        { label: "Qty", value: (row: any) => (row.quantity != null ? Number(row.quantity) : "") },
        // Weight is the real weighed amount; billed weight is what the bill charged.
        { label: "Weight (kg)", value: (row: any) => (row.weight != null ? Number(row.weight).toFixed(2) : "") },
        {
          label: "Weight discount %",
          value: (row: any) => (row.weightDiscountPercent != null ? Number(row.weightDiscountPercent) : ""),
        },
        {
          label: "Billed weight (kg)",
          value: (row: any) =>
            row.weight != null && row.itemType === "Chicken_Meat"
              ? computeBroilerSaleAmount(
                  Number(row.weight),
                  0,
                  row.weightDiscountPercent == null ? null : Number(row.weightDiscountPercent)
                ).billedWeight.toFixed(2)
              : "",
        },
        { label: "Rate", value: (row: any) => (row.unitPrice != null ? Number(row.unitPrice).toFixed(2) : "") },
        // Subtotal and discount are empty when the sale has no bill discount; Amount is what the customer pays.
        { label: "Subtotal", value: (row: any) => (row.subtotalAmount != null ? Number(row.subtotalAmount).toFixed(2) : "") },
        {
          label: "Discount",
          value: (row: any) =>
            row.discount ? (row.discount.type === "PERCENT" ? `${Number(row.discount.value)}%` : "Flat") : "",
        },
        {
          label: "Discount amount",
          value: (row: any) =>
            row.subtotalAmount != null ? (Number(row.subtotalAmount) - Number(row.amount || 0)).toFixed(2) : "",
        },
        { label: "Amount", value: (row: any) => Number(row.amount || row.totalAmount || 0).toFixed(2) },
        // Set when the sale was saved; later payments go to the customer account.
        { label: "Paid at sale", value: (row: any) => Number(row.paidAmount || 0).toFixed(2) },
        { label: "Unpaid at sale", value: (row: any) => Number(row.dueAmount || 0).toFixed(2) },
        {
          label: "Payment",
          value: (row: any) => {
            const paid = Number(row.paidAmount) || 0;
            const total = Number(row.amount || row.totalAmount) || 0;
            if (paid > 0 && paid < total) return "Partially Paid";
            return row.isCredit ? "Credit" : "Cash";
          },
        },
        { label: "Note", value: (row: any) => row.description || "" },
      ],
      rows,
      summary: [{ label: "Total sales", value: rows.length }, { label: "Sales value", value: `Rs ${rows.reduce((sum: number, row: any) => sum + Number(row.amount || row.totalAmount || 0), 0).toFixed(2)}` }],
    };
  };

  const downloadParties = async () => {
    const rows = await fetchAllPages(async (downloadPage, limit) => {
      const { data } = await axiosInstance.get("/sales/customers", {
        params: { page: downloadPage, limit, search: partyFilters.search || undefined, category: partyFilters.category || undefined, hasBalance: partyFilters.hasBalance || undefined },
      });
      return { rows: data.data || [], totalPages: data.pagination?.totalPages };
    });
    return {
      columns: [
        { label: "Name", value: (row: any) => row.name },
        { label: "Phone", value: (row: any) => row.phone || "" },
        { label: "Category", value: (row: any) => row.category || "" },
        { label: "Address", value: (row: any) => row.address || "" },
        { label: "Balance", value: (row: any) => Number(row.balance || 0).toFixed(2) },
      ],
      rows,
      summary: [{ label: "Total parties", value: rows.length }],
    };
  };

  const salesTotalRows = Number(pagination?.total ?? 0);
  const salesTotalPages = Math.max(1, Number(pagination?.totalPages ?? 1));
  const salesCurrentPage = Math.min(Math.max(1, Number(pagination?.page ?? salesPage)), salesTotalPages);
  const salesShowingStart = salesTotalRows > 0 ? (salesCurrentPage - 1) * LEDGER_PAGE_LIMIT + 1 : 0;
  const salesShowingEnd = salesTotalRows > 0 ? Math.min(salesCurrentPage * LEDGER_PAGE_LIMIT, salesTotalRows) : 0;

  const partyTotalRows = Number(partyPagination?.total ?? 0);
  const partyTotalPages = Math.max(1, Number(partyPagination?.totalPages ?? 1));
  const partyCurrentPage = Math.min(Math.max(1, Number(partyPagination?.page ?? partyPage)), partyTotalPages);
  const partyShowingStart = partyTotalRows > 0 ? (partyCurrentPage - 1) * LEDGER_PAGE_LIMIT + 1 : 0;
  const partyShowingEnd = partyTotalRows > 0 ? Math.min(partyCurrentPage * LEDGER_PAGE_LIMIT, partyTotalRows) : 0;

  const paymentsTotalRows = Number(paymentsPagination?.total ?? 0);
  const paymentsTotalPages = Math.max(1, Number(paymentsPagination?.totalPages ?? 1));
  const paymentsCurrentPage = Math.min(Math.max(1, Number(paymentsPagination?.page ?? paymentsPage)), paymentsTotalPages);
  const paymentsShowingStart = paymentsTotalRows > 0 ? (paymentsCurrentPage - 1) * LEDGER_PAGE_LIMIT + 1 : 0;
  const paymentsShowingEnd = paymentsTotalRows > 0 ? Math.min(paymentsCurrentPage * LEDGER_PAGE_LIMIT, paymentsTotalRows) : 0;

  useEffect(() => {
    if (salesPage > salesTotalPages) {
      setSalesPage(salesTotalPages);
    }
  }, [salesPage, salesTotalPages]);

  useEffect(() => {
    if (partyPage > partyTotalPages) {
      setPartyPage(partyTotalPages);
    }
  }, [partyPage, partyTotalPages]);

  useEffect(() => {
    if (paymentsPage > paymentsTotalPages) {
      setPaymentsPage(paymentsTotalPages);
    }
  }, [paymentsPage, paymentsTotalPages]);

  // Computed values
  const salesStats = useMemo(() => {
    const totalSales = Number(salesSummary?.totalCount ?? sales.length);
    const totalAmount = Number(
      salesSummary?.totalAmount ??
        sales.reduce((sum: number, sale: any) => sum + Number(sale.amount), 0)
    );
    const totalWeight = Number(
      salesSummary?.totalWeight ??
        sales.reduce((sum: number, sale: any) => sum + Number(sale.weight || 0), 0)
    );
    const creditSales = Number(
      salesSummary?.creditSales ?? sales.filter((sale: any) => sale.isCredit).length
    );
    const creditAmount = Number(
      salesSummary?.creditAmount ??
        sales
          .filter((sale: any) => sale.isCredit)
          .reduce((sum: number, sale: any) => sum + Number(sale.amount), 0)
    );

    return {
      totalSales,
      totalAmount,
      totalWeight,
      creditSales,
      creditAmount,
      cashSales: Number(salesSummary?.cashSales ?? totalSales - creditSales),
      cashAmount: Number(salesSummary?.cashAmount ?? totalAmount - creditAmount),
    };
  }, [sales, salesSummary]);

  const partyStats = useMemo(() => {
    const totalParties = Number(partySummary?.totalParties ?? parties.length);
    const totalBalance = Number(
      partySummary?.totalBalance ??
        parties.reduce((sum: number, party: any) => sum + Number(party.balance || 0), 0)
    );
    const partiesWithBalance = Number(
      partySummary?.partiesWithBalance ??
        parties.filter((party: any) => Number(party.balance || 0) > 0).length
    );

    return { totalParties, totalBalance, partiesWithBalance };
  }, [parties, partySummary]);

  // Event handlers
  const handleSalesFilterChange = (key: keyof SalesFilters, value: string) => {
    setSalesPage(1);
    setSalesFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handlePartyFilterChange = (key: keyof PartyFilters, value: string) => {
    setPartyPage(1);
    setPartyFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handlePaymentFilterChange = (key: keyof PaymentFilters, value: string) => {
    setPaymentsPage(1);
    setPaymentFilters((prev) => ({ ...prev, [key]: value }));
  };

  // Unfiltered party totals for the top tiles (party filters must not change them).
  const { data: partyTotalsResponse, isLoading: partyTotalsLoading } = useGetCustomersForSalesPage(
    { page: 1, limit: 1 },
    { enabled: true }
  );
  const partyTotals = partyTotalsResponse?.summary
    ? {
        totalParties: Number(partyTotalsResponse.summary.totalParties ?? 0),
        totalBalance: Number(partyTotalsResponse.summary.totalBalance ?? 0),
        partiesWithBalance: Number(partyTotalsResponse.summary.partiesWithBalance ?? 0),
      }
    : partyStats;

  const itemTypeLabel = (value: string) => {
    if (value === "Chicken_Meat") return t("farmer.salesLedger.ui.chicken");
    if (value === "EGGS") return t("farmer.salesLedger.ui.eggs");
    if (!value) return "—";
    return value.charAt(0) + value.slice(1).toLowerCase().replace(/_/g, " ");
  };

  // Filter bars: search is typed into local state and applied after a short pause.
  const [salesSearchInput, setSalesSearchInput] = useState("");
  const [partySearchInput, setPartySearchInput] = useState("");
  const [paymentSearchInput, setPaymentSearchInput] = useState("");
  useEffect(() => {
    if (salesSearchInput === salesFilters.search) return;
    const timer = setTimeout(() => handleSalesFilterChange("search", salesSearchInput), salesSearchInput ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesSearchInput]);
  useEffect(() => {
    if (partySearchInput === partyFilters.search) return;
    const timer = setTimeout(() => handlePartyFilterChange("search", partySearchInput), partySearchInput ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partySearchInput]);
  useEffect(() => {
    if (paymentSearchInput === paymentFilters.search) return;
    const timer = setTimeout(() => handlePaymentFilterChange("search", paymentSearchInput), paymentSearchInput ? 300 : 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentSearchInput]);

  // Date range: AD YYYY-MM-DD inputs, sent as Nepal-day boundaries so "To = today" includes all of today.
  const [salesRange, setSalesRange] = useState({ from: "", to: "" });
  const [paymentRange, setPaymentRange] = useState({ from: "", to: "" });
  // Date boxes are hidden until the user asks for them, so an empty filter never shows a date.
  const [isSalesDateOpen, setIsSalesDateOpen] = useState(false);
  const [isPaymentDateOpen, setIsPaymentDateOpen] = useState(false);
  const openSalesDates = () => {
    const today = getNepalTodayAd();
    setSalesRange({ from: today, to: today });
    setIsSalesDateOpen(true);
  };
  const openPaymentDates = () => {
    const today = getNepalTodayAd();
    setPaymentRange({ from: today, to: today });
    setIsPaymentDateOpen(true);
  };
  const rangeIsValid = (range: { from: string; to: string }) => !range.from || !range.to || range.from <= range.to;
  const nepalDayStart = (day: string) => (day ? `${day}T00:00:00.000+05:45` : "");
  const nepalDayEnd = (day: string) => (day ? `${day}T23:59:59.999+05:45` : "");
  useEffect(() => {
    if (!rangeIsValid(salesRange)) return;
    const start = nepalDayStart(salesRange.from);
    const end = nepalDayEnd(salesRange.to);
    if (start === salesFilters.startDate && end === salesFilters.endDate) return;
    setSalesPage(1);
    setSalesFilters((prev) => ({ ...prev, startDate: start, endDate: end }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesRange.from, salesRange.to]);
  useEffect(() => {
    if (!rangeIsValid(paymentRange)) return;
    const start = nepalDayStart(paymentRange.from);
    const end = nepalDayEnd(paymentRange.to);
    if (start === paymentFilters.startDate && end === paymentFilters.endDate) return;
    setPaymentsPage(1);
    setPaymentFilters((prev) => ({ ...prev, startDate: start, endDate: end }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentRange.from, paymentRange.to]);

  const salesFiltersActive = Boolean(
    salesFilters.search || salesFilters.itemType || salesFilters.isCredit || salesFilters.startDate || salesFilters.endDate
  );
  const paymentFiltersActive = Boolean(paymentFilters.search || paymentFilters.startDate || paymentFilters.endDate);
  const clearSalesFilters = () => {
    setSalesSearchInput("");
    setSalesRange({ from: "", to: "" });
    setIsSalesDateOpen(false);
    setSalesPage(1);
    setSalesFilters((prev) => ({ ...prev, search: "", itemType: "", isCredit: "", startDate: "", endDate: "" }));
  };
  const clearPaymentFilters = () => {
    setPaymentSearchInput("");
    setPaymentRange({ from: "", to: "" });
    setIsPaymentDateOpen(false);
    setPaymentsPage(1);
    setPaymentFilters((prev) => ({ ...prev, search: "", startDate: "", endDate: "" }));
  };
  const [isPaymentMenuOpen, setIsPaymentMenuOpen] = useState(false);

  // Payment delete mode handlers
  function toggleAllPayments() {
    const selectablePayments = payments.filter(
      (p: any) => p.source === "CUSTOMER_RECEIPT" && !p.deletedAt
    );
    if (!selectablePayments.length) return;
    if (selectedPaymentIds.size === selectablePayments.length) {
      setSelectedPaymentIds(new Set());
    } else {
      setSelectedPaymentIds(new Set(selectablePayments.map((p: any) => p.id)));
    }
  }

  function toggleOnePayment(row: any) {
    setSelectedPaymentIds((prev) => {
      const next = new Set(prev);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  }

  function exitPaymentDeleteMode() {
    setIsPaymentDeleteMode(false);
    setSelectedPaymentIds(new Set());
  }

  async function confirmDeletePayments() {
    if (selectedPaymentIds.size === 0) return;
    setIsConfirmPaymentDeleteOpen(false);
    setIsPaymentPasswordModalOpen(true);
  }

  async function handlePaymentDeletePasswordConfirm() {
    if (isViewOnly) return;
    if (selectedPaymentIds.size === 0 || !paymentDeletePasswordForm.password) return;

    // Build a map of id -> customerId before deleting
    const idToCustomerId = new Map<string, string>();
    for (const p of payments) {
      if (selectedPaymentIds.has(p.id) && p.customerId) {
        idToCustomerId.set(p.id, p.customerId);
      }
    }

    const ids = Array.from(selectedPaymentIds);
    let failed = 0;
    let firstErrorMessage: string | null = null;

    try {
      for (const entryId of ids) {
        const customerId = idToCustomerId.get(entryId);
        if (!customerId) {
          failed += 1;
          continue;
        }
        try {
          await softDeletePayment.mutateAsync({
            customerId,
            transactionId: entryId,
            password: paymentDeletePasswordForm.password,
          });
        } catch (e: any) {
          failed += 1;
          const msg = e?.response?.data?.message;
          if (msg && !firstErrorMessage) firstErrorMessage = msg;
        }
      }

      exitPaymentDeleteMode();
      setIsPaymentPasswordModalOpen(false);
      setPaymentDeletePasswordForm({ password: "" });

      if (failed === 0) {
        toast.success("Payments deleted successfully");
      } else {
        setPaymentDeleteError({
          message: firstErrorMessage || `Failed to delete ${failed} payment(s)`,
        });
      }
    } catch (error) {
      toast.error("Password verification failed");
      setIsPaymentPasswordModalOpen(false);
      setPaymentDeletePasswordForm({ password: "" });
    }
  }

  // Handle sale form field updates (same as home page)
  const updateSaleField = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value, type } = e.target as HTMLInputElement;
    setSaleForm((p) => ({
      ...p,
      [name]:
        type === "checkbox" ? (e.target as HTMLInputElement).checked : value,
    }));

    // Weight discount only exists for chicken meat sales.
    if (name === "itemType" && value !== "Chicken_Meat") {
      setSaleForm((p) => ({ ...p, weightDiscountEnabled: false, weightDiscountPercent: "" }));
    }

    // If farm is changed, reset batch selection (same as home page)
    if (name === "farmId") {
      setSaleForm((p) => ({ ...p, batchId: "" }));
    }
  };

  const handleSaleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnly) return;
    console.log("🚀 Sales form submitted", saleForm);

    // Validation (same as home page)
    const errors: Record<string, string> = {};
    if (!saleForm.farmId) errors.farmId = t("farmer.salesLedger.validation.selectFarm");
    if (!saleForm.batchId) errors.batchId = t("farmer.salesLedger.validation.selectBatch");
    if (saleForm.itemType === "EGGS") {
      const validLines = saleForm.eggLineItems.filter(
        (l) => l.eggTypeId && Number(l.quantity) > 0 && Number(l.unitPrice) > 0
      );
      if (validLines.length === 0) {
        errors.eggLineItems = t("farmer.salesLedger.validation.addEggLine");
      }
    } else {
      if (!saleForm.rate) errors.rate = t("farmer.salesLedger.validation.enterRate");
      if (!saleForm.quantity) errors.quantity = t("farmer.salesLedger.validation.enterQuantity");
    }
    if (saleForm.itemType === "Chicken_Meat") {
      if (!saleForm.weight) errors.weight = t("farmer.salesLedger.validation.weightRequired");
    }
    if (!saleForm.date) errors.date = t("farmer.salesLedger.validation.selectDate");

    // Sanity check for Chicken_Meat
    if (saleForm.itemType === "Chicken_Meat") {
      const quantityNum = Number(saleForm.quantity || 0);
      const weightNum = Number(saleForm.weight || 0);
      if (quantityNum > 0 && weightNum > 0) {
        const avgWeightPerBird = weightNum / quantityNum;
        if (avgWeightPerBird < 0.5 || avgWeightPerBird > 5) {
          errors.weight = `Average weight per bird (${avgWeightPerBird.toFixed(2)}kg) seems unrealistic. Please check your values.`;
        }
      }
      if (
        saleForm.weightDiscountEnabled &&
        parseWeightDiscountPercent(true, saleForm.weightDiscountPercent) === null
      ) {
        errors.weightDiscountPercent = "Enter a discount above 0 and below 100";
      }
    }

    if (billPreview.error) {
      errors.discount =
        billPreview.error === "percentRange"
          ? t("farmer.salesLedger.saleModal.discountPercentRange")
          : t("farmer.salesLedger.saleModal.discountFlatRange");
    }

    // Customer validation for credit sales (align with home page)
    if (saleForm.remaining) {
      if (!saleForm.customerId && !saleForm.customerName) {
        errors.customerName =
          t("farmer.salesLedger.validation.selectOrEnterCustomer");
      }
      if (!saleForm.customerId && !saleForm.contact) {
        errors.contact = t("farmer.salesLedger.validation.contactRequired");
      }
      // Paid can't be more than the final total (after the bill discount).
      const totalAmount = billPreview.amount;
      const paidAmount = Number(saleForm.balance || 0);
      if (paidAmount > totalAmount) {
        errors.balance = `Paid amount cannot exceed total amount of ${formatRupeesExact(totalAmount)}`;
      }
    }

    if (Object.keys(errors).length > 0) {
      setErrors(errors);
      return;
    }

    try {
      let amount: number;
      let quantity: number;
      let unitPrice: number;
      let weight: number | null = null;

      if (saleForm.itemType === "EGGS") {
        const validLines = saleForm.eggLineItems.filter(
          (l) => l.eggTypeId && Number(l.quantity) > 0 && Number(l.unitPrice) > 0
        );
        quantity = validLines.reduce((s, l) => s + Number(l.quantity), 0);
        amount = validLines.reduce(
          (s, l) => s + Number(l.quantity) * Number(l.unitPrice),
          0
        );
        unitPrice = validLines.length > 0 ? Number(validLines[0].unitPrice) : 0;
      } else {
        quantity = parseFloat(saleForm.quantity);
        weight =
          saleForm.itemType === "Chicken_Meat"
            ? parseFloat(saleForm.weight)
            : null;
        unitPrice = parseFloat(saleForm.rate);
        amount =
          saleForm.itemType === "Chicken_Meat"
            ? computeBroilerSaleAmount(
                weight || 0,
                unitPrice,
                parseWeightDiscountPercent(saleForm.weightDiscountEnabled, saleForm.weightDiscountPercent)
              ).amount
            : unitPrice * quantity;
      }

      // `amount` is the bill before the bill discount; the customer pays billPreview.amount.
      const paidAmount = saleForm.remaining
        ? saleForm.balance
          ? parseFloat(saleForm.balance)
          : 0
        : billPreview.discount
          ? billPreview.amount
          : amount;

      const isCredit = saleForm.remaining;

      // Create sale data (same structure as home page) - backend will resolve categoryId
      const saleDateRaw = saleForm.date || "";
      const saleDateOnly = saleDateRaw.includes("T") ? saleDateRaw.split("T")[0] : saleDateRaw;
      const saleData: any = {
        date: saleDateOnly
          ? `${saleDateOnly}T00:00:00.000Z`
          : `${getNepalTodayAd()}T00:00:00.000Z`,
        amount,
        quantity,
        weight: weight ?? undefined,
        // null clears a saved discount when editing.
        ...(saleForm.itemType === "Chicken_Meat"
          ? {
              weightDiscountPercent: parseWeightDiscountPercent(
                saleForm.weightDiscountEnabled,
                saleForm.weightDiscountPercent
              ),
            }
          : {}),
        // null removes a saved bill discount when editing.
        discount: billPreview.discount,
        unitPrice,
        description: undefined,
        isCredit,
        paidAmount,
        farmId: saleForm.farmId,
        batchId: saleForm.batchId,
        itemType: saleForm.itemType,
        // Only matters when paidAmount > 0. We always ship an explicit
        // accountId — the UI defaults the picker to Cash — so the server
        // never has to fall back silently.
        ...(paidAmount > 0 && effectiveSaleAccountId ? { accountId: effectiveSaleAccountId } : {}),
        ...(invoiceNumber.trim() ? { invoiceNumber: invoiceNumber.trim() } : {}),
      };
      if (saleForm.itemType === "EGGS") {
        const validLines = saleForm.eggLineItems.filter(
          (l) => l.eggTypeId && Number(l.quantity) > 0 && Number(l.unitPrice) > 0
        );
        if (validLines.length > 0) {
          saleData.eggLineItems = validLines.map((l) => ({
            eggTypeId: l.eggTypeId,
            quantity: Number(l.quantity),
            unitPrice: Number(l.unitPrice),
          }));
        } else if (saleForm.eggTypeId) {
          saleData.eggTypeId = saleForm.eggTypeId;
        }
      }

      // Handle customer data (same as home page)
      if (saleForm.customerId) {
        saleData.customerId = saleForm.customerId;
      } else if (
        saleForm.remaining &&
        saleForm.customerName &&
        saleForm.contact
      ) {
        saleData.customerData = {
          name: saleForm.customerName,
          phone: saleForm.contact,
          category: saleForm.customerCategory,
          address: "",
        };
      }

      console.log("🚀 Sending sale data to API:", saleData);

      const createdSale = await createSale(saleData);
      setSavedSaleForPrint(createdSale?.data ?? createdSale);
      setIsPrintPromptOpen(true);
      toast.success(t("farmer.salesLedger.toast.saleCreated"));

      setIsSaleModalOpen(false);
      resetSaleForm();
      setCustomerSearch("");
      setErrors({});
    } catch (error) {
      console.error("Sale submission error:", error);
      // Show the server's reason (e.g. not enough eggs in stock) when there is one.
      const serverMessage = (error as any)?.response?.data?.message;
      setErrors({
        general:
          typeof serverMessage === "string" && serverMessage
            ? serverMessage
            : t("farmer.salesLedger.failedCreateSale"),
      });
    }
  };

  const handlePartySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnly) return;

    try {
      if (editingPartyId) {
        await updateCustomerMutation.mutateAsync({
          id: editingPartyId,
          data: {
            name: partyForm.name,
            phone: partyForm.phone,
            category: partyForm.category,
            address: partyForm.address,
          },
        });
        toast.success(t("farmer.salesLedger.toast.partyUpdated"));
      } else {
        const amt = Number(partyForm.openingBalanceAmount || 0);
        const hasOpening = Number.isFinite(amt) && amt !== 0;
        const openingBalance = hasOpening
          ? partyForm.openingBalanceDirection === "OWED"
            ? Math.abs(amt)
            : -Math.abs(amt)
          : undefined;

        await createCustomerMutation.mutateAsync({
          name: partyForm.name,
          phone: partyForm.phone,
          category: partyForm.category,
          address: partyForm.address,
          ...(openingBalance !== undefined && { openingBalance }),
          ...(openingBalance !== undefined && { openingBalanceNotes: "Opening balance" }),
        } as any);
        toast.success(t("farmer.salesLedger.toast.partyCreated"));
      }

      setIsPartyModalOpen(false);
      setEditingPartyId(null);
      setPartyForm({
        name: "",
        phone: "",
        category: "Chicken",
        address: "",
        openingBalanceAmount: "",
        openingBalanceDirection: "OWED",
      });
    } catch (error) {
      console.error("Party submission error:", error);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewOnly) return;
    // Block a second click (or Enter) while the first payment is still saving.
    if (paymentSubmittingRef.current || !validatePayment() || !selectedParty) return;
    paymentSubmittingRef.current = true;

    try {
      await addCustomerPayment.mutateAsync({
        customerId: selectedParty.id,
        data: {
          amount: Number(paymentForm.amount),
          date: paymentForm.date,
          description: paymentForm.description,
          reference: paymentForm.reference || undefined,
          receiptUrl: paymentForm.receiptUrl || undefined,
          ...(effectivePaymentAccountId ? { accountId: effectivePaymentAccountId } : {}),
        },
      });

      toast.success(t("farmer.salesLedger.toast.paymentRecorded"));
      setIsPaymentModalOpen(false);
      setPaymentForm({
        amount: "",
        date: getTodayLocalDate(),
        description: "",
        reference: "",
        receiptUrl: "",
        accountId: "",
      });
      setSelectedParty(null);
      setPaymentErrors({});
    } catch (error) {
      console.error("Failed to record payment:", error);
      toast.error(t("farmer.salesLedger.toast.paymentFailed"));
    } finally {
      paymentSubmittingRef.current = false;
    }
  };

  const validatePayment = (): boolean => {
    const errors: Record<string, string> = {};
    if (!paymentForm.amount) errors.amount = t("farmer.salesLedger.validation.amountRequired");
    if (!paymentForm.date) errors.date = t("farmer.salesLedger.validation.dateRequired");
    if (selectedParty && Number(paymentForm.amount) > selectedParty.balance) {
      errors.amount = `Amount cannot exceed balance of ${formatRupeesExact(selectedParty.balance)}`;
    }
    setPaymentErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const updatePaymentField = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setPaymentForm((prev) => ({ ...prev, [name]: value }));
    // Clear error when user starts typing
    if (paymentErrors[name]) {
      setPaymentErrors((prev) => ({ ...prev, [name]: "" }));
    }
  };

  const handleDeleteParty = (id: string) => {
    setPartyToDelete(id);
  };

  const confirmDeleteParty = async () => {
    if (isViewOnly) return;
    if (!partyToDelete) return;
    try {
      await deleteCustomerMutation.mutateAsync(partyToDelete);
      toast.success(t("farmer.salesLedger.toast.partyDeleted"));
    } catch (error) {
      console.error("Delete party error:", error);
      toast.error(t("farmer.salesLedger.toast.deletePartyFailed"));
    } finally {
      setPartyToDelete(null);
    }
  };

  const handleEditParty = (party: any) => {
    setEditingPartyId(party.id);
    setPartyForm({
      name: party.name || "",
      phone: party.phone || "",
      category: party.category || "Chicken",
      address: party.address || "",
      openingBalanceAmount: "",
      openingBalanceDirection: "OWED",
    });
    setIsPartyModalOpen(true);
  };

  const handleViewParty = (party: any) => {
    if (!party?.id) return;
    router.push(`/farmer/dashboard/sales-ledger/party/${party.id}`);
  };

  // Opening balance edit is handled on the party details page.

  const resetSaleForm = () => {
    setSaleForm((prev) => ({
      ...prev,
      itemType: "Chicken_Meat",
      eggTypeId: "",
      eggLineItems: [{ eggTypeId: "", quantity: "", unitPrice: "" }],
      rate: "",
      quantity: "",
      weight: "",
      weightDiscountEnabled: false,
      weightDiscountPercent: "",
      discountType: "FLAT",
      discountValue: "",
      date: getTodayLocalDate(),
      remaining: false,
      customerId: "",
      customerName: "",
      contact: "",
      customerCategory: "Chicken",
      balance: "",
      accountId: "",
    }));
    setCustomerSearch("");
    setUseCustomInvoice(false);
    setInvoiceNumber("");
    setErrors({});
  };

  // Table columns
  const salesColumns = [
    {
      key: "date",
      label: t("farmer.salesLedger.table.date"),
      type: "date" as const,
      width: "120px",
      render: (value: string) => <DateDisplay date={value} format="short" />,
    },
    {
      key: "invoiceNumber",
      label: "Invoice",
      width: "100px",
      render: (value: string | null) => (
        <span className="text-xs font-medium">{value || "—"}</span>
      ),
    },
    {
      key: "itemType",
      label: t("farmer.salesLedger.table.itemType"),
      type: "badge" as const,
      width: "120px",
      render: (value: string) => {
        const colors: Record<string, string> = {
          Chicken_Meat: "bg-green-100 text-green-800",
          EGGS: "bg-yellow-100 text-yellow-800",
          CHICKS: "bg-blue-100 text-blue-800",
          FEED: "bg-orange-100 text-orange-800",
          MEDICINE: "bg-red-100 text-red-800",
          EQUIPMENT: "bg-purple-100 text-purple-800",
          OTHER: "bg-gray-100 text-gray-800",
        };
        return (
          <Badge className={colors[value] || "bg-gray-100 text-gray-800"}>
            {itemTypeLabel(value)}
          </Badge>
        );
      },
    },
    {
      key: "customer",
      label: t("farmer.salesLedger.table.customer"),
      width: "150px",
      render: (_: any, row: any) => row.customer?.name || "—",
    },
    {
      key: "quantity",
      label: t("farmer.salesLedger.table.qty"),
      type: "number" as const,
      width: "120px",
      align: "center" as const,
      render: (value: unknown, row: any) => {
        const lines = row?.eggLines as { quantity: number; eggType?: { name: string } }[] | undefined;
        if (lines && lines.length > 0) {
          const breakdown = lines.map((l) => `${l.eggType?.name ?? "—"} ${l.quantity}`).join(", ");
          return (
            <div className="text-center">
              <div className="font-medium">{Number(row?.quantity ?? value ?? 0).toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">{breakdown}</div>
            </div>
          );
        }
        return <span>{value != null ? Number(value).toLocaleString() : "—"}</span>;
      },
    },
    {
      key: "weight",
      label: t("farmer.salesLedger.table.weightKg"),
      width: "100px",
      align: "center" as const,
      render: (value: number | null, row: any) => (
        <span className="text-sm">
          {value ? `${Number(value).toFixed(2)} kg` : "—"}
          {value && row?.weightDiscountPercent != null ? (
            <span className="ml-1 text-xs text-amber-700">−{Number(row.weightDiscountPercent)}%</span>
          ) : null}
        </span>
      ),
    },
    {
      key: "unitPrice",
      label: t("farmer.salesLedger.table.rate"),
      type: "currency" as const,
      width: "140px",
      align: "right" as const,
      render: (value: unknown, row: any) => {
        const lines = row?.eggLines as { quantity: number; unitPrice?: number | string; eggType?: { name: string } }[] | undefined;
        if (lines && lines.length > 0) {
          const breakdown = lines
            .map((l) => {
              const name = l.eggType?.name ?? "—";
              const rate = Number(l.unitPrice ?? 0);
              return `${name} ${formatRupeesExact(rate)}`;
            })
            .join(", ");
          return (
            <div className="text-right">
              <div className="text-xs text-muted-foreground">{breakdown}</div>
            </div>
          );
        }
        return value != null ? formatRupeesExact(value) : "—";
      },
    },
    {
      key: "amount",
      label: t("farmer.salesLedger.table.total"),
      type: "currency" as const,
      width: "120px",
      align: "right" as const,
      render: (value: unknown, row: any) => (
        <div>
          <div className="font-medium">{formatRupeesExact(value)}</div>
          {row?.discount && row?.subtotalAmount != null && (
            <div className="text-xs text-amber-700">
              {t("farmer.salesLedger.table.was")} {formatRupeesExact(row.subtotalAmount)} · −
              {row.discount.type === "PERCENT"
                ? `${Number(row.discount.value)}%`
                : formatRupeesExact(row.discount.value)}
            </div>
          )}
        </div>
      ),
    },
    {
      key: "isCredit",
      label: t("farmer.salesLedger.table.credit"),
      width: "80px",
      align: "center" as const,
      render: (value: boolean) => (
        <Badge
          variant="secondary"
          className={
            value
              ? "bg-orange-100 text-orange-800"
              : "bg-gray-100 text-gray-800"
          }
        >
          {value ? t("farmer.salesLedger.table.yes") : t("farmer.salesLedger.table.no")}
        </Badge>
      ),
    },
    {
      key: "actions",
      label: t("farmer.salesLedger.table.actions"),
      type: "actions" as const,
      width: "120px",
      align: "right" as const,
      render: (_: any, row: any) => (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setBillSaleId(row.id)}
            title={t("bills.openBill")}
            aria-label={t("bills.openBill")}
          >
            <ReceiptText className="h-4 w-4" />
          </Button>
          {/* Mirror the batch-page guard (components/batches/configs/salesColumns.tsx):
              deleting a sale on a closed batch would restock birds into a batch
              whose end-of-cycle totals are already locked. */}
          {row?.batch?.status === "COMPLETED" ? (
            <Badge variant="secondary" className="bg-gray-100 text-gray-500 text-xs">
              Closed
            </Badge>
          ) : (
            <WriteButton
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 hover:bg-red-50 hover:border-red-300"
              onClick={() => setSaleToDelete(row)}
              title={t("saleDelete.delete")}
              aria-label={t("saleDelete.delete")}
            >
              <Trash2 className="h-4 w-4" />
            </WriteButton>
          )}
        </div>
      ),
    },
  ];

  const partyColumns = [
    {
      key: "name",
      label: t("farmer.salesLedger.table.name"),
      width: "200px",
    },
    {
      key: "phone",
      label: t("farmer.salesLedger.table.phone"),
      width: "150px",
    },
    {
      key: "category",
      label: t("farmer.salesLedger.category"),
      width: "120px",
      render: (value: string) => <Badge variant="outline">{value}</Badge>,
    },
    {
      key: "balance",
      label: t("farmer.salesLedger.balance"),
      type: "currency" as const,
      width: "120px",
      align: "right" as const,
      render: (value: number) => (
        <span
          className={value > 0 ? "text-red-600 font-medium" : "text-green-600"}
        >
          {formatRupeesExact(value)}
        </span>
      ),
    },
    {
      key: "actions",
      label: t("farmer.salesLedger.table.actions"),
      type: "actions" as const,
      width: "120px",
      align: "right" as const,
      render: (_: any, row: any) => (
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => handleViewParty(row)}
            title={t("farmer.salesLedger.table.view")}
          >
            <Eye className="h-4 w-4" />
          </Button>
          <WriteButton
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0 hover:bg-green-50 hover:border-green-300 hover:text-green-700"
            onClick={() => {
              setSelectedParty(row);
              setPaymentForm({
                amount: "",
                date: getTodayLocalDate(),
                description: t("farmer.salesLedger.paymentFrom", { name: row.name }),
                reference: "",
                receiptUrl: "",
                accountId: "",
              });
              setPaymentErrors({});
              setIsPaymentModalOpen(true);
            }}
            disabled={Number(row.balance || 0) <= 0}
          >
            <Receipt className="h-4 w-4" />
          </WriteButton>
          <WriteButton
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => handleEditParty(row)}
          >
            <Edit className="h-4 w-4" />
          </WriteButton>
          <WriteButton
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0 hover:bg-red-50 hover:border-red-300"
            onClick={() => handleDeleteParty(row.id)}
            disabled={deleteCustomerMutation.isPending}
          >
            <Trash2 className="h-4 w-4" />
          </WriteButton>
        </div>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin" />
        <span className="ml-2">{t("farmer.salesLedger.loading")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">{t("farmer.salesLedger.title")}</h1>
          <p className="text-sm md:text-base text-muted-foreground">
            {t("farmer.salesLedger.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeTab === "parties" ? <BusinessDownloadDialog title="parties" fileName="farmer-parties" getData={downloadParties} hasDateFilter={false} /> : <BusinessDownloadDialog title="sales" fileName="farmer-sales" getData={downloadSales} />}
          <WriteButton
            variant="outline"
            size="sm"
            className="text-xs md:text-sm hover:bg-green-50 hover:text-green-700 border-green-200"
            onClick={() => setIsPartyModalOpen(true)}
          >
            <UserPlus className="mr-1 md:mr-2 h-3.5 w-3.5 md:h-4 md:w-4" />
            {t("farmer.salesLedger.addParty")}
          </WriteButton>
          <WriteButton
            size="sm"
            className="text-xs md:text-sm bg-primary hover:bg-primary/90"
            onClick={() => setIsSaleModalOpen(true)}
          >
            <Plus className="mr-1 md:mr-2 h-3.5 w-3.5 md:h-4 md:w-4" />
            {t("farmer.salesLedger.newSale")}
          </WriteButton>
        </div>
      </div>

      {/* Summary tiles (all tabs) */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: t("farmer.salesLedger.overview.sales"),
            icon: Receipt,
            value: Number(salesStats.totalSales || 0).toLocaleString("en-IN"),
            sub: `${rupees(salesStats.totalAmount)}${salesStats.totalWeight > 0 ? ` · ${salesStats.totalWeight.toFixed(2)} kg` : ""}${salesFiltersActive ? ` · ${t("farmer.salesLedger.ui.filtered")}` : ""}`,
            loading: isLoading && !salesSummary,
          }}
        />
        <StatTile
          tile={{
            label: t("farmer.salesLedger.ui.creditSales"),
            icon: CreditCard,
            value: Number(salesStats.creditSales || 0).toLocaleString("en-IN"),
            sub: `${t("farmer.salesLedger.ui.soldOnCredit", { amount: rupees(salesStats.creditAmount) })}${salesFiltersActive ? ` · ${t("farmer.salesLedger.ui.filtered")}` : ""}`,
            loading: isLoading && !salesSummary,
          }}
        />
        <StatTile
          tile={{
            label: t("farmer.salesLedger.overview.parties"),
            icon: Users,
            value: Number(partyTotals.totalParties || 0).toLocaleString("en-IN"),
            sub: `${partyTotals.partiesWithBalance} ${t("farmer.salesLedger.overview.owe")}`,
            loading: partyTotalsLoading && !partyTotalsResponse,
          }}
        />
        <StatTile
          tile={{
            label: t("farmer.salesLedger.ui.toReceive"),
            icon: CreditCard,
            value: rupees(partyTotals.totalBalance),
            valueClass: Math.round(partyTotals.totalBalance) > 0 ? "text-red-600" : "",
            sub: t("farmer.salesLedger.overview.outstanding"),
            loading: partyTotalsLoading && !partyTotalsResponse,
          }}
        />
      </div>

      {/* Tabs */}
      <div className="flex w-fit max-w-full gap-1 bg-muted p-1 rounded-lg overflow-x-auto">
        {[
          { id: "sales", label: t("farmer.salesLedger.tabs.sales"), icon: Receipt },
          { id: "parties", label: t("farmer.salesLedger.tabs.parties"), icon: Users },
          { id: "payments", label: t("farmer.salesLedger.tabs.payments"), icon: CreditCard },
        ].map((tab) => (
          <Button
            key={tab.id}
            variant={activeTab === tab.id ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab(tab.id as TabType)}
            className="flex items-center gap-1 md:gap-2 text-xs md:text-sm whitespace-nowrap"
          >
            <tab.icon className="h-3.5 w-3.5 md:h-4 md:w-4" />
            <span>{tab.label}</span>
          </Button>
        ))}
      </div>

      {/* Sales Tab */}
      {activeTab === "sales" && (
        <div className="space-y-4 md:space-y-6">
          {/* Sales Table */}
          <Card className="gap-3 py-0">
            <CardHeader className="px-3 pt-3 pb-0 md:px-6 md:pt-5">
              <CardTitle className="text-base md:text-lg">
                {t("farmer.salesLedger.salesRecords")}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {pagination?.total || 0} {t("farmer.salesLedger.total")}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3 pb-3 pt-0 md:px-6 md:pb-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={salesSearchInput}
                    onChange={(e) => setSalesSearchInput(e.target.value)}
                    placeholder={t("farmer.salesLedger.ui.searchSales")}
                    className="h-9 pl-8 text-sm"
                  />
                </div>
                <Select
                  value={salesFilters.itemType || "ALL"}
                  onValueChange={(v) => handleSalesFilterChange("itemType", v === "ALL" ? "" : v)}
                >
                  <SelectTrigger className="h-9 w-[calc(50%-0.25rem)] sm:w-36 bg-background text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">{t("farmer.salesLedger.ui.allItems")}</SelectItem>
                    <SelectItem value="Chicken_Meat">{t("farmer.salesLedger.ui.chicken")}</SelectItem>
                    <SelectItem value="EGGS">{t("farmer.salesLedger.ui.eggs")}</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  value={salesFilters.isCredit || "ALL"}
                  onValueChange={(v) => handleSalesFilterChange("isCredit", v === "ALL" ? "" : v)}
                >
                  <SelectTrigger className="h-9 w-[calc(50%-0.25rem)] sm:w-40 bg-background text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">{t("farmer.salesLedger.ui.allPayments")}</SelectItem>
                    <SelectItem value="false">{t("farmer.salesLedger.ui.cash")}</SelectItem>
                    <SelectItem value="true">{t("farmer.salesLedger.ui.credit")}</SelectItem>
                  </SelectContent>
                </Select>
                {isSalesDateOpen ? (
                  <>
                    <div className="flex w-full items-center gap-2 sm:w-auto">
                      <span className="shrink-0 text-sm text-muted-foreground">{t("farmer.salesLedger.ui.from")}</span>
                      <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                        <DateInput
                          value={salesRange.from}
                          onChange={(v) => setSalesRange((r) => ({ ...r, from: v ? v.split("T")[0] : "" }))}
                        />
                      </div>
                      <span className="shrink-0 text-sm text-muted-foreground">{t("farmer.salesLedger.ui.to")}</span>
                      <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                        <DateInput
                          value={salesRange.to}
                          onChange={(v) => setSalesRange((r) => ({ ...r, to: v ? v.split("T")[0] : "" }))}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={openSalesDates}>
                    <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                    {t("farmer.salesLedger.ui.dates")}
                  </Button>
                )}
                {(salesFiltersActive || salesSearchInput || salesRange.from || salesRange.to) && (
                  <Button type="button" variant="ghost" size="sm" className="h-9" onClick={clearSalesFilters}>
                    <X className="mr-1 h-3.5 w-3.5" />
                    {t("farmer.salesLedger.ui.clear")}
                  </Button>
                )}
              </div>
              {!rangeIsValid(salesRange) && (
                <p className="text-xs text-red-600">{t("farmer.salesLedger.ui.dateOrder")}</p>
              )}
              <div className="overflow-x-auto">
                <DataTable
                  data={sales}
                  columns={salesColumns}
                  emptyMessage={salesFiltersActive ? t("farmer.salesLedger.ui.noMatch") : undefined}
                  showFooter={true}
                  // Columns: Date · Invoice · Item Type · Customer · Quantity · Weight · Rate · Total · Credit · Actions.
                  // Label spans the first five; totals sit under Weight and Total.
                  footerCells={[
                    { content: `${t("farmer.salesLedger.table.total")}: ${salesStats.totalSales}`, colSpan: 5 },
                    salesStats.totalWeight > 0 ? `${salesStats.totalWeight.toFixed(2)} kg` : "",
                    null,
                    <span key="amount" className="font-semibold text-gray-900">
                      {formatRupeesExact(salesStats.totalAmount)}
                    </span>,
                    null,
                    null,
                  ]}
                />
              </div>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs md:text-sm text-muted-foreground">
                  Showing {salesShowingStart}-{salesShowingEnd} of {salesTotalRows}
                </div>
                <div className="flex items-center justify-between gap-3 sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSalesPage(salesCurrentPage - 1)}
                    disabled={salesCurrentPage <= 1 || isLoading}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" />
                    Previous
                  </Button>
                  <span className="text-sm font-medium">
                    Page {salesCurrentPage} of {salesTotalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSalesPage(salesCurrentPage + 1)}
                    disabled={salesCurrentPage >= salesTotalPages || isLoading}
                  >
                    Next
                    <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Parties Tab */}
      {activeTab === "parties" && (
        <div className="space-y-4 md:space-y-6">
          {/* Parties Table */}
          <Card className="gap-3 py-0">
            <CardHeader className="px-3 pt-3 pb-0 md:px-6 md:pt-5">
              <CardTitle className="text-base md:text-lg">
                {t("farmer.salesLedger.partiesTitle")}
                <span className="ml-2 text-sm font-normal text-muted-foreground">
                  {partyStats.totalParties} {t("farmer.salesLedger.total")}, {partyStats.partiesWithBalance} {t("farmer.salesLedger.overview.owe")}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="px-3 pb-3 pt-0 md:px-6 md:pb-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={partySearchInput}
                    onChange={(e) => setPartySearchInput(e.target.value)}
                    placeholder={t("farmer.salesLedger.ui.searchParties")}
                    className="h-9 pl-8 text-sm"
                  />
                </div>
                <Button
                  type="button"
                  variant={partyFilters.hasBalance === "true" ? "default" : "outline"}
                  size="sm"
                  className="h-9"
                  onClick={() => handlePartyFilterChange("hasBalance", partyFilters.hasBalance === "true" ? "" : "true")}
                >
                  {t("farmer.salesLedger.ui.owesOnly")}
                </Button>
              </div>
              {partiesLoading ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span className="ml-2 text-sm">{t("common.loading")}</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="overflow-x-auto">
                    <DataTable
                      data={parties}
                      columns={partyColumns}
                      showFooter={true}
                      footerContent={
                        <div className="flex items-center justify-between text-xs md:text-sm text-muted-foreground">
                          <span>{t("farmer.salesLedger.table.total")}: {partyStats.totalParties}</span>
                          <span>
                            {t("farmer.salesLedger.table.due")}: {formatRupeesExact(partyStats.totalBalance)}
                          </span>
                        </div>
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-xs md:text-sm text-muted-foreground">
                      Showing {partyShowingStart}-{partyShowingEnd} of {partyTotalRows}
                    </div>
                    <div className="flex items-center justify-between gap-3 sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPartyPage(partyCurrentPage - 1)}
                        disabled={partyCurrentPage <= 1 || partiesLoading}
                      >
                        <ChevronLeft className="mr-1 h-4 w-4" />
                        Previous
                      </Button>
                      <span className="text-sm font-medium">
                        Page {partyCurrentPage} of {partyTotalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setPartyPage(partyCurrentPage + 1)}
                        disabled={partyCurrentPage >= partyTotalPages || partiesLoading}
                      >
                        Next
                        <ChevronRight className="ml-1 h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Payments Tab */}
      {/* Payments Tab */}
          {activeTab === "payments" && (
        <div className="space-y-4 md:space-y-6">
          {/* Payments Table */}
          <Card className="gap-3 py-0">
            <CardHeader className="px-3 pt-3 pb-0 md:px-6 md:pt-5">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base md:text-lg">
                    {t("farmer.salesLedger.recentPayments")}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">
                      {paymentsPagination?.total || 0} {t("farmer.salesLedger.totalRecords")}
                    </span>
                  </CardTitle>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {isPaymentDeleteMode ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={exitPaymentDeleteMode}
                      >
                        <X className="h-3 w-3 mr-1" /> Cancel
                      </Button>
                      <WriteButton
                        className="bg-red-600 hover:bg-red-700 text-white h-7 text-xs"
                        size="sm"
                        disabled={selectedPaymentIds.size === 0 || softDeletePayment.isPending}
                        onClick={() => setIsConfirmPaymentDeleteOpen(true)}
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        {selectedPaymentIds.size}
                      </WriteButton>
                    </>
                  ) : (
                    <Popover open={isPaymentMenuOpen} onOpenChange={setIsPaymentMenuOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" size="sm" className="h-8" aria-label={t("farmer.salesLedger.ui.more")}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent align="end" className="w-52 p-1">
                        <button
                          type="button"
                          className="flex w-full items-center rounded-sm px-2 py-2 text-left text-sm hover:bg-gray-100"
                          onClick={() => {
                            setIsPaymentMenuOpen(false);
                            setShowDeletedPayments((v) => !v);
                          }}
                        >
                          <Eye className="mr-2 h-4 w-4" />
                          {showDeletedPayments ? t("farmer.salesLedger.ui.hideDeleted") : t("farmer.salesLedger.ui.showDeleted")}
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center rounded-sm px-2 py-2 text-left text-sm text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                          disabled={payments.length === 0 || isViewOnly}
                          title={isViewOnly ? "View-only access — this login cannot make changes" : undefined}
                          onClick={() => {
                            setIsPaymentMenuOpen(false);
                            setIsPaymentDeleteMode(true);
                          }}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          {t("farmer.salesLedger.ui.deleteEntries")}
                        </button>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-3 pb-3 pt-0 md:px-6 md:pb-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={paymentSearchInput}
                    onChange={(e) => setPaymentSearchInput(e.target.value)}
                    placeholder={t("farmer.salesLedger.ui.searchPayments")}
                    className="h-9 pl-8 text-sm"
                  />
                </div>
                {isPaymentDateOpen ? (
                  <>
                    <div className="flex w-full items-center gap-2 sm:w-auto">
                      <span className="shrink-0 text-sm text-muted-foreground">{t("farmer.salesLedger.ui.from")}</span>
                      <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                        <DateInput
                          value={paymentRange.from}
                          onChange={(v) => setPaymentRange((r) => ({ ...r, from: v ? v.split("T")[0] : "" }))}
                        />
                      </div>
                      <span className="shrink-0 text-sm text-muted-foreground">{t("farmer.salesLedger.ui.to")}</span>
                      <div className="min-w-0 flex-1 sm:w-40 sm:flex-none">
                        <DateInput
                          value={paymentRange.to}
                          onChange={(v) => setPaymentRange((r) => ({ ...r, to: v ? v.split("T")[0] : "" }))}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <Button type="button" variant="outline" size="sm" className="h-9" onClick={openPaymentDates}>
                    <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                    {t("farmer.salesLedger.ui.dates")}
                  </Button>
                )}
                {(paymentFiltersActive || paymentSearchInput || paymentRange.from || paymentRange.to) && (
                  <Button type="button" variant="ghost" size="sm" className="h-9" onClick={clearPaymentFilters}>
                    <X className="mr-1 h-3.5 w-3.5" />
                    {t("farmer.salesLedger.ui.clear")}
                  </Button>
                )}
              </div>
              {!rangeIsValid(paymentRange) && (
                <p className="text-xs text-red-600">{t("farmer.salesLedger.ui.dateOrder")}</p>
              )}
              {showDeletedPayments && (
                <p className="text-xs text-muted-foreground">{t("farmer.salesLedger.ui.showingDeleted")}</p>
              )}
              {paymentsLoading ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin" />
                  <span className="ml-2 text-sm">{t("farmer.salesLedger.loadingPayments")}</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <DataTable
                    data={showDeletedPayments ? payments : payments.filter((p: any) => !p.deletedAt)}
                    columns={[
                      {
                        key: "date",
                        label: t("farmer.salesLedger.table.date"),
                        width: "120px",
                        render: (value: string) => <DateDisplay date={value} format="short" />,
                      },
                      {
                        key: "sale",
                        label: t("farmer.salesLedger.table.customer"),
                        width: "200px",
                        render: (sale: any) => sale?.customer?.name || "—",
                      },
                      {
                        key: "description",
                        label: t("farmer.salesLedger.table.description"),
                        width: "250px",
                        render: (value: string) =>
                          value === "Initial payment"
                            ? t("farmer.salesLedger.ui.paidAtSale")
                            : value === "Payment received"
                              ? t("farmer.salesLedger.ui.paidLater")
                              : value || t("farmer.salesLedger.table.paymentLabel"),
                      },
                      {
                        key: "amount",
                        label: t("farmer.salesLedger.table.amount"),
                        type: "currency" as const,
                        width: "120px",
                        align: "right" as const,
                        render: (value: unknown) => formatRupeesExact(value),
                      },
                      {
                        key: "receiptUrl",
                        label: t("farmer.salesLedger.table.receipt"),
                        width: "100px",
                        align: "center" as const,
                        render: (value: string) =>
                          value ? (
                            <a
                              href={value}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center px-2 py-1 text-xs border rounded-md hover:bg-gray-50 text-blue-600"
                            >
                              <Eye className="h-3 w-3 mr-1" /> {t("farmer.salesLedger.table.view")}
                            </a>
                          ) : (
                            <span className="text-xs text-gray-400">—</span>
                          ),
                      },
                    ]}
                    selectable={isPaymentDeleteMode}
                    isAllSelected={
                      payments.filter((p: any) => p.source === "CUSTOMER_RECEIPT" && !p.deletedAt).length > 0 &&
                      selectedPaymentIds.size === payments.filter((p: any) => p.source === "CUSTOMER_RECEIPT" && !p.deletedAt).length
                    }
                    onToggleAll={toggleAllPayments}
                    isRowSelected={(row: any) => selectedPaymentIds.has(row.id)}
                    onToggleRow={toggleOnePayment}
                    getRowKey={(row: any) => row.id}
                    isRowSelectable={(row: any) => row.source === "CUSTOMER_RECEIPT" && !row.deletedAt}
                    rowClassName={(row: any) => row.deletedAt ? "opacity-40" : ""}
                    showFooter={true}
                    footerContent={
                      <div className="flex items-center justify-between text-xs md:text-sm text-muted-foreground w-full">
                        <span>{t("farmer.salesLedger.totalRecords")}: {paymentsTotalRows}</span>
                        <span>Total: {formatRupeesExact(paymentsSummary?.totalAmount ?? 0)}</span>
                      </div>
                    }
                  />
                </div>
              )}
              {!paymentsLoading && (
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs md:text-sm text-muted-foreground">
                    Showing {paymentsShowingStart}-{paymentsShowingEnd} of {paymentsTotalRows}
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPaymentsPage(paymentsCurrentPage - 1)}
                      disabled={paymentsCurrentPage <= 1 || paymentsLoading}
                    >
                      <ChevronLeft className="mr-1 h-4 w-4" />
                      Previous
                    </Button>
                    <span className="text-sm font-medium">
                      Page {paymentsCurrentPage} of {paymentsTotalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPaymentsPage(paymentsCurrentPage + 1)}
                      disabled={paymentsCurrentPage >= paymentsTotalPages || paymentsLoading}
                    >
                      Next
                      <ChevronRight className="ml-1 h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Sale Modal */}
      <Modal
        isOpen={isSaleModalOpen}
        onClose={() => {
          setIsSaleModalOpen(false);
          resetSaleForm();
          setCustomerSearch("");
          setErrors({});
        }}
        title={t("farmer.salesLedger.saleModal.addNewSale")}
        className="max-w-xl"
      >
        <form onSubmit={handleSaleSubmit}>
          <ModalContent>
            <div className="space-y-4">
              {errors.general && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md">
                  <p className="text-sm text-red-600">{errors.general}</p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
              {/* Farm Selection */}
              <div>
                <Label htmlFor="farmId">{t("farmer.salesLedger.saleModal.selectFarm")}</Label>
                <Select
                  value={saleForm.farmId}
                  onValueChange={(value) => {
                    const event = { target: { name: 'farmId', value } } as any;
                    updateSaleField(event);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("farmer.salesLedger.saleModal.chooseFarm")} />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    {farms.map((farm) => (
                      <SelectItem key={farm.id} value={farm.id}>
                        {farm.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.farmId && (
                  <p className="text-xs text-red-600 mt-1">{errors.farmId}</p>
                )}
              </div>

              {/* Batch Selection */}
              <div>
                <Label htmlFor="batchId">{t("farmer.salesLedger.saleModal.selectBatch")}</Label>
                <Select
                  value={saleForm.batchId}
                  onValueChange={(value) => {
                    const event = { target: { name: 'batchId', value } } as any;
                    updateSaleField(event);
                  }}
                  disabled={!saleForm.farmId}
                >
                  <SelectTrigger className={!saleForm.farmId ? "opacity-50" : ""}>
                    <SelectValue placeholder={t("farmer.salesLedger.saleModal.chooseBatch")} />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    {activeBatches
                      .filter(
                        (batch) =>
                          batch.status === "ACTIVE" &&
                          (!saleForm.farmId || batch.farmId === saleForm.farmId)
                      )
                      .map((batch) => (
                        <SelectItem key={batch.id} value={batch.id}>
                          {batch.batchNumber} - {batch.farm.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {errors.batchId && (
                  <p className="text-xs text-red-600 mt-1">{errors.batchId}</p>
                )}
              </div>

              </div>

              <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>{t("farmer.salesLedger.saleModal.date")}</Label>
                <DateInput
                  value={saleForm.date}
                  onChange={(v) =>
                    setSaleForm((p) => ({
                      ...p,
                      date: v.includes("T") ? v.split("T")[0] : v,
                    }))
                  }
                />
                {errors.date && (
                  <p className="text-xs text-red-600 mt-1">{errors.date}</p>
                )}
              </div>
              <div>
                <Label htmlFor="itemType">{t("farmer.salesLedger.saleModal.itemType")}</Label>
                <Select
                  value={saleForm.itemType}
                  onValueChange={(value) => {
                    const event = { target: { name: 'itemType', value } } as any;
                    updateSaleField(event);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("farmer.salesLedger.saleModal.selectItemType")} />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    <SelectItem value="EGGS">{t("farmer.salesLedger.eggs")}</SelectItem>
                    <SelectItem value="Chicken_Meat">{t("farmer.salesLedger.saleModal.chickenMeat")}</SelectItem>
                    <SelectItem value="OTHER">{t("farmer.salesLedger.other")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              </div>

              {saleForm.itemType === "EGGS" && (
                <div className="space-y-3">
                  <Label>{t("farmer.salesLedger.saleModal.eggLines")}</Label>
                  {eggInventory?.types && eggInventory.types.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      {t("farmer.salesLedger.saleModal.available")} {eggInventory.types.map((typ: { name: string; quantity: number }) => `${typ.name} ${typ.quantity}`).join(" · ")}
                    </p>
                  )}
                  {saleForm.eggLineItems.map((line, idx) => (
                    <div key={idx} className="flex flex-wrap items-end gap-2 p-2 border rounded-md bg-gray-50/50">
                      <div className="flex-1 min-w-[120px]">
                        <Label className="text-xs">{t("farmer.salesLedger.saleModal.type")}</Label>
                        <Select
                          value={line.eggTypeId}
                          onValueChange={(value) => {
                            setSaleForm((p) => ({
                              ...p,
                              eggLineItems: p.eggLineItems.map((l, i) =>
                                i === idx ? { ...l, eggTypeId: value } : l
                              ),
                            }));
                          }}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder={t("farmer.salesLedger.saleModal.eggType")} />
                          </SelectTrigger>
                          <SelectContent className="bg-white">
                            {/* A type already picked on another line is hidden, so one type is one line. */}
                            {eggTypes
                              .filter(
                                (et) =>
                                  et.id === line.eggTypeId ||
                                  !saleForm.eggLineItems.some((l, i) => i !== idx && l.eggTypeId === et.id)
                              )
                              .map((et) => (
                                <SelectItem key={et.id} value={et.id}>
                                  {et.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="w-24">
                        <Label className="text-xs">{t("farmer.salesLedger.table.qty")}</Label>
                        <Input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) => {
                            setSaleForm((p) => ({
                              ...p,
                              eggLineItems: p.eggLineItems.map((l, i) =>
                                i === idx ? { ...l, quantity: e.target.value } : l
                              ),
                            }));
                          }}
                          placeholder="0"
                          className="h-9"
                        />
                      </div>
                      <div className="w-28">
                        <Label className="text-xs">{t("farmer.salesLedger.saleModal.ratePerEgg")}</Label>
                        <Input
                          type="number"
                          min={0}
                          step="0.01"
                          value={line.unitPrice}
                          onChange={(e) => {
                            setSaleForm((p) => ({
                              ...p,
                              eggLineItems: p.eggLineItems.map((l, i) =>
                                i === idx ? { ...l, unitPrice: e.target.value } : l
                              ),
                            }));
                          }}
                          placeholder="0"
                          className="h-9"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-9 w-9 shrink-0"
                        onClick={() => {
                          setSaleForm((p) => ({
                            ...p,
                            eggLineItems: p.eggLineItems.filter((_, i) => i !== idx),
                          }));
                        }}
                        disabled={saleForm.eggLineItems.length <= 1}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSaleForm((p) => ({
                        ...p,
                        eggLineItems: [...p.eggLineItems, { eggTypeId: "", quantity: "", unitPrice: "" }],
                      }));
                    }}
                  >
                    {t("farmer.salesLedger.saleModal.addLine")}
                  </Button>
                  {errors.eggLineItems && (
                    <p className="text-xs text-red-600">{errors.eggLineItems}</p>
                  )}
                </div>
              )}

              {saleForm.itemType !== "EGGS" && (
                <div className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="quantity">
                        {saleForm.itemType === "Chicken_Meat"
                          ? t("farmer.salesLedger.saleModal.quantityBirds")
                          : t("farmer.salesLedger.saleModal.quantityUnits")}
                      </Label>
                      <Input
                        id="quantity"
                        name="quantity"
                        type="number"
                        value={saleForm.quantity}
                        onChange={updateSaleField}
                        placeholder={
                          saleForm.itemType === "Chicken_Meat"
                            ? t("farmer.salesLedger.saleModal.numberOfBirds")
                            : t("farmer.salesLedger.saleModal.numberOfUnits")
                        }
                      />
                      {errors.quantity && (
                        <p className="text-xs text-red-600 mt-1">
                          {errors.quantity}
                        </p>
                      )}
                    </div>
                    {saleForm.itemType === "Chicken_Meat" ? (
                      <div>
                        <Label htmlFor="weight">{t("farmer.salesLedger.saleModal.weightKg")}</Label>
                        <Input
                          id="weight"
                          name="weight"
                          type="number"
                          step="0.01"
                          value={saleForm.weight}
                          onChange={updateSaleField}
                          placeholder={t("farmer.salesLedger.saleModal.totalWeightKg")}
                        />
                        {errors.weight && (
                          <p className="text-xs text-red-600 mt-1">{errors.weight}</p>
                        )}
                        {saleForm.quantity && saleForm.weight && (
                          <p className="text-xs text-green-600 mt-1">
                            {t("farmer.salesLedger.saleModal.avgWeightPerBird")}{" "}
                            {(
                              Number(saleForm.weight) / Number(saleForm.quantity)
                            ).toFixed(2)}{" "}
                            kg
                          </p>
                        )}
                      </div>
                    ) : (
                      <div>
                        <Label htmlFor="rate">{t("farmer.salesLedger.saleModal.ratePerUnitLabel")}</Label>
                        <Input
                          id="rate"
                          name="rate"
                          type="number"
                          value={saleForm.rate}
                          onChange={updateSaleField}
                          placeholder={t("farmer.salesLedger.saleModal.ratePerUnit")}
                        />
                        {errors.rate && (
                          <p className="text-xs text-red-600 mt-1">{errors.rate}</p>
                        )}
                      </div>
                    )}
                  </div>
                  {saleForm.itemType === "Chicken_Meat" && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <Label htmlFor="rate">{t("farmer.salesLedger.saleModal.ratePerKgLabel")}</Label>
                        <Input
                          id="rate"
                          name="rate"
                          type="number"
                          value={saleForm.rate}
                          onChange={updateSaleField}
                          placeholder={t("farmer.salesLedger.saleModal.ratePerKg")}
                        />
                        {errors.rate && (
                          <p className="text-xs text-red-600 mt-1">{errors.rate}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="col-span-2">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="remaining"
                    checked={saleForm.remaining}
                    onChange={(e) =>
                      setSaleForm((prev) => ({
                        ...prev,
                        remaining: e.target.checked,
                      }))
                    }
                    className="h-4 w-4"
                  />
                  {t("farmer.salesLedger.saleModal.remainingBalance")}
                </label>
              </div>

              {saleForm.remaining && (
                <div className="grid md:grid-cols-2 gap-4 border rounded-md p-4">
                  <div>
                    <Label htmlFor="customerSearch">{t("farmer.salesLedger.saleModal.searchCustomer")}</Label>
                    <div className="relative">
                      <Input
                        id="customerSearch"
                        name="customerSearch"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder={t("farmer.salesLedger.saleModal.searchExistingCustomers")}
                        className="pr-8"
                      />
                      {customerSearch && (
                        <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 rounded-md shadow-lg z-10 max-h-48 overflow-y-auto">
                          {customers && customers.length > 0 ? (
                            customers.map((customer: any) => (
                              <div
                                key={customer.id}
                                className="px-3 py-2 hover:bg-gray-50 cursor-pointer border-b border-gray-100 last:border-b-0"
                                onClick={() => {
                                  setSaleForm((prev) => ({
                                    ...prev,
                                    customerId: customer.id,
                                    customerName: customer.name,
                                    contact: customer.phone || "",
                                    customerCategory:
                                      customer.category || "Chicken",
                                  }));
                                  setCustomerSearch("");
                                }}
                              >
                                <div className="font-medium">
                                  {customer.name}
                                </div>
                                <div className="text-sm text-gray-500">
                                  {customer.phone || "—"}
                                </div>
                                {customer.category && (
                                  <div className="text-xs text-blue-600">
                                    {customer.category}
                                  </div>
                                )}
                              </div>
                            ))
                          ) : (
                            <div className="px-3 py-2 text-gray-500 text-sm">
                              {t("farmer.salesLedger.saleModal.noCustomersFound")}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="customerName">{t("farmer.salesLedger.saleModal.customerName")}</Label>
                    <Input
                      id="customerName"
                      name="customerName"
                      value={saleForm.customerName}
                      onChange={updateSaleField}
                      placeholder={t("farmer.salesLedger.saleModal.enterNewCustomerName")}
                    />
                    {errors.customerName && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.customerName}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="contact">{t("farmer.salesLedger.saleModal.contact")}</Label>
                    <Input
                      id="contact"
                      name="contact"
                      value={saleForm.contact}
                      onChange={updateSaleField}
                      placeholder={t("farmer.salesLedger.saleModal.phoneNumber")}
                      required
                    />
                    {errors.contact && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.contact}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="customerCategory">{t("farmer.salesLedger.saleModal.customerCategory")}</Label>
                    <Select
                      value={saleForm.customerCategory || "Chicken"}
                      onValueChange={(value) => {
                        const event = { target: { name: 'customerCategory', value } } as any;
                        updateSaleField(event);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("farmer.salesLedger.saleModal.selectCategory")} />
                      </SelectTrigger>
                      <SelectContent className="bg-white">
                        <SelectItem value="Chicken">Chicken</SelectItem>
                        <SelectItem value="Eggs">Eggs</SelectItem>
                        <SelectItem value="Layer">Layer</SelectItem>
                        <SelectItem value="Other">{t("farmer.salesLedger.other")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="balance">{t("farmer.salesLedger.saleModal.amountPaidOptional")}</Label>
                    <Input
                      id="balance"
                      name="balance"
                      type="number"
                      value={saleForm.balance}
                      onChange={updateSaleField}
                      placeholder={t("farmer.salesLedger.saleModal.amountPaidPlaceholder")}
                    />
                    {errors.balance && (
                      <p className="text-xs text-red-600 mt-1">
                        {errors.balance}
                      </p>
                    )}
                  </div>
                  {Number(saleForm.balance || 0) > 0 && cashflowHasBanks && (
                    <div>
                      <Label>Received into</Label>
                      <AccountPicker
                        accounts={cashflowAccounts ?? []}
                        value={effectiveSaleAccountId}
                        onChange={(id) =>
                          setSaleForm((p) => ({ ...p, accountId: id }))
                        }
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Leave empty to put it in Cash.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {/* Cash sale (non-credit): the full bill is the paid amount, so the
                  picker lands outside the credit block. */}
              {!saleForm.remaining && cashflowHasBanks && (
                <div>
                  <Label>Received into</Label>
                  <AccountPicker
                    accounts={cashflowAccounts ?? []}
                    value={saleForm.accountId}
                    onChange={(id) =>
                      setSaleForm((p) => ({ ...p, accountId: id }))
                    }
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Leave empty to put it in Cash.
                  </p>
                </div>
              )}
              {/* More options: weight discount (chicken) and custom invoice number.
                  Opens by itself when either is in use, so a discount is never hidden. */}
              {showSaleMoreOptions ||
              useCustomInvoice ||
              saleForm.weightDiscountEnabled ||
              Number(saleForm.discountValue) > 0 ? (
                <div className="space-y-3 rounded-md border border-gray-200 p-3">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {t("farmer.salesLedger.saleModal.moreOptions")}
                  </p>
                  {/* Bill discount: flat रू or % off the bill */}
                  <div className="space-y-1.5">
                    <Label htmlFor="billDiscount">{t("farmer.salesLedger.saleModal.billDiscount")}</Label>
                    <div className="flex items-center gap-2">
                      <div className="inline-flex shrink-0 rounded-md border border-gray-200 p-0.5">
                        {(["FLAT", "PERCENT"] as const).map((type) => (
                          <button
                            key={type}
                            type="button"
                            onClick={() => setSaleForm((p) => ({ ...p, discountType: type }))}
                            className={`rounded px-3 py-1 text-sm transition-colors ${
                              saleForm.discountType === type
                                ? "bg-primary text-primary-foreground"
                                : "text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {type === "FLAT"
                              ? t("farmer.salesLedger.saleModal.discountFlat")
                              : t("farmer.salesLedger.saleModal.discountPercent")}
                          </button>
                        ))}
                      </div>
                      <Input
                        id="billDiscount"
                        type="number"
                        min={0}
                        step="0.01"
                        value={saleForm.discountValue}
                        onChange={(e) => setSaleForm((p) => ({ ...p, discountValue: e.target.value }))}
                        placeholder={saleForm.discountType === "FLAT" ? "e.g. 500" : "e.g. 2"}
                        className="h-9 max-w-[160px]"
                      />
                    </div>
                    {(errors.discount || billPreview.error) && (
                      <p className="text-xs text-red-600">
                        {errors.discount ||
                          (billPreview.error === "percentRange"
                            ? t("farmer.salesLedger.saleModal.discountPercentRange")
                            : t("farmer.salesLedger.saleModal.discountFlatRange"))}
                      </p>
                    )}
                  </div>
                  {saleForm.itemType === "Chicken_Meat" && (
                    <BroilerWeightDiscountField
                      enabled={saleForm.weightDiscountEnabled}
                      percent={saleForm.weightDiscountPercent}
                      weight={saleForm.weight}
                      error={errors.weightDiscountPercent}
                      onEnabledChange={(enabled) =>
                        setSaleForm((p) => ({ ...p, weightDiscountEnabled: enabled }))
                      }
                      onPercentChange={(percent) =>
                        setSaleForm((p) => ({ ...p, weightDiscountPercent: percent }))
                      }
                    />
                  )}
              <div className="flex items-center gap-3">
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
                </div>
              ) : (
                <button
                  type="button"
                  className="text-sm text-primary underline-offset-2 hover:underline"
                  onClick={() => setShowSaleMoreOptions(true)}
                >
                  + {saleForm.itemType === "Chicken_Meat"
                    ? t("farmer.salesLedger.saleModal.moreOptionsChicken")
                    : t("farmer.salesLedger.saleModal.moreOptionsOther")}
                </button>
              )}
            </div>
          </ModalContent>
          <div className="sticky -bottom-4 z-10 -mx-6 -mb-4 border-t border-black/10 bg-white px-6 pt-3 pb-1">
              <div className="px-4 py-3 bg-gray-50 border border-gray-200 rounded-md">
                {billPreview.discount && (
                  <div className="mb-1.5 space-y-0.5 border-b border-gray-200 pb-1.5 text-sm text-gray-600">
                    <div className="flex items-center justify-between">
                      <span>{t("farmer.salesLedger.saleModal.subtotal")}</span>
                      <span>{formatRupeesExact(billPreview.subtotal)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>
                        {t("farmer.salesLedger.saleModal.discount")}
                        {billPreview.discount.type === "PERCENT" ? ` (${billPreview.discount.value}%)` : ""}
                      </span>
                      <span className="text-red-600">−{formatRupeesExact(billPreview.discountAmount)}</span>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-700">
                    {t("farmer.salesLedger.saleModal.totalAmount")}
                  </span>
                  <span className="text-lg font-bold text-green-700">
                    {billPreview.discount
                      ? formatRupeesExact(billPreview.amount)
                      : saleForm.itemType === "EGGS"
                      ? formatRupeesExact(
                          saleForm.eggLineItems.reduce(
                            (s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0),
                            0
                          )
                        )
                      : (() => {
                          const rate = Number(saleForm.rate || 0);
                          const quantity = Number(saleForm.quantity || 0);
                          const weight = Number(saleForm.weight || 0);
                          if (saleForm.itemType === "Chicken_Meat" && weight) {
                            return formatRupeesExact(computeBroilerSaleAmount(
                              weight,
                              rate,
                              parseWeightDiscountPercent(saleForm.weightDiscountEnabled, saleForm.weightDiscountPercent)
                            ).amount);
                          }
                          return formatRupeesExact(rate * quantity);
                        })()}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  {saleForm.itemType === "EGGS"
                    ? t("farmer.salesLedger.saleModal.sumOfLines")
                    : saleForm.itemType === "Chicken_Meat"
                      ? (() => {
                          const discount = parseWeightDiscountPercent(saleForm.weightDiscountEnabled, saleForm.weightDiscountPercent);
                          return discount
                            ? t("farmer.salesLedger.saleModal.calculatedRateWeightDiscount", { percent: String(discount) })
                            : t("farmer.salesLedger.saleModal.calculatedRateWeight");
                        })()
                      : t("farmer.salesLedger.saleModal.calculatedRateQty")}
                </p>
              </div>
          <ModalFooter className="px-0 py-3 border-t-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsSaleModalOpen(false);
                resetSaleForm();
                setCustomerSearch("");
                setErrors({});
              }}
            >
              {t("farmer.salesLedger.saleModal.cancel")}
            </Button>
            <WriteButton
              type="submit"
              className="bg-primary hover:bg-primary/90"
              disabled={isCreating}
            >
              {isCreating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("farmer.salesLedger.saleModal.creating")}
                </>
              ) : (
                t("farmer.salesLedger.saleModal.createSale")
              )}
            </WriteButton>
          </ModalFooter>
          </div>
        </form>
      </Modal>

      {/* Print Prompt Modal */}
      <Modal
        isOpen={isPrintPromptOpen}
        onClose={() => {
          setIsPrintPromptOpen(false);
          setSavedSaleForPrint(null);
        }}
        title={t("bills.savedTitle")}
      >
        <ModalContent>
          <div className="rounded-lg border bg-muted/30 p-4">
            <div className="text-sm text-muted-foreground">{t("bills.invoice")}</div>
            <div className="text-lg font-semibold">{savedSaleForPrint?.invoiceNumber || "—"}</div>
            <div className="mt-2 text-sm text-muted-foreground">{t("bills.savedBody")}</div>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button
            variant="outline"
            onClick={() => {
              setIsPrintPromptOpen(false);
              setSavedSaleForPrint(null);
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
              if (saleId) router.push(`${farmerBillPrintHref(saleId)}?print=1`);
            }}
          >
            <Printer className="mr-1.5 h-4 w-4" />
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
            <Share2 className="mr-1.5 h-4 w-4" />
            {t("bills.shareBill")}
          </Button>
        </ModalFooter>
      </Modal>

      <DeleteSaleDialog sale={saleToDelete} onClose={() => setSaleToDelete(null)} onDelete={deleteSale} />
      <FarmerSaleBill saleId={billSaleId} onClose={() => setBillSaleId(null)} />

      {/* Party Modal */}
      <Modal
        isOpen={isPartyModalOpen}
        onClose={() => {
          setIsPartyModalOpen(false);
          setEditingPartyId(null);
        }}
        title={editingPartyId ? t("farmer.salesLedger.partyModal.editParty") : t("farmer.salesLedger.partyModal.addNewParty")}
      >
        <form onSubmit={handlePartySubmit}>
          <ModalContent>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label htmlFor="partyName">{t("farmer.salesLedger.partyModal.name")}</Label>
                <Input
                  id="partyName"
                  value={partyForm.name}
                  onChange={(e) =>
                    setPartyForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder={t("farmer.salesLedger.partyModal.enterPartyName")}
                />
              </div>
              <div>
                <Label htmlFor="partyPhone">{t("farmer.salesLedger.partyModal.phone")}</Label>
                <Input
                  id="partyPhone"
                  value={partyForm.phone}
                  onChange={(e) =>
                    setPartyForm((prev) => ({ ...prev, phone: e.target.value }))
                  }
                  placeholder={t("farmer.salesLedger.partyModal.enterPhoneNumber")}
                />
              </div>
              <div>
                <Label htmlFor="partyCategory">{t("farmer.salesLedger.partyModal.category")}</Label>
                <Select
                  value={partyForm.category}
                  onValueChange={(value) =>
                    setPartyForm((prev) => ({
                      ...prev,
                      category: value,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder={t("farmer.salesLedger.partyModal.selectCategory")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Chicken">Chicken</SelectItem>
                    <SelectItem value="Eggs">Eggs</SelectItem>
                    <SelectItem value="Layer">Layer</SelectItem>
                    <SelectItem value="Other">{t("farmer.salesLedger.other")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="partyAddress">{t("farmer.salesLedger.partyModal.address")}</Label>
                <Input
                  id="partyAddress"
                  value={partyForm.address}
                  onChange={(e) =>
                    setPartyForm((prev) => ({
                      ...prev,
                      address: e.target.value,
                    }))
                  }
                  placeholder={t("farmer.salesLedger.partyModal.enterAddressOptional")}
                />
              </div>
              {!editingPartyId && (
                <>
                  <div>
                    <Label>Opening balance (optional)</Label>
                    <Input
                      value={partyForm.openingBalanceAmount}
                      onChange={(e) =>
                        setPartyForm((prev) => ({
                          ...prev,
                          openingBalanceAmount: e.target.value,
                        }))
                      }
                      inputMode="decimal"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <Label>Direction</Label>
                    <Select
                      value={partyForm.openingBalanceDirection}
                      onValueChange={(value) =>
                        setPartyForm((prev) => ({
                          ...prev,
                          openingBalanceDirection: value as "OWED" | "ADVANCE",
                        }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="OWED">Party owes me</SelectItem>
                        <SelectItem value="ADVANCE">I owe party (credit/advance)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
              {editingPartyId && (
                <div className="md:col-span-2 rounded-lg border bg-muted/30 p-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <p className="text-sm font-medium">Opening balance</p>
                      <p className="text-xs text-muted-foreground">
                        {formatRupeesExact(Math.abs(Number(editingPartyFull?.openingBalance?.amount ?? 0)))}{" "}
                        {Number(editingPartyFull?.openingBalance?.amount ?? 0) > 0
                          ? "(Party owes me)"
                          : Number(editingPartyFull?.openingBalance?.amount ?? 0) < 0
                            ? "(I owe party)"
                            : "(Not set)"}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => router.push(`/farmer/dashboard/sales-ledger/party/${editingPartyId}`)}
                    >
                      <Eye className="h-4 w-4 mr-2" />
                      View & edit
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </ModalContent>
          <ModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsPartyModalOpen(false);
                setEditingPartyId(null);
              }}
            >
              {t("farmer.salesLedger.partyModal.cancel")}
            </Button>
            <WriteButton
              type="submit"
              className="bg-primary hover:bg-primary/90"
              disabled={
                createCustomerMutation.isPending ||
                updateCustomerMutation.isPending
              }
            >
              {createCustomerMutation.isPending ||
                updateCustomerMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {editingPartyId ? t("farmer.salesLedger.saleModal.updating") : t("farmer.salesLedger.saleModal.creating")}
                </>
              ) : editingPartyId ? (
                t("farmer.salesLedger.partyModal.updateParty")
              ) : (
                t("farmer.salesLedger.partyModal.createParty")
              )}
            </WriteButton>
          </ModalFooter>
        </form>
      </Modal>

      {/* Payment Modal */}
      <Modal
        isOpen={isPaymentModalOpen}
        onClose={() => {
          setIsPaymentModalOpen(false);
          setSelectedParty(null);
          setPaymentForm({
            amount: "",
            date: getTodayLocalDate(),
            description: "",
            reference: "",
            receiptUrl: "",
            accountId: "",
          });
          setPaymentErrors({});
        }}
        title={t("farmer.salesLedger.paymentModal.title", { name: selectedParty?.name || "" })}
      >
        <form onSubmit={handlePaymentSubmit}>
          <ModalContent>
            <div className="space-y-4">
              {selectedParty && (
                <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                  <h3 className="font-medium text-gray-900">
                    {selectedParty.name}
                  </h3>
                  <p className="text-sm text-gray-600">
                    {t("farmer.salesLedger.paymentModal.outstandingBalance")}{" "}
                    {formatRupeesExact(selectedParty.balance || 0)}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    {t("farmer.salesLedger.paymentModal.phone")} {selectedParty.phone}
                  </p>
                </div>
              )}

              <div>
                <Label htmlFor="amount">{t("farmer.salesLedger.paymentModal.paymentAmount")}</Label>
                <Input
                  id="amount"
                  name="amount"
                  type="number"
                  value={paymentForm.amount}
                  onChange={updatePaymentField}
                  placeholder={t("farmer.salesLedger.paymentModal.enterPaymentAmount")}
                  required
                />
                {paymentErrors.amount && (
                  <p className="text-xs text-red-600 mt-1">
                    {paymentErrors.amount}
                  </p>
                )}
              </div>

              {cashflowHasBanks && (
                <div>
                  <Label>Received into</Label>
                  <AccountPicker
                    accounts={cashflowAccounts ?? []}
                    value={effectivePaymentAccountId}
                    onChange={(id) =>
                      setPaymentForm((p) => ({ ...p, accountId: id }))
                    }
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    Leave empty to put it in Cash.
                  </p>
                </div>
              )}

              <div>
                <DateInput
                  label={t("farmer.salesLedger.paymentModal.paymentDate")}
                  value={paymentForm.date}
                  onChange={(v) =>
                    setPaymentForm((prev) => ({
                      ...prev,
                      date: v.includes("T") ? v.split("T")[0] : v,
                    }))
                  }
                />
                {paymentErrors.date && (
                  <p className="text-xs text-red-600 mt-1">
                    {paymentErrors.date}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="description">{t("farmer.salesLedger.paymentModal.description")}</Label>
                <Input
                  id="description"
                  name="description"
                  value={paymentForm.description}
                  onChange={updatePaymentField}
                  placeholder={t("farmer.salesLedger.paymentModal.paymentDescription")}
                />
              </div>

              <div>
                <Label htmlFor="reference">{t("farmer.salesLedger.paymentModal.reference")}</Label>
                <Input
                  id="reference"
                  name="reference"
                  value={paymentForm.reference}
                  onChange={updatePaymentField}
                  placeholder={t("farmer.salesLedger.paymentModal.referencePlaceholder")}
                />
              </div>

              <div className="space-y-2">
                <Label>{t("farmer.salesLedger.paymentModal.paymentReceiptOptional")}</Label>
                <ImageUpload
                  value={paymentForm.receiptUrl || ""}
                  onChange={(url) =>
                    setPaymentForm((prev) => ({ ...prev, receiptUrl: url }))
                  }
                  folder="payment-receipts"
                  placeholder={t("farmer.salesLedger.paymentModal.uploadReceipt")}
                />
              </div>
            </div>
          </ModalContent>
          <ModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsPaymentModalOpen(false);
                setSelectedParty(null);
                setPaymentForm({
                  amount: "",
                  date: getTodayLocalDate(),
                  description: "",
                  reference: "",
                  receiptUrl: "",
                  accountId: "",
                });
                setPaymentErrors({});
              }}
            >
              {t("farmer.salesLedger.paymentModal.cancel")}
            </Button>
            <WriteButton
              type="submit"
              className="bg-green-600 hover:bg-green-700 text-white"
              disabled={addCustomerPayment.isPending}
            >
              {addCustomerPayment.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("farmer.salesLedger.paymentModal.recording")}
                </>
              ) : (
                t("farmer.salesLedger.paymentModal.recordPayment")
              )}
            </WriteButton>
          </ModalFooter>
        </form>
      </Modal>

      <AlertDialog
        open={!!partyToDelete}
        onOpenChange={(open) => !open && setPartyToDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("farmer.salesLedger.deleteParty.title")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("farmer.salesLedger.deleteParty.description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("farmer.salesLedger.deleteParty.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDeleteParty}
              disabled={isViewOnly}
              title={isViewOnly ? "View-only access — this login cannot make changes" : undefined}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              {t("farmer.salesLedger.deleteParty.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Delete Payments Modal */}
      <Modal
        isOpen={isConfirmPaymentDeleteOpen}
        onClose={() => setIsConfirmPaymentDeleteOpen(false)}
        title={`Delete ${selectedPaymentIds.size} payment(s)?`}
      >
        <ModalContent>
          <p className="text-sm text-muted-foreground">
            This will soft-delete the selected payments and reverse their effect on customer balances. Deleted payments will remain visible (dimmed) for audit purposes.
          </p>
        </ModalContent>
        <ModalFooter>
          <Button
            variant="outline"
            onClick={() => setIsConfirmPaymentDeleteOpen(false)}
          >
            Cancel
          </Button>
          <WriteButton
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={confirmDeletePayments}
            disabled={softDeletePayment.isPending}
          >
            {softDeletePayment.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Deleting...
              </>
            ) : (
              "Delete"
            )}
          </WriteButton>
        </ModalFooter>
      </Modal>

      {/* Payment Delete Password Modal */}
      <Modal
        isOpen={isPaymentPasswordModalOpen}
        onClose={() => {
          setIsPaymentPasswordModalOpen(false);
          setPaymentDeletePasswordForm({ password: "" });
        }}
        title="Confirm Password"
      >
        <ModalContent>
          <div className="space-y-4">
            <div className="p-4 bg-red-50 rounded-lg border border-red-200">
              <p className="text-sm text-red-800">
                <strong>
                  You are about to delete {selectedPaymentIds.size} payment(s). This will reverse the balance for affected customers.
                </strong>
              </p>
            </div>
            <div>
              <Label htmlFor="payment-delete-password">Enter your password to confirm</Label>
              <Input
                id="payment-delete-password"
                type="password"
                value={paymentDeletePasswordForm.password}
                onChange={(e) => setPaymentDeletePasswordForm({ password: e.target.value })}
                placeholder="Enter password"
                required
                className="mt-1"
              />
            </div>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button
            variant="outline"
            onClick={() => {
              setIsPaymentPasswordModalOpen(false);
              setPaymentDeletePasswordForm({ password: "" });
            }}
          >
            Cancel
          </Button>
          <WriteButton
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={handlePaymentDeletePasswordConfirm}
            disabled={!paymentDeletePasswordForm.password || softDeletePayment.isPending}
          >
            {softDeletePayment.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Deleting...
              </>
            ) : (
              "Confirm Delete"
            )}
          </WriteButton>
        </ModalFooter>
      </Modal>

      {/* Payment Delete Error Modal */}
      <Modal
        isOpen={!!paymentDeleteError}
        onClose={() => setPaymentDeleteError(null)}
        title="Delete Failed"
      >
        <ModalContent>
          <div className="space-y-4">
            <p className="text-sm text-red-600">{paymentDeleteError?.message}</p>
          </div>
        </ModalContent>
        <ModalFooter>
          <Button variant="outline" onClick={() => setPaymentDeleteError(null)}>
            Close
          </Button>
        </ModalFooter>
      </Modal>
    </div >
  );
}
