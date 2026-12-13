"use client";

import type { Message } from "@ag-ui/core";
import { ArrowUpRight, Loader2, MessageSquareText, PanelRightClose, Plus, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApprovalCard, approvalValue, readApproval } from "@/components/approvals/approval-card";
import { useHandoffInterrupt } from "@/components/browser/browser-cards";
import { UserMessage } from "@/components/jobs/job-notice";
import { markLive, useRememberTool } from "@/components/memories/remember-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  CopilotChat,
  UseAgentUpdate,
  useAgent,
  useCopilotKit,
  useInterrupt,
  useRenderTool,
} from "@/lib/copilotkit/react";
import { useJobs } from "@/lib/jobs/jobs";
import { withoutSubagentRows } from "@/lib/run/lanes";
import { AGENT_ID, useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { AssistantMessage, ChatExtrasProvider } from "./assistant-message";
import { ReasoningCard, ToolCard } from "./chat-cards";
import { DictationInput } from "./dictation-input";
import { type HeldMessage, HeldMessages } from "./held-messages";

const STARTERS = [
  {
    title: "Where else should we focus?",
    message:
      "Where else should I focus my patient outreach? Start by telling me what you'd need from my brand data and which public datasets you'd combine it with.",
  },
  {
    title: "What drives resonance?",
    message:
      "What usually explains where a once-weekly GLP-1 resonates with patients and doctors? Give me a testable list of drivers.",
  },
  {
    title: "Get my data ready",
    message:
      "Look at my data room: have the data steward load, profile and map the brand files, and the insights miner pull the themes from the notes and documents. Then tell me what we have to work with.",
  },
];

/**
 * Stable on purpose (CopilotChat memoizes on it): replies get our thumbs and
 * LabelGuard flags through ChatExtrasProvider, not through new props; a
 * background job's notification shows as a chip.
 */
const MESSAGE_VIEW = {
  transformMessages: withoutSubagentRows,
  reasoningMessage: ReasoningCard,
  assistantMessage: AssistantMessage,
  userMessage: UserMessage,
};

const NONE_HELD: HeldMessage[] = [];

const LABELS = {
  chatInputPlaceholder: "Ask where to focus outreach…",
  chatInputToolbarStartTranscribeButtonLabel: "Dictate (your browser's speech recognition)",
  chatInputToolbarFinishTranscribeButtonLabel: "Done: put the words in the box",
};

/** The conversation with the agent: a glass dock on the right, full screen on a phone. */
export function ChatDock() {
  const shell = useShell();
  const { agent } = useAgent({
    agentId: AGENT_ID,
    updates: [UseAgentUpdate.OnRunStatusChanged, UseAgentUpdate.OnMessagesChanged],
  });
  const { copilotkit } = useCopilotKit();
  const running = agent?.isRunning ?? false;
  const empty = (agent?.messages.length ?? 0) === 0;
  const { waking } = useJobs();

  useRenderTool({ name: "*", render: (p) => <ToolCard {...(p as ComponentProps<typeof ToolCard>)} /> });
  // "Remember this?" cards: the agent proposes, the user saves.
  useRememberTool();
  // Approvals the agent waits on (the schema mapper, the MLR gate, code to
  // run), in the chat. Focus proposals belong to the Focus board.
  useInterrupt({
    agentId: AGENT_ID,
    enabled: (event) => {
      const approval = readApproval(approvalValue(event.value));
      return approval !== null && !approval.actions.every((a) => a.name === "propose_focus_areas");
    },
    render: ({ interrupt, event, resolve }) => {
      const approval = readApproval(approvalValue(interrupt ?? event.value));
      if (!approval) return <span hidden />;
      return <ApprovalCard {...approval} onDecide={(decisions) => resolve({ decisions })} />;
    },
  });
  // The access inspector handing a sign-in to the user.
  useHandoffInterrupt();
  // CopilotChat skips its own welcome screen when the thread id is explicit
  // (ours always is), so the dock draws one above the input until the first
  // message, once the thread has finished connecting.
  const showWelcome = useSettled(empty && !running, 350);
  const box = useRef<HTMLDivElement>(null);
  const inputHeight = useInputHeight(box);

  // Messages sent while the agent waits on the user, per conversation
  // (held-messages.tsx).
  const [held, setHeld] = useState<{ threadId: string; items: HeldMessage[] }>({
    threadId: shell.threadId,
    items: [],
  });
  const heldItems = held.threadId === shell.threadId ? held.items : NONE_HELD;
  const hold = useCallback(
    (text: string) =>
      setHeld((h) => ({
        threadId: shell.threadId,
        items: [...(h.threadId === shell.threadId ? h.items : []), { id: crypto.randomUUID(), text }],
      })),
    [shell.threadId],
  );
  const dropHeld = useCallback(
    (id: string) => setHeld((h) => ({ ...h, items: h.items.filter((i) => i.id !== id) })),
    [],
  );
  const blocked = useCallback(() => (agent?.pendingInterrupts.length ?? 0) > 0, [agent]);
  const holdValue = useMemo(
    () => ({ blocked, hold, items: heldItems, drop: dropHeld }),
    [blocked, hold, heldItems, dropHeld],
  );

  // Sends a prompt as if typed (⌘K "Ask", ?ask= links, held messages).
  const send = useCallback(
    async (content: string) => {
      if (!agent) return;
      if (agent.pendingInterrupts.length > 0 || agent.isRunning) return hold(content);
      const id = crypto.randomUUID();
      markLive(id);
      agent.setMessages([...agent.messages, { id, role: "user", content } as Message]);
      await copilotkit.runAgent({ agent: agent as never });
    },
    [agent, copilotkit, hold],
  );
  // Held messages go out one per run, once nothing is open and nothing runs.
  const nextHeld = heldItems[0];
  const [releasing, setReleasing] = useState(false);
  useEffect(() => {
    // `running` re-runs this when a run ends; the agent's own flag is the live one.
    if (!nextHeld || releasing || running || !agent || agent.isRunning || blocked()) return;
    setReleasing(true);
    dropHeld(nextHeld.id);
    void send(nextHeld.text).finally(() => setReleasing(false));
  }, [nextHeld, releasing, running, agent, blocked, dropHeld, send]);
  useEffect(() => {
    shell.registerAsk(send);
    return () => shell.registerAsk(null);
  }, [shell.registerAsk, send]);
  const pendingAsk = useSearchParams().get("ask");
  const asked = useRef(false);
  useEffect(() => {
    if (pendingAsk && agent && !asked.current) {
      asked.current = true;
      window.history.replaceState(null, "", "/explore");
      send(pendingAsk);
    }
  }, [pendingAsk, agent, send]);

  // Regenerate and edit fork the thread from the user message's checkpoint
  // (ResonanceAgent's `resonanceRewind`), so the agent server's history
  // matches what's on screen.
  const rewind = useCallback(
    (messageId: string, content: Message["content"]) => {
      if (!agent || agent.isRunning) return;
      const index = agent.messages.findIndex((m) => m.id === messageId);
      if (index < 0) return;
      markLive(messageId);
      agent.setMessages([...agent.messages.slice(0, index), { ...agent.messages[index], content } as Message]);
      void copilotkit.runAgent({ agent: agent as never, forwardedProps: { resonanceRewind: { messageId, content } } });
    },
    [agent, copilotkit],
  );
  const onRegenerate = useCallback(
    (message: Message) => {
      const list = (agent?.messages ?? []) as Message[];
      const index = list.findIndex((m) => m.id === message.id);
      const user = list.slice(0, index).findLast((m) => m.role === "user");
      if (user) rewind(user.id, user.content);
    },
    [agent, rewind],
  );

  // Once a new conversation has run, its URL is its own.
  useEffect(() => {
    if (running && !window.location.pathname.endsWith(shell.threadId)) {
      window.history.replaceState(null, "", `/explore/${shell.threadId}`);
    }
    if (!running && !empty) shell.refreshThreads();
  }, [running, empty, shell.threadId, shell.refreshThreads]);

  return (
    <>
      <AnimatePresence>
        {shell.chatOpen ? (
          <motion.section
            key="dock"
            aria-label="Conversation"
            initial={{ opacity: 0, x: 24, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 24, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            className="glass-strong absolute top-[64px] right-3 bottom-[84px] left-3 z-20 flex flex-col overflow-hidden rounded-2xl md:bottom-3 md:left-auto md:w-[420px] xl:w-[440px]"
          >
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3.5">
              <span className="bg-aurora grid size-6 place-items-center rounded-md text-white">
                <Sparkles className="size-3.5" />
              </span>
              <h2 className="text-[13.5px] font-semibold tracking-tight">Resonance</h2>
              <Badge tone={shell.depth === "deep" ? "accent" : "cyan"}>
                {shell.depth === "deep" ? "Deep" : "Quick"}
              </Badge>
              <div className="ml-auto flex items-center gap-0.5">
                <Tooltip content="New analysis">
                  <Button variant="ghost" size="icon-sm" aria-label="New analysis" onClick={shell.newThread}>
                    <Plus />
                  </Button>
                </Tooltip>
                <Tooltip content="Hide chat">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Hide chat"
                    onClick={() => shell.setChatOpen(false)}
                  >
                    <PanelRightClose />
                  </Button>
                </Tooltip>
              </div>
            </header>
            <div ref={box} className="relative min-h-0 flex-1">
              <ChatExtrasProvider threadId={shell.threadId} onRegenerate={onRegenerate}>
                <HeldMessages.Provider value={holdValue}>
                  <CopilotChat agentId={AGENT_ID} messageView={MESSAGE_VIEW} input={DictationInput} labels={LABELS} />
                </HeldMessages.Provider>
              </ChatExtrasProvider>
              {waking ? (
                <div
                  className="pointer-events-none absolute inset-x-0 flex justify-center"
                  style={{ bottom: inputHeight + 8 }}
                >
                  <span className="glass flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-muted">
                    <Loader2 className="size-3.5 animate-spin text-accent-2" />
                    Resonance is reading a background result…
                  </span>
                </div>
              ) : null}
              {showWelcome ? (
                <div
                  className="absolute inset-x-0 top-0 flex overflow-y-auto px-5 py-6"
                  style={{ bottom: inputHeight }}
                >
                  <Welcome onPick={send} />
                </div>
              ) : null}
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
      {!shell.chatOpen ? (
        <motion.button
          type="button"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={() => shell.setChatOpen(true)}
          className={cn(
            "bg-aurora absolute right-4 bottom-[88px] z-20 flex h-11 items-center gap-2 rounded-full px-4 text-[13.5px] font-medium text-white shadow-[0_12px_32px_-8px_var(--rs-accent)] md:bottom-4",
          )}
        >
          <MessageSquareText className="size-4" />
          Ask Resonance
          {running ? <span className="size-2 animate-pulse rounded-full bg-white" /> : null}
        </motion.button>
      ) : null}
    </>
  );
}

/** Before the first message: what Resonance does, and starter prompts. */
function Welcome({ onPick }: { onPick: (text: string) => void }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 300, damping: 30 }}
      className="m-auto w-full"
    >
      <div className="relative mb-5 grid size-12 place-items-center">
        <span className="bg-aurora absolute inset-0 rounded-2xl opacity-30 blur-lg" />
        <span className="bg-aurora relative grid size-12 place-items-center rounded-2xl text-white">
          <Sparkles className="size-5" />
        </span>
      </div>
      <h3 className="text-[21px] leading-tight font-semibold tracking-[-0.02em]">
        Where should your outreach go <span className="text-aurora">next?</span>
      </h3>
      <p className="mt-2 text-[13px] leading-relaxed text-muted">
        Ask about patients, prescribers and access. I plan the work, hand pieces to specialist agents, and you can watch
        every step in Mission Control.
      </p>
      <div className="mt-5 space-y-2">
        {STARTERS.map((s) => (
          <button
            key={s.title}
            type="button"
            onClick={() => onPick(s.message)}
            className="group flex w-full items-center gap-3 rounded-xl border border-line bg-hover px-3.5 py-2.5 text-left transition-colors hover:border-accent/40 hover:bg-accent-soft"
          >
            <span className="flex-1">
              <span className="block text-[13px] font-medium text-ink">{s.title}</span>
              <span className="line-clamp-1 text-[12px] text-subtle">{s.message}</span>
            </span>
            <ArrowUpRight className="size-4 shrink-0 text-subtle transition-colors group-hover:text-accent-strong" />
          </button>
        ))}
      </div>
    </motion.div>
  );
}

/** True once `value` has held for `ms` (rides out a thread's connect blip). */
function useSettled(value: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) return setSettled(false);
    const id = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Height of CopilotChat's input overlay, so the welcome ends above it. */
function useInputHeight(box: React.RefObject<HTMLDivElement | null>): number {
  const [height, setHeight] = useState(120);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let observed: Element | null = null;
    const resize = new ResizeObserver(([entry]) => setHeight(Math.ceil(entry.contentRect.height) + 12));
    const attach = () => {
      const el = root.querySelector('[data-testid="copilot-input-overlay"]');
      if (el && el !== observed) {
        if (observed) resize.unobserve(observed);
        resize.observe(el);
        observed = el;
      }
    };
    attach();
    const mutations = new MutationObserver(attach);
    mutations.observe(root, { childList: true, subtree: true });
    return () => {
      resize.disconnect();
      mutations.disconnect();
    };
  }, [box]);
  return height;
}
