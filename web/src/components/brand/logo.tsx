import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The Resonance mark: a source and three widening arcs — a signal spreading
 * from where the drug resonates — in the aurora gradient.
 */
export function LogoMark({ className, title = "Resonance" }: { className?: string; title?: string }) {
  // Per-instance gradient id: a shared one breaks every copy once the copy
  // that defines it is display:none (the rail, on a phone).
  const id = `rs-logo-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} role="img" aria-label={title}>
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="0.5" stopColor="#6366f1" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} opacity="0.16" />
      <circle cx="10" cy="22" r="2.6" fill={`url(#${id})`} />
      <g fill="none" stroke={`url(#${id})`} strokeLinecap="round">
        <path d="M10 15.5a6.5 6.5 0 0 1 6.5 6.5" strokeWidth="2.2" />
        <path d="M10 10.5a11.5 11.5 0 0 1 11.5 11.5" strokeWidth="2.2" opacity="0.75" />
        <path d="M10 5.5a16.5 16.5 0 0 1 16.5 16.5" strokeWidth="2.2" opacity="0.45" />
      </g>
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Resonance</span>
    </span>
  );
}
