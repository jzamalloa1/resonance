"use client";

import { Brain } from "lucide-react";
import type { ReasoningNote } from "@/lib/run/derive";
import { EmptyTab } from "./empty-tab";

/** The lead's thinking summaries (the provider's summary, never raw chain of thought). */
export function ReasoningView({ notes, running }: { notes: ReasoningNote[]; running: boolean }) {
  if (!notes.length) {
    return (
      <EmptyTab
        icon={<Brain />}
        title="No reasoning yet"
        body="The lead model's thinking summaries collect here, newest last, as it works."
      />
    );
  }
  return (
    <ol className="h-full space-y-3 overflow-y-auto p-4">
      {notes.map((n, i) => (
        <li key={n.id} className="relative rounded-xl border border-line bg-hover p-3.5 pl-4">
          <span className="bg-aurora absolute top-3 bottom-3 left-0 w-[3px] rounded-r-full" />
          <p className="mb-1 text-[11px] font-medium text-subtle">
            Thought {i + 1}
            {running && i === notes.length - 1 ? <span className="shimmer ml-2">thinking…</span> : null}
          </p>
          <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap text-muted">{n.text}</p>
        </li>
      ))}
    </ol>
  );
}
