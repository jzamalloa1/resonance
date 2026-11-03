"use client";

import { ChevronRight, MapPin, MessageSquareQuote, Quote as QuoteIcon } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { maskText } from "@/lib/mask";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * The insights miner's themes (`record_themes`): what the field says, how
 * often, where, in their own words. Drawn from the call's arguments, so cards
 * appear as the agent writes them.
 */

interface Quote {
  text: string;
  source?: string;
  territory?: string | null;
}

export interface Theme {
  title: string;
  summary?: string;
  sentiment?: "positive" | "negative" | "mixed";
  mentions?: number;
  regions?: string[];
  quotes?: Quote[];
}

const TONE = { positive: "good", negative: "danger", mixed: "warning" } as const;

export function ThemeCards({ args, status }: { args?: unknown; status?: string }) {
  const themes = ((args as { themes?: Theme[] } | undefined)?.themes ?? []).filter((t) => t?.title);
  if (!themes.length) return null;
  const max = Math.max(...themes.map((t) => t.mentions ?? 0), 1);
  return (
    <section className="my-2 space-y-2" aria-label="Themes from field insights">
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-subtle">
        <MessageSquareQuote className="size-3.5" />
        {themes.length} themes from the field{status === "complete" ? "" : "…"}
      </p>
      {themes.map((t) => (
        <ThemeCard key={t.title} theme={t} max={max} />
      ))}
    </section>
  );
}

function ThemeCard({ theme: t, max }: { theme: Theme; max: number }) {
  const [open, setOpen] = useState(false);
  const { mask } = useShell();
  const extra = (t.regions?.length ?? 0) + (t.quotes?.length ?? 0);
  return (
    <article className="rounded-xl border border-line bg-hover/70 p-3">
      <header className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-[13px] leading-snug font-semibold text-ink">{t.title}</h3>
        {t.sentiment ? <Badge tone={TONE[t.sentiment]}>{t.sentiment}</Badge> : null}
      </header>
      {t.mentions != null ? (
        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-subtle">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-hover">
            <span className="block h-full rounded-full bg-accent-2" style={{ width: `${(t.mentions / max) * 100}%` }} />
          </span>
          <span className="tabular-nums">{t.mentions} mentions</span>
        </div>
      ) : null}
      {t.summary ? <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{t.summary}</p> : null}
      {extra ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] font-medium text-accent-2 hover:underline"
        >
          <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
          {open ? "Hide" : "Where and in their words"}
        </button>
      ) : null}
      {open && t.regions?.length ? (
        <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px] text-subtle">
          <MapPin className="size-3" />
          {t.regions.map((r) => (
            <span key={r} className="rounded bg-hover px-1.5 py-px">
              {r}
            </span>
          ))}
        </p>
      ) : null}
      {open && t.quotes?.length ? (
        <ul className="mt-2 space-y-1.5">
          {t.quotes.slice(0, 3).map((q) => (
            <li
              key={q.text}
              className={cn(
                "relative rounded-lg bg-panel-solid py-1.5 pr-2.5 pl-7 text-[12px] leading-relaxed text-ink",
              )}
            >
              <QuoteIcon className="absolute top-2 left-2 size-3.5 text-accent/70" />
              {maskText(q.text, mask)}
              {q.source ? (
                <span className="mt-0.5 block font-mono text-[10.5px] text-subtle">
                  {q.source}
                  {q.territory ? ` · ${q.territory}` : ""}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}
