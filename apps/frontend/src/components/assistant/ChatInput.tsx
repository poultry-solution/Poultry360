"use client";

import { Send } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button } from "@/common/components/ui/button";

/**
 * Chat text input. Enter sends, Shift+Enter inserts a newline. Button is
 * disabled while a message is in-flight or the textarea is empty. Grows
 * with content up to ~4 rows then scrolls internally.
 */
export function ChatInput({
  onSend,
  disabled,
}: {
  onSend: (text: string) => void | Promise<void>;
  disabled?: boolean;
}) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const canSend = !disabled && value.trim().length > 0;

  const send = useCallback(() => {
    const text = value.trim();
    if (!text || disabled) return;
    setValue("");
    // Reset auto-grow height; the listener below handles subsequent typing.
    if (ref.current) ref.current.style.height = "auto";
    void onSend(text);
  }, [value, disabled, onSend]);

  return (
    <div className="flex items-end gap-2">
      <textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          // Auto-grow up to the max height defined in Tailwind.
          const el = e.currentTarget;
          el.style.height = "auto";
          el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
        placeholder="Ask about your business…"
        rows={1}
        className={[
          "flex-1 resize-none rounded-md border bg-background px-3 py-2",
          "text-sm leading-snug outline-none",
          "focus:ring-2 focus:ring-primary focus:ring-offset-0",
          "max-h-36 min-h-9",
          disabled ? "opacity-70" : "",
        ].join(" ")}
      />
      <Button
        type="button"
        size="icon"
        onClick={send}
        disabled={!canSend}
        aria-label="Send message"
        className="shrink-0"
      >
        <Send className="size-4" />
      </Button>
    </div>
  );
}
