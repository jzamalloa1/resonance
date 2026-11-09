import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A scrolling page under the command bar, with a quiet aurora wash at the top. */
export function PageFrame({
  title,
  description,
  actions,
  children,
  wide,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="absolute inset-0 overflow-y-auto pt-[52px] pb-24 md:pb-10">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden opacity-70 [mask-image:linear-gradient(to_bottom,black_40%,transparent)]">
        <div className="aurora-backdrop">
          <span />
        </div>
      </div>
      <div className={cn("relative mx-auto px-4 pt-8 md:px-8", wide ? "max-w-6xl" : "max-w-4xl")}>
        <header className="mb-7 flex flex-wrap items-end gap-4">
          <div className="min-w-[min(100%,24rem)] flex-1">
            <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-ink">{title}</h1>
            {description ? (
              <p className="mt-1.5 max-w-2xl text-[14px] leading-relaxed text-muted">{description}</p>
            ) : null}
          </div>
          {actions}
        </header>
        {children}
      </div>
    </div>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="glass mb-5 rounded-panel p-5">
      <h2 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
      {description ? <p className="mt-1 text-[13px] text-muted">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}
