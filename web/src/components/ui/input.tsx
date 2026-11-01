import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-10 w-full rounded-[10px] border border-line-strong bg-panel px-3 text-sm text-ink outline-none transition-[border,box-shadow] placeholder:text-subtle focus-visible:border-accent focus-visible:shadow-[0_0_0_3px_var(--rs-accent-soft)] focus-visible:outline-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  // biome-ignore lint/a11y/noLabelWithoutControl: callers pass htmlFor or wrap the control
  return <label className={cn("text-[13px] font-medium text-muted", className)} {...props} />;
}
