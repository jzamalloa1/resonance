"use client";

import { Coins } from "lucide-react";
import { SUMMARIZE_AT, type UsageSummary } from "@/lib/agent/pricing";
import { formatCost } from "@/lib/run/use-run";
import { EmptyTab } from "./empty-tab";

const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** What this conversation has cost, by model and role, and how full the lead's context is. */
export function CostView({ usage }: { usage: UsageSummary }) {
  if (!usage.calls)
    return (
      <EmptyTab
        icon={<Coins />}
        title="Nothing spent yet"
        body="Every model call is priced as it finishes: lead, subagents and helpers, with cache savings."
      />
    );
  const ctx = usage.contextWindow ? usage.currentContext / usage.contextWindow : 0;
  return (
    <div className="grid h-full gap-4 overflow-y-auto p-4 lg:grid-cols-[220px_1fr]">
      <div className="space-y-4">
        <div>
          <p className="text-[11.5px] font-medium text-subtle">This conversation</p>
          <p className="text-[32px] leading-none font-semibold tracking-tight">{formatCost(usage.cost)}</p>
          <p className="mt-1 text-[12px] text-muted">
            {usage.calls} model call{usage.calls === 1 ? "" : "s"}
            {usage.unpriced ? ` · ${usage.unpriced} unpriced` : ""}
          </p>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[11.5px] text-subtle">
            <span>Lead context</span>
            <span className="tabular-nums">
              {tokens(usage.currentContext)} / {tokens(usage.contextWindow ?? 0)}
            </span>
          </div>
          <div className="relative h-2 overflow-hidden rounded-full bg-hover">
            <div
              className="bg-aurora h-full rounded-full transition-[width] duration-500"
              style={{ width: `${Math.min(100, ctx * 100)}%` }}
            />
            <span
              className="absolute top-0 bottom-0 w-px bg-warning"
              style={{ left: `${SUMMARIZE_AT * 100}%` }}
              title="Summarizes here"
            />
          </div>
          <p className="mt-1 text-[11px] text-subtle">
            The agent summarizes older turns at {Math.round(SUMMARIZE_AT * 100)}%.
          </p>
        </div>
      </div>
      <table className="w-full self-start text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] text-subtle">
            <th className="py-1.5 font-medium">Model</th>
            <th className="py-1.5 font-medium">Role</th>
            <th className="py-1.5 text-right font-medium">Calls</th>
            <th className="py-1.5 text-right font-medium">In / cached / out</th>
            <th className="py-1.5 text-right font-medium">Cost</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {usage.byModel.map((m) => (
            <tr key={`${m.model}|${m.role}`} className="border-b border-line/60">
              <td className="py-1.5 text-ink">{m.label}</td>
              <td className="py-1.5 text-muted">{m.role}</td>
              <td className="py-1.5 text-right">{m.calls}</td>
              <td className="py-1.5 text-right text-muted">
                {tokens(m.input)} / {tokens(m.cached)} / {tokens(m.output)}
              </td>
              <td className="py-1.5 text-right font-medium">{formatCost(m.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
