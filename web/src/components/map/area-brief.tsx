"use client";

import { ChevronDown, Loader2, PanelLeft, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  type GenerativeUI,
  GenerativeUISurface,
  useGenerativeUIRuntime,
  useManagerVersion,
} from "@/lib/copilotkit/genui";
import { UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { resonanceUI } from "@/lib/genui/catalog";
import { TARGETS } from "@/lib/genui/definition";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { AGENT_ID, useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * The area brief: generated UI that the agent puts in the map panel's Area
 * tab rather than in the chat (```a2ui target=area-brief, a CopilotKit page
 * target). The fence renders nothing in the chat; the surface is kept per
 * conversation, rebuilt from the messages, and the newest one shows here.
 */

export const AREA_BRIEF = "area-brief";
const TARGET = TARGETS[AREA_BRIEF];
const DESCRIPTION = `${TARGET.where} ${TARGET.use}`;
const COMPONENTS = [...TARGET.components];
// buildResonanceUI erases the component names from its type; the runtime checks them against the catalog.
const UI = resonanceUI as GenerativeUI;

/** A fence for the brief in a reply's markdown. */
const BRIEF_FENCE = /^\s*```a2ui\b[^\n]*\starget=area-brief(\s|$)/m;

/** The newest brief of the conversation; re-renders as surfaces change. */
function useBrief() {
  const runtime = useGenerativeUIRuntime();
  useManagerVersion(runtime);
  return { runtime, brief: runtime?.manager.getSurfaceForTarget(AREA_BRIEF) };
}

/** Puts the map on stage with the Area tab open; on phones the chat gives way. */
export function useOpenAreaBrief(): (() => void) | null {
  const map = useOptionalMapStage();
  const board = useDashboardStage();
  const shell = useShell();
  if (!map) return null;
  return () => {
    board?.setView("map");
    map.setTab("area");
    map.setPanelOpen(true);
    if (window.matchMedia("(max-width: 767px)").matches) shell.setChatOpen(false);
  };
}

/**
 * Mounted with the map stage (the panel may be folded, or the dashboard on
 * stage). Registers the target, so its component list holds while the Area
 * tab is closed, and opens the tab when a brief starts streaming in a live
 * run: once per brief per run, and the dashboard stays if the user put it on
 * stage this run. A conversation reopened from history opens nothing.
 */
export function AreaBriefWatcher() {
  const { runtime, brief } = useBrief();
  const map = useOptionalMapStage();
  const board = useDashboardStage();
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnRunStatusChanged] });
  const running = agent?.isRunning ?? false;

  useEffect(
    () => runtime?.manager.registerTarget(AREA_BRIEF, { description: DESCRIPTION, components: COMPONENTS }),
    [runtime],
  );

  const opened = useRef(new Set<string>());
  useEffect(() => {
    if (running) opened.current.clear();
  }, [running]);
  const streaming = running && brief?.status === "streaming" ? brief.key : undefined;
  useEffect(() => {
    if (!streaming || !map || opened.current.has(streaming)) return;
    opened.current.add(streaming);
    board?.bring("map");
    map.setTab("area");
    map.setPanelOpen(true);
  }, [streaming, map, board]);
  return null;
}

/** The brief, above the inspector in the Area tab. Folds; a new brief unfolds it and scrolls it into view. */
export function AreaBrief() {
  const { brief } = useBrief();
  const [folded, setFolded] = useState(false);
  const section = useRef<HTMLElement>(null);
  const streaming = brief?.status === "streaming" ? brief.key : undefined;
  useEffect(() => {
    if (!streaming) return;
    setFolded(false);
    // The panel body scrolls; scrollIntoView would also move the app's overflow-hidden frame.
    const body = section.current?.closest<HTMLElement>("[data-panel-body]");
    body?.scrollTo({ top: 0, behavior: "smooth" });
  }, [streaming]);
  if (!brief) return null;

  return (
    <section ref={section} aria-label="Brief from the agent" className="mb-3 border-b border-line pb-3">
      <header className="mb-2 flex items-center gap-1.5">
        <Sparkles className="size-3.5 shrink-0 text-accent" />
        <h3 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">Brief from the agent</h3>
        {streaming ? <Loader2 className="size-3 animate-spin text-subtle" aria-label="Writing" /> : null}
        <button
          type="button"
          aria-expanded={!folded}
          aria-label={folded ? "Show the brief" : "Fold the brief"}
          onClick={() => setFolded((f) => !f)}
          className="ml-auto grid size-6 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
        >
          <ChevronDown className={cn("size-3.5 transition-transform", folded && "-rotate-90")} />
        </button>
      </header>
      {folded ? null : (
        <GenerativeUISurface
          id={AREA_BRIEF}
          ui={UI}
          description={DESCRIPTION}
          components={COMPONENTS}
          autoScroll={false}
        />
      )}
    </section>
  );
}

/** Under a reply that wrote a brief: where it went, and a way there. */
export function AreaBriefLink({ content }: { content: string }) {
  const open = useOpenAreaBrief();
  if (!open || !BRIEF_FENCE.test(content)) return null;
  return (
    <button
      type="button"
      onClick={open}
      className="mt-1 mb-2 flex w-fit items-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-1.5 text-[12px] text-ink transition-colors hover:border-accent/60"
    >
      <PanelLeft className="size-3.5 shrink-0 text-accent" />
      Brief in the map panel
      <span className="text-accent">Open →</span>
    </button>
  );
}
