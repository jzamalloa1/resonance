"use client";

import { Check, ChevronDown, Loader2, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { agentColor, agentName } from "@/lib/run/agents";
import type { ConsoleCommand } from "@/lib/run/console";
import { formatDuration } from "@/lib/run/use-run";
import { cn } from "@/lib/utils";
import { EmptyTab } from "./empty-tab";

/** Lines of output shown per command before "show all". */
const TAIL = 120;

/**
 * Every command run in the sandbox, terminal style: who ran it, the command,
 * its output as it arrives (stderr in amber) and how it ended.
 */
export function ConsoleView({ commands, now }: { commands: ConsoleCommand[]; now: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const size = commands.reduce((n, c) => n + c.out.length, commands.length);

  // Follow new output while the reader is at the bottom.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run when output grows
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [size]);

  if (!commands.length) {
    return (
      <EmptyTab
        icon={<SquareTerminal />}
        title="No commands yet"
        body="When an agent runs code in the sandbox, the command and its output stream here, with who ran it and how it ended."
      />
    );
  }
  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className="h-full overflow-y-auto bg-[color-mix(in_oklab,var(--rs-panel-solid)_70%,black)] p-2 font-mono text-[11.5px] leading-[1.55]"
    >
      {commands.map((c) => (
        <CommandBlock key={c.id} command={c} now={now} />
      ))}
    </div>
  );
}

function CommandBlock({ command: c, now }: { command: ConsoleCommand; now: number }) {
  const [all, setAll] = useState(false);
  const running = c.end === undefined;
  const lines = c.out.flatMap((chunk) =>
    chunk.text
      .replace(/\n$/, "")
      .split("\n")
      .map((text) => ({ stream: chunk.stream, text })),
  );
  const shown = all ? lines : lines.slice(-TAIL);
  const agent = c.label ?? "";
  const seconds =
    c.start && c.end ? Math.round((c.end - c.start) / 1000) : c.start ? Math.round((now - c.start) / 1000) : 0;

  return (
    <section className="mb-2 overflow-hidden rounded-lg border border-line bg-black/20">
      <header className="flex items-start gap-2 border-b border-line/70 px-2.5 py-1.5">
        <span className="mt-1 size-1.5 shrink-0 rounded-full" style={{ background: agentColor(agent) }} aria-hidden />
        <span className="shrink-0 text-subtle">{agent === "resonance" ? "lead" : agentName(agent).toLowerCase()}</span>
        <span className="min-w-0 flex-1 break-all whitespace-pre-wrap text-ink">
          <span className="text-accent-2 select-none">$ </span>
          {c.command}
        </span>
        <Status running={running} exitCode={c.exitCode} seconds={seconds} />
      </header>
      {shown.length ? (
        <pre className="max-h-[320px] overflow-auto px-2.5 py-1.5 whitespace-pre-wrap break-all">
          {lines.length > shown.length ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="mb-1 inline-flex items-center gap-1 text-subtle hover:text-ink"
            >
              <ChevronDown className="size-3" />
              {lines.length - shown.length} earlier lines
            </button>
          ) : null}
          {shown.map((l, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: output lines are positional
            <div key={i} className={l.stream === "stderr" ? "text-warning" : "text-muted"}>
              {l.text || " "}
            </div>
          ))}
        </pre>
      ) : running ? (
        <p className="px-2.5 py-1.5 text-subtle">running…</p>
      ) : null}
    </section>
  );
}

function Status({ running, exitCode, seconds }: { running: boolean; exitCode?: number | null; seconds: number }) {
  if (running)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-accent-2 tabular-nums">
        <Loader2 className="size-3 animate-spin" />
        {formatDuration(seconds)}
      </span>
    );
  const ok = exitCode === 0 || exitCode == null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded px-1 tabular-nums",
        ok ? "text-good" : "bg-danger-soft text-danger",
      )}
    >
      {ok ? <Check className="size-3" /> : <X className="size-3" />}
      {exitCode == null ? "done" : `exit ${exitCode}`}
      {seconds ? ` · ${formatDuration(seconds)}` : ""}
    </span>
  );
}
