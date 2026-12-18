/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { RemindMeButton } from "@/components/reminders/RemindMeButton";
import { BroilerWeightDiscountField } from "@/components/sales/BroilerWeightDiscountField";
import { computeBroilerSaleAmount, parseWeightDiscountPercent, previewBillDiscount, type BillDiscountType } from "@/fetchers/sale/broilerSaleAmount";
import Link from "next/link";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, notFound } from "next/navigation";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/common/components/ui/card";
import { Button } from "@/common/components/ui/button";
import { WriteButton } from "@/common/components/write-button";
import { useIsViewOnly } from "@/common/store/store";
import { Badge } from "@/common/components/ui/badge";
import {
  Layers,
  ArrowLeft,
  Trash2,
  Loader2,
  CheckCircle,
  Bird,
  CalendarDays,
  Egg,
  HeartPulse,
  Scale,
  Share2,
} from "lucide-react";
import {
  useGetBatchById,
  useGetBatchAnalytics,
  useGetBatchFcrHistory,
  useGetBatchEggCost,
  useGetBatchBirdCost,
  useDeleteBatch,
  useCloseBatch,
  useVerifyPasswordForBatchDelete,
} from "@/fetchers/batches/batchQueries";
import {
  useGetBatchExpenses,
  useCreateExpense,
  useUpdateExpense,
  useDeleteExpense,
  useGetExpenseCategories,
  useCreateExpenseCategory,
} from "@/fetchers/expenses/expenseQueries";
import { useGetInventoryTableData, useGetInventoryForExpense } from "@/fetchers/inventory/inventoryQueries";
import {
  useBatchSalesManagement,
  useGetCustomersForSales,
  useGetEggInventory,
  useGetBatchSalesPage,
} from "@/fetchers/sale/saleQueries";
import { useGetEggTypes } from "@/fetchers/eggTypes/eggTypeQueries";
import { useGetCashflowAccountOptions } from "@/fetchers/farmer/farmerCashflowQueries";
import { AccountPicker } from "@/components/cashflow/AccountPicker";
import {
  useGetBatchMortalities,
  useCreateMortality,
  useUpdateMortality,
  useDeleteMortality,
} from "@/fetchers/mortality/mortalityQueries";
import { Modal, ModalContent, ModalFooter } from "@/common/components/ui/modal";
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
import { Label } from "@/common/components/ui/label";
import { Input } from "@/common/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/common/components/ui/select";
import { DateInput } from "@/common/components/ui/date-input";
import {
  useGetWeights,
  useAddWeight,
  useDeleteWeight,
  type WeightRecord,
} from "@/fetchers/weight/weightQueries";
import { DateDisplay } from "@/common/components/ui/date-display";
import { ExpenseModal } from "@/components/batches/modals/ExpenseModal";
import { MortalityModal } from "@/components/batches/modals/MortalityModal";
import { WeightModal } from "@/components/batches/modals/WeightModal";
import { CloseBatchModal } from "@/components/batches/modals/CloseBatchModal";
import { DeleteBatchModal } from "@/components/batches/modals/DeleteBatchModal";
import { ShareBatchModal } from "@/components/batches/modals/ShareBatchModal";
import { useI18n } from "@/i18n/useI18n";
import { nepalBatchAge, nepalNoonFromAdDay, toNepalDayAd } from "@/common/lib/nepali-date";
import { OverviewTab } from "@/components/batches/tabs/OverviewTab";
import { StatTile } from "@/components/dashboard/StatsCards";
import { useCalendar } from "@/common/hooks/useCalendar";
import { ExpensesTab, ExpenseCategoryFilter } from "@/components/batches/tabs/ExpensesTab";
import { SalesTab } from "@/components/batches/tabs/SalesTab";
import { MortalityTab } from "@/components/batches/tabs/MortalityTab";
import { ProfitLossTab } from "@/components/batches/tabs/ProfitLossTab";
import { GrowthTab } from "@/components/batches/tabs/GrowthTab";
import { EggProductionTab } from "@/components/batches/tabs/EggProductionTab";
import { EggCostTab } from "@/components/batches/tabs/EggCostTab";
import { BirdCostTab } from "@/components/batches/tabs/BirdCostTab";
import { NotesTab } from "@/components/batches/tabs/NotesTab";
import { createExpenseColumns } from "@/components/batches/configs/expenseColumns";
import { createSalesColumns } from "@/components/batches/configs/salesColumns";
import { DeleteSaleDialog } from "@/components/sales/DeleteSaleDialog";
import { createMortalityColumns } from "@/components/batches/configs/mortalityColumns";
import { Banner } from "@/components/batches/sections/Banner";
import { getTodayLocalDate } from "@/common/lib/utils";
import { toast } from "sonner";
import {
  ACCOUNT_FEATURE_KEYS,
  useAccountFeature,
} from "@/fetchers/accountFeatureQueries";

type ExpenseCategory = "Feed" | "Medicine" | "Other";

type ExpenseRow = {
  id: number;
  category: ExpenseCategory;
  amount: number;
  notes?: string;
  date: string;
  feedBrand?: string;
  feedQuantity?: number;
  feedRate?: number;
  medicineName?: string;
  medicineRate?: number;
  medicineQuantity?: number;
  otherName?: string;
  otherRate?: number;
  otherQuantity?: number;
};

const EXPENSES_PAGE_LIMIT = 10;
const SALES_PAGE_LIMIT = 10;

const BASE_TABS = [
  "Overview",
  "Expenses",
  "Sales",
  "Mortality",
] as const;
// Growth for Broiler, Egg Production for Layers. Profit & Loss is always last.
type TabName = (typeof BASE_TABS)[number] | "Growth" | "Bird cost" | "Egg Production" | "Egg cost" | "Notes" | "Profit & Loss";


// helper banner

export default function BatchDetailPage() {
  const params = useParams<{ id: string }>();
  const batchId = params?.id;
  const { t } = useI18n();
  const isViewOnly = useIsViewOnly();

  // Always call hooks with consistent parameters to avoid "hooks called conditionally" error
  // Even if batchId is empty, hooks will be disabled via `enabled: false` option
  const safeBatchId = batchId || "";

  // Fetch batch data
  const {
    data: batchResponse,
    isLoading: batchLoading,
    error: batchError,
  } = useGetBatchById(safeBatchId, { enabled: !!batchId });

  // Fetch batch analytics
  const {
    data: analyticsResponse,
    isLoading: analyticsLoading,
    error: analyticsError,
  } = useGetBatchAnalytics(safeBatchId, { enabled: !!batchId });
  const { data: fcrHistoryResponse } = useGetBatchFcrHistory(safeBatchId, {
    enabled: !!batchId,
  });
  const cfcrFeature = useAccountFeature(ACCOUNT_FEATURE_KEYS.FARMER_CFCR);
  const { toDisplayDate } = useCalendar();

  const batch = batchResponse?.data;
  const analytics = analyticsResponse?.data;
  // Layers: cost per tray and hen payback replace "per bird" while the batch runs.
  // Same query as the Egg cost tab, so it is shared and refreshed with it.
  const isLayers = (batch as any)?.batchType === "LAYERS";
  const eggCostQuery = useGetBatchEggCost(safeBatchId, { enabled: !!batchId && isLayers });
  // Broilers: cost per kg replaces "per bird" (same query as the Bird cost tab).
  const isBroiler = (batch as any)?.batchType === "BROILER";
  const birdCostQuery = useGetBatchBirdCost(safeBatchId, { enabled: !!batchId && isBroiler });
  const fcrHistory = fcrHistoryResponse?.data || [];

  const tabs: TabName[] = batch
    ? [
        ...BASE_TABS,
        // Layers: eggs, then cost per egg. Broilers: cost per kg, then growth.
        ...((batch as any).batchType === "LAYERS"
          ? (["Egg Production", "Egg cost"] as const)
          : isBroiler
            ? (["Bird cost", "Growth"] as const)
            : (["Growth"] as const)),
        "Notes",
        "Profit & Loss",
      ]
    : [...BASE_TABS, "Growth", "Notes", "Profit & Loss"];

  const [activeTab, setActiveTab] = useState<TabName>("Overview");
  const [expensePage, setExpensePage] = useState(1);
  const [expenseCategoryFilter, setExpenseCategoryFilter] =
    useState<ExpenseCategoryFilter>("All");
  const [salesPage, setSalesPage] = useState(1);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [isBatchDeleting, setIsBatchDeleting] = useState(false);

  // Close batch state
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [closeBatchForm, setCloseBatchForm] = useState({
    endDate: "",
    finalNotes: "",
    confirmRemainingAsDead: false,
    password: "",
  });
  const [closeErrors, setCloseErrors] = useState<Record<string, string>>({});

  const deleteBatchMutation = useDeleteBatch();
  const closeBatchMutation = useCloseBatch();
  const verifyPasswordMutation = useVerifyPasswordForBatchDelete();

  // Fetch real expense data
  const {
    data: expensesResponse,
    isLoading: expensesLoading,
    error: expensesError,
  } = useGetBatchExpenses(safeBatchId, {
    enabled: !!batchId,
    page: expensePage,
    limit: EXPENSES_PAGE_LIMIT,
    category: expenseCategoryFilter,
  });

  const expenses = expensesResponse?.data || [];
  const expensesPagination = expensesResponse?.pagination;
  const expensesSummary = expensesResponse?.summary;

  useEffect(() => {
    const totalPages = Number(expensesPagination?.totalPages || 0);
    if (totalPages > 0 && expensePage > totalPages) {
      setExpensePage(totalPages);
    } else if (totalPages === 0 && expensePage !== 1) {
      setExpensePage(1);
    }
  }, [expensePage, expensesPagination?.totalPages]);

  // Fetch expense categories
  const { data: categoriesResponse } = useGetExpenseCategories("EXPENSE");
  const expenseCategories = categoriesResponse?.data || [];

  // Fetch inventory items (table data for other uses)
  const { data: inventoryResponse } = useGetInventoryTableData();
  const inventoryItems = inventoryResponse?.data || [];

  // Inventory for expense dropdowns: real InventoryItem id + currentStock (so deduction works)
  const { data: feedForExpenseRes } = useGetInventoryForExpense("FEED");
  const { data: medicineForExpenseRes } = useGetInventoryForExpense("MEDICINE");
  const { data: otherForExpenseRes } = useGetInventoryForExpense("OTHER");
  const feedInventoryForExpense = feedForExpenseRes?.data ?? [];
  const medicineInventoryForExpense = medicineForExpenseRes?.data ?? [];
  const otherInventoryForExpense = otherForExpenseRes?.data ?? [];

  // Fetch sales data for this batch
  const {
    sales: batchSales,
    categories: salesCategories,
    isLoading: salesLoading,
    error: salesError,
    createSale,
    deleteSale,
    isCreating,
    refetch: refetchSales,
  } = useBatchSalesManagement(safeBatchId, { enabled: !!batchId });

  const {
    data: salesPageResponse,
    isLoading: salesPageLoading,
    error: salesPageError,
    refetch: refetchSalesPage,
  } = useGetBatchSalesPage(
    safeBatchId,
    { page: salesPage, limit: SALES_PAGE_LIMIT },
    { enabled: !!batchId }
  );

  const paginatedBatchSales = salesPageResponse?.data || [];
  const salesPagination = salesPageResponse?.pagination;
  const salesSummary = salesPageResponse?.summary;

  useEffect(() => {
    const totalPages = Number(salesPagination?.totalPages || 0);
    if (totalPages > 0 && salesPage > totalPages) {
      setSalesPage(totalPages);
    } else if (totalPages === 0 && salesPage !== 1) {
      setSalesPage(1);
    }
  }, [salesPage, salesPagination?.totalPages]);

  // Customer search for sales
  const [customerSearch, setCustomerSearch] = useState("");
  const { data: customers = [] } = useGetCustomersForSales(customerSearch, {
    enabled: true,
  });

  // Fetch mortality data for this batch
  const {
    data: mortalityResponse,
    isLoading: mortalityLoading,
    error: mortalityError,
  } = useGetBatchMortalities(safeBatchId, { enabled: !!batchId });

  const batchMortalities = mortalityResponse?.data || [];
  const mortalityStats = mortalityResponse?.statistics;

  // Mortality mutations
  const createMortalityMutation = useCreateMortality();
  const updateMortalityMutation = useUpdateMortality();
  const deleteMortalityMutation = useDeleteMortality();

  // Per Broiler Expense Calculation (place before any early returns to keep hooks order stable)
  const perBroilerExpenseData = useMemo(() => {
    // Full expense list from the batch detail (not the paged Expenses tab list).
    const expensesList: any[] = ((batch as any)?.expenses as any[]) || [];
    const totalExpenses = expensesList.reduce(
      (sum: number, ex: any) => sum + Number(ex.amount || 0),
      0
    );

    const totalSales = (batchSales || []).reduce(
      (sum: number, sale: any) => sum + Number(sale.amount || 0),
      0
    );

    const netExpenses = totalExpenses - totalSales;

    const initialBroilers = Number(batch?.initialChicks || 0);
    // Real deaths only; birds still alive when the batch was closed are counted apart.
    const totalMortality = Number(mortalityStats?.totalMortality || 0);
    const leftAtClose = Number((mortalityStats as any)?.leftAtClose || 0);
    const totalSold = Number(analytics?.totalSalesQuantity || 0);
    // Birds alive now (0 once the batch is closed).
    const remainingBroilers = Math.max(0, Number((batch as any)?.currentChicks ?? 0));

    // Per bird is always shared over the birds the batch started with, the same
    // as Analytics and downloads, so the number does not jump when birds are sold.
    const perBroilerExpense = initialBroilers > 0 ? netExpenses / initialBroilers : 0;
    const isProfit = perBroilerExpense < 0;
    const displayValue = Math.abs(perBroilerExpense);

    return {
      netExpenses,
      initialBroilers,
      remainingBroilers,
      totalMortality,
      leftAtClose,
      totalSold,
      perBroilerExpense,
      displayValue,
      isProfit,
    };
  }, [
    (batch as any)?.expenses,
    (batch as any)?.currentChicks,
    batchSales,
    batch?.initialChicks,
    mortalityStats,
    analytics?.totalSalesQuantity,
  ]);

  // ==================== WEIGHTS (Growth) ====================
  const {
    data: weightsResponse,
    isLoading: weightsLoading,
    error: weightsError,
  } = useGetWeights(safeBatchId, undefined, { enabled: !!batchId });
  const addWeightMutation = useAddWeight(safeBatchId);
  const deleteWeightMutation = useDeleteWeight(safeBatchId);
  const currentWeight = weightsResponse?.data?.currentWeight ?? null;
  const weights = weightsResponse?.data?.weights || [];

  // Manual weight form state
  const [isWeightModalOpen, setIsWeightModalOpen] = useState(false);
  const [weightToDelete, setWeightToDelete] = useState<WeightRecord | null>(null);
  const [weightForm, setWeightForm] = useState({
    date: getTodayLocalDate(),
    avgWeight: "",
    sampleCount: "",
    notes: "",
  });
  const [weightErrors, setWeightErrors] = useState<Record<string, string>>({});
  function updateWeightField(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) {
    const { name, value } = e.target;
    setWeightForm((p) => ({ ...p, [name]: value }));
  }
  function validateWeight(): boolean {
    const errs: Record<string, string> = {};
    if (!weightForm.date) errs.date = "Date is required";
    if (!weightForm.avgWeight || Number(weightForm.avgWeight) <= 0)
      errs.avgWeight = "Avg weight (kg) is required";
    const sampleCount = Number(weightForm.sampleCount);
    if (!Number.isInteger(sampleCount) || sampleCount <= 0) {
      errs.sampleCount = "A whole positive sample count is required";
    } else if (sampleCount > Number(analytics?.currentChicks || 0)) {
      errs.sampleCount = "Sample count cannot be greater than current birds";
    }
    setWeightErrors(errs);
    return Object.keys(errs).length === 0;
  }
  async function submitWeight(e: React.FormEvent) {
    e.preventDefault();
    if (isViewOnly) return;
    if (!validateWeight()) return;
    try {
      const dateOnly = weightForm.date.includes("T")
        ? weightForm.date.split("T")[0]
        : weightForm.date;
      await addWeightMutation.mutateAsync({
        date: `${dateOnly}T00:00:00.000Z`,
        avgWeight: Number(weightForm.avgWeight),
        sampleCount: Number(weightForm.sampleCount),
        notes: weightForm.notes || undefined,
      });
      flash("success", "Weight recorded successfully");
      setIsWeightModalOpen(false);
      setWeightForm({
        date: getTodayLocalDate(),
        avgWeight: "",
        sampleCount: "",
        notes: "",
      });
      setWeightErrors({});
    } catch (error) {
      console.error("Failed to save weight:", error);
      flash("error", "Failed to save weight. Please try again.");
    }
  }

  async function confirmDeleteWeight() {
    if (isViewOnly) return;
    if (!weightToDelete) return;

    try {
      await deleteWeightMutation.mutateAsync(weightToDelete.id);
      flash("success", "Weight deleted and FCR recalculated");
      setWeightToDelete(null);
    } catch (error: any) {
      console.error("Failed to delete weight:", error);
      flash(
        "error",
        error?.response?.data?.message || "Failed to delete weight. Please try again."
      );
    }
  }

  // ==================== CLOSE BATCH FUNCTIONS ====================

  function openCloseBatchModal() {
    setCloseBatchForm({
      endDate: getTodayLocalDate(), // Today's date
      finalNotes: "",
      confirmRemainingAsDead: false,
      password: "",
    });
    setCloseErrors({});
    setIsCloseModalOpen(true);
  }

  function validateCloseBatch(): boolean {
    const errors: Record<string, string> = {};

    if (!closeBatchForm.endDate) {
      errors.endDate = "End date is required";
    } else {
      const endDate = new Date(closeBatchForm.endDate);
      const startDate = new Date(batch?.startDate || "");
      if (endDate < startDate) {
        errors.endDate = "End date cannot be before start date";
      }
    }

    if (Number(analytics?.currentChicks || 0) > 0) {
      if (!closeBatchForm.confirmRemainingAsDead) {
        errors.confirmRemainingAsDead = "Confirm how the remaining birds should be handled";
      }
    }

    if (!closeBatchForm.password) {
      errors.password = "Enter your password";
    }

    setCloseErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function submitCloseBatch(e: React.FormEvent) {
    e.preventDefault();
    if (isViewOnly) return;

    if (!validateCloseBatch()) return;

    try {
      const raw = closeBatchForm.endDate || "";
      const dateOnly = raw.includes("T") ? raw.split("T")[0] : raw;
      const result = await closeBatchMutation.mutateAsync({
        id: batchId,
        data: {
          endDate: dateOnly ? `${dateOnly}T00:00:00.000Z` : undefined,
          finalNotes: closeBatchForm.finalNotes || undefined,
          confirmRemainingAsDead:
            Number(analytics?.currentChicks || 0) > 0
              ? closeBatchForm.confirmRemainingAsDead
              : false,
          password: closeBatchForm.password,
        },
      });

      // Show success message with summary
      const summary = result.summary;
      flash(
        "success",
        `Batch closed successfully! Sold: ${summary.soldChicks}, Natural Deaths: ${summary.naturalMortality}, Remaining at Closure: ${summary.remainingAtClosure}, Total profit: रू ${summary.profit.toLocaleString()}`
      );

      setIsCloseModalOpen(false);
      setCloseBatchForm({
        endDate: "",
        finalNotes: "",
        confirmRemainingAsDead: false,
        password: "",
      });
      setCloseErrors({});
    } catch (error: any) {
      console.error("Close batch error:", error);
      if (error?.response?.data?.code === "PASSWORD_REQUIRED") {
        setCloseErrors((prev) => ({ ...prev, password: error.response.data.message }));
        return;
      }
      flash("error", error?.response?.data?.message || "Failed to close batch");
    }
  }

  function updateCloseBatchField(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) {
    const { name, value } = e.target;
    const nextValue = e.target instanceof HTMLInputElement && e.target.type === "checkbox"
      ? e.target.checked
      : value;
    setCloseBatchForm((prev) => ({ ...prev, [name]: nextValue }));
  }

  // Inventory integration - using the new data structure
  const feedInventory = inventoryItems.filter(
    (item: any) => item.itemType === "FEED"
  );
  const medicineInventory = inventoryItems.filter(
    (item: any) => item.itemType === "MEDICINE"
  );

  // Expense mutations
  const createExpenseMutation = useCreateExpense();
  const createExpenseCategoryMutation = useCreateExpenseCategory();
  const updateExpenseMutation = useUpdateExpense();
  const deleteExpenseMutation = useDeleteExpense();
  // --- Expense Modal ---
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<number | null>(null);
  const [showDeleteExpenseConfirm, setShowDeleteExpenseConfirm] = useState(false);
  const [expenseToDelete, setExpenseToDelete] = useState<any | null>(null);
  const [expenseForm, setExpenseForm] = useState({
    category: "Feed" as ExpenseCategory,
    date: getTodayLocalDate(),
    notes: "",
    feedBrand: "",
    feedQuantity: "",
    feedRate: "",
    feedKgPerUnit: "",
    selectedFeedId: "",
    medicineName: "",
    medicineRate: "",
    medicineQuantity: "",
    selectedMedicineId: "",
    selectedOtherId: "",
    selectedOtherCategoryId: "",
    otherName: "",
    otherRate: "",
    otherQuantity: "",
    extraName: "",
    extraAmount: "",
    accountId: "",
  });
  function updateExpenseField(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement> | { target: { name: string; value: string } }
  ) {
    const { name, value } = e.target;
    setExpenseForm((p) => ({ ...p, [name]: value }));
    clearExpenseErrors(name);
  }

  // Clear field errors as soon as the farmer changes those fields.
  function clearExpenseErrors(...names: string[]) {
    setExpenseErrors((errs) => {
      if (!names.some((n) => errs[n])) return errs;
      const next = { ...errs };
      for (const n of names) delete next[n];
      return next;
    });
  }

  // Handle feed selection (from for-expense list – id is InventoryItem.id)
  function handleFeedSelection(feedId: string) {
    clearExpenseErrors("feedBrand", "feedRate", "feedKgPerUnit");
    const selectedFeed = feedInventoryForExpense.find((f: any) => f.id === feedId);
    if (selectedFeed) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedFeedId: feedId,
        feedBrand: selectedFeed.name,
        feedRate: String(selectedFeed.rate ?? 0),
        feedKgPerUnit:
          selectedFeed.kgPerUnit == null ? "" : String(selectedFeed.kgPerUnit),
      }));
    }
  }

  // Handle medicine selection (from for-expense list – id is InventoryItem.id)
  function handleMedicineSelection(medicineId: string) {
    clearExpenseErrors("medicineName", "medicineRate");
    const selectedMedicine = medicineInventoryForExpense.find((m: any) => m.id === medicineId);
    if (selectedMedicine) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedMedicineId: medicineId,
        medicineName: selectedMedicine.name,
        medicineRate: String(selectedMedicine.rate ?? 0),
      }));
    }
  }

  // Handle other (from inventory) selection – id is InventoryItem.id
  function handleOtherSelection(otherId: string) {
    clearExpenseErrors("otherRate");
    if (!otherId) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedOtherId: "",
        selectedOtherCategoryId: "",
        otherName: prev.otherName,
        otherRate: "",
        otherQuantity: "",
      }));
      return;
    }
    const selectedOther = otherInventoryForExpense.find((o: any) => o.id === otherId);
    if (selectedOther) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedOtherId: otherId,
        selectedOtherCategoryId: "",
        otherName: selectedOther.name,
        otherRate: String(selectedOther.rate ?? 0),
      }));
    }
  }

  function handleOtherCategorySelection(categoryId: string) {
    if (!categoryId) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedOtherCategoryId: "",
        otherName: "",
      }));
      return;
    }

    const selectedCategory = expenseCategories.find((category: any) => category.id === categoryId);
    if (selectedCategory) {
      setExpenseForm((prev) => ({
        ...prev,
        selectedOtherId: "",
        selectedOtherCategoryId: categoryId,
        otherName: selectedCategory.name,
      }));
    }
  }

  function openNewExpense() {
    setEditingExpenseId(null);
    setExpenseErrors({});
    setExpenseForm({
      category: "Feed" as ExpenseCategory,
      date: getTodayLocalDate(),
      notes: "",
      feedBrand: "",
      feedQuantity: "",
      feedRate: "",
      feedKgPerUnit: "",
      selectedFeedId: "",
      medicineName: "",
      medicineRate: "",
      medicineQuantity: "",
      selectedMedicineId: "",
      selectedOtherId: "",
      selectedOtherCategoryId: "",
      otherName: "",
      otherRate: "",
      otherQuantity: "",
      extraName: "",
      extraAmount: "",
      accountId: "",
    });
    setIsExpenseModalOpen(true);
  }
  function openEditExpense(row: any) {
    setEditingExpenseId(parseInt(row.id));
    const categoryName = row.category?.name || "Other";
    const category = ["Feed", "Medicine", "Other"].includes(categoryName)
      ? categoryName
      : "Other";
    setExpenseForm({
      category: category as ExpenseCategory,
      date: row.date ? toNepalDayAd(row.date) : "",
      notes: row.description || "",
      feedBrand: "",
      feedQuantity: row.quantity?.toString() || "",
      feedRate: row.unitPrice?.toString() || "",
      feedKgPerUnit: "",
      selectedFeedId: "",
      medicineName: "",
      medicineRate: row.unitPrice?.toString() || "",
      medicineQuantity: row.quantity?.toString() || "",
      selectedMedicineId: "",
      selectedOtherId: "",
      selectedOtherCategoryId:
        category === "Other" && categoryName !== "Other" ? row.category?.id || "" : "",
      otherName:
        category === "Other"
          ? categoryName !== "Other"
            ? categoryName
            : row.description || ""
          : "",
      otherRate: row.unitPrice?.toString() || "",
      otherQuantity: row.quantity?.toString() || "",
      extraName: "",
      extraAmount: "",
      accountId: "",
    });
    setIsExpenseModalOpen(true);
  }
  async function deleteExpense(id: string) {
    if (isViewOnly) return;
    try {
      await deleteExpenseMutation.mutateAsync(id);
      flash("success", "Expense deleted successfully");
    } catch (error: unknown) {
      console.error("Failed to delete expense:", error);
      const msg =
        (error as { response?: { data?: { message?: string } } })?.response
          ?.data?.message || "Failed to delete expense. Please try again.";
      flash("error", msg);
    }
  }

  function openDeleteExpenseConfirm(row: any) {
    setExpenseToDelete(row);
    setShowDeleteExpenseConfirm(true);
  }

  async function handleConfirmDeleteExpense() {
    if (!expenseToDelete?.id) return;
    await deleteExpense(expenseToDelete.id);
    setShowDeleteExpenseConfirm(false);
    setExpenseToDelete(null);
  }

  // Banners
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  function flash(type: "success" | "error", message: string) {
    setBanner({ type, message });
    setTimeout(() => setBanner(null), 2500);
  }

  // Validation errors
  const [expenseErrors, setExpenseErrors] = useState<Record<string, string>>(
    {}
  );
  function validateExpense(): boolean {
    const errs: Record<string, string> = {};
    if (!expenseForm.date) errs.date = "Date is required";
    if (expenseForm.category === "Feed") {
      if (!expenseForm.selectedFeedId)
        errs.feedBrand = "Please select a feed from inventory";
      if (!expenseForm.feedQuantity) errs.feedQuantity = "Quantity required";
      if (!expenseForm.feedRate) errs.feedRate = "Rate required";
      if (expenseForm.selectedFeedId && expenseForm.feedQuantity) {
        const selectedFeed = feedInventoryForExpense.find(
          (f: any) => f.id === expenseForm.selectedFeedId
        );
        const requestedQty = Number(expenseForm.feedQuantity);
        const available = selectedFeed?.quantity ?? selectedFeed?.currentStock ?? 0;
        if (selectedFeed && requestedQty > available) {
          errs.feedQuantity = `Only ${available} ${selectedFeed.unit} available`;
        }
        const usesKg = ["kg", "kgs", "kilogram", "kilograms"].includes(
          String(selectedFeed?.unit || "").trim().toLowerCase()
        );
        if (
          selectedFeed &&
          !usesKg &&
          selectedFeed.kgPerUnit == null &&
          Number(expenseForm.feedKgPerUnit) <= 0
        ) {
          errs.feedKgPerUnit = `Enter kilograms in one ${selectedFeed.unit}`;
        }
      }
    } else if (expenseForm.category === "Medicine") {
      if (!expenseForm.selectedMedicineId)
        errs.medicineName = "Please select a medicine from inventory";
      if (!expenseForm.medicineQuantity)
        errs.medicineQuantity = "Quantity required";
      if (!expenseForm.medicineRate) errs.medicineRate = "Rate required";
      if (expenseForm.selectedMedicineId && expenseForm.medicineQuantity) {
        const selectedMedicine = medicineInventoryForExpense.find(
          (m: any) => m.id === expenseForm.selectedMedicineId
        );
        const requestedQty = Number(expenseForm.medicineQuantity);
        const available = selectedMedicine?.quantity ?? selectedMedicine?.currentStock ?? 0;
        if (selectedMedicine && requestedQty > available) {
          errs.medicineQuantity = `Only ${available} ${selectedMedicine.unit} available`;
        }
      }
    } else if (expenseForm.category === "Other") {
      if (expenseForm.selectedOtherId) {
        if (!expenseForm.otherQuantity) errs.otherQuantity = "Quantity required";
        if (!expenseForm.otherRate) errs.otherRate = "Rate required";
        const selectedOther = otherInventoryForExpense.find(
          (o: any) => o.id === expenseForm.selectedOtherId
        );
        const requestedQty = Number(expenseForm.otherQuantity);
        const available = selectedOther?.quantity ?? selectedOther?.currentStock ?? 0;
        if (selectedOther && requestedQty > available) {
          errs.otherQuantity = `Only ${available} ${selectedOther.unit} available`;
        }
      } else {
        const normalizedOtherName = expenseForm.otherName.trim();
        if (!normalizedOtherName) errs.otherName = "Expense name required";
        const reservedNames = ["feed", "medicine", "hatchery", "chicks", "equipment", "other"];
        if (
          normalizedOtherName &&
          !expenseForm.selectedOtherCategoryId &&
          reservedNames.includes(normalizedOtherName.toLowerCase())
        ) {
          errs.otherName = "Choose a different expense name";
        }
        if (!expenseForm.otherQuantity) errs.otherQuantity = "Quantity required";
        if (!expenseForm.otherRate) errs.otherRate = "Rate required";
      }
    }
    setExpenseErrors(errs);
    return Object.keys(errs).length === 0;
  }
  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    if (isViewOnly) return;
    if (!validateExpense()) {
      flash("error", "Please fill all required fields");
      return;
    }

    try {
      let amount = 0;
      let quantity = 0;
      let unitPrice = 0;
      const inventoryItems: any[] = [];

      const ec = expenseForm.category;

      let category = expenseCategories.find((cat: any) =>
        String(cat.name).trim().toLowerCase() === ec.toLowerCase()
      );

      if (ec === "Feed") {
        const q = Number(expenseForm.feedQuantity || 0);
        const r = Number(expenseForm.feedRate || 0);
        amount = q * r;
        quantity = q;
        unitPrice = r;
        if (expenseForm.selectedFeedId && q > 0) {
          inventoryItems.push({
            itemId: expenseForm.selectedFeedId,
            quantity: q,
            kgPerUnit: expenseForm.feedKgPerUnit
              ? Number(expenseForm.feedKgPerUnit)
              : undefined,
            notes: `Feed: ${expenseForm.feedBrand || "Feed"}`,
          });
        }
      } else if (ec === "Medicine") {
        const q = Number(expenseForm.medicineQuantity || 0);
        const r = Number(expenseForm.medicineRate || 0);
        amount = q * r;
        quantity = q;
        unitPrice = r;

        if (expenseForm.selectedMedicineId && q > 0) {
          inventoryItems.push({
            itemId: expenseForm.selectedMedicineId,
            quantity: q,
            notes: `Medicine: ${expenseForm.medicineName}`,
          });
        }
      } else if (ec === "Other") {
        const q = Number(expenseForm.otherQuantity || 0);
        const r = Number(expenseForm.otherRate || 0);
        amount = q * r;
        quantity = q;
        unitPrice = r;
        if (expenseForm.selectedOtherId && q > 0) {
          inventoryItems.push({
            itemId: expenseForm.selectedOtherId,
            quantity: q,
            notes: `Other: ${expenseForm.otherName || "Other"}`,
          });
        } else {
          const normalizedOtherName = expenseForm.otherName.trim();
          const savedCategory = expenseForm.selectedOtherCategoryId
            ? expenseCategories.find(
                (candidate: any) => candidate.id === expenseForm.selectedOtherCategoryId
              )
            : expenseCategories.find(
                (candidate: any) =>
                  candidate.type === "EXPENSE" &&
                  String(candidate.name).trim().toLowerCase() === normalizedOtherName.toLowerCase()
              );

          if (savedCategory) {
            category = savedCategory;
          } else {
            const createdCategory = await createExpenseCategoryMutation.mutateAsync({
              name: normalizedOtherName,
              description: "Saved Other expense name",
            });
            category = createdCategory.data;
          }
        }
      }

      if (!category) {
        flash("error", "Expense category is not ready. Please reload and try again.");
        return;
      }

      // Cash-only expenses mirror into the cashbook; inventory-backed ones
      // already have their cash out at supplier-payment time and the server
      // skips the mirror. On edit, omit an untouched account so the server
      // keeps the account already on the existing mirror.
      const accountIdForCashOnlyExpense =
        expenseForm.accountId ||
        (editingExpenseId === null ? cashAccountId : "");
      const expenseData = {
        date: expenseForm.date
          ? nepalNoonFromAdDay(expenseForm.date).toISOString()
          : `${getTodayLocalDate()}T00:00:00.000Z`,
        amount,
        description:
          expenseForm.notes.trim() || undefined,
        quantity,
        unitPrice,
        farmId: batch?.farmId,
        batchId: batchId,
        categoryId: category.id,
        inventoryItems: inventoryItems.length > 0 ? inventoryItems : undefined,
        ...(inventoryItems.length === 0 && accountIdForCashOnlyExpense
          ? { accountId: accountIdForCashOnlyExpense }
          : {}),
      };

      if (editingExpenseId) {
        // Update existing expense
        await updateExpenseMutation.mutateAsync({
          id: editingExpenseId.toString(),
          data: expenseData,
        });
        flash("success", "Expense updated successfully");
      } else {
        // Create new expense
        await createExpenseMutation.mutateAsync(expenseData);
        flash("success", "Expense added successfully");
      }

      setIsExpenseModalOpen(false);
      setEditingExpenseId(null);
      setExpenseErrors({});
    } catch (error) {
      console.error("Failed to save expense:", error);
      flash("error", "Failed to save expense. Please try again.");
    }
  }

  // --- Sales Modal ---
  const [isSaleModalOpen, setIsSaleModalOpen] = useState(false);
  const [saleToDelete, setSaleToDelete] = useState<any | null>(null);
  type EggLineRow = { eggTypeId: string; quantity: string; unitPrice: string };
  const [saleForm, setSaleForm] = useState<{
    farmId: string;
    batchId: string;
    rate: string;
    quantity: string;
    weight: string;
    weightDiscountEnabled: boolean;
    weightDiscountPercent: string;
    discountType: BillDiscountType;
    discountValue: string;
    itemType: string;
    eggTypeId: string;
    eggLineItems: EggLineRow[];
    remaining: boolean;
    customerId: string;
    customerName: string;
    contact: string;
    customerCategory: string;
    balance: string;
    date: string;
    accountId: string;
  }>({
    farmId: "",
    batchId: "",
    rate: "",
    quantity: "",
    weight: "",
    weightDiscountEnabled: false,
    weightDiscountPercent: "",
    discountType: "FLAT",
    discountValue: "",
    itemType: "Chicken_Meat",
    eggTypeId: "",
    eggLineItems: [{ eggTypeId: "", quantity: "", unitPrice: "" }],
    remaining: false,
    customerId: "",
    customerName: "",
    contact: "",
    customerCategory: "Chicken",
    balance: "",
    date: getTodayLocalDate(),
    accountId: "",
  });

  // Bill before the bill discount (after any weight discount), and the discount preview.
  // The server works out the same numbers when the sale is saved.
  const saleSubtotal = (() => {
    if (saleForm.itemType === "EGGS") {
      return saleForm.eggLineItems.reduce(
        (sum, l) => sum + Number(l.quantity || 0) * Number(l.unitPrice || 0),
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
  const { data: eggTypesData } = useGetEggTypes({ enabled: true });
  const eggTypes = eggTypesData?.data ?? [];

  // Cashbook accounts — needed by the "Received into" picker on the Sale
  // modal. Picker defaults to the user's Cash account so an untouched form
  // still ships an explicit accountId to the server.
  const { data: cashflowAccounts } = useGetCashflowAccountOptions();
  const cashflowHasBanks = (cashflowAccounts ?? []).some(
    (a) => a.type === "BANK" && !a.archivedAt,
  );
  const cashAccountId =
    (cashflowAccounts ?? []).find((a) => a.type === "CASH")?.id ?? "";
  const effectiveExpenseAccountId = expenseForm.accountId || cashAccountId;
  const effectiveSaleAccountId = saleForm.accountId || cashAccountId;
  const { data: eggInventoryResponse } = useGetEggInventory({
    batchId: batchId ?? null,
    enabled: isSaleModalOpen && saleForm.itemType === "EGGS",
  });
  const eggInventory = eggInventoryResponse?.data;
  function updateSaleField(
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) {
    const { name, value, type } = e.target as HTMLInputElement;
    setSaleForm((p) => ({
      ...p,
      [name]:
        type === "checkbox" ? (e.target as HTMLInputElement).checked : value,
      // Weight discount only exists for chicken meat sales.
      ...(name === "itemType" && value !== "Chicken_Meat"
        ? { weightDiscountEnabled: false, weightDiscountPercent: "" }
        : {}),
    }));
  }
  function openNewSale() {
    setSaleForm({
      farmId: batch?.farmId ?? "",
      batchId: batchId ?? "",
      rate: "",
      quantity: "",
      weight: "",
      weightDiscountEnabled: false,
      weightDiscountPercent: "",
      discountType: "FLAT",
      discountValue: "",
      itemType: "Chicken_Meat",
      eggTypeId: "",
      eggLineItems: [{ eggTypeId: "", quantity: "", unitPrice: "" }],
      remaining: false,
      customerId: "",
      customerName: "",
      contact: "",
      customerCategory: "Chicken",
      balance: "",
      date: getTodayLocalDate(),
      accountId: "",
    });
    setCustomerSearch("");
    setIsSaleModalOpen(true);
  }

  const [saleErrors, setSaleErrors] = useState<Record<string, string>>({});
  function validateSale(): boolean {
    const errs: Record<string, string> = {};
    if (saleForm.itemType === "EGGS") {
      const validLines = saleForm.eggLineItems.filter(
        (l) => l.eggTypeId && Number(l.quantity) > 0 && Number(l.unitPrice) > 0
      );
      if (validLines.length === 0) {
        errs.eggLineItems = "Add at least one egg line (type, quantity, rate)";
      }
    } else {
      if (!Number.isFinite(Number(saleForm.rate)) || Number(saleForm.rate) <= 0) {
        errs.rate = "Enter a valid sale price";
      }
      if (!Number.isFinite(Number(saleForm.quantity)) || Number(saleForm.quantity) <= 0) {
        errs.quantity = "Enter a valid quantity";
      }
    }
    if (saleForm.itemType === "Chicken_Meat") {
      if (!Number.isFinite(Number(saleForm.weight)) || Number(saleForm.weight) <= 0) {
        errs.weight = "Enter a valid total weight";
      }
    }
    if (!saleForm.date) errs.date = "Date required";

    // Validate that weight makes sense for the quantity (basic sanity check)
    if (saleForm.itemType === "Chicken_Meat") {
      const quantity = Number(saleForm.quantity || 0);
      const weight = Number(saleForm.weight || 0);
      if (quantity > 0 && weight > 0) {
        const avgWeightPerBird = weight / quantity;
        if (avgWeightPerBird < 0.5 || avgWeightPerBird > 5) {
          errs.weight = `Average weight per bird (${avgWeightPerBird.toFixed(2)}kg) seems unrealistic. Please check your values.`;
        }
      }
      if (
        saleForm.weightDiscountEnabled &&
        parseWeightDiscountPercent(true, saleForm.weightDiscountPercent) === null
      ) {
        errs.weightDiscountPercent = "Enter a discount above 0 and below 100";
      }
    }

    if (saleForm.remaining) {
      if (!saleForm.customerId && !saleForm.customerName) {
        errs.customerName =
          "Please select existing customer or enter new customer name";
      }
      if (!saleForm.customerId && !saleForm.contact) {
        errs.contact = "Contact number required for new customer";
      }
      // Paid can't be more than the final total (after the bill discount).
      const totalAmount = billPreview.amount;
      const paidAmount = Number(saleForm.balance || 0);
      if (paidAmount > totalAmount) {
        errs.balance = `Paid amount cannot exceed total amount of रू ${totalAmount.toLocaleString()}`;
      }
    }
    if (billPreview.error) {
      errs.discount =
        billPreview.error === "percentRange"
          ? "Discount % must be above 0 and below 100."
          : "Flat discount must be less than the bill amount.";
    }
    setSaleErrors(errs);
    return Object.keys(errs).length === 0;
  }
  async function submitSale(e: React.FormEvent) {
    e.preventDefault();
    if (isViewOnly) return;

    if (!validateSale()) return;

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
      const saleDateRaw = saleForm.date || "";
      const saleDateOnly = saleDateRaw.includes("T") ? saleDateRaw.split("T")[0] : saleDateRaw;
      const saleData: any = {
        date: saleDateOnly
          ? `${saleDateOnly}T00:00:00.000Z`
          : `${getTodayLocalDate()}T00:00:00.000Z`,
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
        isCredit: saleForm.remaining,
        paidAmount,
        farmId: saleForm.farmId || batch?.farmId,
        batchId: saleForm.batchId || batchId,
        itemType: saleForm.itemType,
        // Only matters when paidAmount > 0 — the picker defaults to the
        // Cash account so an untouched form still ships an explicit id.
        ...(paidAmount > 0 && effectiveSaleAccountId
          ? { accountId: effectiveSaleAccountId }
          : {}),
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

      // Handle customer data
      if (saleForm.customerId) {
        // Use existing customer
        saleData.customerId = saleForm.customerId;
      } else if (
        saleForm.remaining &&
        saleForm.customerName &&
        saleForm.contact
      ) {
        // Create new customer
        saleData.customerData = {
          name: saleForm.customerName,
          phone: saleForm.contact,
          category: saleForm.customerCategory,
          address: "", // Could add address field later
        };
      }

      // birdsCount: subtract birds sold from batch current birds via mortality
      if (saleData.batchId && saleForm.itemType === "Chicken_Meat") {
        const birdsCount = Number(saleForm.quantity || 0);
        if (Number.isFinite(birdsCount) && birdsCount > 0) {
          saleData.birdsCount = birdsCount;
        }
      }

      await createSale(saleData);
      flash("success", "Sale added successfully");

      setIsSaleModalOpen(false);
      setSaleErrors({});
    } catch (error) {
      console.error("Failed to save sale:", error);
      // Show the server's reason (e.g. not enough eggs in stock) when there is one.
      const serverMessage = (error as any)?.response?.data?.message;
      const message = typeof serverMessage === "string" && serverMessage ? serverMessage : "Failed to save sale";
      // Egg stock problems are shown under the egg lines, inside the open form.
      if (/egg inventory/i.test(message)) setSaleErrors((prev) => ({ ...prev, eggLineItems: message }));
      flash("error", message);
    }
  }

  // --- Mortality Modal ---
  const [isMortalityModalOpen, setIsMortalityModalOpen] = useState(false);
  const [editingMortalityId, setEditingMortalityId] = useState<string | null>(
    null
  );
  const [mortalityForm, setMortalityForm] = useState({
    date: "",
    count: "",
    reason: "Natural Death",
  });
  const [mortalityErrors, setMortalityErrors] = useState<
    Record<string, string>
  >({});

  function updateMortalityField(
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) {
    const { name, value } = e.target;
    setMortalityForm((p) => ({ ...p, [name]: value }));
  }

  function openNewMortality() {
    setEditingMortalityId(null);
    setMortalityForm({
      date: getTodayLocalDate(),
      count: "",
      reason: "Natural Death",
    });
    setMortalityErrors({});
    setIsMortalityModalOpen(true);
  }

  function openEditMortality(row: any) {
    setEditingMortalityId(row.id);
    setMortalityForm({
      date: row.date ? toNepalDayAd(row.date) : "",
      count: String(row.count),
      reason: row.reason || "Natural Death",
    });
    setMortalityErrors({});
    setIsMortalityModalOpen(true);
  }

  async function deleteMortality(id: string) {
    if (isViewOnly) return;
    try {
      await deleteMortalityMutation.mutateAsync(id);
      flash("success", "Mortality record deleted successfully");
    } catch (error) {
      console.error("Failed to delete mortality:", error);
      flash("error", "Failed to delete mortality record");
    }
  }

  function validateMortality(): boolean {
    const errs: Record<string, string> = {};
    if (!mortalityForm.date) errs.date = "Date is required";
    if (!mortalityForm.count) errs.count = "Count is required";
    const count = Number(mortalityForm.count || 0);
    if (count <= 0) errs.count = "Count must be greater than 0";

    // Check if count exceeds current available birds
    if (mortalityStats && count > mortalityStats.currentBirds) {
      errs.count = `Cannot record ${count} deaths. Only ${mortalityStats.currentBirds} birds available in batch`;
    }

    setMortalityErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function submitMortality(e: React.FormEvent) {
    e.preventDefault();
    if (isViewOnly) return;
    if (!validateMortality()) return;

    try {
      const mortalityData = {
        date: nepalNoonFromAdDay(mortalityForm.date || getTodayLocalDate()),
        count: Number(mortalityForm.count),
        reason: mortalityForm.reason || "Natural Death",
        batchId: safeBatchId,
      };

      if (editingMortalityId) {
        await updateMortalityMutation.mutateAsync({
          id: editingMortalityId,
          data: {
            date: mortalityData.date,
            count: mortalityData.count,
            reason: mortalityData.reason,
          },
        });
        flash("success", "Mortality record updated successfully");
      } else {
        await createMortalityMutation.mutateAsync(mortalityData);
        flash("success", "Mortality record added successfully");
      }

      setIsMortalityModalOpen(false);
      setEditingMortalityId(null);
      setMortalityErrors({});
    } catch (error: any) {
      console.error("Failed to save mortality:", error);
      flash(
        "error",
        error?.response?.data?.message || "Failed to save mortality record"
      );
    }
  }


  // Early return if no batchId to prevent hooks execution differences
  if (!batchId) {
    return notFound();
  }

  // Loading state
  if (batchLoading) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-8 w-8 animate-spin" />
        <span className="ml-2">Loading batch details...</span>
      </div>
    );
  }

  // Error state
  if (batchError || !batch) {
    return notFound();
  }

  // Check if batch is closed
  const isBatchClosed = batch.status === "COMPLETED";

  // Calculate totals from real data
  const salesTotal =
    batchSales?.reduce(
      (sum: number, sale: any) => sum + Number(sale.amount),
      0
    ) || 0;
  const salesTotalWeight =
    Number(salesSummary?.totalWeight) ||
    batchSales?.reduce(
      (sum: number, sale: any) => sum + Number(sale.weight || 0),
      0
    ) || 0;
  const expensesTotal =
    (batch as any).expenses?.reduce(
      (sum: number, ex: any) => sum + Number(ex.amount),
      0
    ) || 0;

  const profit = salesTotal - expensesTotal;
  const perBirdRevenue = batch.initialChicks
    ? salesTotal / batch.initialChicks
    : 0;

  const perBirdExpense = batch.initialChicks
    ? expensesTotal / batch.initialChicks
    : 0;

  // Age in Nepal days: the arrival day is Day 1 and the day changes at Nepal midnight
  // (same as Analytics and share links).
  const currentAge = nepalBatchAge(batch.startDate, isBatchClosed ? batch.endDate : null);

  // Column configurations for DataTable
  const expenseColumns = createExpenseColumns({
    isBatchClosed,
    onDeleteClick: openDeleteExpenseConfirm,
    batchNumber: batch.batchNumber,
  });

  const salesColumns = createSalesColumns({
    isBatchClosed,
    onDeleteSale: setSaleToDelete,
  });

  const mortalityColumns = createMortalityColumns({
    isBatchClosed,
    updateMortalityMutation,
    deleteMortalityMutation,
    openEditMortality,
    deleteMortality,
  });

  return (
    <div className="space-y-6">
      {banner && <Banner type={banner.type} message={banner.message} />}
      {/* Top header: mobile = icon-only back + wrapped title/badges; desktop unchanged */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
          <Link
            href="/farmer/dashboard/batches"
            className="inline-flex items-center text-sm text-muted-foreground hover:text-primary shrink-0 p-1 -m-1 sm:p-0 sm:m-0 rounded"
            aria-label="Back to batches"
          >
            <ArrowLeft className="h-4 w-4 sm:mr-1" />
            <span className="hidden sm:inline">Back</span>
          </Link>
          <span className="text-muted-foreground hidden sm:inline">/</span>
          <h1 className="text-lg sm:text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2 flex-wrap min-w-0">
            <Layers className="h-5 w-5 sm:h-6 sm:w-6 text-primary shrink-0" />
            <span className="break-words min-w-0">{batch.batchNumber}</span>
          </h1>
          <Badge variant="secondary" className="font-normal shrink-0">
            {(batch as any).batchType === "LAYERS" ? "Layers" : "Broiler"}
          </Badge>
          <Badge
            variant="outline"
            className={
              batch.status === "ACTIVE"
                ? "text-green-600 border-green-600/30 shrink-0"
                : "text-gray-600 border-gray-600/30 shrink-0"
            }
          >
            {batch.status}
          </Badge>
        </div>
        <div className="text-right shrink-0 w-full sm:w-auto order-last sm:order-none basis-full sm:basis-auto">
          <div className="text-sm text-muted-foreground">Farm</div>
          <div className="font-medium truncate sm:whitespace-normal">{batch.farm.name}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <RemindMeButton
          module="farmer"
          link={{ farmId: batch.farm?.id ?? batch.farmId, batchId: batch.id }}
          className="h-9 text-xs sm:text-sm"
        />
        <Button
          variant="outline"
          className="text-emerald-700 border-emerald-200 hover:bg-emerald-50 text-xs sm:text-sm"
          onClick={() => setIsShareModalOpen(true)}
        >
          <Share2 className="h-4 w-4 mr-1.5 sm:mr-2 shrink-0" />
          <span>{t("batchShare.shareButton")}</span>
        </Button>
        {batch.status === "ACTIVE" && (
          <WriteButton
            variant="outline"
            className="text-orange-600 border-orange-200 hover:bg-orange-50 text-xs sm:text-sm"
            onClick={openCloseBatchModal}
            disabled={closeBatchMutation.isPending}
          >
            {closeBatchMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-1.5 sm:mr-2 animate-spin shrink-0" />
                Closing...
              </>
            ) : (
              <>
                <CheckCircle className="h-4 w-4 mr-1.5 sm:mr-2 shrink-0" />
                <span>Close Batch</span>
              </>
            )}
          </WriteButton>
        )}
        <WriteButton
          variant="outline"
          className="text-red-600 border-red-200 hover:bg-red-50 text-xs sm:text-sm"
          onClick={() => setIsDeleteModalOpen(true)}
        >
          <Trash2 className="h-4 w-4 mr-1.5 sm:mr-2 shrink-0" /> <span>Delete Batch</span>
        </WriteButton>
      </div>

      {/* Prompt to close when batch is active but birds are 0 */}
      {batch.status === "ACTIVE" && batch.currentChicks === 0 && (
        <Banner type="error" message="Batch appears finished. You can close the batch to finalize records and generate a summary." />
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          tile={{
            label: "Birds left",
            icon: Bird,
            value: batch.currentChicks.toLocaleString("en-IN"),
            sub: `of ${batch.initialChicks.toLocaleString("en-IN")}${
              analytics ? ` · ${Number(analytics.totalSalesQuantity || 0).toLocaleString("en-IN")} sold` : ""
            }`,
          }}
        />
        <StatTile
          tile={{
            label: "Age",
            icon: CalendarDays,
            value: `${currentAge} days`,
            sub: isBatchClosed
              ? "Closed batch"
              : `Started ${toDisplayDate(batch.startDate, "long")}`,
            loading: isBatchClosed && analyticsLoading,
          }}
        />
        <StatTile
          tile={{
            label: "Deaths",
            icon: HeartPulse,
            value: Number(mortalityStats?.totalMortality || 0).toLocaleString("en-IN"),
            sub:
              analytics?.mortalityRate != null
                ? `${Number(analytics.mortalityRate).toFixed(2)}% of birds${
                    Number(analytics?.leftAtClose || 0) > 0
                      ? ` · ${Number(analytics.leftAtClose).toLocaleString("en-IN")} left at close`
                      : ""
                  }`
                : "—",
            loading: mortalityLoading || analyticsLoading,
          }}
        />
        {(batch as any).batchType === "LAYERS" ? (
          // Layers are not weighed for FCR; eggs are what matter here.
          <StatTile
            tile={{
              label: "Eggs collected",
              icon: Egg,
              value: analytics?.layers ? Number(analytics.layers.eggsCollected).toLocaleString("en-IN") : "—",
              sub: analytics?.layers
                ? `${Number(analytics.layers.eggsInStock).toLocaleString("en-IN")} in stock`
                : "",
              loading: analyticsLoading,
            }}
          />
        ) : (
          <StatTile
            tile={{
              label: "Avg weight",
              icon: Scale,
              // Closed broiler: the real average from the scale (kg sold ÷ birds sold), not a sample.
              value:
                isBatchClosed && birdCostQuery.data?.kg.avgSoldWeightKg != null
                  ? `${birdCostQuery.data.kg.avgSoldWeightKg.toFixed(2)} kg`
                  : analytics?.currentAvgWeight != null
                    ? `${Number(analytics.currentAvgWeight).toFixed(2)} kg`
                    : "—",
              sub:
                isBatchClosed && birdCostQuery.data?.kg.avgSoldWeightKg != null
                  ? "Real average of birds sold"
                  : analytics?.currentAvgWeight != null
                    ? "Last weight"
                    : "No weight yet",
              loading: analyticsLoading || (isBatchClosed && isBroiler && birdCostQuery.isLoading),
            }}
          />
        )}
      </div>

      <div className="flex flex-wrap gap-1.5 sm:gap-2">
        {tabs.map((tab) => (
          <Button
            key={tab}
            variant={activeTab === tab ? "default" : "outline"}
            className={
              activeTab === tab
                ? "bg-primary text-primary-foreground text-xs sm:text-sm px-2.5 sm:px-4 py-1.5 sm:py-2 h-8 sm:h-9"
                : "hover:border-primary hover:text-primary text-xs sm:text-sm px-2.5 sm:px-4 py-1.5 sm:py-2 h-8 sm:h-9"
            }
            onClick={() => setActiveTab(tab)}
          >
            {tab}
          </Button>
        ))}
      </div>

      {activeTab === "Overview" && (
        <OverviewTab
          isLayers={isLayers}
          eggCost={eggCostQuery.data}
          eggCostLoading={eggCostQuery.isLoading}
          onOpenEggCost={() => setActiveTab("Egg cost")}
          birdCost={birdCostQuery.data}
          birdCostLoading={birdCostQuery.isLoading}
          onOpenBirdCost={() => setActiveTab("Bird cost")}
          batch={batch}
          analytics={analytics}
          fcrHistory={fcrHistory}
          isBatchClosed={isBatchClosed}
          currentAge={currentAge}
          perBroilerExpenseData={perBroilerExpenseData}
          salesTotal={salesTotal}
          salesTotalWeight={salesTotalWeight}
          expensesTotal={expensesTotal}
          mortalityStats={mortalityStats}
          recentExpenses={(batch as any).expenses?.slice(0, 5) || []}
          recentSales={batchSales?.slice(0, 5) || []}
          recentMortalities={batchMortalities.slice(0, 5)}
          onRecordWeight={() => setIsWeightModalOpen(true)}
          cfcrEnabled={cfcrFeature.isEnabled}
        />
      )}

      {activeTab === "Expenses" && (
        <ExpensesTab
          isBatchClosed={isBatchClosed}
          expenses={expenses}
          expensesLoading={expensesLoading}
          expensesError={expensesError}
          expensesPagination={expensesPagination}
          expensesSummary={expensesSummary}
          categoryFilter={expenseCategoryFilter}
          onCategoryFilterChange={(filter) => {
            setExpenseCategoryFilter(filter);
            setExpensePage(1);
          }}
          page={expensePage}
          onPageChange={setExpensePage}
          expenseColumns={expenseColumns}
          openNewExpense={openNewExpense}
        />
      )}

      {activeTab === "Sales" && (
        <SalesTab
          isBatchClosed={isBatchClosed}
          batchSales={paginatedBatchSales}
          salesLoading={salesPageLoading}
          salesError={salesPageError}
          salesTotal={salesTotal}
          salesPagination={salesPagination}
          salesSummary={salesSummary}
          page={salesPage}
          onPageChange={setSalesPage}
          salesColumns={salesColumns}
          openNewSale={openNewSale}
          refetchSales={() => {
            refetchSales();
            refetchSalesPage();
          }}
        />
      )}

      {activeTab === "Mortality" && (
        <MortalityTab
          isBatchClosed={isBatchClosed}
          batchMortalities={batchMortalities}
          mortalityLoading={mortalityLoading}
          mortalityError={mortalityError}
          mortalityStats={mortalityStats}
          mortalityColumns={mortalityColumns}
          openNewMortality={openNewMortality}
        />
      )}

      {activeTab === "Profit & Loss" && (
        <ProfitLossTab
          isLayers={isLayers}
          eggCost={eggCostQuery.data}
          onOpenEggCost={() => setActiveTab("Egg cost")}
          batch={batch}
          analytics={analytics}
          salesTotal={salesTotal}
          expensesTotal={expensesTotal}
          profit={profit}
          perBroilerExpenseData={perBroilerExpenseData}
          perBirdRevenue={perBirdRevenue}
          isBatchClosed={isBatchClosed}
          expenses={(batch as any).expenses || []}
          birdCost={birdCostQuery.data}
          onOpenBirdCost={() => setActiveTab("Bird cost")}
        />
      )}

      {activeTab === "Notes" && batchId && (
        <NotesTab batchId={batchId} batchStartDate={batch.startDate} />
      )}

      {activeTab === "Growth" && batch && (batch as any).batchType !== "LAYERS" && (
        <GrowthTab
          isBatchClosed={isBatchClosed}
          weights={weights}
          weightsLoading={weightsLoading}
          weightsError={weightsError}
          setIsWeightModalOpen={setIsWeightModalOpen}
          onDeleteWeight={setWeightToDelete}
          isDeletingWeight={deleteWeightMutation.isPending}
        />
      )}

      {activeTab === "Egg Production" && batchId && (
        <EggProductionTab
          batchId={batchId}
          isBatchClosed={isBatchClosed}
        />
      )}

      {activeTab === "Bird cost" && batchId && isBroiler && (
        <BirdCostTab batchId={batchId} onGoToGrowth={() => setActiveTab("Growth")} />
      )}

      {activeTab === "Egg cost" && batchId && (batch as any).batchType === "LAYERS" && (
        <EggCostTab batchId={batchId} onGoToEggs={() => setActiveTab("Egg Production")} />
      )}

      {/* Close Batch Modal */}
      <CloseBatchModal
        isOpen={isCloseModalOpen}
        onClose={() => {
          setIsCloseModalOpen(false);
          setCloseBatchForm({
            endDate: "",
            finalNotes: "",
            confirmRemainingAsDead: false,
            password: "",
          });
          setCloseErrors({});
        }}
        closeBatchForm={closeBatchForm}
        closeErrors={closeErrors}
        batch={batch}
        analytics={analytics}
        onSubmit={submitCloseBatch}
        onFieldUpdate={updateCloseBatchField}
        isPending={closeBatchMutation.isPending}
      />

      <ShareBatchModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        batchId={String(batchId ?? "")}
        batchName={batch.batchNumber}
      />

      {/* Delete Batch Modal */}
      <DeleteBatchModal
        isOpen={isDeleteModalOpen}
        onClose={() => {
          setIsDeleteModalOpen(false);
          setDeletePassword("");
        }}
        deletePassword={deletePassword}
        setDeletePassword={setDeletePassword}
        onDelete={async () => {
          if (isViewOnly) return;
          if (!batchId) return;
          setIsBatchDeleting(true);
          try {
            const v = await verifyPasswordMutation.mutateAsync(deletePassword);
            if (!v?.success) {
              throw new Error(v?.message || "Password verification failed");
            }
            await deleteBatchMutation.mutateAsync(batchId);
            setIsDeleteModalOpen(false);
            setDeletePassword("");
            window.location.href = "/farmer/dashboard/batches";
          } catch (e: any) {
            alert(
              e?.response?.data?.message ||
              e?.message ||
              "Failed to delete batch"
            );
          } finally {
            setIsBatchDeleting(false);
          }
        }}
        isDeleting={isBatchDeleting}
      />

      {/* Expense Modal */}
      <ExpenseModal
        isOpen={isExpenseModalOpen}
        onClose={() => {
          setIsExpenseModalOpen(false);
          setEditingExpenseId(null);
          setExpenseErrors({});
        }}
        prefilledBatchId={batchId}
        prefilledFarmId={batch?.farmId}
        editingExpenseId={editingExpenseId}
        expenseForm={expenseForm}
        expenseErrors={expenseErrors}
        expenseCategories={expenseCategories}
        feedInventory={feedInventoryForExpense}
        medicineInventory={medicineInventoryForExpense}
        otherInventory={otherInventoryForExpense}
        inventoryItems={inventoryItems}
        onSubmit={submitExpense}
        onFieldUpdate={updateExpenseField}
        onFeedSelection={handleFeedSelection}
        onMedicineSelection={handleMedicineSelection}
        onOtherSelection={handleOtherSelection}
        onOtherCategorySelection={handleOtherCategorySelection}
        cashflowAccounts={cashflowAccounts ?? []}
        defaultCashAccountId={effectiveExpenseAccountId}
        onCashAccountChange={(accountId) =>
          setExpenseForm((form) => ({ ...form, accountId }))
        }
        isPending={
          createExpenseMutation.isPending ||
          updateExpenseMutation.isPending ||
          createExpenseCategoryMutation.isPending
        }
      />

      {/* Delete expense confirmation */}
      <AlertDialog open={showDeleteExpenseConfirm} onOpenChange={(open) => { setShowDeleteExpenseConfirm(open); if (!open) setExpenseToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete expense?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this expense?
              {expenseToDelete?.inventoryUsages?.length > 0 && (
                <span className="mt-2 block text-foreground/90">
                  This expense was linked to inventory. The stock will be returned to inventory after deletion.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteExpenseMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleConfirmDeleteExpense(); }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteExpenseMutation.isPending || isViewOnly}
              title={isViewOnly ? "View-only access — this login cannot make changes" : undefined}
            >
              {deleteExpenseMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete manual weight confirmation */}
      <AlertDialog
        open={!!weightToDelete}
        onOpenChange={(open) => {
          if (!open && !deleteWeightMutation.isPending) setWeightToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete growth record?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete the manual weight of {Number(weightToDelete?.avgWeight || 0).toFixed(2)} kg
              {weightToDelete?.date && (
                <>
                  {" "}recorded on <DateDisplay date={weightToDelete.date} format="short" />
                </>
              )}?
              <span className="mt-2 block text-foreground/90">
                Current FCR, FCR history, and the graph will be recalculated. This cannot be undone.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteWeightMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                confirmDeleteWeight();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteWeightMutation.isPending || isViewOnly}
              title={isViewOnly ? "View-only access — this login cannot make changes" : undefined}
            >
              {deleteWeightMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeleteSaleDialog sale={saleToDelete} onClose={() => setSaleToDelete(null)} onDelete={deleteSale} />

      {/* Sale Modal — same as sales-ledger New Sale, with farm/batch fixed from current batch */}
      <Modal
        isOpen={isSaleModalOpen}
        onClose={() => {
          setIsSaleModalOpen(false);
          setSaleErrors({});
          setCustomerSearch("");
        }}
        title="Add Sale"
      >
        <form onSubmit={submitSale}>
          <ModalContent>
            <div className="space-y-4">
              {/* Read-only: current farm & batch */}
              {batch && (
                <div className="p-3 bg-gray-50 border border-gray-200 rounded-md">
                  <p className="text-sm text-gray-700">
                    <strong>Farm:</strong> {(batch as any).farm?.name ?? "—"} · <strong>Batch:</strong> {(batch as any).batchNumber ?? batchId}
                  </p>
                </div>
              )}

              <div>
                <Label htmlFor="itemType">Item Type</Label>
                <Select
                  value={saleForm.itemType}
                  onValueChange={(value) => {
                    updateSaleField({ target: { name: "itemType", value } } as any);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select item type" />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    <SelectItem value="EGGS">Eggs</SelectItem>
                    <SelectItem value="Chicken_Meat">Layers/Chickens (Meat)</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {saleForm.itemType === "EGGS" && (
                <div className="space-y-3">
                  <Label>Egg lines (type, quantity, rate per unit)</Label>
                  {eggInventory?.types && eggInventory.types.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Available: {eggInventory.types.map((t: { name: string; quantity: number }) => `${t.name} ${t.quantity}`).join(" · ")}
                    </p>
                  )}
                  {saleForm.eggLineItems.map((line, idx) => (
                    <div key={idx} className="flex flex-wrap items-end gap-2 p-2 border rounded-md bg-gray-50/50">
                      <div className="flex-1 min-w-[120px]">
                        <Label className="text-xs">Type</Label>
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
                            <SelectValue placeholder="Egg type" />
                          </SelectTrigger>
                          <SelectContent className="bg-white">
                            {/* A type already picked on another line is hidden, so one type is one line. */}
                            {eggTypes
                              .filter(
                                (t) =>
                                  t.id === line.eggTypeId ||
                                  !saleForm.eggLineItems.some((l, i) => i !== idx && l.eggTypeId === t.id)
                              )
                              .map((t) => (
                                <SelectItem key={t.id} value={t.id}>
                                  {t.name}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="w-24">
                        <Label className="text-xs">Qty</Label>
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
                        <Label className="text-xs">Rate (रू)</Label>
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
                    Add line
                  </Button>
                  {saleErrors.eggLineItems && (
                    <p className="text-xs text-red-600">{saleErrors.eggLineItems}</p>
                  )}
                </div>
              )}

              {saleForm.itemType !== "EGGS" && (
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="rate">Rate (रू)</Label>
                    <Input
                      id="rate"
                      name="rate"
                      type="number"
                      value={saleForm.rate}
                      onChange={updateSaleField}
                      placeholder="Rate per unit"
                    />
                    {saleErrors.rate && (
                      <p className="text-xs text-red-600 mt-1">{saleErrors.rate}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="quantity">
                      {saleForm.itemType === "Chicken_Meat"
                        ? "Quantity (Birds)"
                        : "Quantity (Units)"}
                    </Label>
                    <Input
                      id="quantity"
                      name="quantity"
                      type="number"
                      value={saleForm.quantity}
                      onChange={updateSaleField}
                      placeholder={
                        saleForm.itemType === "Chicken_Meat"
                          ? "Number of birds"
                          : "Number of units"
                      }
                    />
                    {saleErrors.quantity && (
                      <p className="text-xs text-red-600 mt-1">{saleErrors.quantity}</p>
                    )}
                  </div>
                </div>
              )}

              {saleForm.itemType === "Chicken_Meat" && (
                <div>
                  <Label htmlFor="weight">Weight (kg)</Label>
                  <Input
                    id="weight"
                    name="weight"
                    type="number"
                    step="0.01"
                    value={saleForm.weight}
                    onChange={updateSaleField}
                    placeholder="Total weight in kg"
                  />
                  {saleErrors.weight && (
                    <p className="text-xs text-red-600 mt-1">{saleErrors.weight}</p>
                  )}
                  {saleForm.quantity && saleForm.weight && (
                    <p className="text-xs text-green-600 mt-1">
                      Avg weight per bird:{" "}
                      {(Number(saleForm.weight) / Number(saleForm.quantity)).toFixed(2)} kg
                    </p>
                  )}
                  <div className="mt-3">
                    <BroilerWeightDiscountField
                      enabled={saleForm.weightDiscountEnabled}
                      percent={saleForm.weightDiscountPercent}
                      weight={saleForm.weight}
                      error={saleErrors.weightDiscountPercent}
                      onEnabledChange={(enabled) =>
                        setSaleForm((p) => ({ ...p, weightDiscountEnabled: enabled }))
                      }
                      onPercentChange={(percent) =>
                        setSaleForm((p) => ({ ...p, weightDiscountPercent: percent }))
                      }
                    />
                  </div>
                </div>
              )}

              <div>
                <Label htmlFor="batchBillDiscount">Discount</Label>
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
                        {type === "FLAT" ? "रू Flat" : "% Percent"}
                      </button>
                    ))}
                  </div>
                  <Input
                    id="batchBillDiscount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={saleForm.discountValue}
                    onChange={(e) => setSaleForm((p) => ({ ...p, discountValue: e.target.value }))}
                    placeholder={saleForm.discountType === "FLAT" ? "e.g. 500" : "e.g. 2"}
                    className="h-9 max-w-[160px]"
                  />
                </div>
                {(saleErrors.discount || billPreview.error) && (
                  <p className="text-xs text-red-600 mt-1">
                    {saleErrors.discount ||
                      (billPreview.error === "percentRange"
                        ? "Discount % must be above 0 and below 100."
                        : "Flat discount must be less than the bill amount.")}
                  </p>
                )}
              </div>

              <div className="p-4 bg-gray-50 border border-gray-200 rounded-md">
                {billPreview.discount && (
                  <div className="mb-1.5 space-y-0.5 border-b border-gray-200 pb-1.5 text-sm text-gray-600">
                    <div className="flex items-center justify-between">
                      <span>Subtotal</span>
                      <span>रू {billPreview.subtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>
                        Discount{billPreview.discount.type === "PERCENT" ? ` (${billPreview.discount.value}%)` : ""}
                      </span>
                      <span className="text-red-600">−रू {billPreview.discountAmount.toLocaleString()}</span>
                    </div>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-gray-700">Total Amount</span>
                  <span className="text-lg font-bold text-green-700">
                    रू{" "}
                    {billPreview.discount
                      ? billPreview.amount.toLocaleString()
                      : saleForm.itemType === "EGGS"
                      ? saleForm.eggLineItems
                          .reduce(
                            (s, l) => s + Number(l.quantity || 0) * Number(l.unitPrice || 0),
                            0
                          )
                          .toLocaleString()
                      : saleForm.itemType === "Chicken_Meat" && Number(saleForm.weight)
                        ? computeBroilerSaleAmount(
                            Number(saleForm.weight),
                            Number(saleForm.rate || 0),
                            parseWeightDiscountPercent(saleForm.weightDiscountEnabled, saleForm.weightDiscountPercent)
                          ).amount.toLocaleString()
                        : (Number(saleForm.rate || 0) * Number(saleForm.quantity || 0)).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  {saleForm.itemType === "EGGS"
                    ? "Sum of (quantity × rate) per line"
                    : saleForm.itemType === "Chicken_Meat"
                      ? "Calculated as rate × weight"
                      : "Calculated as rate × quantity"}
                </p>
              </div>

              <div>
                <DateInput
                  label="Date"
                  value={saleForm.date}
                  onChange={(v) =>
                    setSaleForm((p) => ({ ...p, date: v.includes("T") ? v.split("T")[0] : v }))
                  }
                />
                {saleErrors.date && (
                  <p className="text-xs text-red-600 mt-1">{saleErrors.date}</p>
                )}
              </div>

              <div className="col-span-2">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="remaining"
                    checked={saleForm.remaining}
                    onChange={updateSaleField}
                    className="h-4 w-4"
                  />
                  Remaining balance?
                </label>
              </div>

              {saleForm.remaining && (
                <div className="grid md:grid-cols-2 gap-4 border rounded-md p-4">
                  <div>
                    <Label htmlFor="customerSearch">Search Customer</Label>
                    <div className="relative">
                      <Input
                        id="customerSearch"
                        name="customerSearch"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search existing customers..."
                        className="pr-8"
                      />
                      {customerSearch && (
                        <div className="absolute top-full left-0 right-0 bg-white border border-gray-200 rounded-md shadow-lg z-10 max-h-48 overflow-y-auto">
                          {customers?.length > 0 ? (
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
                                    customerCategory: customer.category || "Chicken",
                                  }));
                                  setCustomerSearch("");
                                }}
                              >
                                <div className="font-medium">{customer.name}</div>
                                <div className="text-sm text-gray-500">{customer.phone || "—"}</div>
                                {customer.category && (
                                  <div className="text-xs text-blue-600">{customer.category}</div>
                                )}
                              </div>
                            ))
                          ) : (
                            <div className="px-3 py-2 text-gray-500 text-sm">No customers found</div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="customerName">Customer Name *</Label>
                    <Input
                      id="customerName"
                      name="customerName"
                      value={saleForm.customerName}
                      onChange={updateSaleField}
                      placeholder="Enter new customer name"
                    />
                    {saleErrors.customerName && (
                      <p className="text-xs text-red-600 mt-1">{saleErrors.customerName}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="contact">Contact *</Label>
                    <Input
                      id="contact"
                      name="contact"
                      value={saleForm.contact}
                      onChange={updateSaleField}
                      placeholder="Phone number"
                    />
                    {saleErrors.contact && (
                      <p className="text-xs text-red-600 mt-1">{saleErrors.contact}</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="customerCategory">Customer Category</Label>
                    <Select
                      value={saleForm.customerCategory || "Chicken"}
                      onValueChange={(value) => {
                        updateSaleField({ target: { name: "customerCategory", value } } as any);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent className="bg-white">
                        <SelectItem value="Chicken">Chicken</SelectItem>
                        <SelectItem value="Eggs">Eggs</SelectItem>
                        <SelectItem value="Layer">Layer</SelectItem>
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="balance">Amount Paid (Optional)</Label>
                    <Input
                      id="balance"
                      name="balance"
                      type="number"
                      value={saleForm.balance}
                      onChange={updateSaleField}
                      placeholder="Amount paid (leave empty for full credit)"
                    />
                    {saleErrors.balance && (
                      <p className="text-xs text-red-600 mt-1">{saleErrors.balance}</p>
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
                        Default: Cash. Pick a bank if the money went there.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {!saleForm.remaining && cashflowHasBanks && (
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
                    Default: Cash. Pick a bank if the money went there.
                  </p>
                </div>
              )}
            </div>
          </ModalContent>
          <ModalFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setIsSaleModalOpen(false);
                setSaleErrors({});
                setCustomerSearch("");
              }}
            >
              Cancel
            </Button>
            <WriteButton
              type="submit"
              className="bg-primary hover:bg-primary/90"
              disabled={isCreating}
            >
              {isCreating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Creating...
                </>
              ) : (
                "Save"
              )}
            </WriteButton>
          </ModalFooter>
        </form>
      </Modal>

      {/* Mortality Modal */}
      <MortalityModal
        isOpen={isMortalityModalOpen}
        onClose={() => {
          setIsMortalityModalOpen(false);
          setEditingMortalityId(null);
          setMortalityErrors({});
        }}
        prefilledBatchId={batchId}
        prefilledFarmId={batch?.farmId}
        editingMortalityId={editingMortalityId}
        mortalityForm={mortalityForm}
        mortalityErrors={mortalityErrors}
        stats={mortalityStats}
        onSubmit={submitMortality}
        onFieldUpdate={updateMortalityField}
        isPending={createMortalityMutation.isPending || updateMortalityMutation.isPending}
      />

      {/* Weight Modal */}
      <WeightModal
        isOpen={isWeightModalOpen}
        onClose={() => {
          setIsWeightModalOpen(false);
          setWeightErrors({});
        }}
        prefilledBatchId={batchId}
        prefilledFarmId={batch?.farmId}
        weightForm={weightForm}
        weightErrors={weightErrors}
        onSubmit={submitWeight}
        onFieldUpdate={updateWeightField}
        isPending={addWeightMutation.isPending}
      />
    </div>
  );
}
