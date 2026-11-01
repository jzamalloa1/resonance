"use client";

import { motion } from "motion/react";
import { ToggleGroup } from "radix-ui";
import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

/** A pill toggle with a sliding thumb (Quick/Deep, Local/Intelligence, theme). */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "sm",
  className,
  "aria-label": ariaLabel,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  size?: "xs" | "sm";
  className?: string;
  "aria-label": string;
}) {
  const id = useId();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={ariaLabel}
      className={cn("relative inline-flex items-center rounded-[10px] border border-line bg-hover p-0.5", className)}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          title={o.title}
          className={cn(
            "relative z-0 inline-flex items-center gap-1.5 rounded-lg font-medium text-subtle outline-none transition-colors hover:text-ink data-[state=on]:text-ink [&_svg]:size-3.5",
            size === "xs" ? "h-6 px-2 text-[11.5px]" : "h-7 px-2.5 text-[12.5px]",
          )}
        >
          {value === o.value ? (
            <motion.span
              layoutId={`seg-${id}`}
              className="absolute inset-0 -z-10 rounded-lg bg-panel-solid shadow-[0_1px_2px_rgb(0_0_0/0.2),inset_0_1px_0_rgb(255_255_255/0.06)]"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          ) : null}
          {o.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
