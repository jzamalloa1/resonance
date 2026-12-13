/**
 * Zero-cost checks for the CopilotKit route's guard rails, on a throwaway
 * database: the path classifier matches the runtime's router, thread claims
 * give a thread to its first user and refuse everyone else, the internal
 * API (the agent's way into the data room) wants the token and a user,
 * artifacts (map layers, charts) are stored for one user and read back only
 * by them, dashboards keep every version, refuse a stale edit and only
 * hold their user's charts, memories and ratings stay with their user (a
 * rating finds the trace of the run that made the reply), the run log
 * records trace ids, messages and tool calls, exports (the target list)
 * download only for their user and are audited, reports keep every version,
 * refuse a stale edit and only show their user's artifacts, the print pass
 * opens one report for five minutes, and the audit log filters by family.
 *
 *   npm run verify:routes
 *
 * Runs with the react-server condition so `server-only` imports resolve.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "resonance-verify-"));
process.env.RESONANCE_DB = path.join(dir, "verify.sqlite");
process.env.RESONANCE_ARTIFACTS = path.join(dir, "artifacts");
process.env.RESONANCE_EXPORTS = path.join(dir, "exports");
process.env.RESONANCE_BROWSER = path.join(dir, "browser");

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};

async function main() {
  const { classifyRuntimePath } = await import("../src/lib/server/runtime-routes");
  const base = "/api/copilotkit";
  const cases: [string, string, string?][] = [
    [`${base}/info`, "info"],
    [`${base}/agent/resonance/run`, "run"],
    [`${base}/agent/resonance/connect`, "connect"],
    [`${base}/agent/resonance/suggest`, "suggest"],
    [`${base}/agent/resonance/stop/t-1`, "stop", "t-1"],
    [`${base}/threads`, "threads"],
    [`${base}/threads/t-2`, "threads", "t-2"],
    [`${base}/threads/t-3/messages`, "threads", "t-3"],
    [`${base}/threads/clear`, "threads"],
    [`${base}/threads/subscribe`, "threads"],
    [`${base}/memories/m-1`, "memories"],
    [`${base}/annotate`, "annotate"],
    [`${base}/cpk-debug-events`, "debug"],
    [`${base}/trajectory/x/connect`, "trajectory"],
    // The runtime matches by last segments only, so prefixes don't hide a route.
    [`${base}/anything/agent/resonance/stop/t-4`, "stop", "t-4"],
    [`${base}/agent/resonance/stop/a%2Fb`, "stop", "a/b"],
    [`${base}/whatever`, "unknown"],
  ];
  for (const [p, kind, threadId] of cases) {
    const got = classifyRuntimePath(p) as { kind: string; threadId?: string };
    check(
      got.kind === kind && (threadId === undefined || got.threadId === threadId),
      `${p} → ${kind}${threadId ? ` (${threadId})` : ""}`,
    );
  }

  const { db } = await import("../src/lib/server/db");
  const { user } = await import("../src/lib/server/db/schema");
  const threads = await import("../src/lib/server/threads");
  const now = new Date();
  for (const id of ["u-a", "u-b"]) {
    db()
      .insert(user)
      .values({ id, name: id, email: `${id}@example.com`, createdAt: now, updatedAt: now })
      .run();
  }
  const init = { title: "  Where   else should we focus?  ", provider: "anthropic", runner: "local" as const };
  check(threads.claimThread("t-1", "u-a", init) === "claimed", "the first run claims a thread");
  check(threads.claimThread("t-1", "u-a", init) === "owned", "its owner runs it again");
  check(threads.claimThread("t-1", "u-b", init) === "denied", "another user is refused");
  check(threads.ownerOf("t-1") === "u-a", "ownership doesn't move");
  check(
    threads.listThreads("u-a")[0]?.title === "Where else should we focus?",
    "the title is the first message, tidied",
  );
  check(threads.listThreads("u-b").length === 0, "another user's list doesn't show it");
  check(
    !threads.renameThread("t-1", "u-b", "x") && !threads.deleteThread("t-1", "u-b"),
    "nor can they rename or delete it",
  );
  threads.saveSnapshot("t-1", { messages: [{ id: "m1", role: "user", content: "hi" }], state: { todos: [] } });
  check(threads.getSnapshot("t-1")?.messages.length === 1, "a snapshot round-trips");
  check(threads.deleteThread("t-1", "u-a") && threads.ownerOf("t-1") === undefined, "the owner deletes it");

  process.env.INTERNAL_API_TOKEN = "verify-token";
  const { internalUser } = await import("../src/lib/server/internal");
  const call = (headers: Record<string, string>) => internalUser(new Request("http://x/api/internal", { headers }));
  check(call({ authorization: "Bearer verify-token", "x-resonance-user": "u-a" }) === "u-a", "internal: token + user");
  check(call({ authorization: "Bearer wrong-token!", "x-resonance-user": "u-a" }) === null, "internal: wrong token");
  check(call({ "x-resonance-user": "u-a" }) === null, "internal: no token");
  check(call({ authorization: "Bearer verify-token" }) === null, "internal: no user");

  // Artifacts: the agent publishes for its user; only that user reads them back.
  const artifacts = await import("../src/lib/server/artifacts");
  threads.claimThread("t-9", "u-a", init);
  const table = {
    columns: ["zcta", "v"],
    data: [
      ["78501", 1.5],
      ["78502", null],
    ],
  };
  const published = await artifacts.publishArtifact("u-a", {
    kind: "area",
    title: "Test layer",
    threadId: "t-9",
    meta: { value: "v" },
    data: table,
  });
  check(published.id.startsWith("art_") && published.kind === "area", "artifact: published");
  const twin = await artifacts.publishArtifact("u-a", {
    kind: "area",
    title: "Test layer",
    threadId: "t-9",
    meta: { value: "v" },
    data: table,
  });
  check(twin.id === published.id, "artifact: the same content again reuses it");
  const json = await artifacts.artifactJson(published.id, "u-a");
  const parsed = json ? (JSON.parse(json) as { data: typeof table; meta: { value: string } }) : null;
  check(parsed?.data.data[0][0] === "78501" && parsed.meta.value === "v", "artifact: read back whole");
  check((await artifacts.artifactJson(published.id, "u-b")) === null, "artifact: another user gets nothing");
  const refused = async (input: Record<string, unknown>, status: number, msg: string) => {
    try {
      await artifacts.publishArtifact("u-b", input);
      check(false, msg);
    } catch (error) {
      check((error as { status?: number }).status === status, msg);
    }
  };
  await refused({ kind: "area", title: "x", threadId: "t-9", data: table }, 403, "artifact: not into another's thread");
  await refused({ kind: "pie", title: "x", data: table }, 400, "artifact: unknown kind");
  await refused({ kind: "area", title: "x", data: { columns: ["a"], data: [[1, 2]] } }, 400, "artifact: ragged rows");
  await refused(
    { kind: "chart", title: "x", meta: { spec: { kind: "bar", title: "x", x: "zcta", y: "nope" } }, data: table },
    400,
    "chart: a spec naming a missing column is refused",
  );
  await refused({ kind: "chart", title: "x", meta: { spec: { kind: "pie" } }, data: table }, 400, "chart: bad spec");
  const chart = await artifacts.publishArtifact("u-a", {
    kind: "chart",
    title: "Values",
    threadId: "t-9",
    meta: { spec: { kind: "bar", title: "Values", x: "zcta", y: "v" } },
    data: table,
  });
  check(chart.kind === "chart", "chart: published");

  // Dashboards: versions, the user's stale edit, ownership of what tiles show.
  const dashboards = await import("../src/lib/server/dashboards");
  const stat = { id: "t_s", kind: "stat", title: "NBRx", layout: { x: 0, y: 0, w: 3, h: 3 }, stat: { value: 1 } };
  const v1 = dashboards.saveDashboard("u-a", "agent", { threadId: "t-9", title: "Board", tiles: [stat] });
  check(v1.version === 1 && v1.editedBy === "agent" && v1.tiles.length === 1, "dashboard: the agent creates v1");
  const v2 = dashboards.saveDashboard("u-a", "user", {
    id: v1.id,
    tiles: [{ ...stat, title: "Mine" }],
    baseVersion: 1,
    note: "Renamed",
  });
  check(v2.version === 2 && v2.tiles[0].title === "Mine", "dashboard: the user saves v2");
  const failsWith = (fn: () => unknown, status: number, msg: string) => {
    try {
      fn();
      check(false, msg);
    } catch (error) {
      check((error as { status?: number }).status === status, msg);
    }
  };
  failsWith(
    () => dashboards.saveDashboard("u-a", "user", { id: v1.id, tiles: [], baseVersion: 1 }),
    409,
    "dashboard: a stale edit is refused (409)",
  );
  failsWith(
    () => dashboards.saveDashboard("u-b", "agent", { threadId: "t-9", tiles: [] }),
    403,
    "dashboard: not into another user's conversation",
  );
  failsWith(
    () =>
      dashboards.saveDashboard("u-a", "agent", {
        threadId: "t-9",
        tiles: [{ id: "t_c", kind: "chart", title: "x", chart: "art_nope", layout: { x: 0, y: 0, w: 6, h: 5 } }],
      }),
    400,
    "dashboard: a chart tile must be the user's chart",
  );
  failsWith(
    () => dashboards.saveDashboard("u-a", "agent", { threadId: "t-9", tiles: [stat, stat] }),
    400,
    "dashboard: tile ids are unique",
  );
  const pinned = dashboards.pinChart("u-a", "t-9", chart.id);
  check(
    pinned.version === 3 && pinned.tiles.some((t) => t.chart === chart.id && t.by === "user"),
    "dashboard: pinning a chart adds a tile",
  );
  check(dashboards.pinChart("u-a", "t-9", chart.id).version === 3, "dashboard: pinning twice changes nothing");
  failsWith(() => dashboards.pinChart("u-b", "t-9", chart.id), 404, "dashboard: no pinning another user's chart");
  check(dashboards.getDashboard(v1.id, "u-b") === null, "dashboard: another user can't read it");
  const seen = dashboards.dashboardAtVersion(v1.id, "u-a", 1);
  check(
    seen?.dashboard.version === 1 &&
      seen.dashboard.tiles[0].title === "NBRx" &&
      dashboards.getDashboard(v1.id, "u-a")?.version === 3,
    "dashboard: looking at v1 changes nothing",
  );
  check(
    dashboards.dashboardAtVersion(v1.id, "u-b", 1) === null && dashboards.dashboardAtVersion(v1.id, "u-a", 99) === null,
    "dashboard: no other user's versions, no missing ones",
  );
  const restored = dashboards.restoreDashboard(v1.id, "u-a", 1);
  check(restored.version === 4 && restored.tiles[0].title === "NBRx", "dashboard: restoring v1 makes v4");
  const history = dashboards.dashboardVersionsOf(v1.id, "u-a") ?? [];
  check(
    history.map((v) => v.version).join(",") === "4,3,2,1" && history[0].note === "Restored version 1",
    "dashboard: every version is kept",
  );
  check(dashboards.listDashboards("u-a")[0]?.kinds.stat === 1, "dashboard: listed with its tile kinds");
  check(dashboards.deleteDashboard(v1.id, "u-a") && !dashboards.getDashboard(v1.id, "u-a"), "dashboard: deleted");

  // A reopened conversation keeps every canvas key (and LabelGuard's flags) the agent declares.
  const { UI_STATE_KEYS } = await import("../src/lib/server/history-events");
  const canvas = fs.readFileSync(path.resolve(__dirname, "../../agent/middleware/canvas.py"), "utf8");
  const declared = [...canvas.matchAll(/^ {4}(\w+): NotRequired\[/gm)].map((m) => m[1]);
  const missing = [...declared, "compliance"].filter((k) => !UI_STATE_KEYS.includes(k));
  check(
    declared.length >= 7 && !missing.length,
    `history: snapshots keep every canvas key (${missing.join(", ") || "all"})`,
  );

  // Background jobs: what a job's thread says, and what the lead added without the browser.
  const jobs = await import("../src/lib/server/jobs");
  const read = jobs.readJobMessages([
    { id: "h", type: "human", content: "Scan FL like TX." },
    {
      id: "a1",
      type: "ai",
      content: "",
      tool_calls: [{ id: "c1", name: "scan_region", args: { state: "FL", like: "TX" } }],
    },
    { id: "t1", type: "tool", tool_call_id: "c1", content: "{}" },
    { id: "a2", type: "ai", content: [{ type: "text", text: "Scored 841 areas." }] },
  ]);
  check(
    read.task === "Scan FL like TX." &&
      read.steps[0]?.args === "FL · like TX" &&
      read.steps[0]?.status === "done" &&
      read.result === "Scored 841 areas.",
    "jobs: a job's task, calls and report come from its thread",
  );
  check(
    jobs.jobStatus("running", "busy", false) === "running" &&
      jobs.jobStatus("running", "idle", true) === "success" &&
      jobs.jobStatus("cancelled", "idle", true) === "cancelled" &&
      jobs.jobStatus("running", "interrupted", false) === "waiting",
    "jobs: status follows the job's thread, cancellations the lead's record",
  );
  jobs.recordJobProgress("job-1", "t-1", "u-a", { call: "c1", label: "Scan · FL", step: "PLACES", pct: 0.1 });
  jobs.recordJobProgress("job-1", "t-2", "u-b", { call: "c1", label: "Scan · FL", step: "taken over", pct: 0.9 });
  check(
    jobs.progressOf("job-1", "t-1")[0]?.step === "PLACES" && !jobs.progressOf("job-1", "t-2").length,
    "jobs: progress stays with the conversation that first reported it",
  );
  const { withLater } = await import("../src/lib/server/history-runner");
  threads.claimThread("t-jobs", "u-a", init);
  const known = { messages: [{ id: "u1", role: "user", content: "hi" }], state: { todos: [] } };
  const later = withLater("t-jobs", known, {
    values: {
      messages: [
        { id: "u1", type: "human", content: "hi" },
        { id: "n1", type: "human", content: [{ type: "text", text: "<task-notification>…" }] },
        { id: "a9", type: "ai", content: "All three scans are in." },
      ],
      async_tasks: { "job-1": { task_id: "job-1" } },
    },
  });
  check(
    later.messages.map((m) => (m as { id: string }).id).join() === "u1,n1,a9" &&
      "async_tasks" in later.state &&
      threads.getSnapshot("t-jobs")?.messages.length === 3,
    "history: a reply to a background job joins the saved conversation",
  );
  check(
    withLater("t-jobs", later, { values: { messages: [{ id: "u1", type: "human", content: "hi" }] } }) === later,
    "history: nothing new, nothing saved",
  );
  await rewindChecks();

  // The access inspector's browser goes to public sites only, and its sessions are their user's.
  const web = await import("../src/lib/server/browser");
  check(
    [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "::1",
      "::ffff:10.0.0.1",
      "fd00::1",
    ].every(web.privateAddress) && !web.privateAddress("8.8.8.8"),
    "browser: loopback, private and link-local addresses are private",
  );
  const blocked = await Promise.all(
    [
      "http://localhost:3000/",
      "http://127.0.0.1:2024/ok",
      "http://[::1]/",
      "file:///etc/passwd",
      "http://printer.local/",
    ].map(web.publicUrl),
  );
  check(
    !blocked.some(Boolean) && (await web.publicUrl("https://8.8.8.8/")),
    "browser: only public http(s) addresses open",
  );
  check(
    (await web.sessionInfo("../../etc", "u-a")) === null &&
      (await web.sessionInfo("brw_0123456789abcdef", "u-a")) === null,
    "browser: a session id that isn't one, or isn't yours, reads nothing",
  );

  // Reports: versions, the user's stale edit, ownership of what figures show, exports, the print pass.
  const reports = await import("../src/lib/server/reports");
  const section = {
    id: "s_1",
    heading: "Where to focus",
    body: "Edinburg [@places].",
    figures: [
      { id: "f_1", kind: "chart", chart: chart.id, sources: ["places"] },
      { id: "f_2", kind: "stats", stats: [{ value: "<11", label: "Small", suppressed: true }] },
    ],
    by: "agent",
    run: "lg-run-x",
  };
  const doc = { summary: "S [@places]", sections: [section], sources: [{ id: "places", name: "PLACES" }] };
  const rp1 = reports.saveReport("u-a", "agent", { threadId: "t-9", title: "Plan", doc, runId: "lg-run-x" });
  check(
    rp1.version === 1 && rp1.editedBy === "agent" && rp1.doc.sections[0].figures.length === 2,
    "report: the agent creates v1",
  );
  const rp2 = reports.saveReport("u-a", "user", {
    id: rp1.id,
    doc: { ...doc, sections: [{ ...section, body: "Mine", by: "user" }] },
    baseVersion: 1,
    note: "Edited",
  });
  check(rp2.version === 2 && rp2.doc.sections[0].by === "user" && rp2.title === "Plan", "report: the user saves v2");
  failsWith(
    () => reports.saveReport("u-a", "user", { id: rp1.id, doc, baseVersion: 1 }),
    409,
    "report: a stale edit is refused (409)",
  );
  failsWith(
    () => reports.saveReport("u-b", "agent", { threadId: "t-9", title: "x", doc }),
    403,
    "report: not into another user's conversation",
  );
  failsWith(
    () =>
      reports.saveReport("u-a", "agent", {
        threadId: "t-9",
        title: "x",
        doc: {
          sections: [{ ...section, figures: [{ id: "f_9", kind: "plan", plan: { artifact: chart.id, budget: 1 } }] }],
        },
      }),
    400,
    "report: a figure must be the user's artifact of the right kind",
  );
  failsWith(
    () => reports.saveReport("u-a", "agent", { threadId: "t-9", title: "x", doc: { sections: [section, section] } }),
    400,
    "report: section ids are unique",
  );
  failsWith(
    () => reports.saveReport("u-a", "user", { threadId: "t-9", title: "x", doc }),
    400,
    "report: the user can't start one without an id",
  );
  check(reports.getReport(rp1.id, "u-b") === null, "report: another user can't read it");
  check(reports.latestReport("u-a", "t-9")?.id === rp1.id, "report: the conversation's latest");
  check(
    reports.reportAtVersion(rp1.id, "u-a", 1)?.doc.sections[0].body === "Edinburg [@places]." &&
      reports.getReport(rp1.id, "u-a")?.version === 2,
    "report: looking at v1 changes nothing",
  );
  const rp3 = reports.restoreReport(rp1.id, "u-a", 1);
  check(rp3.version === 3 && rp3.doc.sections[0].by === "agent", "report: restoring v1 makes v3");
  check(
    (reports.reportVersionsOf(rp1.id, "u-a") ?? []).map((v) => v.version).join() === "3,2,1" &&
      reports.reportVersionsOf(rp1.id, "u-b") === null,
    "report: every version is kept, for its user only",
  );
  const pdf = await (await import("../src/lib/server/exports")).saveExport("u-a", {
    kind: "report_pdf",
    title: "Plan",
    filename: "plan-v3.pdf",
    threadId: "t-9",
    meta: { report: rp1.id, version: 3, mask: true },
    content: Buffer.from("%PDF-1.7 fake"),
  });
  const listed = reports.listReports("u-a")[0];
  check(
    reports.reportExports("u-a", rp1.id)[0]?.id === pdf.id &&
      listed?.exports[0]?.mask === true &&
      listed.figures.chart === 1 &&
      reports.reportExports("u-b", rp1.id).length === 0,
    "report: its PDF is listed with it, for its user only",
  );
  const pass = await import("../src/lib/server/print-token");
  process.env.BETTER_AUTH_SECRET ||= "verify-secret";
  const token = pass.printToken(rp1.id, "u-a");
  check(pass.verifyPrintToken(token, rp1.id) === "u-a", "print pass: opens its report");
  check(pass.verifyPrintToken(token, "rpt_other") === null, "print pass: not another report");
  check(pass.verifyPrintToken(token, rp1.id, Date.now() + 6 * 60_000) === null, "print pass: expires in five minutes");
  check(pass.verifyPrintToken(`${token.split(".")[0]}.x${token.split(".")[1]}`, rp1.id) === null, "print pass: forged");
  check(
    pass.printUser(new Request(`http://x/api/artifacts/a?print=${token}`)) === "u-a" &&
      pass.printUser(new Request("http://x/api/artifacts/a")) === null,
    "print pass: the print page's reads carry it",
  );
  check(reports.deleteReport(rp1.id, "u-a") && !reports.getReport(rp1.id, "u-a"), "report: deleted");

  // ---------------------------------------------------------------- memories
  const memories = await import("../src/lib/server/memories");
  threads.claimThread("t-mem", "u-a", init);
  const label = { type: "label", indication: "type 2 diabetes", min_age: 18, product: "Velarin" };
  const m1 = memories.createMemory("u-a", {
    kind: "constraint",
    text: "Our label is adults 18+",
    rule: label,
    source: "chat",
    threadId: "t-mem",
    toolCallId: "call-1",
  });
  const again = memories.createMemory("u-a", { kind: "constraint", text: "again", rule: label, toolCallId: "call-1" });
  check(again.id === m1.id, "memory: saving one remember call twice keeps one memory");
  const refuse = (fn: () => unknown, status: number) => {
    try {
      fn();
      return false;
    } catch (error) {
      return (error as { status?: number }).status === status;
    }
  };
  check(
    refuse(() => memories.createMemory("u-a", { kind: "constraint", text: "no rule" }), 400),
    "memory: a constraint needs a rule",
  );
  check(
    refuse(
      () =>
        memories.createMemory("u-a", {
          kind: "constraint",
          text: "x",
          rule: { type: "area", column: "x", op: "<", value: 1 },
        }),
      400,
    ),
    "memory: an unknown column is refused",
  );
  check(
    refuse(() => memories.createMemory("u-b", { kind: "fact", text: "mine", threadId: "t-mem" }), 403),
    "memory: not on another user's conversation",
  );
  memories.createMemory("u-a", { kind: "fact", text: "We cover Texas.", source: "page" });
  memories.createMemory("u-b", { kind: "fact", text: "Bob's fact" });
  check(
    memories.listMemories("u-a").length === 2 && memories.listMemories("u-b").length === 1,
    "memory: each user sees their own",
  );
  memories.updateMemory("u-a", m1.id, { enabled: false });
  check(
    memories.contextMemories("u-a").length === 1 && memories.contextMemories("u-a")[0].kind === "fact",
    "memory: switched-off memories stay out of the run context",
  );
  check(
    refuse(() => memories.updateMemory("u-b", m1.id, { text: "hijack" }), 404),
    "memory: another user can't edit it",
  );
  check(
    !memories.deleteMemory("u-b", m1.id) && memories.deleteMemory("u-a", m1.id),
    "memory: only its user forgets it",
  );

  // ---------------------------------------------------------------- runs and ratings
  const { observeRun, runFor } = await import("../src/lib/server/runs");
  const run = observeRun({
    userId: "u-a",
    threadId: "t-mem",
    depth: "quick",
    provider: "anthropic",
    inputIds: new Set(["u1"]),
  });
  run?.event({ type: "TEXT_MESSAGE_START", messageId: "msg-1" });
  run?.event({ type: "TOOL_CALL_START", toolCallId: "call-a", toolCallName: "render_chart" });
  run?.event({ type: "TOOL_CALL_START", toolCallId: "call-a", toolCallName: "render_chart" });
  run?.event({
    type: "MESSAGES_SNAPSHOT",
    messages: [
      { id: "u1", role: "user" },
      { id: "msg-2", role: "assistant" },
    ],
  });
  run?.event({ type: "RUN_FINISHED", runId: "lg-run-1" });
  run?.end();
  const found = runFor("u-a", "t-mem", "msg-2");
  check(found?.runId === "lg-run-1" && found.depth === "quick", "runs: a message finds the run (trace) that made it");
  check(runFor("u-a", "t-mem", "nope")?.runId === "lg-run-1", "runs: otherwise the conversation's latest run");
  check(runFor("u-b", "t-mem", "msg-2") === null, "runs: never another user's run");
  // Exports: the agent stores a file for its user; only they download it, and both are audited.
  const exports = await import("../src/lib/server/exports");
  const xlsx = Buffer.from("PK\u0003\u0004 fake workbook");
  const saved = await exports.saveExport("u-a", {
    kind: "target_list",
    title: "Texas targets",
    filename: "target list tx.xlsx",
    threadId: "t-9",
    meta: { rows: 12 },
    content: xlsx.toString("base64"),
  });
  check(
    saved.id.startsWith("exp_") && saved.filename === "target_list_tx.xlsx" && saved.mime.includes("spreadsheetml"),
    "export: stored with a safe name and its type",
  );
  const back = await exports.readExport(saved.id, "u-a");
  check(back?.bytes.equals(xlsx) === true, "export: its user downloads the same bytes");
  check((await exports.readExport(saved.id, "u-b")) === null, "export: another user gets nothing");
  const refusedExport = async (input: Record<string, unknown>, status: number, msg: string) => {
    try {
      await exports.saveExport("u-b", input);
      check(false, msg);
    } catch (error) {
      check((error as { status?: number }).status === status, msg);
    }
  };
  const content = xlsx.toString("base64");
  await refusedExport(
    { kind: "target_list", title: "x", filename: "a.xlsx", threadId: "t-9", content },
    403,
    "export: not into another's thread",
  );
  await refusedExport(
    { kind: "target_list", title: "x", filename: "a.exe", content },
    400,
    "export: unknown file type",
  );
  await refusedExport({ kind: "report", title: "x", filename: "a.pdf", content }, 400, "export: unknown kind");

  const { listAudit } = await import("../src/lib/server/audit");
  check(
    [...new Set(listAudit("u-a", { prefixes: ["export."] }).map((r) => r.action))].sort().join() ===
      "export.create,export.download",
    "audit: an export's creation and download are logged",
  );
  check(
    listAudit("u-a", { prefixes: ["agent."] }).filter((r) => r.action === "agent.tool").length === 1,
    "audit: one row per tool call, filtered by family",
  );
  check(
    listAudit("u-a", { prefixes: ["memory."] }).every((r) => r.action.startsWith("memory.")) &&
      listAudit("u-a", { prefixes: ["memory."] }).length >= 3,
    "audit: memory saves, edits and deletes are logged",
  );

  const feedback = await import("../src/lib/server/feedback");
  const r1 = feedback.rate("u-a", {
    threadId: "t-mem",
    targetKind: "reply",
    targetId: "msg-2",
    messageId: "msg-2",
    score: 1,
  });
  check(
    r1?.runId === "lg-run-1" && r1.depth === "quick" && r1.langsmith === "off",
    "rating: on the reply's run (LangSmith off here)",
  );
  const r2 = feedback.rate("u-a", {
    threadId: "t-mem",
    targetKind: "reply",
    targetId: "msg-2",
    score: -1,
    reason: "Too long",
    comment: "trim it",
  });
  check(r2?.id === r1?.id && r2?.score === -1 && r2.reason === "Too long", "rating: rating again updates it");
  const onSection = feedback.rate("u-a", {
    threadId: "t-mem",
    targetKind: "section",
    targetId: "s_1",
    runId: "lg-run-1",
    score: 1,
  });
  const bogus = feedback.rate("u-a", {
    threadId: "t-mem",
    targetKind: "report",
    targetId: "r",
    runId: "nope",
    score: 1,
  });
  check(
    onSection?.runId === "lg-run-1" && bogus?.runId === "lg-run-1",
    "rating: a section goes to the run that wrote it (an unknown run falls back)",
  );
  feedback.rate("u-a", { threadId: "t-mem", targetKind: "section", targetId: "s_1", score: 0 });
  feedback.rate("u-a", { threadId: "t-mem", targetKind: "report", targetId: "r", score: 0 });
  check(
    refuse(() => feedback.rate("u-b", { threadId: "t-mem", targetKind: "area", targetId: "78501", score: 1 }), 403),
    "rating: not on another user's conversation",
  );
  check(
    refuse(() => feedback.rate("u-a", { targetKind: "planet", targetId: "x", score: 1 }), 400),
    "rating: unknown targets are refused",
  );
  feedback.rate("u-a", {
    threadId: "t-mem",
    targetKind: "area",
    targetId: "78501",
    score: -1,
    reason: "Not a fit: rural access",
  });
  check(feedback.listRatings("u-a", { threadId: "t-mem" }).length === 2, "rating: listed per conversation");
  check(
    feedback.rate("u-a", { threadId: "t-mem", targetKind: "area", targetId: "78501", score: 0 }) === null,
    "rating: score 0 takes it back",
  );
  const { feedbackStats } = await import("../src/lib/feedback/stats");
  const stats = feedbackStats(feedback.listRatings("u-a"), Date.now());
  check(
    stats.total === 1 && stats.byKind.reply.down === 1 && stats.reasons[0]?.reason === "Too long",
    "feedback: stats by target and reason",
  );
  check(
    stats.weekly.rows.length === 12 && stats.weekly.rows.at(-1)?.[2] === 1,
    "feedback: this week's rating is in the last bucket",
  );
}

/**
 * A reopened conversation shows what a rewind (regenerate, edit) left, not
 * both branches. Since CopilotKit 1.90.1 the in-memory runner ends a replay
 * with its own merged history, which keeps the replaced turns; HistoryRunner
 * drops it. The real runner with a scripted agent: u1 → a1, u2 → a2, then u2
 * edited in place and answered again.
 */
async function rewindChecks() {
  const { HistoryRunner } = await import("../src/lib/server/history-runner");
  const threads = await import("../src/lib/server/threads");
  const { AbstractAgent, EventType } = await import("@ag-ui/client");
  const { Observable, lastValueFrom, toArray } = await import("rxjs");
  type Msg = { id: string; role: "user" | "assistant"; content: string };
  type Input = Parameters<InstanceType<typeof AbstractAgent>["run"]>[0];

  class Scripted extends AbstractAgent {
    constructor(private readonly reply: Msg) {
      super({ agentId: "resonance" });
    }
    run(input: Input) {
      const { threadId, runId } = input;
      const { id, content } = this.reply;
      return new Observable<never>((s) => {
        const next = (e: object) => s.next(e as never);
        next({ type: EventType.RUN_STARTED, threadId, runId });
        next({ type: EventType.TEXT_MESSAGE_START, messageId: id, role: "assistant" });
        next({ type: EventType.TEXT_MESSAGE_CONTENT, messageId: id, delta: content });
        next({ type: EventType.TEXT_MESSAGE_END, messageId: id });
        next({ type: EventType.MESSAGES_SNAPSHOT, messages: [...input.messages, this.reply] });
        next({ type: EventType.RUN_FINISHED, threadId, runId });
        s.complete();
      });
    }
  }

  const runner = new HistoryRunner();
  const threadId = "t-rewind";
  threads.claimThread(threadId, "u-a", { title: "rewind", provider: "anthropic", runner: "local" });
  const u1: Msg = { id: "u1", role: "user", content: "first question" };
  const a1: Msg = { id: "a1", role: "assistant", content: "first answer" };
  const u2: Msg = { id: "u2", role: "user", content: "second question" };
  const run = async (messages: Msg[], reply: Msg) => {
    const agent = new Scripted(reply);
    agent.setMessages(messages as never);
    const input = { threadId, runId: `r-${reply.id}`, messages, state: {}, tools: [], context: [], forwardedProps: {} };
    await lastValueFrom(runner.run({ threadId, agent, input } as never).pipe(toArray()));
  };
  await run([u1], a1);
  await run([u1, a1, u2], { id: "a2", role: "assistant", content: "second answer" });
  await run([u1, a1, { ...u2, content: "second question, edited" }], { id: "a2b", role: "assistant", content: "new" });

  const replay = await lastValueFrom(runner.connect({ threadId }).pipe(toArray()));
  const snaps = replay.filter((e) => e.type === EventType.MESSAGES_SNAPSHOT) as unknown as { messages: Msg[] }[];
  const last = snaps.at(-1)?.messages ?? [];
  check(
    last.map((m) => m.id).join() === "u1,a1,u2,a2b" && last[2]?.content === "second question, edited",
    `history: a reopened conversation shows the rewound turn, not both branches (got ${last.map((m) => m.id).join()})`,
  );
  check(!snaps.some((s) => s.messages.length === 0), "history: the replay carries no emptied message list");

  // A subagent paused on an approval in a new conversation: the state doesn't
  // name the sandbox yet, MDA's binding in the thread's metadata does.
  const { boundSandbox } = await import("../src/lib/server/workspace");
  const binding = (...names: string[]) => ({
    ls_mda_sandbox_binding: { v: 1, sandboxes: Object.fromEntries(names.map((n) => [n, { id: `id-${n}` }])) },
  });
  check(boundSandbox(binding("dev-a--1")) === "dev-a--1", "workspace: a thread's one bound sandbox is found by name");
  check(
    boundSandbox(binding("dev-a--1", "dev-a--2")) === null &&
      boundSandbox({}) === null &&
      boundSandbox(undefined) === null,
    "workspace: no binding, or several, gives no sandbox",
  );
}

main()
  .catch((error) => {
    console.error(error);
    failures.push(String(error));
  })
  .finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
    process.exit(failures.length ? 1 : 0);
  });
