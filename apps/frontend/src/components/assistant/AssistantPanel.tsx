"use client";

import { Plus, Sparkles, X } from "lucide-react";
import { useCallback, useState } from "react";
import { Button } from "@/common/components/ui/button";
import {
  useAssistantChat,
  useAssistantCurrent,
  useAssistantReset,
  type AssistantMessage,
} from "@/fetchers/assistantQueries";
import { ChatInput } from "./ChatInput";
import { MessageList } from "./MessageList";

/**
 * The open chat panel. Fullscreen on mobile (`fixed inset-0`), floating card
 * on desktop (`md:bottom-24 md:right-6 md:w-96`). Same component, Tailwind
 * breakpoints — no Sheet component involved.
 *
 * `fixed inset-0` sidesteps the iOS `100vh`/URL-bar problem on mobile.
 */
export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const current = useAssistantCurrent({ enabled: true });
  const chat = useAssistantChat();
  const reset = useAssistantReset();

  // Optimistic pending user message so the UI feels snappy while the
  // orchestrator runs. The real messages replace this on invalidate.
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(
    null,
  );
  const [upstreamError, setUpstreamError] = useState<string | null>(null);

  const handleSend = useCallback(
    async (text: string) => {
      setUpstreamError(null);
      setPendingUserMessage(text);
      try {
        await chat.mutateAsync({ message: text });
      } catch (err: unknown) {
        const err503 =
          typeof err === "object" &&
          err !== null &&
          "response" in err &&
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (err as any).response?.status === 503;
        setUpstreamError(
          err503
            ? "Assistant is busy. Try again in a moment."
            : "Something went wrong. Please try again.",
        );
      } finally {
        setPendingUserMessage(null);
      }
    },
    [chat],
  );

  const handleNewChat = useCallback(async () => {
    const confirmed =
      typeof window === "undefined"
        ? true
        : window.confirm(
            "Start a new chat? This clears the current conversation.",
          );
    if (!confirmed) return;
    setUpstreamError(null);
    await reset.mutateAsync();
  }, [reset]);

  const messages: AssistantMessage[] = current.data?.messages ?? [];
  const isHydrating = current.isLoading;

  return (
    <div
      role="dialog"
      aria-label="AI assistant chat"
      className={[
        "fixed inset-0 z-50 flex flex-col bg-background",
        // Desktop: floating card
        "md:top-auto md:left-auto md:bottom-24 md:right-6",
        "md:h-[min(600px,calc(100vh-7rem))] md:w-96",
        "md:rounded-xl md:border md:shadow-2xl",
      ].join(" ")}
    >
      <header className="flex items-center gap-2 border-b px-4 py-3 shrink-0">
        <Sparkles className="size-5 text-primary" />
        <div className="flex-1 min-w-0">
          <div className="font-semibold leading-tight">Assistant</div>
          <div className="text-[11px] leading-tight text-muted-foreground">
            AI — verify numbers in your reports
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={handleNewChat}
          disabled={reset.isPending}
          aria-label="Start a new chat"
          title="New chat"
        >
          <Plus className="size-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close assistant"
          title="Close"
        >
          <X className="size-5" />
        </Button>
      </header>

      <MessageList
        messages={messages}
        isHydrating={isHydrating}
        pendingUserMessage={pendingUserMessage}
        isWaitingForReply={chat.isPending}
        upstreamError={upstreamError}
      />

      <div className="border-t p-3 shrink-0">
        <ChatInput
          onSend={handleSend}
          disabled={chat.isPending || reset.isPending || isHydrating}
        />
      </div>
    </div>
  );
}
