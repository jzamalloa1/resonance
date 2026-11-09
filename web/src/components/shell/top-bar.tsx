"use client";

import { Activity, Eye, EyeOff, Gauge, Rabbit, Search, Telescope } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { JobsTray } from "@/components/jobs/jobs-tray";
import { Kbd } from "@/components/ui/kbd";
import { Segmented } from "@/components/ui/segmented";
import { Tooltip } from "@/components/ui/tooltip";
import { formatCost, formatDuration, useRun } from "@/lib/run/use-run";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";
import { ThreadSwitcher } from "./thread-switcher";
import { UserMenu } from "./user-menu";

/** The command bar: conversation, ⌘K, depth, background jobs, the live run meter, theme, account. */
export function TopBar() {
  const shell = useShell();
  return (
    <header className="absolute inset-x-0 top-0 z-30 flex h-[52px] items-center gap-2 border-b border-line bg-bg/55 px-3 backdrop-blur-xl md:px-4">
      <LogoMark className="size-7 md:hidden" />
      <ThreadSwitcher />
      <div className="flex min-w-0 flex-1 justify-center">
        <button
          type="button"
          onClick={() => shell.setPaletteOpen(true)}
          className="hidden h-8 w-full max-w-[420px] items-center gap-2 rounded-[10px] border border-line bg-hover px-3 text-[13px] text-subtle transition-colors hover:border-line-strong hover:text-muted lg:flex"
        >
          <Search className="size-3.5" />
          <span className="flex-1 text-left">Search, jump, or ask the agent…</span>
          <Kbd>⌘K</Kbd>
        </button>
        <button
          type="button"
          aria-label="Search or ask"
          onClick={() => shell.setPaletteOpen(true)}
          className="ml-auto grid size-8 place-items-center rounded-lg text-muted hover:bg-hover lg:hidden"
        >
          <Search className="size-4" />
        </button>
      </div>
      <Segmented
        aria-label="Analysis depth"
        className="hidden sm:inline-flex"
        value={shell.depth}
        onChange={shell.setDepth}
        options={[
          {
            value: "quick",
            label: (
              <>
                <Rabbit />
                Quick
              </>
            ),
            title: "Quick: Claude Sonnet leads, fast and cheap",
          },
          {
            value: "deep",
            label: (
              <>
                <Telescope />
                Deep
              </>
            ),
            title: "Deep: Claude Opus leads, thorough",
          },
        ]}
      />
      {shell.providers.length > 1 ? (
        <Segmented
          aria-label="Model provider"
          className="hidden md:inline-flex"
          value={shell.provider}
          onChange={shell.setProvider}
          options={shell.providers.map((p) => ({ value: p, label: p === "anthropic" ? "Claude" : "OpenAI" }))}
        />
      ) : null}
      <JobsTray />
      <RunMeter />
      <MaskToggle />
      <ThemeToggle />
      <UserMenu />
    </header>
  );
}

/** Demo mask: prescriber names become NPI labels everywhere (and the agent is told). */
function MaskToggle() {
  const shell = useShell();
  return (
    <Tooltip content={shell.mask ? "Demo mask on: prescribers shown by NPI" : "Mask prescriber names for a demo"}>
      <button
        type="button"
        aria-pressed={shell.mask}
        aria-label="Demo mask"
        onClick={() => shell.setMask(!shell.mask)}
        className={cn(
          "grid size-8 place-items-center rounded-[10px] border transition-colors",
          shell.mask
            ? "border-accent/40 bg-accent-soft text-accent"
            : "border-transparent text-muted hover:bg-hover hover:text-ink",
        )}
      >
        {shell.mask ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </Tooltip>
  );
}

/** Idle, or running: elapsed time, live subagents and cost. Opens Mission Control. */
function RunMeter() {
  const shell = useShell();
  const run = useRun();
  const active = run.lanes.filter((l) => l.status !== "done").length;
  return (
    <Tooltip content={shell.missionOpen ? "Hide Mission Control" : "Show Mission Control"}>
      <button
        type="button"
        onClick={() => shell.setMissionOpen(!shell.missionOpen)}
        className={cn(
          "flex h-8 items-center gap-2 rounded-[10px] border px-2.5 text-[12.5px] font-medium tabular-nums transition-colors",
          run.running
            ? "border-accent/40 bg-accent-soft text-ink"
            : "border-line bg-hover text-muted hover:border-line-strong hover:text-ink",
        )}
      >
        {run.running ? (
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent-2 opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-accent-2" />
          </span>
        ) : (
          <Activity className="size-3.5" />
        )}
        <span className="hidden sm:inline">
          {run.running
            ? `${formatDuration(run.elapsed)}${active ? ` · ${active} agent${active > 1 ? "s" : ""}` : ""}`
            : "Idle"}
        </span>
        <span className="flex items-center gap-1 text-subtle">
          <Gauge className="size-3.5" />
          {formatCost(run.usage.cost)}
        </span>
      </button>
    </Tooltip>
  );
}
