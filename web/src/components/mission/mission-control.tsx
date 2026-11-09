"use client";

import {
  Brain,
  ChevronDown,
  Coins,
  FolderOpen,
  GitBranch,
  History,
  ListTodo,
  Network,
  SquareTerminal,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lastQuestion } from "@/lib/run/derive";
import { turnsOf } from "@/lib/run/replay";
import { formatCost, formatDuration, useRun } from "@/lib/run/use-run";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { ConsoleView } from "./console-view";
import { CostView } from "./cost-view";
import { LanesView } from "./lanes-view";
import { PlanView } from "./plan-view";
import { ReasoningView } from "./reasoning-view";
import { ReplayBar, type ReplayState } from "./replay-bar";
import { RunGraph } from "./run-graph";
import { WorkspaceView } from "./workspace-view";

type Tab = "graph" | "lanes" | "plan" | "workspace" | "console" | "reasoning" | "cost";

/**
 * The Run Theater's control room: a bottom sheet over the map with the run as
 * a live graph, one lane per subagent, the plan, the sandbox's files and
 * console, the lead's reasoning and what it all cost. Opens itself the first
 * time a run delegates. Any turn of the conversation can be replayed: the tabs
 * then show the run as it stood after each of its messages.
 */
export function MissionControl() {
  const shell = useShell();
  const [replay, setReplay] = useState<ReplayState | null>(null);
  const [turns, setTurns] = useState<ReturnType<typeof turnsOf>>([]);
  const turn = replay ? (turns[replay.turn] ?? turns.at(-1)) : undefined;
  const run = useRun(turn && replay ? { upTo: turn.start + 1 + replay.step, ending: turn.end } : null);
  const found = useMemo(() => turnsOf(run.all), [run.all]);
  useEffect(() => setTurns(found), [found]);
  const [tab, setTab] = useState<Tab>("graph");
  // A new run or another conversation ends the replay.
  const live = run.agent?.isRunning ?? false;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a conversation switch
  useEffect(() => setReplay(null), [shell.threadId]);
  useEffect(() => {
    if (live) setReplay(null);
  }, [live]);

  // First delegation of a run: open, once (closing it again sticks).
  const opened = useRef(false);
  useEffect(() => {
    if (!run.running) {
      opened.current = false;
      return;
    }
    if (!opened.current && run.lanes.some((l) => l.status !== "done")) {
      opened.current = true;
      shell.setMissionOpen(true);
    }
  }, [run.running, run.lanes, shell.setMissionOpen]);

  const working = run.lanes.filter((l) => l.status !== "done").length;
  const doneTodos = run.todos.filter((t) => t.status === "completed").length;
  const files = Object.keys(run.workspace.files).length;
  const runningCommands = run.console.filter((c) => c.end === undefined).length;

  return (
    <AnimatePresence>
      {shell.missionOpen ? (
        <motion.section
          aria-label="Mission Control"
          initial={{ y: "105%" }}
          animate={{ y: 0 }}
          exit={{ y: "105%" }}
          transition={{ type: "spring", stiffness: 340, damping: 36 }}
          className={cn(
            "glass-strong absolute bottom-[84px] left-3 z-10 flex h-[min(46vh,440px)] flex-col overflow-hidden rounded-2xl md:bottom-3",
            shell.chatOpen ? "right-3 md:right-[444px] xl:right-[464px]" : "right-3",
          )}
        >
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
            <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-3">
              <span className="hidden shrink-0 items-center gap-2 text-[13px] font-semibold tracking-tight whitespace-nowrap xl:flex">
                <span
                  className={cn("size-2 rounded-full", run.running ? "animate-pulse bg-accent-2" : "bg-line-strong")}
                />
                Mission Control
              </span>
              <TabsList className="min-w-0 overflow-x-auto">
                <TabsTrigger value="graph">
                  <Network />
                  Graph
                </TabsTrigger>
                <TabsTrigger value="lanes">
                  <GitBranch />
                  Lanes
                  {run.lanes.length ? <Count n={working || run.lanes.length} live={working > 0} /> : null}
                </TabsTrigger>
                <TabsTrigger value="plan">
                  <ListTodo />
                  Plan
                  {run.todos.length ? <Count n={`${doneTodos}/${run.todos.length}`} /> : null}
                </TabsTrigger>
                <TabsTrigger value="workspace">
                  <FolderOpen />
                  <span className="hidden sm:inline">Workspace</span>
                  {files ? <Count n={files} /> : null}
                </TabsTrigger>
                <TabsTrigger value="console">
                  <SquareTerminal />
                  <span className="hidden sm:inline">Console</span>
                  {run.console.length ? (
                    <Count n={runningCommands || run.console.length} live={runningCommands > 0} />
                  ) : null}
                </TabsTrigger>
                <TabsTrigger value="reasoning">
                  <Brain />
                  <span className="hidden sm:inline">Reasoning</span>
                </TabsTrigger>
                <TabsTrigger value="cost">
                  <Coins />
                  <span className="hidden sm:inline">{formatCost(run.usage.cost)}</span>
                </TabsTrigger>
              </TabsList>
              <span className="ml-auto hidden shrink-0 text-[12px] whitespace-nowrap tabular-nums text-subtle md:inline">
                {replay
                  ? "replay"
                  : run.running
                    ? `running · ${formatDuration(run.elapsed)}`
                    : run.messages.length
                      ? "idle"
                      : ""}
              </span>
              <Button
                variant={replay ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label="Replay a turn"
                aria-pressed={!!replay}
                title="Replay a turn"
                disabled={live || !turns.length}
                onClick={() => setReplay(replay ? null : { turn: turns.length - 1, step: 0, playing: true })}
              >
                <History />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Hide Mission Control"
                onClick={() => shell.setMissionOpen(false)}
              >
                <ChevronDown />
              </Button>
            </header>
            {replay ? (
              <ReplayBar
                turns={turns}
                all={run.all}
                replay={replay}
                onChange={setReplay}
                onClose={() => setReplay(null)}
              />
            ) : null}
            <TabsContent value="graph" className="flex-1">
              <RunGraph
                question={lastQuestion(run.messages)}
                running={run.running}
                calls={run.calls}
                lanes={run.lanes}
                progress={run.progress}
              />
            </TabsContent>
            <TabsContent value="lanes" className="flex-1">
              <LanesView lanes={run.lanes} timings={run.timings} progress={run.progress} now={Date.now()} />
            </TabsContent>
            <TabsContent value="plan" className="flex-1">
              <PlanView todos={run.todos} />
            </TabsContent>
            <TabsContent value="workspace" className="min-h-0 flex-1">
              <WorkspaceView workspace={run.workspace} threadId={run.threadId} />
            </TabsContent>
            <TabsContent value="console" className="min-h-0 flex-1">
              <ConsoleView commands={run.console} now={Date.now()} />
            </TabsContent>
            <TabsContent value="reasoning" className="flex-1">
              <ReasoningView notes={run.reasoning} running={run.running} />
            </TabsContent>
            <TabsContent value="cost" className="flex-1">
              <CostView usage={run.usage} />
            </TabsContent>
          </Tabs>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}

function Count({ n, live }: { n: number | string; live?: boolean }) {
  return (
    <span
      className={cn(
        "rounded-full px-1.5 text-[10.5px] tabular-nums",
        live ? "bg-accent-2-soft text-accent-2" : "bg-hover text-subtle",
      )}
    >
      {n}
    </span>
  );
}
