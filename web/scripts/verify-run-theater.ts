/**
 * Zero-cost checks for the Run Theater's derivations, on a synthetic run:
 * the lead plans, delegates to two subagents in parallel (one finished, one
 * still working, tagged the way SubagentTracker tags them), runs code, and
 * thinks out loud. Lanes, plan, reasoning, the graph and the cost summary
 * must all read it correctly.
 *
 *   npm run verify:run-theater
 */
import type { Message } from "@ag-ui/core";
import { readUsage, summarize } from "../src/lib/agent/pricing";
import { type Job, jobState, jobTitle, readJobNotice } from "../src/lib/jobs/read";
import { applyConsoleEvent, type ConsoleCommand, commandsFromMessages, mergeConsole } from "../src/lib/run/console";
import { lastQuestion, leadCalls, readReasoning, readTodos } from "../src/lib/run/derive";
import { buildGraph } from "../src/lib/run/graph";
import { deriveLanes, isSubagentMessage, withoutSubagentRows } from "../src/lib/run/lanes";
import { lineage } from "../src/lib/run/lineage";
import { describeStep, todosUpTo, turnsOf } from "../src/lib/run/replay";
import { summarizeResult } from "../src/lib/run/tools";
import { groupFiles, mergeWorkspace } from "../src/lib/run/workspace";

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};

const call = (id: string, name: string, args: object) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const messages = [
  { id: "u1", role: "user", content: "Where else should I focus my patient outreach?" },
  { id: "r1", role: "reasoning", content: "Start with burden, then prescribers, then access." },
  {
    id: "a1",
    role: "assistant",
    content: "",
    toolCalls: [
      call("todo-1", "write_todos", { todos: [] }),
      call("task-epi", "task", { subagent_type: "epidemiologist", description: "Burden by ZCTA" }),
      call("task-hcp", "task", { subagent_type: "hcp-scout", description: "Untapped prescribers" }),
    ],
  },
  { id: "t-todo", role: "tool", toolCallId: "todo-1", content: "ok" },
  // The epidemiologist's own work, tagged with its task id.
  {
    id: "subagent:e1",
    role: "assistant",
    content: "",
    subagentRunId: "task-epi",
    toolCalls: [call("e-ex", "execute", { command: "python burden.py" })],
  },
  { id: "t-e-ex", role: "tool", toolCallId: "e-ex", content: "wrote /workspace/out/burden.parquet" },
  {
    id: "subagent:e2",
    role: "assistant",
    content: "",
    subagentRunId: "task-epi",
    toolCalls: [call("e-w", "write_file", { file_path: "/workspace/out/notes.md", content: "x" })],
  },
  { id: "t-e-w", role: "tool", toolCallId: "e-w", content: "ok" },
  { id: "t-epi", role: "tool", toolCallId: "task-epi", content: "Burden is highest in the Rio Grande Valley." },
  // The scout is mid-flight: one call answered, one open.
  {
    id: "subagent:h1",
    role: "assistant",
    content: "",
    subagentRunId: "task-hcp",
    toolCalls: [call("h-r", "read_file", { file_path: "/workspace/data/partd.csv" })],
  },
  { id: "t-h-r", role: "tool", toolCallId: "h-r", content: "…" },
  {
    id: "subagent:h2",
    role: "assistant",
    content: "",
    subagentRunId: "task-hcp",
    toolCalls: [call("h-ex", "execute", { command: "python scout.py" })],
  },
] as unknown as Message[];

const lanes = deriveLanes(messages);
const epi = lanes.find((l) => l.taskId === "task-epi");
const hcp = lanes.find((l) => l.taskId === "task-hcp");
check(lanes.length === 2, "one lane per delegation");
check(epi?.status === "done" && epi.result?.startsWith("Burden") === true, "a returned task is done, with its answer");
check(epi?.files.join() === "/workspace/out/notes.md", "files a subagent wrote are listed on its lane");
check(
  hcp?.status === "working" && hcp.steps.length === 2 && hcp.steps.filter((s) => s.done).length === 1,
  "a running lane shows its steps, done and open",
);
check(
  epi?.subagentType === "epidemiologist" && hcp?.description === "Untapped prescribers",
  "lanes carry type and task",
);

const chat = withoutSubagentRows(messages);
check(
  !chat.some(isSubagentMessage) && !chat.some((m) => (m as { toolCallId?: string }).toolCallId === "e-ex"),
  "subagent rows stay out of the chat",
);
check(
  chat.some((m) => (m as { toolCallId?: string }).toolCallId === "task-epi"),
  "the lead's own task results stay in the chat",
);

const todos = readTodos({
  todos: [
    { content: "Burden", status: "completed" },
    { content: "Prescribers", status: "in_progress" },
    { content: "x", status: "weird" },
    { nope: 1 },
  ],
});
check(todos.length === 3 && todos[2].status === "pending", "the plan reads todos and tolerates bad entries");
check(
  readReasoning(messages)
    .map((r) => r.id)
    .join() === "r1",
  "reasoning notes are read in order",
);
check(lastQuestion(messages).startsWith("Where else"), "the graph's root is the latest question");

const calls = leadCalls(messages, isSubagentMessage);
const { nodes, edges } = buildGraph(lastQuestion(messages), true, calls, lanes);
const ids = new Set(nodes.map((n) => n.id));
check(
  ids.has("q") && ids.has("lead") && ids.has("agent-task-epi") && ids.has("agent-task-hcp"),
  "graph: question, lead and both subagents",
);
check(
  ids.has("lead-tool-write_todos") && !ids.has("lead-tool-task"),
  "graph: the lead's own tools, delegations drawn as agents",
);
check(
  ids.has("sandbox") && edges.some((e) => e.target === "sandbox" && e.animated),
  "graph: code ran in the sandbox, live while a call is open",
);
check(
  edges.every((e) => ids.has(e.source) && ids.has(e.target)),
  "graph: every edge joins two drawn nodes",
);
check(nodes.find((n) => n.id === "agent-task-hcp")?.data.status === "running", "graph: the working subagent pulses");

const usage = summarize(
  readUsage({
    resonanceUsage: [
      {
        model: "claude-opus-5-5",
        provider: "anthropic",
        role: "lead",
        input: 10_000,
        output: 500,
        cacheRead: 8_000,
        cacheWrite5m: 0,
        cacheWrite1h: 0,
        at: 1,
      },
      {
        model: "claude-sonnet-5-5",
        provider: "anthropic",
        role: "subagent",
        input: 4_000,
        output: 200,
        cacheRead: 0,
        cacheWrite5m: 0,
        cacheWrite1h: 0,
        at: 2,
      },
      {
        model: "mystery-model",
        provider: "x",
        role: "cheap",
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite5m: 0,
        cacheWrite1h: 0,
        at: 3,
      },
    ],
  }),
);
check(
  usage.calls === 3 && usage.unpriced === 1 && usage.cost > 0,
  "cost: priced calls add up, unknown models are counted apart",
);
check(
  usage.currentContext === 10_500 && usage.leadModel === "claude-opus-5-5",
  "cost: the lead's context is its last call",
);

// Workspace: live events and state merge like the agent's reducer.
const exact = { size: 10, mtime: 100, by: { agent: "hcp-scout", tool: "fetch_prescribers", exact: true } };
const windowClaim = { size: 10, mtime: 100, by: { agent: "epidemiologist", tool: "execute" } };
let ws = mergeWorkspace(undefined, { sandbox: "box", files: { "/workspace/data/public/p.csv": exact } });
ws = mergeWorkspace(ws, { files: { "/workspace/data/public/p.csv": windowClaim } });
check(
  ws.files["/workspace/data/public/p.csv"].by?.agent === "hcp-scout" && ws.sandbox === "box",
  "workspace: an exact claim beats a time-window claim on the same file",
);
ws = mergeWorkspace(ws, {
  files: {
    "/workspace/out/score.csv": { size: 3, mtime: 120 },
    "/workspace/attachments/notes.pdf": { size: 9, mtime: 90 },
  },
});
ws = mergeWorkspace(ws, { files: { "/workspace/out/score.csv": { removed: true, size: 0, mtime: 130 } } });
const folders = groupFiles(ws).map((g) => g.folder);
check(
  !ws.files["/workspace/out/score.csv"] && folders.join(",") === "attachments,data/public",
  "workspace: removals apply; folders sort uploads first",
);

// Console: live events stream; history fills in the rest.
let log: ConsoleCommand[] = [];
log = applyConsoleEvent(log, {
  id: "c1",
  call: "x1",
  kind: "start",
  command: "python3 fit.py",
  label: "outcomes-analyst",
  at: 1,
});
log = applyConsoleEvent(log, { id: "c1", kind: "out", stream: "stdout", text: "fold 1\n", at: 2 });
log = applyConsoleEvent(log, { id: "c1", kind: "out", stream: "stderr", text: "warning\n", at: 3 });
log = applyConsoleEvent(log, { id: "c1", kind: "end", exit_code: 0, at: 4 });
check(
  log[0].out.length === 2 && log[0].exitCode === 0 && log[0].end === 4,
  "console: a trusted script's streamed output and exit code",
);
const executeRun = [
  { id: "a9", role: "assistant", content: "", toolCalls: [call("x2", "execute", { command: "ls /workspace" })] },
  { id: "t9", role: "tool", toolCallId: "x2", content: "out\n\n[Command failed with exit code 2]" },
] as unknown as Message[];
const history = commandsFromMessages(executeRun, () => "epidemiologist");
check(
  history[0].exitCode === 2 && history[0].out[0].text === "out\n" && history[0].label === "epidemiologist",
  "console: an execute call is rebuilt from history, status line stripped",
);
check(mergeConsole(log, history).length === 2, "console: live and history merge without duplicates");
check(
  summarizeResult("fetch_prescribers", JSON.stringify({ prescribers: 14695, files: ["/a/x.csv", "/a/y.csv"] })) ===
    `${(14695).toLocaleString()} prescribers → y.csv`,
  "tool cards: a fetch result reads as rows and file",
);

// "How this was made": a chart the lead drew from a file the epidemiologist's command wrote.
const drawn = [
  ...messages,
  {
    id: "a2",
    role: "assistant",
    content: "",
    toolCalls: [call("chart-1", "render_chart", { path: "/workspace/out/burden.parquet", spec: { kind: "bar" } })],
  },
] as unknown as Message[];
const chain = lineage(
  { path: "/workspace/out/burden.parquet", call: "chart-1" },
  drawn,
  deriveLanes(drawn),
  { sandbox: "box", files: { "/workspace/out/burden.parquet": { size: 2048, mtime: 1, by: { call: "e-ex" } } } },
  [{ id: "x", call: "e-ex", command: "python burden.py", start: 0, end: 1, exitCode: 0, out: [] }],
);
check(
  chain.map((s) => s.kind).join(">") === "question>delegation>command>file>call" &&
    chain[0].label.startsWith("Where else") &&
    chain[2].label === "python burden.py" &&
    chain[2].by === "Epidemiologist" &&
    chain[3].detail === "2.0 KB",
  "lineage: question, delegation, the command that wrote the file, the file, the chart",
);
check(
  lineage({ path: "/x.csv", call: "missing" }, [], [], { sandbox: null, files: {} }, [])
    .map((s) => s.kind)
    .join() === "file",
  "lineage: a call this conversation doesn't hold leaves just the file",
);

// Replay: turns split at the user's questions (not job notifications); the plan as it stood.
const replayed = [
  ...drawn,
  { id: "n1", role: "user", content: [{ type: "text", text: "<task-notification>…" }] },
  { id: "u2", role: "user", content: "And Florida?" },
  {
    id: "a3",
    role: "assistant",
    content: "",
    toolCalls: [call("todo-2", "write_todos", { todos: [{ content: "Scan FL", status: "in_progress" }] })],
  },
] as unknown as Message[];
const turns = turnsOf(replayed);
check(
  turns.length === 2 && turns[0].end === drawn.length + 1 && turns[1].question === "And Florida?",
  "replay: a turn per question, a job's notification inside the turn",
);
check(
  todosUpTo(replayed)[0]?.content === "Scan FL" && todosUpTo(replayed.slice(0, 3)).length === 0,
  "replay: the plan is the last write_todos up to the point",
);
check(
  describeStep(replayed, 2) === "Resonance: Plan, asked the Epidemiologist, asked the HCP Scout" &&
    describeStep(replayed, 4).startsWith("Epidemiologist:"),
  `replay: steps say who did what (${describeStep(replayed, 2)} / ${describeStep(replayed, 4)})`,
);

// Background jobs: notifications show as chips, scans are named by their state.
const notice = readJobNotice([
  { type: "text", text: "An async subagent task you started has an update.\n" },
  {
    type: "text",
    text: "<task-notification>\n<task-id>job-1</task-id>\n<agent-name>region-scanner</agent-name>\n<status>success</status>\n",
  },
]);
check(
  notice?.taskId === "job-1" && notice.status === "success" && readJobNotice("Scan Florida, please") === null,
  "jobs: a task notification is read, the user's words are not",
);
const scan: Job = {
  id: "job-1",
  agent: "region-scanner",
  status: "running",
  task: "Scan GA like TX.",
  createdAt: null,
  updatedAt: null,
  steps: [],
  progress: [],
  result: null,
};
check(
  jobState(scan) === "GA" &&
    jobTitle({ ...scan, steps: [{ id: "c", name: "scan_region", args: "LA · like TX", status: "done" }] }) ===
      "Louisiana scan" &&
    jobTitle({ ...scan, agent: "general-purpose", task: "Summarize" }) === "general purpose",
  "jobs: a scan is named for its state, from its call before its task",
);

console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
