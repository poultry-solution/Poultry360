import { useQuery } from "@tanstack/react-query";
import axiosInstance from "@/common/lib/axios";

/**
 * React Query hooks for the SUPER_ADMIN assistant dashboard.
 */

export interface AssistantStats {
  totalConversations: number;
  totalCostCents: number;
  totalTokensIn: number;
  totalTokensOut: number;
  dailySpend: Array<{ day: string; costCents: number }>;
  topTools: Array<{ name: string; count: number }>;
  failedTools: Array<{ errorCode: string; count: number }>;
  topSpender: null | {
    userId: string;
    name: string | null;
    phone: string | null;
    costCents: number;
  };
  feedbackCounts: { positive: number; negative: number };
  recentNegative: Array<{
    messageId: string;
    conversationId: string;
    userId: string;
    userName: string | null;
    userPhone: string | null;
    feedbackAt: string;
  }>;
}

export interface AssistantConversationListItem {
  id: string;
  userId: string;
  userName: string | null;
  userPhone: string | null;
  actorStaffId: string | null;
  role: string;
  tokensIn: number;
  tokensOut: number;
  costCents: number;
  messageCount: number;
  errorCount: number;
  positiveFeedbackCount: number;
  negativeFeedbackCount: number;
  createdAt: string;
  lastActiveAt: string;
  archivedAt: string | null;
}

export interface AssistantConversationListResponse {
  data: AssistantConversationListItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface AssistantConversationDetail {
  conversation: {
    id: string;
    userId: string;
    actorStaffId: string | null;
    role: string;
    tokensIn: number;
    tokensOut: number;
    costCents: number;
    summaryText: string | null;
    summaryUpToTurn: number | null;
    createdAt: string;
    lastActiveAt: string;
    archivedAt: string | null;
  };
  user: { id: string; name: string | null; phone: string | null; role: string } | null;
  messages: Array<{
    id: string;
    turn: number;
    role: "user" | "assistant" | "tool";
    content: unknown;
    model: string | null;
    tokensIn: number | null;
    tokensOut: number | null;
    latencyMs: number | null;
    error: string | null;
    feedback: 1 | -1 | null;
    feedbackAt: string | null;
    createdAt: string;
  }>;
  totalMessageCount: number;
  messageOmittedCount: number;
}

const keys = {
  stats: () => ["admin-assistant", "stats"] as const,
  conversations: (filters: ConversationFilters) =>
    ["admin-assistant", "conversations", filters] as const,
  conversationDetail: (id: string) => ["admin-assistant", "conversations", id] as const,
};

export interface ConversationFilters {
  page?: number;
  limit?: number;
  userId?: string;
  dateFrom?: string;
  dateTo?: string;
  hasError?: boolean;
  hasNegativeFeedback?: boolean;
}

export function useAdminAssistantStats() {
  return useQuery({
    queryKey: keys.stats(),
    queryFn: async () => {
      const { data } = await axiosInstance.get<{ success: boolean; data: AssistantStats }>(
        "/admin/assistant/stats",
      );
      return data.data;
    },
    staleTime: 30_000,
  });
}

export function useAdminAssistantConversations(filters: ConversationFilters) {
  return useQuery({
    queryKey: keys.conversations(filters),
    queryFn: async () => {
      const params: Record<string, string | number | boolean> = {};
      if (filters.page) params.page = filters.page;
      if (filters.limit) params.limit = filters.limit;
      if (filters.userId) params.userId = filters.userId;
      if (filters.dateFrom) params.dateFrom = filters.dateFrom;
      if (filters.dateTo) params.dateTo = filters.dateTo;
      if (filters.hasError) params.hasError = true;
      if (filters.hasNegativeFeedback) params.hasNegativeFeedback = true;
      const { data } = await axiosInstance.get<{
        success: boolean;
        data: AssistantConversationListItem[];
        pagination: AssistantConversationListResponse["pagination"];
      }>("/admin/assistant/conversations", { params });
      return { data: data.data, pagination: data.pagination };
    },
    placeholderData: (prev) => prev,
    staleTime: 15_000,
  });
}

export function useAdminAssistantConversationDetail(id: string) {
  return useQuery({
    queryKey: keys.conversationDetail(id),
    queryFn: async () => {
      const { data } = await axiosInstance.get<{
        success: boolean;
        data: AssistantConversationDetail;
      }>(`/admin/assistant/conversations/${id}`);
      return data.data;
    },
    enabled: Boolean(id),
  });
}
