"use client";

import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DEPTH_HEADER, type Depth, PROVIDER_HEADER, type Provider } from "@/lib/agent/run-context";
import type { GenerativeUIConfig } from "@/lib/copilotkit/genui";
import { KeepChatSurfaces } from "@/lib/copilotkit/keep-chat-surfaces";
import { NoStateRenders } from "@/lib/copilotkit/no-state-renders";
import { CopilotKit } from "@/lib/copilotkit/react";
import { GENUI_THEME, resonanceUI } from "@/lib/genui/catalog";
import { JobsProvider } from "@/lib/jobs/jobs";
import { LiveRunProvider } from "@/lib/run/live";
import {
  AGENT_ID,
  type RunnerMode,
  ShellContext,
  type ShellUser,
  type ShellValue,
  type ThreadSummary,
} from "@/lib/shell";
import { CommandPalette } from "./command-palette";
import { MobileNav } from "./mobile-nav";
import { Rail } from "./rail";
import { TopBar } from "./top-bar";

const EXPLORE = /^\/explore\/([0-9a-f-]{36})$/i;

/** Per-viewer conveniences, remembered in this browser only. */
function remembered<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/**
 * The signed-in app: left rail, top command bar, ⌘K palette, and the
 * CopilotKit provider every page's agent features hang off.
 *
 * <CopilotKit> is keyed by runner and user. The client negotiates its
 * transport once per instance (`GET /info`), so switching between the Local
 * runner (SSE) and Intelligence (websocket) needs a fresh instance; a
 * different user must never inherit another's agent state.
 */
const GENERATIVE_UI: GenerativeUIConfig = {
  ui: resonanceUI,
  transport: "markdown",
  sendContext: false,
  includeCatalog: false,
  agentIds: [AGENT_ID],
  theme: GENUI_THEME,
};

export function AppShell({
  user,
  initialThreadId,
  intelligenceAvailable,
  providers,
  children,
}: {
  user: ShellUser;
  /** Minted on the server, so server and browser render the same thread. */
  initialThreadId: string;
  intelligenceAvailable: boolean;
  providers: Provider[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [threadId, setThreadId] = useState<string>(() => EXPLORE.exec(pathname)?.[1] ?? initialThreadId);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [depth, setDepthState] = useState<Depth>("deep");
  const [runner, setRunnerState] = useState<RunnerMode>("local");
  const [provider, setProvider] = useState<Provider>(providers[0]);
  const [missionOpen, setMissionOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mask, setMaskState] = useState(false);
  const askRef = useRef<((text: string) => void) | null>(null);

  useEffect(() => {
    setDepthState(remembered<Depth>("rs-depth", ["quick", "deep"], "deep"));
    setMaskState(remembered("rs-mask", ["on", "off"], "off") === "on");
    if (intelligenceAvailable) setRunnerState(remembered<RunnerMode>("rs-runner", ["local", "intelligence"], "local"));
  }, [intelligenceAvailable]);

  // A thread URL opened directly (or via back/forward) becomes the open thread.
  useEffect(() => {
    const id = EXPLORE.exec(pathname)?.[1];
    if (id) setThreadId((current) => (current === id ? current : id));
  }, [pathname]);

  const refreshThreads = useCallback(() => {
    fetch("/api/threads", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { threads: [] }))
      .then((d: { threads: ThreadSummary[] }) => setThreads(d.threads))
      .catch(() => {});
  }, []);
  useEffect(refreshThreads, [refreshThreads]);

  const openThread = useCallback(
    (id: string) => {
      setThreadId(id);
      router.push(`/explore/${id}`);
    },
    [router],
  );
  const newThread = useCallback(() => {
    setThreadId(crypto.randomUUID());
    router.push("/explore");
  }, [router]);

  const value = useMemo<ShellValue>(
    () => ({
      user,
      threadId,
      openThread,
      newThread,
      threads,
      refreshThreads,
      depth,
      setDepth: (d) => {
        setDepthState(d);
        remember("rs-depth", d);
      },
      runner,
      setRunner: (r) => {
        setRunnerState(r);
        remember("rs-runner", r);
        setThreadId(crypto.randomUUID());
        router.push("/explore");
      },
      intelligenceAvailable,
      providers,
      provider,
      setProvider,
      missionOpen,
      setMissionOpen,
      chatOpen,
      setChatOpen,
      paletteOpen,
      setPaletteOpen,
      mask,
      setMask: (on) => {
        setMaskState(on);
        remember("rs-mask", on ? "on" : "off");
      },
      ask: (text) => {
        setChatOpen(true);
        if (askRef.current) askRef.current(text);
        else router.push(`/explore?ask=${encodeURIComponent(text)}`);
      },
      registerAsk: (fn) => {
        askRef.current = fn;
      },
    }),
    [
      user,
      threadId,
      openThread,
      newThread,
      threads,
      refreshThreads,
      depth,
      runner,
      intelligenceAvailable,
      providers,
      provider,
      missionOpen,
      chatOpen,
      paletteOpen,
      mask,
      router,
    ],
  );

  const headers = useCallback(
    (): Record<string, string> => ({
      [DEPTH_HEADER]: depth,
      [PROVIDER_HEADER]: provider,
      ...(runner === "local" ? { "x-runner": "local" } : {}),
    }),
    [depth, provider, runner],
  );

  return (
    <ShellContext.Provider value={value}>
      <TooltipProvider delayDuration={300}>
        <CopilotKit
          key={`${runner}:${user.id}`}
          runtimeUrl="/api/copilotkit"
          agent={AGENT_ID}
          threadId={threadId}
          useSingleEndpoint={false}
          enableInspector={process.env.NEXT_PUBLIC_ENABLE_INSPECTOR === "true"}
          headers={headers}
          // The chat and every panel reading the agent redraw at most every
          // 50 ms (the first and last update always land): a streamed token
          // per redraw costs more than the eye gains.
          defaultThrottleMs={50}
          // Native generative UI over the markdown transport: the agent writes
          // ```a2ui fences against our catalog, which it knows from its own
          // prompt (agent/genui/catalog.md), so the browser sends none.
          generativeUI={GENERATIVE_UI}
        >
          <NoStateRenders />
          <KeepChatSurfaces />
          <LiveRunProvider>
            <JobsProvider>
              <div className="flex h-dvh overflow-hidden bg-bg">
                <Rail />
                <div className="relative min-w-0 flex-1">
                  <TopBar />
                  <div className="absolute inset-0">{children}</div>
                </div>
              </div>
              <MobileNav />
              <CommandPalette />
            </JobsProvider>
          </LiveRunProvider>
        </CopilotKit>
      </TooltipProvider>
    </ShellContext.Provider>
  );
}
