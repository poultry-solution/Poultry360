"use client";

import { useEffect, useRef } from "react";
import type { AssistantMessage } from "@/fetchers/assistantQueries";
import { MessageBubble } from "./MessageBubble";
import { ToolCallIndicator } from "./ToolCallIndicator";

/**
 * Scrollable list of message bubbles. Auto-scrolls to bottom when a new
 * message arrives. Pending messages (optimistic user + in-flight assistant
 * placeholder) render inline.
 *
 * Message content type dispatch lives in MessageBubble — this component
 * only cares about ordering + autoscroll.
 */
export function MessageList({
  messages,
  isHydrating,
  pendingUserMessage,
  isWaitingForReply,
  upstreamError,
}: {
  messages: AssistantMessage[];
  isHydrating: boolean;
  pendingUserMessage: string | null;
  isWaitingForReply: boolean;
  upstreamError: string | null;
}) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, pendingUserMessage, isWaitingForReply]);

  // Filter out backend-audit message types that aren't user-facing.
  const visible = messages.filter(
    (m) => m.role !== "tool" && !(m.role === "assistant" && m.content.type === "tool_calls"),
  );

  const empty = !isHydrating && visible.length === 0 && !pendingUserMessage;

  return (
    <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
      {isHydrating && (
        <div className="flex flex-col gap-2 animate-pulse" aria-hidden>
          <div className="h-8 w-3/4 rounded-md bg-muted" />
          <div className="h-8 w-1/2 self-end rounded-md bg-muted" />
          <div className="h-16 w-4/5 rounded-md bg-muted" />
        </div>
      )}

      {empty && (
        <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground px-6">
          <p className="mb-2">Hi! Ask about your business.</p>
          <p className="text-xs leading-relaxed">
            Try: <em>“what&apos;s my cash balance?”</em>,{" "}
            <em>“top customers this month”</em>,{" "}
            <em>“who do I owe money to?”</em>
          </p>
        </div>
      )}

      {visible.map((msg, i) => (
        <MessageBubble key={`m-${i}`} message={msg} />
      ))}

      {pendingUserMessage && (
        <MessageBubble
          message={{ role: "user", content: { type: "text", text: pendingUserMessage } }}
        />
      )}

      {isWaitingForReply && <ToolCallIndicator />}

      {upstreamError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {upstreamError}
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  );
}
