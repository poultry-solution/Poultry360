"use client";

import { Button } from "@/common/components/ui/button";
import { useIsViewOnly } from "@/common/store/store";
import * as React from "react";
import { VariantProps } from "class-variance-authority";
import { buttonVariants } from "@/common/components/ui/button";

type WriteButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

// Drop-in replacement for <Button> for actions that write data. Disables itself
// (with a clear tooltip) when the current staff login is view-only. The backend
// also blocks the write — this is the UX layer so users see the state up front.
export function WriteButton({ disabled, title, ...rest }: WriteButtonProps) {
  const isViewOnly = useIsViewOnly();
  return (
    <Button
      {...rest}
      disabled={isViewOnly || disabled}
      title={isViewOnly ? "View-only access — this login cannot make changes" : title}
    />
  );
}
