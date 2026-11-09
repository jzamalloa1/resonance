"use client";

import { BookOpen } from "lucide-react";
import { useState } from "react";
import { DocText } from "@/components/docs/doc-text";
import { cn } from "@/lib/utils";

export interface SkillCard {
  name: string;
  description: string;
  body: string;
  files: string[];
  reads: number;
  conversations: number;
}

/** The skills, each with how often the agent read it; one open at a time. */
export function SkillsView({ skills }: { skills: SkillCard[] }) {
  const [open, setOpen] = useState(skills[0]?.name ?? null);
  const current = skills.find((s) => s.name === open) ?? null;
  if (!skills.length) return <p className="text-[13px] text-subtle">No skills found in agent/skills/.</p>;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
      <ul className="space-y-1.5">
        {skills.map((s) => (
          <li key={s.name}>
            <button
              type="button"
              aria-pressed={s.name === open}
              onClick={() => setOpen(s.name)}
              className={cn(
                "w-full rounded-xl border px-3 py-2.5 text-left transition-colors",
                s.name === open ? "border-accent/45 bg-accent-soft" : "border-line bg-panel hover:border-line-strong",
              )}
            >
              <span className="flex items-center gap-2">
                <BookOpen className="size-3.5 shrink-0 text-accent" />
                <span className="truncate font-mono text-[12.5px] font-medium">{s.name}</span>
                <span className="ml-auto shrink-0 text-[11px] tabular-nums text-subtle">
                  {s.reads ? `read ${s.reads}×` : "not read yet"}
                </span>
              </span>
              <span className="mt-1 line-clamp-2 block text-[12px] leading-snug text-muted">{s.description}</span>
            </button>
          </li>
        ))}
      </ul>
      {current ? (
        <article className="glass min-w-0 rounded-2xl p-5">
          <header className="mb-4 border-b border-line pb-3">
            <h2 className="font-mono text-[15px] font-semibold">{current.name}</h2>
            <p className="mt-1 text-[13px] text-muted">{current.description}</p>
            <p className="mt-2 text-[11.5px] text-subtle">
              {current.reads
                ? `Read ${current.reads} ${current.reads === 1 ? "time" : "times"} in ${current.conversations} of your conversations`
                : "Not read in your conversations yet"}
              {current.files.length ? ` · also holds ${current.files.join(", ")}` : ""}
            </p>
          </header>
          <DocText markdown={current.body} />
        </article>
      ) : null}
    </div>
  );
}
