"use client";

import { Sparkles } from "lucide-react";

/**
 * Floating action button. Bottom-left on mobile (avoids the existing menu
 * FAB at bottom-right), bottom-right on desktop (where the menu FAB is
 * `md:hidden` so there's no collision).
 */
export function AssistantFab({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Open AI assistant"
      className={[
        "fixed z-40 bottom-6 left-6 md:left-auto md:right-6",
        "size-14 rounded-full",
        "bg-primary text-primary-foreground shadow-lg",
        "flex items-center justify-center",
        "hover:scale-105 active:scale-95 transition-transform",
        "focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2",
      ].join(" ")}
    >
      <Sparkles className="size-6" />
    </button>
  );
}
