import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axiosInstance from "@/common/lib/axios";
import { useAuthStore } from "@/common/store/store";

/**
 * React Query hooks for the AI assistant widget.
 *
 * Phase 4 model: a single active conversation per authenticated actor. The
 * frontend never tracks a conversationId — it just reads the actor's current
 * conversation (if any), appends to it by sending a message, and resets by
 * calling DELETE which wipes every conversation for the actor.
 */

export type AssistantMessageRole = "user" | "assistant" | "tool";

/**
 * Discriminated-union shape mirroring the backend's MessageContent. Future
 * backend content types (tables, action buttons, confirmations) will land
 * as new `type` variants — MessageBubble has a fallback for unknown types
 * so the app survives a newer backend.
 */
export type AssistantMessageContent =
  | { type: "text"; text: string }
  | {
      type: "tool_calls";
      calls: Array<{ id: string; name: string; args: unknown }>;
    }
  | {
      type: "tool_result";
      tool_call_id: string;
      result:
        | { ok: true; data: unknown }
        | { ok: false; error: { code: string; message: string; details?: unknown } };
    }
  | ({ type: string } & Record<string, unknown>);

export interface AssistantMessage {
  role: AssistantMessageRole;
  content: AssistantMessageContent;
  /** Hydrated messages carry their server id so the widget can target feedback. */
  id?: string;
  feedback?: 1 | -1 | null;
  feedbackAt?: string | null;
}

export interface AssistantCurrentResponse {
  conversation: { id: string; lastActiveAt: string } | null;
  messages: AssistantMessage[];
}

export interface AssistantChatReply {
  conversationId: string;
  reply: {
    text: string;
    toolCallsCount: number;
    latencyMs: number;
  };
  tokensIn: number;
  tokensOut: number;
}

const assistantKeys = {
  all: ["assistant"] as const,
  access: (userId: string) => [...assistantKeys.all, "access", userId] as const,
  current: (userId: string) => [...assistantKeys.all, "current", userId] as const,
};

/**
 * Access probe. Always returns 200 — on any error we return `enabled: false`
 * so the widget silently hides instead of surfacing an error state.
 */
export function useAssistantAccess() {
  const userId = useAuthStore((state) => state.user?.id ?? "");
  return useQuery({
    queryKey: assistantKeys.access(userId),
    queryFn: async () => {
      try {
        const { data } = await axiosInstance.get<{ enabled: boolean }>(
          "/assistant/access",
        );
        return { enabled: Boolean(data?.enabled) };
      } catch {
        return { enabled: false };
      }
    },
    enabled: Boolean(userId),
    staleTime: 15_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * Hydration query for the actor's active conversation. Only runs when the
 * widget is open AND access is enabled.
 */
export function useAssistantCurrent(options: { enabled: boolean }) {
  const userId = useAuthStore((state) => state.user?.id ?? "");
  return useQuery({
    queryKey: assistantKeys.current(userId),
    queryFn: async () => {
      const { data } = await axiosInstance.get<{
        success: boolean;
        data: AssistantCurrentResponse;
      }>("/assistant/current");
      return data.data;
    },
    enabled: Boolean(userId) && options.enabled,
    staleTime: 10_000,
    // Don't poll — the widget invalidates after every chat/reset.
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * Send a message. Invalidates the current conversation on success so the
 * message list rehydrates with the appended turns.
 */
export function useAssistantChat() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id ?? "");
  return useMutation<AssistantChatReply, unknown, { message: string }>({
    mutationFn: async ({ message }) => {
      const { data } = await axiosInstance.post<{
        success: boolean;
        data: AssistantChatReply;
      }>("/assistant/chat", { message });
      return data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: assistantKeys.current(userId) });
    },
  });
}

/**
 * Wipe every conversation for this actor so the next send starts truly
 * fresh. Invalidates the current query on success.
 */
export function useAssistantReset() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id ?? "");
  return useMutation<{ deletedCount: number }, unknown, void>({
    mutationFn: async () => {
      const { data } = await axiosInstance.delete<{
        success: boolean;
        data: { deletedCount: number };
      }>("/assistant/current");
      return data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: assistantKeys.current(userId) });
    },
  });
}

/**
 * Post or clear a thumbs-up / thumbs-down on a single assistant message.
 * Optimistically patches the cached current conversation so the UI updates
 * instantly; reverts on error.
 */
export function useAssistantFeedback() {
  const queryClient = useQueryClient();
  const userId = useAuthStore((state) => state.user?.id ?? "");
  return useMutation<
    { id: string; feedback: 1 | -1 | null },
    unknown,
    { messageId: string; value: 1 | -1 | null },
    { previous: AssistantCurrentResponse | undefined }
  >({
    mutationFn: async ({ messageId, value }) => {
      const { data } = await axiosInstance.post<{
        success: boolean;
        data: { id: string; feedback: 1 | -1 | null };
      }>(`/assistant/messages/${messageId}/feedback`, { value });
      return data.data;
    },
    onMutate: async ({ messageId, value }) => {
      const queryKey = assistantKeys.current(userId);
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<AssistantCurrentResponse>(queryKey);
      if (previous) {
        queryClient.setQueryData<AssistantCurrentResponse>(queryKey, {
          ...previous,
          messages: previous.messages.map((m) =>
            m.id === messageId ? { ...m, feedback: value } : m,
          ),
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(assistantKeys.current(userId), ctx.previous);
      }
    },
  });
}
