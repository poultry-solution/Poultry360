"use client";

import { Button } from "@/common/components/ui/button";
import { useIsViewOnly } from "@/common/store/store";
import { cn } from "@/common/lib/utils";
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
export function WriteButton({ disabled, title, asChild, className, ...rest }: WriteButtonProps) {
  const isViewOnly = useIsViewOnly();
  const isDisabled = isViewOnly || disabled;
  // When asChild is used with a non-form element (e.g. <Link>), Tailwind's
  // `disabled:` variants don't apply because the CSS `:disabled` pseudo-class
  // only matches form controls. Force the visual disabled state here so view-only
  // users see a dimmed, unclickable link instead of an enabled-looking one that
  // silently does nothing on click.
  return (
    <Button
      {...rest}
      asChild={asChild}
      disabled={isDisabled}
      className={cn(className, asChild && isDisabled && "pointer-events-none opacity-50")}
      title={isViewOnly ? "View-only access — this login cannot make changes" : title}
    />
  );
}
