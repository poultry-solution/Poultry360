import { refreshFarmerData } from "@/fetchers/farmer/refreshFarmerData";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { 
  Batch, 
  CreateBatch, 
  UpdateBatch,
  BatchSummary,
  BatchStatus,
  BatchType,
  BatchResponse,
  BatchListResponse,
  BatchDetailResponse,
  CreateEggProduction,
  UpdateEggProduction,
  EggProductionRecord,
} from "@myapp/shared-types";
import axiosInstance from "@/common/lib/axios";
import { saleQueryKeys } from "@/fetchers/sale/saleQueries";
import type { CloseBatchFcrInput, FcrHistoryResponse } from "@/types/fcr";

// ==================== QUERY KEYS ====================
export const batchKeys = {
  all: ["batches"] as const,
  lists: () => [...batchKeys.all, "list"] as const,
  list: (filters: Record<string, any>) => [...batchKeys.lists(), filters] as const,
  details: () => [...batchKeys.all, "detail"] as const,
  detail: (id: string) => [...batchKeys.details(), id] as const,
  farmBatches: (farmId: string) => [...batchKeys.all, "farm", farmId] as const,
  analytics: (id: string) => [...batchKeys.detail(id), "analytics"] as const,
  fcrHistory: (id: string) => [...batchKeys.detail(id), "fcr-history"] as const,
  eggProduction: (batchId: string) => [...batchKeys.detail(batchId), "egg-production"] as const,
  notes: (batchId: string, params?: { page?: number; limit?: number }) =>
    [...batchKeys.detail(batchId), "notes", params || {}] as const,
};

// ==================== QUERY HOOKS ====================

export interface BatchNote {
  id: string;
  batchId: string;
  date: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  /** true = owner, false = staff, null = old note (writer unknown). */
  createdByOwner: boolean | null;
  createdByStaffId: string | null;
  createdByStaff?: { id: string; name: string } | null;
  editedAt: string | null;
  /** The writer of the note or the owner may change it. */
  canChange?: boolean;
}

export interface BatchNoteInput {
  date: string;
  description: string;
}

// Get all batches
export const useGetAllBatches = (params?: {
  page?: number;
  limit?: number;
  farmId?: string;
  status?: BatchStatus;
  batchType?: BatchType;
  search?: string;
}, options?: { enabled?: boolean }) => {
  return useQuery<BatchListResponse>({
    queryKey: batchKeys.list(params || {}),
    queryFn: async () => {
      const response = await axiosInstance.get("/batches", { params });
      console.log("Get All Batches", response.data);
      return response.data;
    },
    enabled: options?.enabled !== false,
  });
};

// Get farm batches
export const useGetFarmBatches = (farmId: string, params?: {
  status?: BatchStatus;
  page?: number;
  limit?: number;
}) => {
  return useQuery<BatchListResponse>({
    queryKey: [...batchKeys.farmBatches(farmId), params || {}],
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/farm/${farmId}`, { params });
      console.log("Get Farm Batches", response.data);
      return response.data;
    },
    enabled: !!farmId,
  });
};

// Get batch by ID
export const useGetBatchById = (id: string, options?: { enabled?: boolean }) => {
  return useQuery<BatchDetailResponse>({
    queryKey: batchKeys.detail(id),
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${id}`);
      console.log("Get Batch By ID", response.data);
      return response.data;
    },
    enabled: (options?.enabled !== false) && !!id,
  });
};

// Get batch analytics
export const useGetBatchAnalytics = (id: string, options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: batchKeys.analytics(id),
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${id}/analytics`);
      console.log("Get Batch Analytics", response.data);
      return response.data;
    },
    enabled: (options?.enabled !== false) && !!id,
  });
};

// ---- Egg cost (layer batches only) ----
export type EggCostGroup = "Feed" | "Chicks" | "Medicine" | "Labour" | "Electricity" | "Equipment" | "Other";
export type EggCostPeriod = {
  from: string;
  to: string;
  days: number;
  eggs: number;
  eggsSold: number;
  eggMoney: number;
  henMoney: number;
  runningCost: number;
  runningPerEgg: number | null;
  feedCost: number;
  feedPerEgg: number | null;
  feedSharePercent: number | null;
  feedKg: number;
  feedGramsPerEgg: number | null;
  feedGramsPerHenDay: number | null;
  salePrice: number | null;
  marginPerEgg: number | null;
  marginUsesBatchPrice: boolean;
  breakEvenPerTray: number | null;
  henShare: number;
  fullPerEgg: number | null;
  fullBreakEvenPerTray: number | null;
  fullMarginPerEgg: number | null;
  layingPercent: number | null;
  costPerHenDay: number | null;
  breakdown: Array<{ group: EggCostGroup; cost: number; perEgg: number | null; percent: number | null; names?: Array<{ name: string; cost: number }> }>;
  monthStart?: string;
  partial?: boolean;
};
export type EggCostRow = {
  start: string;
  partial: boolean;
  eggs: number;
  layingPercent: number | null;
  runningCost: number;
  runningPerEgg: number | null;
  feedGramsPerEgg: number | null;
  salePrice: number | null;
  marginPerEgg: number | null;
  cumulativeFullPerEgg: number | null;
  fullPerEgg: number | null;
  net: number;
};
type EggCostRearing = { days: number; totalCost: number; byGroup: Array<{ group: EggCostGroup; cost: number }> };
export type BatchEggCost =
  | { status: "NO_EGGS"; closed: boolean; startDay: string; endDay: string; today: string; layingStartDay: null; hensNow: number; rearing: EggCostRearing }
  | {
      status: "OK";
      closed: boolean;
      startDay: string;
      endDay: string;
      today: string;
      layingStartDay: string;
      hensNow: number;
      initialHens: number;
      rearing: EggCostRearing;
      periods: { whole: EggCostPeriod; current: EggCostPeriod | null; previous: EggCostPeriod | null };
      full: {
        totalCost: number;
        totalEggs: number;
        fullPerEgg: number | null;
        allCostSoFarPerEgg: number | null;
        finalPerEgg: number | null;
        fullBreakEvenPerTray: number;
        eggsPerHen: number | null;
      };
      flock: {
        settings: { plannedSellAgeWeeks: number; expectedSpentBirdValue: number; isDefault: boolean };
        plannedEndDay: string;
        flockCost: number;
        depreciable: number;
        perDay: number | null;
        perWeek: number;
        spreadWeeks: number | null;
        countedSoFar: number;
        remaining: number;
      };
      warnings: string[];
      /** Where we stand: sales − running costs − hen cost used so far (final when closed). */
      standing: {
        final: boolean;
        eggMoney: number;
        henMoney: number;
        henMoneyCounted: boolean;
        otherMoney: number;
        runningCost: number;
        flockCost: number;
        henCostUsed: number;
        henCostLeft: number;
        fairProfit: number;
        layWeeksSoFar: number | null;
        spreadWeeks: number | null;
        settingsDefault: boolean;
        profitPerTray: number | null;
      };
      payback: {
        flockCost: number;
        chicks: number;
        rearing: number;
        recovered: number;
        percent: number | null;
        paidBack: boolean;
        extraProfit: number;
        expected: {
          reason: "ok" | "closed" | "noFlockCost" | "paid" | "notEnoughMonths" | "notPaying" | "tooLong";
          monthStart: string | null;
          months: number | null;
        };
      };
      prices: {
        averagePrice: number | null;
        byType: Array<{ eggTypeId: string; name: string; laid: number; sold: number; avgPrice: number | null; inStock: number }>;
        stockWorth: number | null;
      };
      monthly: EggCostRow[];
      weekly: EggCostRow[];
    };

/** Cost per egg views for a layer batch. Lives under the batch detail key, so it
 *  refreshes after any expense, sale, egg, death or close change. */
export const useGetBatchEggCost = (id: string, options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: [...batchKeys.detail(id), "egg-cost"] as const,
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${id}/egg-cost`);
      return response.data.data as BatchEggCost;
    },
    enabled: (options?.enabled !== false) && !!id,
  });
};

export const useUpdateBatchEggCostSettings = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { plannedSellAgeWeeks: number | null; expectedSpentBirdValue: number | null }) => {
      const response = await axiosInstance.patch(`/batches/${id}/egg-cost-settings`, body);
      return response.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...batchKeys.detail(id), "egg-cost"] }),
  });
};

export interface BirdCostWeek {
  week: number;
  start: string;
  end: string;
  partial: boolean;
  cost: number;
  feedCost: number;
  feedKg: number;
  deaths: number;
  birdsEnd: number;
  avgWeightKg: number | null;
  costSoFar: number;
  costPerKgSoFar: number | null;
}

export interface BatchBirdCost {
  closed: boolean;
  startDate: string;
  endDate: string;
  day: number;
  birds: { placed: number; sold: number; died: number; leftAtClose: number; alive: number; deathPercent: number };
  kg: {
    soldKg: number;
    aliveKg: number | null;
    totalKg: number | null;
    latestWeightKg: number | null;
    latestWeightDate: string | null;
    weightAgeDays: number | null;
    weightOld: boolean;
    avgSoldWeightKg: number | null;
  };
  cost: {
    total: number;
    perKg: number | null;
    perBird: number | null;
    breakEvenPerKg: number | null;
    feedCost: number;
    feedCostPerKg: number | null;
    feedSharePercent: number | null;
    feedKg: number;
    chickPrice: number | null;
    deathLoss: number;
    deathLossPerKg: number | null;
  };
  sales: {
    birdMoney: number;
    otherIncome: number;
    saleRatePerKg: number | null;
    marginPerKg: number | null;
    profit: number;
    profitPerKg: number | null;
  };
  market: {
    ratePerKg: number | null;
    rateDate: string | null;
    aliveKg: number | null;
    birdsWorth: number | null;
    profitIfSoldToday: number | null;
    marginPerKg: number | null;
  } | null;
  groups: Array<{ group: string; amount: number; percent: number; perKg: number | null; perBird: number | null; names: string[] }>;
  weekly: BirdCostWeek[];
  warnings: string[];
}

export const useGetBatchBirdCost = (id: string, options?: { enabled?: boolean }) => {
  return useQuery({
    queryKey: [...batchKeys.detail(id), "bird-cost"] as const,
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${id}/bird-cost`);
      return response.data.data as BatchBirdCost;
    },
    enabled: (options?.enabled !== false) && !!id,
  });
};

export const useUpdateBatchMarketRate = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { marketRatePerKg: number | null }) => {
      const response = await axiosInstance.patch(`/batches/${id}/market-rate`, body);
      return response.data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...batchKeys.detail(id), "bird-cost"] }),
  });
};

export const useGetBatchFcrHistory = (id: string, options?: { enabled?: boolean }) => {
  return useQuery<FcrHistoryResponse>({
    queryKey: batchKeys.fcrHistory(id),
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${id}/fcr-history`);
      return response.data;
    },
    enabled: options?.enabled !== false && !!id,
  });
};

// Egg production (Layers batches only)
export const useGetEggProductionByBatch = (
  batchId: string,
  params?: { startDate?: string; endDate?: string },
  options?: { enabled?: boolean }
) => {
  return useQuery<{ success: boolean; data: EggProductionRecord[] }>({
    queryKey: [...batchKeys.eggProduction(batchId), params || {}],
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${batchId}/egg-production`, { params });
      return response.data;
    },
    enabled: (options?.enabled !== false) && !!batchId,
  });
};

/** One page of egg records (newest first) + totals of ALL records, worked out on the server. */
export const useGetEggProductionPage = (
  batchId: string,
  page: number,
  limit = 10,
  options?: { enabled?: boolean }
) => {
  return useQuery<{
    success: boolean;
    data: EggProductionRecord[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
    totals: { byType: Array<{ eggTypeId: string; count: number }>; total: number };
  }>({
    // Under eggProduction(batchId), so adding or removing a record refreshes it.
    queryKey: [...batchKeys.eggProduction(batchId), "page", page, limit],
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${batchId}/egg-production`, { params: { page, limit } });
      return response.data;
    },
    placeholderData: (previous) => previous,
    enabled: (options?.enabled !== false) && !!batchId,
  });
};

export const useGetBatchNotes = (
  batchId: string,
  options?: { enabled?: boolean; page?: number; limit?: number }
) => {
  const { enabled, ...params } = options || {};
  return useQuery<{
    success: boolean;
    data: BatchNote[];
    pagination?: { page: number; limit: number; total: number; totalPages: number };
  }>({
    queryKey: batchKeys.notes(batchId, params),
    queryFn: async () => {
      const response = await axiosInstance.get(`/batches/${batchId}/notes`, {
        params,
      });
      return response.data;
    },
    enabled: (enabled !== false) && !!batchId,
  });
};

export const useCreateBatchNote = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: BatchNoteInput) => {
      const response = await axiosInstance.post(`/batches/${batchId}/notes`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...batchKeys.detail(batchId), "notes"] });
    },
  });
};

export const useUpdateBatchNote = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ noteId, data }: { noteId: string; data: BatchNoteInput }) => {
      const response = await axiosInstance.put(`/batches/${batchId}/notes/${noteId}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...batchKeys.detail(batchId), "notes"] });
    },
  });
};

export const useDeleteBatchNote = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (noteId: string) => {
      const response = await axiosInstance.delete(`/batches/${batchId}/notes/${noteId}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...batchKeys.detail(batchId), "notes"] });
    },
  });
};

export const useCreateEggProduction = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateEggProduction) => {
      const response = await axiosInstance.post(`/batches/${batchId}/egg-production`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: batchKeys.eggProduction(batchId) });
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(batchId) });
      queryClient.invalidateQueries({ queryKey: saleQueryKeys.eggInventory(batchId) });
    },
  });
};

export const useUpdateEggProduction = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ recordId, data }: { recordId: string; data: UpdateEggProduction }) => {
      const response = await axiosInstance.put(`/batches/${batchId}/egg-production/${recordId}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: batchKeys.eggProduction(batchId) });
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(batchId) });
      queryClient.invalidateQueries({ queryKey: saleQueryKeys.eggInventory(batchId) });
    },
  });
};

export const useDeleteEggProduction = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (recordId: string) => {
      const response = await axiosInstance.delete(`/batches/${batchId}/egg-production/${recordId}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: batchKeys.eggProduction(batchId) });
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(batchId) });
      queryClient.invalidateQueries({ queryKey: saleQueryKeys.eggInventory(batchId) });
    },
  });
};

// ==================== MUTATION HOOKS ====================

// Create batch
export const useCreateBatch = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (
      data: CreateBatch
    ): Promise<BatchDetailResponse> => {
      const response = await axiosInstance.post("/batches", data);
      return response.data as BatchDetailResponse;
    },
    onSuccess: (data) => {
      refreshFarmerData(queryClient);
      // Home tiles and the profit-per-batch graph read from the dashboard.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      // Invalidate batch queries
      queryClient.invalidateQueries({ queryKey: batchKeys.lists() });
      if (data.data?.farmId) {
        queryClient.invalidateQueries({ queryKey: batchKeys.farmBatches(data.data.farmId) });
      }
    },
  });
};

// Update batch
export const useUpdateBatch = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      id,
      data,
    }: {
      id: string;
      data: UpdateBatch;
    }) => {
      const response = await axiosInstance.put(`/batches/${id}`, data);
      return response.data;
    },
    onSuccess: (data, variables) => {
      refreshFarmerData(queryClient);
      // Home tiles and the profit-per-batch graph read from the dashboard.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      // Invalidate batch queries
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: batchKeys.lists() });
      queryClient.invalidateQueries({ queryKey: batchKeys.analytics(variables.id) });
      queryClient.invalidateQueries({ queryKey: batchKeys.fcrHistory(variables.id) });
      
      // Invalidate farm batches if farmId changed
      if (data.data?.farmId) {
        queryClient.invalidateQueries({ queryKey: batchKeys.farmBatches(data.data.farmId) });
      }
    },
  });
};

// Update batch status
export const useUpdateBatchStatus = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: BatchStatus }) => {
      const response = await axiosInstance.patch(`/batches/${id}/status`, { status });
      return response.data;
    },
    onSuccess: (data, variables) => {
      refreshFarmerData(queryClient);
      // Home tiles and the profit-per-batch graph read from the dashboard.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      // Invalidate batch queries
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: batchKeys.lists() });
      queryClient.invalidateQueries({ queryKey: batchKeys.analytics(variables.id) });
    },
  });
};

// Close batch
export const useCloseBatch = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: CloseBatchFcrInput }) => {
      const response = await axiosInstance.post(`/batches/${id}/close`, data);
      return response.data as { 
        success: boolean; 
        data: BatchResponse; 
        summary: BatchSummary;
        message: string;
      };
    },
    onSuccess: (data, variables) => {
      refreshFarmerData(queryClient);
      // Home tiles and the profit-per-batch graph read from the dashboard.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      // Invalidate batch queries
      queryClient.invalidateQueries({ queryKey: batchKeys.detail(variables.id) });
      queryClient.invalidateQueries({ queryKey: batchKeys.lists() });
      queryClient.invalidateQueries({ queryKey: batchKeys.analytics(variables.id) });
      queryClient.invalidateQueries({ queryKey: batchKeys.fcrHistory(variables.id) });
      
      // Invalidate farm batches
      if (data.data?.farmId) {
        queryClient.invalidateQueries({ queryKey: batchKeys.farmBatches(data.data.farmId) });
      }
    },
  });
};

// Delete batch
export const useDeleteBatch = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const response = await axiosInstance.delete(`/batches/${id}`);
      return response.data;
    },
    onSuccess: (data, id) => {
      // Home tiles and the profit-per-batch graph read from the dashboard.
      queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      // Remove from cache and invalidate lists
      queryClient.removeQueries({ queryKey: batchKeys.detail(id) });
      queryClient.removeQueries({ queryKey: batchKeys.analytics(id) });
      // Refresh after removing the deleted batch, so its page does not try to reload it.
      refreshFarmerData(queryClient);
      queryClient.invalidateQueries({ queryKey: batchKeys.lists() });
      
      // Invalidate farm batches
      queryClient.invalidateQueries({ 
        queryKey: batchKeys.all,
        predicate: (query) => {
          return query.queryKey[0] === "batches" && 
                 query.queryKey[1] === "farm";
        }
      });
    },
  });
};

// Verify password before sensitive actions (e.g., delete batch)
export const useVerifyPasswordForBatchDelete = () => {
  return useMutation({
    mutationFn: async (password: string) => {
      const response = await axiosInstance.post("/auth/verify-password", { password });
      return response.data as { success: boolean; message?: string };
    },
  });
};
