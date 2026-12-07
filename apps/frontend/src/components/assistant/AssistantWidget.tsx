"use client";

import { useEffect, useState } from "react";
import { useAssistantAccess } from "@/fetchers/assistantQueries";
import { AssistantFab } from "./AssistantFab";
import { AssistantPanel } from "./AssistantPanel";

/**
 * Root AI assistant widget. Reads the access flag and renders *nothing* when
 * the feature is off — no FAB, no toast, no "coming soon" (see
 * ai_implemtation_plan.md §4a: silent-for-unauthorized UX rule).
 *
 * Owns the open/close state. Mounted once in the dealer dashboard layout.
 */
export function AssistantWidget() {
  const { data } = useAssistantAccess();
  const [isOpen, setIsOpen] = useState(false);

  // Close on Esc when the panel is open.
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen]);

  if (!data?.enabled) return null;

  return (
    <>
      {!isOpen && <AssistantFab onClick={() => setIsOpen(true)} />}
      {isOpen && <AssistantPanel onClose={() => setIsOpen(false)} />}
    </>
  );
}
