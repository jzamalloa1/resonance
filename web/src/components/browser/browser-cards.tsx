"use client";

import { Globe, Hand, Play, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { UseAgentUpdate, useAgent, useInterrupt } from "@/lib/copilotkit/react";
import { useLiveRun } from "@/lib/run/live";
import { AGENT_ID } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * The access inspector's browser in the chat: the page it's on while it
 * works, then the session (a screenshot per step, the recording), and the
 * card that hands a sign-in to the user. The browser itself runs in the web
 * app (src/lib/server/browser.ts).
 */

interface SessionSummary {
  id: string;
  task?: string | null;
  steps: number;
  recording: boolean;
  handoffs?: number;
  last?: { url?: string; title?: string; step?: number };
}

interface SessionInfo {
  id: string;
  steps: { n: number; action: string; detail: string; url: string; title: string; at: number }[];
  recording: boolean;
}

const shot = (session: string, step: number) => `/api/browser/${session}/shots/${step}`;

function host(url: string | undefined): string {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

/** While the inspector works: the page it's on, refreshed after every step. */
export function BrowserPeek({ task }: { task?: string }) {
  const live = useLiveRun().browser[task ?? ""];
  if (!live?.session || !live.step) return null;
  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-line bg-bg">
      <div className="flex items-center gap-1.5 border-b border-line px-2 py-1 text-[11px] text-subtle">
        <Globe className="size-3 shrink-0 text-accent-2" />
        <span className="truncate">{host(live.url)}</span>
        <span className="ml-auto shrink-0 tabular-nums">step {live.step}</span>
      </div>
      <AnimatePresence mode="popLayout" initial={false}>
        {/* biome-ignore lint/performance/noImgElement: a private, same-origin screenshot; next/image can't optimize it */}
        <motion.img
          key={`${live.session}-${live.step}`}
          src={shot(live.session, live.step)}
          alt={live.title || "The page the inspector is on"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="block aspect-[16/10] w-full object-cover object-top"
        />
      </AnimatePresence>
    </div>
  );
}

/** After the inspector: its session, as a filmstrip of steps, and the recording. */
export function BrowserSession({ task }: { task?: string }) {
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  const sessions = (agent?.state as { browser?: SessionSummary[] } | undefined)?.browser ?? [];
  const summary = sessions.findLast((s) => s.task === task) ?? null;
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [open, setOpen] = useState<number | "recording" | null>(null);
  useEffect(() => {
    if (!summary?.id) return;
    let live = true;
    fetch(`/api/browser/${summary.id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((i: SessionInfo | null) => live && setInfo(i))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [summary?.id]);
  if (!summary) return null;
  const steps = info?.steps ?? [];
  const current = typeof open === "number" ? steps.find((s) => s.n === open) : null;
  return (
    <div className="mt-1 mb-2 rounded-xl border border-line bg-panel-solid/70 p-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
        <Globe className="size-3.5 text-accent-2" />
        <span className="font-medium whitespace-nowrap">Browser session</span>
        <span className="whitespace-nowrap text-subtle">
          {summary.steps} {summary.steps === 1 ? "step" : "steps"}
          {summary.handoffs ? ` · ${summary.handoffs} handed to you` : ""}
        </span>
        {summary.recording ? (
          <button
            type="button"
            onClick={() => setOpen("recording")}
            className="ml-auto flex h-6 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-accent hover:bg-accent-soft"
          >
            <Play className="size-3" />
            Watch the recording
          </button>
        ) : null}
      </div>
      {steps.length ? (
        <ol className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {steps.map((s) => (
            <li key={s.n} className="shrink-0">
              <button
                type="button"
                onClick={() => setOpen(s.n)}
                title={`${s.n}. ${s.action} ${s.detail}`}
                className="block w-[104px] overflow-hidden rounded-md border border-line transition-colors hover:border-accent/60"
              >
                {/* biome-ignore lint/performance/noImgElement: a private, same-origin screenshot */}
                <img
                  src={shot(summary.id, s.n)}
                  alt={`Step ${s.n}: ${s.title}`}
                  loading="lazy"
                  className="aspect-[16/10] w-full object-cover object-top"
                />
                <span className="block truncate px-1 py-0.5 text-left text-[10px] text-subtle">
                  {s.n}. {s.action}
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="top-[8vh] w-[min(980px,calc(100vw-32px))]">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <DialogTitle className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">
              {open === "recording" ? "Recording of the browser session" : `Step ${current?.n}: ${current?.title}`}
            </DialogTitle>
            <DialogClose className="grid size-7 place-items-center rounded-md text-muted hover:bg-hover">
              <X className="size-4" />
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">
            What the access inspector's browser showed. Sign-ins you did in your own window are not recorded.
          </DialogDescription>
          {open === "recording" ? (
            // biome-ignore lint/a11y/useMediaCaption: a screen recording without speech
            <video src={`/api/browser/${summary.id}/recording`} controls autoPlay className="block w-full bg-black" />
          ) : current ? (
            <>
              {/* biome-ignore lint/performance/noImgElement: a private, same-origin screenshot */}
              <img src={shot(summary.id, current.n)} alt={current.title} className="block w-full" />
              <p className="truncate border-t border-line px-4 py-2 text-[11.5px] text-subtle">
                {current.action} {current.detail} ·{" "}
                <a href={current.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                  {current.url}
                </a>
              </p>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------- the hand-off

interface Handoff {
  type: "browser_handoff";
  message: string;
  url?: string;
  session?: string;
}

function readHandoff(value: unknown): Handoff | null {
  let v = value;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return v && typeof v === "object" && (v as { type?: unknown }).type === "browser_handoff" ? (v as Handoff) : null;
}

/** The inspector handed a page to the user: a Chrome window is open on their machine. */
export function useHandoffInterrupt() {
  useInterrupt({
    agentId: AGENT_ID,
    enabled: (event) => readHandoff(event.value) !== null,
    render: ({ interrupt, event, resolve }) => {
      const handoff = readHandoff(interrupt ?? event.value);
      if (!handoff) return <span hidden />;
      return (
        <HandoffCard handoff={handoff} onDone={(skipped) => resolve(skipped ? { skipped: true } : { done: true })} />
      );
    },
  });
}

function HandoffCard({ handoff, onDone }: { handoff: Handoff; onDone: (skipped: boolean) => void }) {
  const [sent, setSent] = useState(false);
  const done = (skipped: boolean) => {
    setSent(true);
    onDone(skipped);
  };
  return (
    <div className="my-2 rounded-xl border border-warning/40 bg-warning-soft/40 p-3">
      <div className="flex items-center gap-2 text-[13px] font-semibold">
        <Hand className="size-4 text-warning" />
        Your turn in the browser
      </div>
      <p className="mt-1 text-[12.5px] text-ink">{handoff.message}</p>
      <p className="mt-1 text-[11.5px] text-muted">
        A Chrome window opened on this computer
        {handoff.url ? (
          <>
            {" "}
            at <span className="font-medium">{host(handoff.url)}</span>
          </>
        ) : null}
        . Do it there, then continue: the inspector picks up your session. What you do in that window isn't recorded.
      </p>
      <div className="mt-2.5 flex gap-2">
        <Button size="sm" disabled={sent} onClick={() => done(false)}>
          I'm done, continue
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={sent}
          onClick={() => done(true)}
          className={cn(sent && "opacity-60")}
        >
          Skip this step
        </Button>
      </div>
    </div>
  );
}
