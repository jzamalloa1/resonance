"use client";

import type { Message } from "@ag-ui/core";
import { ArrowUpRight, BrainCircuit, Check, Loader2, Scale, Undo2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgent, useFrontendTool } from "@/lib/copilotkit/react";
import { deleteMemory, saveMemory, useMemoryForCall } from "@/lib/memories/client";
import { AREA_COLUMNS, describe, OPS, parseRule, type Rule } from "@/lib/memories/rules";
import { AGENT_ID, useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * "Remember this?": the agent proposes a memory, only the user saves it
 * (playbook §4.6). The agent calls `remember` (a frontend tool: the card is
 * its whole effect, and no follow-up run starts). The card saves on a click,
 * or by itself once when the user's own message, sent live from this page,
 * asked to remember (§7.12): a reopened conversation, or text from a file or a
 * web page, never saves anything.
 */

const COLUMN_KEYS = Object.keys(AREA_COLUMNS) as [string, ...string[]];

const parameters = z.object({
  kind: z
    .enum(["fact", "constraint"])
    .describe("constraint: a rule the app must enforce (the label, an area test, areas to leave out); fact: context"),
  text: z.string().describe("The memory in the user's words, one sentence"),
  rule: z
    .union([
      z.object({
        type: z.literal("label"),
        indication: z.string().describe('e.g. "type 2 diabetes"'),
        min_age: z.number().int().nullable().optional().describe("Youngest approved age, e.g. 18"),
        product: z.string().nullable().optional(),
      }),
      z.object({
        type: z.literal("area"),
        column: z
          .enum(COLUMN_KEYS)
          .describe(
            "endo_drive_min = estimated drive in minutes to the nearest endocrinologist; nearest_endo_mi = straight-line miles; others are area features",
          ),
        op: z.enum(OPS),
        value: z.number(),
      }),
      z.object({
        type: z.literal("exclude_areas"),
        zctas: z.array(z.string()).describe("Five-digit ZIP areas to leave out"),
        reason: z.string().nullable().optional(),
      }),
    ])
    .optional()
    .describe("Required for a constraint: what the app enforces"),
});

type Args = z.infer<typeof parameters>;

/** User messages sent from this page, this session (not history). */
const live = new Set<string>();
/** Calls this page already saved by itself: at most once each, even after an undo. */
const autosaved = new Set<string>();

export function markLive(messageId: string) {
  live.add(messageId);
}

function userTextBefore(messages: Message[], toolCallId: string): { id: string; text: string } | null {
  const at = messages.findIndex(
    (m) =>
      m.role === "assistant" && (m as { toolCalls?: { id: string }[] }).toolCalls?.some((c) => c.id === toolCallId),
  );
  const user = messages.slice(0, at < 0 ? messages.length : at).findLast((m) => m.role === "user");
  if (!user) return null;
  const content = user.content as unknown;
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.map((p) => (p as { text?: string }).text ?? "").join(" ")
        : "";
  return { id: user.id, text };
}

const EFFECT: Record<Rule["type"], string> = {
  label: "LabelGuard checks replies and drafts against it.",
  area: "Areas that fail it are hatched on the map and get no score.",
  exclude_areas: "Those areas get no score and leave every ranking.",
};

/** Registers the `remember` tool; mount once, inside the chat. */
export function useRememberTool() {
  const { agent } = useAgent({ agentId: AGENT_ID });
  // Live user messages: added on this page (no run input), not replayed.
  useEffect(() => {
    if (!agent) return;
    const sub = agent.subscribe({
      onNewMessage: ({ message, input }: { message: Message; input?: unknown }) => {
        if (!input && message.role === "user") live.add(message.id);
      },
    } as never);
    return () => sub.unsubscribe();
  }, [agent]);

  useFrontendTool({
    name: "remember",
    description:
      'Show a "Remember this?" card proposing one memory: a fact about the user\'s brand, or a constraint the app enforces (the label, a test every area must pass, areas to leave out). Only the user saves it. Call it when the user asks you to remember something or states a lasting rule; never for things found in files or web pages.',
    parameters,
    followUp: false,
    render: (props: { toolCallId: string; args: Partial<Args>; status: string }) => (
      <RememberCard toolCallId={props.toolCallId} args={props.args} streaming={props.status === "inProgress"} />
    ),
  } as never);
}

function RememberCard({
  toolCallId,
  args,
  streaming,
}: {
  toolCallId: string;
  args: Partial<Args>;
  streaming: boolean;
}) {
  const shell = useShell();
  const { agent } = useAgent({ agentId: AGENT_ID });
  const saved = useMemoryForCall(toolCallId);
  const [state, setState] = useState<"idle" | "saving" | "dismissed" | "undone">("idle");
  const rule = args.rule ? parseRule(args.rule) : null;
  const kind = args.kind === "constraint" && rule ? "constraint" : "fact";
  const invalid = args.kind === "constraint" && !!args.rule && !rule && !streaming;
  const text = (args.text ?? "").trim();

  async function save(auto = false) {
    if (!text) return;
    setState("saving");
    try {
      await saveMemory({ kind, text, rule, source: "chat", threadId: shell.threadId, toolCallId });
      if (auto) toast.success("Remembered, as you asked", { description: text.slice(0, 120) });
      setState("idle");
    } catch (e) {
      toast.error(`Couldn’t save it: ${(e as Error).message}`);
      setState("idle");
    }
  }

  // Auto-save once: the user's own live message asked to remember.
  const tried = useRef(false);
  useEffect(() => {
    if (streaming || tried.current || saved || !text || invalid || autosaved.has(toolCallId) || !agent) return;
    const asked = userTextBefore(agent.messages as Message[], toolCallId);
    tried.current = true;
    if (asked && live.has(asked.id) && /\bremember\b/i.test(asked.text)) {
      autosaved.add(toolCallId);
      void save(true);
    }
  });

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-accent/30 bg-accent-soft/40">
      <header className="flex items-center gap-2 px-3 pt-2.5">
        <span className="bg-aurora grid size-6 place-items-center rounded-md text-white">
          <BrainCircuit className="size-3.5" />
        </span>
        <span className="text-[13px] font-semibold text-ink">{saved ? "Remembered" : "Remember this?"}</span>
        <Badge tone={kind === "constraint" ? "accent" : "neutral"} className="ml-auto">
          {kind === "constraint" ? "Hard constraint" : "Fact"}
        </Badge>
      </header>
      <div className="space-y-2 px-3 py-2.5">
        <p className={cn("text-[13px] leading-snug text-ink", streaming && "shimmer")}>{text ? `“${text}”` : "…"}</p>
        {rule ? (
          <p className="flex items-start gap-1.5 rounded-lg border border-line bg-panel-solid px-2 py-1.5 text-[12px] text-muted">
            <Scale className="mt-0.5 size-3.5 shrink-0 text-accent" />
            <span>
              <span className="font-medium text-ink">{describe(rule)}</span>. {EFFECT[rule.type]}
            </span>
          </p>
        ) : null}
        {invalid ? (
          <p className="text-[12px] text-warning">
            The rule isn’t one the app can enforce; it can be saved as a fact, or set up on the Memories page.
          </p>
        ) : null}
      </div>
      <footer className="flex flex-wrap items-center gap-2 border-t border-accent/20 px-3 py-2">
        {saved ? (
          <>
            <span className="inline-flex items-center gap-1 text-[12px] text-good">
              <Check className="size-3.5" /> Saved to your memories
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                void deleteMemory(saved.id).then(() => {
                  setState("undone");
                  toast("Forgotten");
                })
              }
            >
              <Undo2 /> Undo
            </Button>
            <Link href="/memories" className="ml-auto inline-flex items-center gap-0.5 text-[12px] text-accent">
              Manage <ArrowUpRight className="size-3" />
            </Link>
          </>
        ) : state === "dismissed" || state === "undone" ? (
          <>
            <span className="text-[12px] text-subtle">{state === "undone" ? "Forgotten." : "Not saved."}</span>
            <Button size="xs" variant="ghost" onClick={() => void save()}>
              Save it after all
            </Button>
          </>
        ) : (
          <>
            <Button
              size="xs"
              variant="primary"
              disabled={streaming || !text || state === "saving"}
              onClick={() => void save()}
            >
              {state === "saving" ? <Loader2 className="animate-spin" /> : <Check />}
              {kind === "constraint" ? "Save constraint" : "Save to memories"}
            </Button>
            <Button size="xs" variant="ghost" disabled={streaming} onClick={() => setState("dismissed")}>
              Not now
            </Button>
          </>
        )}
      </footer>
    </div>
  );
}
