"use client";

import { Command } from "cmdk";
import {
  Activity,
  EyeOff,
  Globe,
  MessageSquare,
  Moon,
  Palette,
  Plus,
  Rabbit,
  Radar,
  Sparkles,
  Sun,
  Telescope,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { useJobs } from "@/lib/jobs/jobs";
import { useShell } from "@/lib/shell";
import { applyTheme } from "@/lib/theme";
import { timeAgo } from "@/lib/utils";
import { NAV, NAV_FOOTER } from "./nav";

/** ⌘K: jump anywhere, flip a setting, reopen an analysis, or ask the agent. */
export function CommandPalette() {
  const shell = useShell();
  const router = useRouter();
  const jobs = useJobs();
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        shell.setPaletteOpen(!shell.paletteOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shell]);

  const run = (fn: () => void) => {
    shell.setPaletteOpen(false);
    setQuery("");
    fn();
  };

  return (
    <Dialog open={shell.paletteOpen} onOpenChange={shell.setPaletteOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <Command
          label="Command palette"
          className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-subtle"
        >
          <div className="flex items-center gap-2 border-b border-line px-4">
            <Sparkles className="size-4 text-accent-strong" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Ask the agent, or search…"
              className="h-13 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-subtle"
            />
            <Kbd>esc</Kbd>
          </div>
          <Command.List className="max-h-[56vh] overflow-y-auto p-1.5">
            <Command.Empty className="px-3 py-6 text-center text-[13px] text-subtle">Nothing matches.</Command.Empty>
            {query.trim() ? (
              <Command.Group heading="Agent">
                <Item value={`ask ${query}`} onSelect={() => run(() => shell.ask(query.trim()))} icon={<Sparkles />}>
                  Ask Resonance: <span className="text-muted">“{query.trim()}”</span>
                </Item>
              </Command.Group>
            ) : null}
            <Command.Group heading="Ask">
              <Item
                value="scan other states background florida georgia louisiana jobs"
                onSelect={() =>
                  run(() =>
                    shell.ask(
                      "Also scan Florida, Georgia and Louisiana in the background, like TX, and compare them when they're in.",
                    ),
                  )
                }
                icon={<Radar />}
              >
                Scan other states in the background
              </Item>
              <Item
                value="formulary access medicaid pdl browser inspector"
                onSelect={() =>
                  run(() =>
                    shell.ask(
                      "Have the access inspector check Texas Medicaid formulary status for semaglutide (Ozempic), dulaglutide (Trulicity), tirzepatide (Mounjaro) and Velarin.",
                    ),
                  )
                }
                icon={<Globe />}
              >
                Check formulary access in a browser
              </Item>
            </Command.Group>
            <Command.Group heading="Actions">
              <Item value="new analysis" onSelect={() => run(shell.newThread)} icon={<Plus />}>
                New analysis
              </Item>
              <Item
                value="mission control run theater"
                onSelect={() => run(() => shell.setMissionOpen(true))}
                icon={<Activity />}
              >
                Open Mission Control
              </Item>
              {jobs.jobs.length ? (
                <Item
                  value="background jobs tray scans"
                  onSelect={() => run(() => jobs.open(jobs.jobs.at(-1)?.id ?? null))}
                  icon={<Radar />}
                >
                  Background jobs ({jobs.active ? `${jobs.active} running` : `${jobs.jobs.length} done`})
                </Item>
              ) : null}
              <Item
                value={`depth ${shell.depth === "deep" ? "quick" : "deep"}`}
                onSelect={() => run(() => shell.setDepth(shell.depth === "deep" ? "quick" : "deep"))}
                icon={shell.depth === "deep" ? <Rabbit /> : <Telescope />}
              >
                Switch to {shell.depth === "deep" ? "Quick" : "Deep"} analysis
              </Item>
              <Item value="theme dark" onSelect={() => run(() => applyTheme("dark"))} icon={<Moon />}>
                Dark theme
              </Item>
              <Item value="theme light" onSelect={() => run(() => applyTheme("light"))} icon={<Sun />}>
                Light theme
              </Item>
              <Item
                value="demo mask prescriber names"
                onSelect={() => run(() => shell.setMask(!shell.mask))}
                icon={<EyeOff />}
              >
                {shell.mask ? "Show prescriber names" : "Mask prescriber names (demo mode)"}
              </Item>
            </Command.Group>
            <Command.Group heading="Go to">
              {[...NAV, ...NAV_FOOTER].map((n) => (
                <Item
                  key={n.href}
                  value={`go ${n.label}`}
                  onSelect={() => run(() => router.push(n.href))}
                  icon={<n.icon />}
                >
                  {n.label}
                  {n.soon ? <span className="ml-auto text-[11px] text-subtle">soon</span> : null}
                </Item>
              ))}
              <Item
                value="go style board design system"
                onSelect={() => run(() => router.push("/styleboard"))}
                icon={<Palette />}
              >
                Style board
              </Item>
            </Command.Group>
            {shell.threads.length ? (
              <Command.Group heading="Recent analyses">
                {shell.threads.slice(0, 8).map((t) => (
                  <Item
                    key={t.id}
                    value={`thread ${t.title} ${t.id}`}
                    onSelect={() => run(() => shell.openThread(t.id))}
                    icon={<MessageSquare />}
                  >
                    <span className="truncate">{t.title}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-subtle">{timeAgo(t.updatedAt)}</span>
                  </Item>
                ))}
              </Command.Group>
            ) : null}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function Item({
  value,
  onSelect,
  icon,
  children,
}: {
  value: string;
  onSelect: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex cursor-default items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] text-ink data-[selected=true]:bg-hover [&_svg]:size-4 [&_svg]:text-subtle"
    >
      {icon}
      {children}
    </Command.Item>
  );
}
