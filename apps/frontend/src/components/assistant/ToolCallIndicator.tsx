"use client";

import { useEffect, useState } from "react";

const PHRASES = [
  "Thinking…",
  "Checking your records…",
  "Crunching the numbers…",
  "Almost there…",
];

export function ToolCallIndicator() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setIndex((i) => Math.min(i + 1, PHRASES.length - 1));
    }, 2500);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="flex items-center gap-2 pl-1 text-xs text-muted-foreground italic">
      <span className="size-1.5 rounded-full bg-muted-foreground animate-pulse" />
      <span>{PHRASES[index]}</span>
    </div>
  );
}
