import type { RunAgentInput } from "@ag-ui/client";
import { LangGraphAgent, type LangGraphAgentConfig } from "@ag-ui/langgraph";
import { Observable } from "rxjs";
import { toLangChainContent } from "./attachments";
import { addressResume, type PendingInterrupt, resumeMap } from "./interrupt-resume";
import { CONTEXT_KEY, type Depth, headerValue, runContextFromHeaders, USER_HEADER } from "./run-context";
import { SubagentTracker, withoutReasoningMessages, withoutSubagentMessages } from "./subagent-tracker";
import { takeUsageFromInput, UsageTracker } from "./usage-tracker";

/**
 * `LangGraphAgent` for the Resonance graph, carrying the playbook's adapter
 * patches for @ag-ui/langgraph 0.0.46 (MDA-COPILOTKIT-PLAYBOOK §6):
 *
 * - **Command tools' late starts get a name** (§6.1). A tool call whose streamed
 *   start never arrived is announced from `on_tool_end`, named from its
 *   ToolMessage — which `write_todos` and `task` build without a name, so
 *   `toolCallName: null` goes out and AG-UI 1.0 ends the run on screen.
 * - **Subagent work survives snapshots** (§6.3): tagged on the way out, stripped
 *   from the next run's input (subagent-tracker.ts).
 * - **Usage per model call** from RAW events (§6.4, usage-tracker.ts).
 * - **Keyed resume** for several pending interrupts (§6.5, interrupt-resume.ts).
 * - **Rewind** from a user message (§6.6), finding its checkpoint with
 *   `before` pages (the adapter's walk never ends on langgraph-api 0.19's Go core).
 * - **Everything as `context`** (§6.7, `shapePayloadConfig` below), with the
 *   user's memories added server-side (`hooks.memories`).
 *
 * `hooks` come from the route (server code this class must not import, so the
 * adapter checks can run it outside Next): the user's memories for the run's
 * context, and an observer that sees every event of every run (the run log,
 * tool-call audit rows, cost).
 *
 * `npx tsx scripts/verify-adapter.ts` replays the cases through the stock
 * adapter and this class; run it on every @ag-ui/langgraph bump and drop a
 * patch once the stock adapter passes.
 */
export interface RunMeta {
  userId: string;
  threadId: string;
  depth: Depth;
  provider?: string;
  /** Messages the run started with: anything else in a snapshot is the run's. */
  inputIds: Set<string>;
}

export interface RunObserver {
  event(event: { type: string; [key: string]: unknown }): void;
  /** The stream ended without RUN_FINISHED or RUN_ERROR (stopped, dropped). */
  end(): void;
}

export interface ResonanceHooks {
  /** The user's enabled memories, as the run context carries them. */
  memories?: (userId: string) => unknown[];
  observe?: (meta: RunMeta) => RunObserver | undefined;
}

export type ResonanceAgentConfig = LangGraphAgentConfig & { hooks?: ResonanceHooks };

/** A rewind looks back at most HISTORY_PAGES × HISTORY_PAGE checkpoints. */
const HISTORY_PAGE = 20;
const HISTORY_PAGES = 100;

export class ResonanceAgent extends LangGraphAgent {
  // biome-ignore lint/complexity/noUselessConstructor: widens the accepted config to carry `hooks`
  constructor(config: ResonanceAgentConfig) {
    super(config);
  }

  get hooks(): ResonanceHooks {
    return (this.config as ResonanceAgentConfig).hooks ?? {};
  }

  override run(input: RunAgentInput): ReturnType<LangGraphAgent["run"]> {
    const tracker = new SubagentTracker(input.messages);
    const { input: cleaned, previous } = takeUsageFromInput(withoutReasoningMessages(withoutSubagentMessages(input)));
    const usage = new UsageTracker(previous);
    const block = runContextFromHeaders(this.headers);
    const observer =
      block && input.threadId
        ? this.hooks.observe?.({
            userId: block.userId,
            threadId: input.threadId,
            depth: block.depth,
            provider: block.provider,
            inputIds: new Set(input.messages.map((m) => m.id)),
          })
        : undefined;
    const source = super.run(cleaned);
    return new Observable((subscriber) => {
      const sub = source.subscribe({
        next: (event) => {
          for (const out of usage.process(tracker.process(event))) {
            observer?.event(out as never);
            subscriber.next(out);
          }
        },
        error: (err) => {
          observer?.end();
          subscriber.error(err);
        },
        complete: () => {
          observer?.end();
          subscriber.complete();
        },
      });
      return () => {
        observer?.end();
        sub.unsubscribe();
      };
    });
  }

  /** Stamps the owner on every thread this agent creates on the agent server. */
  override createThread(payload?: Parameters<LangGraphAgent["createThread"]>[0]) {
    const userId = headerValue(this.headers, USER_HEADER);
    return super.createThread({
      ...payload,
      metadata: { ...(payload?.metadata ?? {}), ...(userId ? { user_id: userId } : {}) },
    });
  }

  /**
   * A bare `forwardedProps.command.resume` is refused while several interrupts
   * are pending; address it to the interrupt the card showed.
   */
  override async prepareStream(...args: Parameters<LangGraphAgent["prepareStream"]>) {
    const [input, streamMode] = args;
    const rewind = rewindRequest(input.forwardedProps);
    if (rewind && input.threadId) return this.rewind(input, streamMode, rewind);
    const command = input.forwardedProps?.command;
    if (command?.resume !== undefined && !input.resume?.length && input.threadId) {
      const state = await this.client.threads.getState(input.threadId).catch(() => undefined);
      const pending = (state?.tasks ?? []).flatMap((t) => t.interrupts ?? []) as PendingInterrupt[];
      const resume = addressResume(command.resume, command.interruptEvent, pending);
      if (resume !== command.resume) {
        return super.prepareStream(
          { ...input, forwardedProps: { ...input.forwardedProps, command: { ...command, resume } } },
          streamMode,
        );
      }
    }
    return super.prepareStream(input, streamMode);
  }

  /**
   * Regenerate / edit: re-run from one of the user's messages. The adapter can
   * fork from the checkpoint before a message but only does so on its own for a
   * message the thread doesn't hold, so it is asked for explicitly. The marker
   * is removed first: the adapter spreads forwardedProps into the run request.
   */
  private async rewind(
    input: Parameters<LangGraphAgent["prepareStream"]>[0],
    streamMode: Parameters<LangGraphAgent["prepareStream"]>[1],
    { messageId, content }: Rewind,
  ) {
    const { resonanceRewind: _drop, ...forwardedProps } = input.forwardedProps ?? {};
    void _drop;
    this.assistant ||= await this.getAssistant();
    const thread = await this.getOrCreateThread(input.threadId as string);
    if (this.activeRun) {
      this.activeRun.threadId = thread.thread_id;
      this.activeRun.schemaKeys ??= await this.getSchemaKeys();
    }
    // LangChain blocks as plain objects; the adapter only passes them through.
    const lcContent = toLangChainContent(content) as string;
    try {
      return await this.prepareRegenerateStream(
        {
          ...input,
          forwardedProps,
          threadId: thread.thread_id,
          messageCheckpoint: { id: messageId, type: "human", content: lcContent },
        },
        streamMode,
      );
    } catch (err) {
      if (err instanceof Error && /Message not found/.test(err.message)) {
        throw new Error(
          "This conversation can't be rewound: its earlier turns are no longer on the agent server (it was restarted or rebuilt). Ask again as a new message.",
        );
      }
      throw err;
    }
  }

  /**
   * Where a rewind forks: the checkpoint just before `messageId` joined the
   * thread. The adapter walks back with `getHistory({ checkpoint })`, which
   * langgraph-api's Go core (0.19–0.21, `mda dev` 0.10.5–0.11.1) ignores, answering with the
   * newest state: the walk never ends, and this server asked the agent server
   * for history about five times a second until it restarted. This pages back
   * with `before`, stops once a page reaches past the message, and gives up
   * after `HISTORY_PAGES` pages.
   */
  override async getCheckpointByMessage(
    ...[messageId, threadId]: Parameters<LangGraphAgent["getCheckpointByMessage"]>
  ): ReturnType<LangGraphAgent["getCheckpointByMessage"]> {
    type State = Awaited<ReturnType<LangGraphAgent["getCheckpointByMessage"]>>;
    const holds = (state: State | undefined) =>
      ((state?.values as { messages?: { id?: string }[] } | undefined)?.messages ?? []).some((m) => m.id === messageId);
    const newestFirst: State[] = [];
    let before: string | undefined;
    for (let page = 0; page < HISTORY_PAGES; page++) {
      const batch = (await this.client.threads.getHistory(threadId, {
        limit: HISTORY_PAGE,
        ...(before ? { before: { configurable: { checkpoint_id: before } } } : {}),
      })) as State[];
      newestFirst.push(...batch);
      const oldest = batch.at(-1);
      before = oldest?.checkpoint?.checkpoint_id ?? undefined;
      if (batch.length < HISTORY_PAGE || !before || !holds(oldest)) break;
    }
    const oldestFirst = newestFirst.reverse();
    const at = oldestFirst.findIndex(holds);
    if (at < 0) throw new Error("Message not found");
    const { messages: _messages, ...values } = oldestFirst[at].values as Record<string, unknown>;
    void _messages;
    const selected = oldestFirst[at - 1] ?? { ...oldestFirst[at], values: {} };
    return { ...selected, values: { ...(selected.values as Record<string, unknown>), ...values } } as State;
  }

  /** Standard interrupt path: one answer per open interrupt, keyed by id. */
  protected override buildCommandResumeFromAgui(
    ...[entries, ctx]: Parameters<LangGraphAgent["buildCommandResumeFromAgui"]>
  ) {
    return resumeMap(entries, ctx.openInterrupts);
  }

  // biome-ignore lint/suspicious/noExplicitAny: matches the base signature
  override handleSingleEvent(event: any): void {
    if (event && !Array.isArray(event) && event.event === "on_tool_end") nameAnonymousToolMessages(event);
    super.handleSingleEvent(event);
  }
}

/**
 * Everything as `context`, nothing as `configurable` (§6.7): langgraph-api
 * refuses a run carrying both, and the factory entrypoint sees only `context`.
 * The forwarded `x-` headers move into context; given only `context`, the
 * server copies it into `configurable` for `get_config()` readers. Our block
 * is built from the route-stamped headers and replaces anything else under the
 * key. `shapePayloadConfig` is private in the adapter's types, and `clone()`
 * builds per-request copies with `Object.create(prototype)`, so it is patched
 * on the prototype.
 */
type Shaped = {
  config?: Record<string, unknown> & { configurable?: Record<string, unknown> };
  context?: Record<string, unknown>;
};
const baseShape = (LangGraphAgent.prototype as unknown as { shapePayloadConfig: (c: unknown) => Shaped })
  .shapePayloadConfig;

function shapeAsContext(this: ResonanceAgent, config: unknown): Shaped {
  const shaped = baseShape.call(this, config);
  const { configurable, ...rest } = shaped.config ?? {};
  const forwarded = (configurable?.copilotkit_forwarded_headers ?? {}) as Record<string, string>;
  const block = runContextFromHeaders(forwarded);
  return {
    // Other configurable keys could only come from the browser: dropped.
    config: Object.keys(rest).length ? rest : undefined,
    context: {
      ...(shaped.context ?? {}),
      copilotkit_forwarded_headers: forwarded,
      [CONTEXT_KEY]: block
        ? {
            user_id: block.userId,
            depth: block.depth,
            provider: block.provider,
            memories: this.hooks.memories?.(block.userId) ?? [],
          }
        : {},
    },
  };
}

Object.defineProperty(ResonanceAgent.prototype, "shapePayloadConfig", {
  value: shapeAsContext,
  writable: true,
  configurable: true,
});

// biome-ignore lint/suspicious/noExplicitAny: a raw LangGraph stream event
function nameAnonymousToolMessages(event: any) {
  const toolName: unknown = event.name;
  const raw = event.data?.output;
  // 0.0.46 also takes a LangChain-serialized ToolMessage, reading its kwargs.
  const output = raw?.lc && raw?.kwargs ? raw.kwargs : raw;
  if (typeof toolName !== "string" || !output || typeof output !== "object") return;
  const candidates = output.tool_call_id ? [output] : (output.update?.messages ?? []);
  for (const message of candidates) {
    if (message?.type === "tool" || message?.tool_call_id) message.name ??= toolName;
  }
}

/** The question to re-run from: plain text, or content parts when it carries files. */
type Rewind = { messageId: string; content: Parameters<typeof toLangChainContent>[0] };

function rewindRequest(forwardedProps: unknown): Rewind | undefined {
  const r = (forwardedProps as { resonanceRewind?: { messageId?: unknown; content?: unknown } } | undefined)
    ?.resonanceRewind;
  return r && typeof r.messageId === "string" && (typeof r.content === "string" || Array.isArray(r.content))
    ? { messageId: r.messageId, content: r.content as Rewind["content"] }
    : undefined;
}
