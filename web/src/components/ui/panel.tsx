import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A frosted glass panel, the basic surface over the map and aurora. */
export function Panel({ className, strong, ...props }: ComponentProps<"section"> & { strong?: boolean }) {
  return <section className={cn(strong ? "glass-strong" : "glass", "rounded-panel", className)} {...props} />;
}

export function PanelHeader({
  title,
  icon,
  actions,
  className,
}: {
  title: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex h-11 items-center gap-2 border-b border-line px-3.5", className)}>
      {icon ? <span className="text-subtle [&_svg]:size-4">{icon}</span> : null}
      <h2 className="truncate text-[13px] font-semibold tracking-tight text-ink">{title}</h2>
      {actions ? <div className="ml-auto flex items-center gap-1">{actions}</div> : null}
    </header>
  );
}
