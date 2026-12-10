import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axiosInstance from "@/common/lib/axios";
import { dealerCashflowKeys } from "@/fetchers/dealer/dealerCashflowQueries";

// Query keys
export const dealerSaleKeys = {
  all: ["dealer-sales"] as const,
  lists: () => [...dealerSaleKeys.all, "list"] as const,
  list: (filters: string) => [...dealerSaleKeys.lists(), { filters }] as const,
  details: () => [...dealerSaleKeys.all, "detail"] as const,
  detail: (id: string) => [...dealerSaleKeys.details(), id] as const,
  statistics: (filters?: string) =>
    filters ? [...dealerSaleKeys.all, "statistics", { filters }] as const : [...dealerSaleKeys.all, "statistics"] as const,
  chickenByFarmer: (sourceFarmerId?: string) =>
    [...dealerSaleKeys.all, "chicken-by-farmer", { sourceFarmerId }] as const,
  /** Prefix for invalidating every chicken-by-farmer query regardless of
   * its `sourceFarmerId` filter. React Query matches by tuple prefix, and
   * `chickenByFarmer()` with no arg produces `{ sourceFarmerId: undefined }`
   * which doesn't match an active query filtered to a specific farmer. */
  chickenByFarmerAll: () => [...dealerSaleKeys.all, "chicken-by-farmer"] as const,
  broilerSettlements: (sourceFarmerId?: string) =>
    [...dealerSaleKeys.all, "broiler-settlements", { sourceFarmerId }] as const,
  broilerSettlementsAll: () => [...dealerSaleKeys.all, "broiler-settlements"] as const,
};

// Types
export interface DealerSale {
  id: string;
  invoiceNumber: string;
  date: Date;
  totalAmount: number;
  subtotalAmount?: number | null;
  paidAmount: number;
  dueAmount?: number;
  isCredit: boolean;
  isChickenSale: boolean;
  isSupplierSettlementSale: boolean;
  paymentMethod?: string;
  notes?: string;
  dealerId: string;
  customerId?: string;
  sourceFarmerId?: string | null;
  manualCompanyId?: string | null;
  settlementId?: string | null;
  farmerId?: string;
  accountId?: string;
  customer?: any;
  sourceFarmer?: any;
  manualCompany?: any;
  farmer?: any;
  items: DealerSaleItem[];
  payments: DealerSalePayment[];
  discount?: { type: string; value: number } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DealerSaleItem {
  id: string;
  quantity: number;
  broilerCount?: number | null;
  unitPrice: number;
  totalAmount: number;
  productId?: string | null;
  dealerProduct?: any;
  product?: any;
}

export interface DealerSalePayment {
  id: string;
  amount: number;
  paymentDate: Date;
  method?: string;
  notes?: string;
  status?: string;
}

export interface CreateDealerSaleInput {
  customerId: string;
  items: Array<{
    productId?: string;
    quantity: number;
    unitPrice: number;
    unit?: string;
    broilerCount?: number;
  }>;
  paidAmount: number;
  paymentMethod?: string;
  notes?: string;
  date?: Date;
  discount?: { type: "PERCENT" | "FLAT"; value: number };
  invoiceNumber?: string;
  isChickenSale?: boolean;
  sourceFarmerId?: string;
  /** Cashflow v2: which CashAccount the paid amount lands in. Optional; backend defaults to Cash. */
  accountId?: string;
}

export interface BulkBroilerRowInput {
  buyerId: string;
  weightKg: number;
  broilerCount?: number | null;
  ratePerKg: number;
  discount?: { type: "PERCENT" | "FLAT"; value: number } | null;
  paidAmount: number;
  paymentMethod: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  /** Optional per-row override of the batch `accountId`. Unset = use batch
   * default (which in turn defaults to the dealer's Cash account). */
  accountId?: string | null;
  notes?: string;
  invoiceNumber?: string;
  date: string; // YYYY-MM-DD or ISO
}

export interface BulkBroilerPurchaseInput {
  weightKg: number;
  ratePerKg: number;
  totalCost: number;
  broilerCount?: number | null;
  notes?: string;
}

export interface CreateBulkBroilerSalesInput {
  sourceFarmerId: string;
  rows: BulkBroilerRowInput[];
  purchase?: BulkBroilerPurchaseInput;
  /** Cashflow v2: one CashAccount for the whole batch. Optional; backend defaults to Cash. */
  accountId?: string;
}

export interface BulkBroilerSaleResult {
  id: string;
  invoiceNumber: string;
  rowIndex: number;
  customerId: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
}

export interface BulkBroilerPurchaseResult {
  id: string;
  weightKg: number;
  ratePerKg: number;
  totalCost: number;
  broilerCount: number | null;
  date: string;
}

export interface CreateSupplierSettlementSaleInput {
  manualCompanyId: string;
  items: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
    unit?: string;
  }>;
  notes?: string;
  date?: Date;
  invoiceNumber?: string;
}

export interface ChickenByFarmerPurchaseSummary {
  totalWeightKg: number;
  totalCost: number;
  totalBroilerCount: number;
  recordCount: number;
  latestPurchaseDate: string | null;
  averageRatePerKg: number;
}

export interface ChickenByFarmerSaleRow {
  id: string;
  invoiceNumber: string;
  date: string;
  buyerName: string | null;
  weightKg: number;
  ratePerKg: number;
  broilerCount: number | null;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
}

export interface ChickenSalesByFarmerRow {
  sourceFarmerId: string;
  sourceFarmer: {
    id: string;
    name: string;
    phone?: string | null;
    address?: string | null;
    balance: number;
  };
  saleCount: number;
  tentativeRevenue: number;
  latestSaleDate?: string | null;
  existingDueAmount: number;
  purchase: ChickenByFarmerPurchaseSummary | null;
  sales: ChickenByFarmerSaleRow[];
}

export interface CreateBroilerSettlementInput {
  sourceFarmerId: string;
  marginAmount: number;
  paymentMethod?: string;
  date?: string;
  notes?: string;
  reference?: string;
  receiptImageUrl?: string;
  /** Cashflow v2: CashAccount the farmer payout leaves from. Optional; backend defaults to Cash. */
  accountId?: string;
}

export interface BroilerSettlement {
  id: string;
  farmer: {
    id: string;
    name: string;
    phone?: string | null;
  };
  saleCount: number;
  totalProceeds: number;
  marginAmount: number;
  creditRecovered: number;
  farmerPayout: number;
  paymentMethod: string;
  date: string;
  notes?: string | null;
  reference?: string | null;
}

export interface AddSalePaymentInput {
  amount: number;
  paymentDate?: Date;
  description?: string;
  paymentMethod?: string;
}

export interface CreateCustomerInput {
  name: string;
  phone?: string | null;
  address?: string;
  category?: string;
}

export interface DealerCustomer {
  id: string;
  name: string;
  phone?: string | null;
  address?: string;
  category?: string;
  balance: number;
  archivedAt?: string | null;
  createdAt: string;
  hasDealerSales?: boolean;
  hasPayments?: boolean;
  /** True when this customer has broiler-purchase rows attributing them as
   * the source farmer. Blocks delete (purchase FK is onDelete: Restrict). */
  hasPurchases?: boolean;
}

// Get dealer sales with filters
export const useGetDealerSales = (
  params?: {
    page?: number;
    limit?: number;
    search?: string;
    startDate?: string;
    endDate?: string;
    isPaid?: boolean;
    customerId?: string;
    farmerId?: string;
    isChickenSale?: boolean;
    sourceFarmerId?: string;
  },
  /** keepPrevious: show the current page until the next one loads (paged tables). */
  options?: { enabled?: boolean; keepPrevious?: boolean }
) => {
  const queryString = new URLSearchParams(
    Object.entries(params || {})
      .filter(([_, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)])
  ).toString();

  return useQuery({
    queryKey: dealerSaleKeys.list(queryString),
    queryFn: async () => {
      const { data } = await axiosInstance.get(`/dealer/sales?${queryString}`);
      return data;
    },
    enabled: options?.enabled ?? true,
    placeholderData: options?.keepPrevious ? keepPreviousData : undefined,
  });
};

export interface SalesTrendDay {
  /** Nepal day, AD YYYY-MM-DD */
  day: string;
  sales: number;
  collected: number;
}

/** Sales vs money collected per Nepal day. No range = all time. */
export const useGetDealerSalesTrend = (
  range?: { startDate: string; endDate: string } | null,
  options?: { enabled?: boolean }
) => {
  const startDate = range?.startDate;
  const endDate = range?.endDate;
  return useQuery({
    // Under "statistics" so sale and payment changes refresh it too.
    queryKey: [...dealerSaleKeys.statistics(), "trend", { startDate, endDate }] as const,
    queryFn: async () => {
      const { data } = await axiosInstance.get<{ success: boolean; data: SalesTrendDay[] }>(
        "/dealer/sales/trend",
        { params: { startDate, endDate } }
      );
      return data.data;
    },
    enabled: options?.enabled ?? true,
    placeholderData: keepPreviousData,
  });
};

// Get dealer sale by ID
export const useGetDealerSaleById = (id: string) => {
  return useQuery({
    queryKey: dealerSaleKeys.detail(id),
    queryFn: async () => {
      const { data } = await axiosInstance.get(`/dealer/sales/${id}`);
      return data;
    },
    enabled: !!id,
  });
};

// Get sales statistics
export const useGetSalesStatistics = (params?: {
  startDate?: string;
  endDate?: string;
}, options?: { enabled?: boolean }) => {
  const queryString = new URLSearchParams(
    Object.entries(params || {})
      .filter(([_, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)])
  ).toString();

  return useQuery({
    queryKey: dealerSaleKeys.statistics(queryString),
    queryFn: async () => {
      const { data } = await axiosInstance.get(
        `/dealer/sales/statistics?${queryString}`
      );
      return data;
    },
    enabled: options?.enabled ?? true,
  });
};

export const useGetChickenSalesByFarmer = (sourceFarmerId?: string, options?: { enabled?: boolean }) => {
  return useQuery({
    enabled: options?.enabled ?? true,
    queryKey: dealerSaleKeys.chickenByFarmer(sourceFarmerId),
    queryFn: async () => {
      const { data } = await axiosInstance.get("/dealer/sales/chicken-by-farmer", {
        params: sourceFarmerId ? { sourceFarmerId } : undefined,
      });
      return data as { success: boolean; data: ChickenSalesByFarmerRow[] };
    },
  });
};

export const useGetBroilerSettlements = (sourceFarmerId?: string) => {
  return useQuery({
    queryKey: dealerSaleKeys.broilerSettlements(sourceFarmerId),
    queryFn: async () => {
      const { data } = await axiosInstance.get("/dealer/sales/broiler-settlements", {
        params: sourceFarmerId ? { sourceFarmerId } : undefined,
      });
      return data as { success: boolean; data: BroilerSettlement[] };
    },
  });
};

export const useCreateBroilerSettlement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateBroilerSettlementInput) => {
      const { data } = await axiosInstance.post("/dealer/sales/broiler-settlements", input);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.all });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customer"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customers"] });
      // Settlement auto-posts a farmerPayout OUT leg into the dealer cashbook.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

export const useReverseBroilerSettlement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (settlementId: string) => {
      const { data } = await axiosInstance.delete(
        `/dealer/sales/broiler-settlements/${settlementId}`
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.all });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customer"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customers"] });
      // Reversal deletes the cashbook mirror — keep the UI in sync.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

// Search customers/farmers
export const useSearchCustomers = (search: string) => {
  return useQuery({
    queryKey: ["dealer-customer-search", search],
    queryFn: async () => {
      const { data } = await axiosInstance.get(
        `/dealer/sales/customers/search`,
        {
          params: { search },
        }
      );
      return data;
    },
    enabled: search.length >= 2,
  });
};

// Create dealer sale
export const useCreateDealerSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateDealerSaleInput) => {
      const { data } = await axiosInstance.post("/dealer/sales", input);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.lists() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.statistics() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.chickenByFarmerAll() });
      queryClient.invalidateQueries({ queryKey: ["dealer-products"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-profit-summary"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
      // Cash sales auto-post a SALE_RECEIPT IN leg into the dealer cashbook.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

// Bulk broiler-sale entry — one source farmer, N buyers, atomic all-or-nothing.
export interface CreateStandaloneBroilerPurchaseInput {
  sourceFarmerId: string;
  weightKg: number;
  ratePerKg: number;
  totalCost: number;
  broilerCount?: number | null;
  notes?: string;
  /** AD YYYY-MM-DD; omit to default to today on the server. */
  date?: string;
}

/** Record a broiler purchase lot standalone (not tied to a bulk-sale batch).
 * Lets the dealer add cost information retroactively after sales were
 * already entered. Append-only — no edit/delete hooks by design. */
export const useCreateStandaloneBroilerPurchase = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateStandaloneBroilerPurchaseInput) => {
      const { data } = await axiosInstance.post(
        "/dealer/sales/broiler-purchases",
        input
      );
      return data as {
        success: true;
        data: { purchase: BulkBroilerPurchaseResult };
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.chickenByFarmerAll() });
      // Upfront broiler purchase auto-posts a cash OUT leg; keep the
      // cashbook in sync.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

export interface BroilerPurchaseRow {
  id: string;
  weightKg: number;
  ratePerKg: number;
  totalCost: number;
  broilerCount: number | null;
  date: string;
  notes: string | null;
  createdAt: string;
}

/** List current-lot purchases for one source farmer (post-settlement scope). */
export const useBroilerPurchasesForFarmer = (
  sourceFarmerId: string | null,
  options?: { enabled?: boolean }
) => {
  return useQuery({
    queryKey: [...dealerSaleKeys.chickenByFarmerAll(), "purchases", sourceFarmerId] as const,
    queryFn: async () => {
      const { data } = await axiosInstance.get<{ success: boolean; data: BroilerPurchaseRow[] }>(
        "/dealer/sales/broiler-purchases",
        { params: { sourceFarmerId } }
      );
      return data;
    },
    enabled: !!sourceFarmerId && (options?.enabled ?? true),
  });
};

export const useDeleteBroilerPurchase = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data } = await axiosInstance.delete(`/dealer/sales/broiler-purchases/${id}`);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.chickenByFarmerAll() });
      // Delete removes the cash OUT mirror.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

export const useCreateBulkBroilerSales = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateBulkBroilerSalesInput) => {
      const { data } = await axiosInstance.post("/dealer/sales/broiler/bulk", input);
      return data as {
        success: true;
        data: {
          sales: BulkBroilerSaleResult[];
          purchase: BulkBroilerPurchaseResult | null;
        };
        message: string;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.lists() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.statistics() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.chickenByFarmerAll() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.broilerSettlementsAll() });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customers"] });
      // Each broiler sale with paidAmount>0 auto-posts a SALE_RECEIPT IN leg.
      queryClient.invalidateQueries({ queryKey: dealerCashflowKeys.all });
    },
  });
};

export const useCreateSupplierSettlementSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateSupplierSettlementSaleInput) => {
      const { data } = await axiosInstance.post(
        "/dealer/sales/supplier-settlement-sales",
        input
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.all });
      queryClient.invalidateQueries({ queryKey: ["dealer-products"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-manual-companies"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-profit-summary"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
    },
  });
};

// Add sale payment
export const useAddSalePayment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...input }: AddSalePaymentInput & { id: string }) => {
      const { data } = await axiosInstance.post(
        `/dealer/sales/${id}/payments`,
        input
      );
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.lists() });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.statistics() });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
    },
  });
};

// Delete dealer sale (manual customer only, password required)
export const useDeleteDealerSale = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ saleId, password }: { saleId: string; password: string }) => {
      const { data } = await axiosInstance.delete(`/dealer/sales/${saleId}`, {
        data: { password },
      });
      return data;
    },
    onSuccess: (_data, _vars, _ctx) => {
      // Invalidate everything that could be affected by sale deletion
      queryClient.invalidateQueries({ queryKey: dealerSaleKeys.all });
      queryClient.invalidateQueries({ queryKey: ["dealer-ledger"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-products"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-profit-summary"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customers"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customer"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customer-search"] });
    },
  });
};

// Create customer on-the-fly
export const useCreateCustomer = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: CreateCustomerInput) => {
      const { data } = await axiosInstance.post("/dealer/sales/customers", input);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dealer-customers"] });
      queryClient.invalidateQueries({ queryKey: ["dealer-customer-search"] });
    },
  });
};

export const useGetDealerCustomers = (params?: {
  page?: number;
  limit?: number;
  search?: string;
  archived?: boolean;
  /** Only customers who owe money, biggest balance first. */
  owing?: boolean;
}) => {
  const queryString = new URLSearchParams(
    Object.entries(params || {})
      .filter(([_, v]) => v !== undefined)
      .map(([k, v]) => [k, String(v)])
  ).toString();

  return useQuery({
    queryKey: ["dealer-customers", queryString] as const,
    queryFn: async () => {
      const { data } = await axiosInstance.get<{
        success: boolean;
        data: DealerCustomer[];
        pagination: {
          page: number;
          limit: number;
          total: number;
          totalPages: number;
        };
      }>(`/dealer/sales/customers?${queryString}`);
      return data;
    },
  });
};
