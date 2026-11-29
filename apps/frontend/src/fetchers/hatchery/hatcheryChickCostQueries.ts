import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axiosInstance from "@/common/lib/axios";

// Chick cost for a hatchery parent batch. Types mirror
// apps/backend/src/services/hatcheryChickCostService.ts.

export interface ChickCostPeriod {
  from: string;
  to: string;
  eggs: number;
  layPercent: number | null;
  costPerEggRunning: number | null;
  costPerEggFull: number | null;
  costPerChickRunning: number | null;
  costPerChickFull: number | null;
  chicks: number;
}

export interface ChickCostTrendRow extends ChickCostPeriod {
  label: string;
  week?: number;
  partial: boolean;
}

export interface ChickCostBreakdownRow {
  group: string;
  rearing: number;
  running: number;
  cost: number;
  percent: number | null;
  names: Array<{ name: string; amount: number }>;
}

interface ChickCostBase {
  closed: boolean;
  settings: { plannedSellAgeWeeks: number; expectedSpentBirdValue: number; isDefault: boolean };
  startDate: string;
  endDate: string;
  today: string;
  ageWeek: number;
  plannedEndDate: string;
  breakdown: ChickCostBreakdownRow[];
  warnings: string[];
}

export interface ChickCostRearing extends ChickCostBase {
  status: "REARING";
  layingStartDate: null;
  rearing: { days: number; totalCost: number };
}

export interface ChickCostLaying extends ChickCostBase {
  status: "LAYING" | "OK";
  layingStartDate: string;
  rearing: { days: number; totalCost: number };
  flock: {
    flockCost: number;
    expectedSpentBirdValue: number;
    depreciable: number;
    spreadWeeks: number;
    perWeek: number | null;
    countedSoFar: number;
    left: number;
    actualSpentBirdSales: number;
  };
  periods: { whole: ChickCostPeriod; thisMonth: ChickCostPeriod; lastMonth: ChickCostPeriod | null };
  perEgg: {
    running: number | null;
    full: number | null;
    final: number | null;
    feedCostPerEgg: number | null;
    feedGramsPerEgg: number | null;
  };
  perChick: {
    running: number | null;
    full: number | null;
    final: number | null;
    chicks: number;
    avgSalePrice: number | null;
    marginPerChick: number | null;
    breakEvenPrice: number | null;
  };
  breeder: {
    femalesPlaced: number;
    eggsPerHen: number | null;
    hatchingEggsPerHen: number | null;
    chicksPerHen: number | null;
    layPercent: number | null;
    hatchOfFertile: number | null;
  };
  payback: { flockCost: number; recovered: number; percent: number | null; paidBack: boolean };
  incubations: Array<{
    id: string;
    code: string;
    name: string | null;
    stage: string;
    setDate: string;
    eggsSet: number;
    hatchingEggCostRunning: number | null;
    hatchingEggCostFull: number | null;
    hatched: boolean;
    chicksAB: number;
    cull: number;
    cullSales: number;
    costPerChickRunning: number | null;
    costPerChickFull: number | null;
    avgSalePrice: number | null;
    marginPerChick: number | null;
  }>;
  trend: { monthly: ChickCostTrendRow[]; weekly: ChickCostTrendRow[] };
  stockWorth: { eggsInStock: number; eggsWorth: number | null; unsoldChicks: number; unsoldChicksWorth: number };
}

export type HatcheryChickCost = ChickCostRearing | ChickCostLaying;

export const hatcheryChickCostKeys = {
  detail: (batchId: string) => ["hatchery-chick-cost", batchId] as const,
};

export const useHatcheryChickCost = (batchId: string, enabled = true) =>
  useQuery({
    queryKey: hatcheryChickCostKeys.detail(batchId),
    queryFn: async () => {
      const { data } = await axiosInstance.get(`/hatchery/batches/${batchId}/chick-cost`);
      return data.data as HatcheryChickCost;
    },
    enabled: enabled && !!batchId,
    // Costs, eggs and hatches change on other tabs: reload whenever it is shown.
    staleTime: 0,
  });

export const useUpdateHatcheryCostSettings = (batchId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { plannedSellAgeWeeks: number | null; expectedSpentBirdValue: number | null }) => {
      const { data } = await axiosInstance.patch(`/hatchery/batches/${batchId}/cost-settings`, body);
      return data.data as HatcheryChickCost;
    },
    onSuccess: (data) => queryClient.setQueryData(hatcheryChickCostKeys.detail(batchId), data),
  });
};
