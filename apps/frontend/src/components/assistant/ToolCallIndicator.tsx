"use client";

/**
 * Minimal "thinking" indicator shown between the user's last message and
 * the assistant's eventual reply. Phase 5+ may enhance this with per-tool
 * wording ("Looking up Ram's balance…") once the orchestrator streams
 * mid-chain updates.
 */
export function ToolCallIndicator() {
  return (
    <div className="flex items-center gap-2 pl-1 text-xs text-muted-foreground italic">
      <span className="size-1.5 rounded-full bg-muted-foreground animate-pulse" />
      <span>Thinking…</span>
    </div>
  );
}
