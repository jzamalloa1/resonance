/**
 * Replays synthetic LangGraph stream events through the @ag-ui/langgraph adapter
 * — the stock `LangGraphAgent` and our `ResonanceAgent` side by side —
 * and checks the AG-UI events that come out. No network, no agent server, zero
 * API cost. Run it after every @ag-ui/langgraph bump: it says which of our
 * patches upstream has made redundant and which are still load-bearing.
 *
 *   npx tsx scripts/verify-adapter.ts
 */
import { EventType } from "@ag-ui/client";
import { EventSchemas } from "@ag-ui/core/schemas";
import { LangGraphAgent } from "@ag-ui/langgraph";
import { resumeMap } from "../src/lib/agent/interrupt-resume";
import { ResonanceAgent } from "../src/lib/agent/resonance-agent";

type Emitted = { type: string; toolCallName?: string | null; toolCallId?: string; delta?: string };

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};
const info = (msg: string) => console.log(`INFO — ${msg}`);

// biome-ignore lint/suspicious/noExplicitAny: drives the adapter's private fields
function harness(agent: any): Emitted[] {
  const out: Emitted[] = [];
  agent.activeRun = { id: "run-1", threadId: "t-1", hasFunctionStreaming: false, modelMadeToolCall: false, usage: [] };
  agent.subscriber = { next: (e: Emitted) => out.push(e), closed: false };
  agent.messagesInProcess = {};
  return out;
}

const chunk = (content: string, toolCallChunks: object[] = []) => ({
  event: "on_chat_model_stream",
  metadata: {},
  data: { chunk: { id: "ai-1", content, tool_call_chunks: toolCallChunks, response_metadata: {} } },
});

/** (a) The model writes a sentence, then calls a tool in the same response. */
const textThenTool = [
  chunk("Let me plan this first."),
  chunk("", [{ name: "write_todos", id: "call-1", args: "" }]),
  chunk("", [{ args: '{"todos": []}' }]),
  { event: "on_chat_model_end", metadata: {}, data: { output: {} } },
];

/** (b) A Command-returning tool (task, write_todos) ends without a streamed start. */
const namelessToolEnd = [
  {
    event: "on_tool_end",
    name: "task",
    metadata: {},
    data: {
      input: { description: "research x", subagent_type: "researcher" },
      output: { update: { messages: [{ type: "tool", tool_call_id: "call-9", content: "done", name: null }] } },
    },
  },
];

/** (b) The same, with the ToolMessage LangChain-serialized (0.0.46 reads these). */
const serializedToolEnd = [
  {
    event: "on_tool_end",
    name: "write_todos",
    metadata: {},
    data: {
      input: { todos: [] },
      output: { lc: 1, type: "constructor", kwargs: { type: "tool", tool_call_id: "call-10", content: "ok" } },
    },
  },
];

function replay(make: () => LangGraphAgent, events: object[]) {
  const agent = make();
  const out = harness(agent);
  for (const e of events) agent.handleSingleEvent(e);
  return out;
}

const stock = () => new LangGraphAgent({ deploymentUrl: "http://127.0.0.1:1", graphId: "resonance" });
const ours = () => new ResonanceAgent({ deploymentUrl: "http://127.0.0.1:1", graphId: "resonance" });

const startOf = (out: Emitted[], id: string) =>
  out.find((e) => e.type === EventType.TOOL_CALL_START && e.toolCallId === id);

// (a)
for (const [label, make] of [
  ["stock adapter", stock],
  ["ResonanceAgent", ours],
] as const) {
  const out = replay(make, textThenTool);
  const start = startOf(out, "call-1");
  const args = out.find((e) => e.type === EventType.TOOL_CALL_ARGS && e.toolCallId === "call-1");
  const textEnds = out.filter((e) => e.type === EventType.TEXT_MESSAGE_END).length;
  if (label === "stock adapter") {
    info(
      `(a) stock adapter ${start?.toolCallName === "write_todos" ? "now keeps" : "still drops"} a tool call that follows text`,
    );
  } else {
    check(
      start?.toolCallName === "write_todos",
      `(a) ${label}: tool call after text is emitted (TOOL_CALL_START write_todos)`,
    );
    check(!!args, `(a) ${label}: its arguments stream`);
    check(textEnds === 1, `(a) ${label}: the text message closes exactly once (got ${textEnds})`);
  }
}

// (b)
for (const [label, make] of [
  ["stock adapter", stock],
  ["ResonanceAgent", ours],
] as const) {
  const out = replay(make, namelessToolEnd);
  const start = startOf(out, "call-9");
  const serialized = startOf(replay(make, serializedToolEnd), "call-10");
  if (label === "stock adapter") {
    info(`(b) stock adapter names a Command tool's late start ${JSON.stringify(start?.toolCallName ?? null)}`);
    info(`(b) …and a serialized one ${JSON.stringify(serialized?.toolCallName ?? null)}`);
  } else {
    check(
      start?.toolCallName === "task",
      `(b) ${label}: late TOOL_CALL_START is named "task" (got ${JSON.stringify(start?.toolCallName)})`,
    );
    check(
      serialized?.toolCallName === "write_todos",
      `(b) ${label}: a serialized ToolMessage's late start is named too (got ${JSON.stringify(serialized?.toolCallName)})`,
    );
  }
}

// AG-UI 1.0 rejects a malformed required field outright, ending the run on
// screen — so everything our subclass emits must pass the protocol schema.
for (const [name, events] of [
  ["text then tool", textThenTool],
  ["nameless tool end", namelessToolEnd],
  ["serialized tool end", serializedToolEnd],
] as const) {
  const bad = replay(ours, events as object[])
    .map((e) => ({ e, r: EventSchemas.safeParse(e) }))
    .filter(({ r }) => !r.success);
  check(
    bad.length === 0,
    `AG-UI 1.0 schema accepts every event from "${name}"${bad.length ? `: ${bad.map(({ e }) => e.type).join(", ")}` : ""}`,
  );
}

// Standard interrupt path: one answer per open interrupt, as LangGraph's resume
// map ({interrupt_id: value}) — not the adapter's `__agui_resume_map__` wrapper,
// which a plain LangGraph server can't read.
{
  const open = [
    { id: "int-a", metadata: { langgraph: { raw: { action_requests: [{}, {}] } } } },
    { id: "int-b", metadata: { langgraph: { raw: { action_requests: [{}] } } } },
  ];
  const map = resumeMap(
    [
      { interruptId: "int-a", status: "cancelled" },
      { interruptId: "int-b", status: "resolved", payload: { decisions: [{ type: "approve" }] } },
    ],
    open,
  ) as Record<string, { decisions: { type: string }[] }>;
  check(Object.keys(map).join() === "int-a,int-b", "resume map is keyed by interrupt id");
  check(map["int-b"].decisions[0].type === "approve", "a resolved answer passes through");
  check(
    map["int-a"].decisions.length === 2 && map["int-a"].decisions.every((d) => d.type === "reject"),
    "a cancelled one rejects every action in its request",
  );
  const agent = ours() as unknown as { buildCommandResumeFromAgui: (e: unknown, c: unknown) => unknown };
  const built = agent.buildCommandResumeFromAgui([{ interruptId: "int-b", status: "resolved", payload: { ok: 1 } }], {
    openInterrupts: open,
  });
  check(
    JSON.stringify(built) === JSON.stringify({ "int-b": { ok: 1 } }),
    "ResonanceAgent builds the resume map, not __agui_resume_map__",
  );
}

// Run Theater progress: a LangGraph custom event (adispatch_custom_event in a
// tool) leaves the adapter as an AG-UI CUSTOM event with its name and payload.
{
  const progress = { lane: "call-7", step: "Part D", pct: 58, detail: "page 7/12" };
  const out = replay(ours, [
    {
      event: "on_custom_event",
      name: "resonance.progress",
      metadata: { langgraph_checkpoint_ns: "tools:abc|tools:def" },
      data: progress,
    },
  ]) as (Emitted & { name?: string; value?: unknown })[];
  const custom = out.find((e) => e.type === "CUSTOM");
  check(custom?.name === "resonance.progress", "a custom event is forwarded as CUSTOM with its name");
  check(JSON.stringify(custom?.value) === JSON.stringify(progress), "…and its payload intact");
}

// Everything as `context` (§6.7), tested through a clone: the runtime runs
// per-request copies built with Object.create(prototype).
{
  const agent = (ours() as unknown as { clone: () => unknown }).clone() as {
    activeRun: unknown;
    headers: Record<string, string>;
    shapePayloadConfig: (c: unknown) => { config?: Record<string, unknown>; context?: Record<string, unknown> };
  };
  agent.activeRun = { schemaKeys: { context: [] } };
  agent.headers = {
    "x-resonance-user": "u-42",
    "x-resonance-depth": "quick",
    "x-llm-provider": "openai",
    authorization: "secret",
  };
  const shaped = agent.shapePayloadConfig({
    recursion_limit: 50,
    configurable: { resonance: { user_id: "spoofed" }, other: 1 },
  });
  const block = shaped.context?.resonance as Record<string, unknown> | undefined;
  check(
    !("configurable" in (shaped.config ?? {})),
    "no configurable is sent (langgraph-api refuses it beside context)",
  );
  check(shaped.config?.recursion_limit === 50, "non-configurable config keys pass through");
  check(
    block?.user_id === "u-42" && block?.depth === "quick" && block?.provider === "openai",
    "the run block comes from the stamped headers",
  );
  const forwarded = shaped.context?.copilotkit_forwarded_headers as Record<string, string>;
  check(
    forwarded["x-resonance-user"] === "u-42" && !("authorization" in forwarded),
    "only x- headers are forwarded, as context",
  );
}

// Regenerate / edit: the browser's rewind request forks from the user
// message's checkpoint, and its marker never reaches the LangGraph run request.
async function rewindChecks() {
  const agent = ours() as unknown as Record<string, unknown> & {
    activeRun: unknown;
    prepareStream: (input: unknown, mode: unknown) => Promise<unknown>;
  };
  let captured: { forwardedProps?: Record<string, unknown>; messageCheckpoint?: unknown } | undefined;
  agent.getAssistant = async () => ({ assistant_id: "a" });
  agent.getOrCreateThread = async (id: string) => ({ thread_id: id });
  agent.getSchemaKeys = async () => ({});
  agent.prepareRegenerateStream = async (input: typeof captured) => {
    captured = input;
    return { streamResponse: null, state: {}, streamMode: [] };
  };
  agent.activeRun = { id: "r", threadId: "t", hasFunctionStreaming: false, modelMadeToolCall: false, usage: [] };
  await agent.prepareStream(
    {
      threadId: "t-1",
      runId: "r",
      messages: [],
      tools: [],
      context: [],
      state: {},
      forwardedProps: { resonanceRewind: { messageId: "u-1", content: "edited" }, keep: 1 },
    },
    ["events"],
  );
  check(
    JSON.stringify(captured?.messageCheckpoint) === JSON.stringify({ id: "u-1", type: "human", content: "edited" }),
    "rewind forks from the user message, with its new text",
  );
  check(
    captured?.forwardedProps?.resonanceRewind === undefined && captured?.forwardedProps?.keep === 1,
    "the rewind marker is stripped before the run request",
  );
  await checkpointChecks();
}

/**
 * Finding a rewind's fork point on a server like langgraph-api 0.19's Go core:
 * `getHistory({ checkpoint })` answers with the newest state only, `before`
 * pages back. u2 joins at k3; every later checkpoint (k4 … k45, a long run)
 * already holds the reply to it, so the fork point is k2.
 */
async function checkpointChecks() {
  const msgs = (ids: string[]) => ids.map((id) => ({ id, type: id.startsWith("u") ? "human" : "ai", content: id }));
  const newestFirst = Array.from({ length: 46 }, (_, i) => ({
    checkpoint: { checkpoint_id: `k${i}`, checkpoint_ns: "" },
    parent_checkpoint: i ? { checkpoint_id: `k${i - 1}`, checkpoint_ns: "" } : null,
    values: { messages: msgs(["u1", "a1", "u2", "a2"].slice(0, Math.min(i, 4))), todos: [i] },
  })).reverse();
  const fake = (calls: { n: number }) => ({
    threads: {
      getHistory: async (
        _t: string,
        o: { limit?: number; before?: { configurable: { checkpoint_id: string } }; checkpoint?: unknown } = {},
      ) => {
        if (++calls.n > 200) throw new Error("walked 200 pages");
        if (o.checkpoint) return newestFirst.slice(0, 1);
        const from = o.before
          ? newestFirst.findIndex((s) => s.checkpoint.checkpoint_id === o.before?.configurable.checkpoint_id) + 1
          : 0;
        return newestFirst.slice(from, from + (o.limit ?? 10));
      },
    },
  });
  type Finder = {
    client: unknown;
    getCheckpointByMessage: (
      m: string,
      t: string,
    ) => Promise<{ checkpoint: { checkpoint_id: string }; values: Record<string, unknown> }>;
  };
  const stockAgent = stock() as unknown as Finder;
  const stockCalls = { n: 0 };
  stockAgent.client = fake(stockCalls);
  const stockResult = await stockAgent.getCheckpointByMessage("u2", "t").then(
    (s) => s.checkpoint.checkpoint_id,
    (e: Error) => e.message,
  );
  info(`stock adapter's fork lookup on such a server: ${stockResult} (${stockCalls.n} history calls)`);
  const oursAgent = ours() as unknown as Finder;
  const ourCalls = { n: 0 };
  oursAgent.client = fake(ourCalls);
  const found = await oursAgent.getCheckpointByMessage("u2", "t");
  check(
    found.checkpoint.checkpoint_id === "k2" &&
      (found.values.messages as unknown[]).length === 2 &&
      JSON.stringify(found.values.todos) === "[3]",
    `ResonanceAgent forks a rewind from the checkpoint before the message (got ${found.checkpoint.checkpoint_id}, ${ourCalls.n} calls)`,
  );
  await oursAgent.getCheckpointByMessage("missing", "t").then(
    () => check(false, "an unknown message is refused"),
    (e: Error) =>
      check(e.message === "Message not found" && ourCalls.n < 20, "an unknown message is refused, in bounded calls"),
  );
}

void rewindChecks().then(() => {
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
  process.exit(failures.length ? 1 : 0);
});
