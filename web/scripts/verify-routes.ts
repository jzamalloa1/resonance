/**
 * Zero-cost checks for the CopilotKit route's guard rails, on a throwaway
 * database: the path classifier matches the runtime's router, thread claims
 * give a thread to its first user and refuse everyone else, the internal
 * API (the agent's way into the data room) wants the token and a user, and
 * artifacts (map layers) are stored for one user and read back only by them.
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
  await refused({ kind: "chart", title: "x", data: table }, 400, "artifact: unknown kind");
  await refused({ kind: "area", title: "x", data: { columns: ["a"], data: [[1, 2]] } }, 400, "artifact: ragged rows");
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
