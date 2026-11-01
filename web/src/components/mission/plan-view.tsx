"use client";

import { Check, Circle, ListTodo } from "lucide-react";
import { motion } from "motion/react";
import type { Todo } from "@/lib/run/derive";
import { cn } from "@/lib/utils";
import { EmptyTab } from "./empty-tab";

/** The lead's todo list as it writes and ticks it off. */
export function PlanView({ todos }: { todos: Todo[] }) {
  if (!todos.length)
    return (
      <EmptyTab
        icon={<ListTodo />}
        title="No plan yet"
        body="When the agent plans a multi-step analysis, its checklist appears here and ticks off live."
      />
    );
  const done = todos.filter((t) => t.status === "completed").length;
  return (
    <div className="grid h-full grid-cols-[auto_1fr] gap-6 overflow-y-auto p-4">
      <ProgressRing value={done / todos.length} label={`${done}/${todos.length}`} />
      <ol className="space-y-1.5">
        {todos.map((t, i) => (
          <motion.li
            key={`${i}-${t.content}`}
            layout
            className={cn(
              "flex items-start gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px]",
              t.status === "in_progress" && "bg-accent-soft",
            )}
          >
            {t.status === "completed" ? (
              <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-good text-bg">
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
            ) : t.status === "in_progress" ? (
              <span className="relative mt-0.5 grid size-4 shrink-0 place-items-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-accent/40" />
                <span className="size-2.5 rounded-full bg-accent" />
              </span>
            ) : (
              <Circle className="mt-0.5 size-4 shrink-0 text-line-strong" />
            )}
            <span
              className={cn(t.status === "completed" ? "text-subtle line-through decoration-line-strong" : "text-ink")}
            >
              {t.content}
            </span>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

export function ProgressRing({ value, label, size = 72 }: { value: number; label: string; size?: number }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="rs-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--rs-accent)" />
            <stop offset="1" stopColor="var(--rs-accent-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--rs-border)" strokeWidth="5" />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#rs-ring)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          animate={{ strokeDashoffset: c * (1 - value) }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </svg>
      <span className="absolute text-[13px] font-semibold tabular-nums">{label}</span>
    </div>
  );
}
