/**
 * What a request to the CopilotKit runtime is, matched by the path's *last*
 * segments exactly as the runtime's own router does (fetch-router in
 * @copilotkit/runtime 1.83). Matching the same way matters: a check keyed on
 * a looser rule than the router's can be stepped around by a path the router
 * still accepts.
 */

export type RuntimeEndpoint =
  | { kind: "info" | "transcribe" }
  | { kind: "debug" }
  | { kind: "run" | "connect" | "suggest"; agentId: string }
  | { kind: "stop"; agentId: string; threadId: string }
  | { kind: "trajectory" }
  | { kind: "threads"; threadId?: string }
  | { kind: "memories" }
  | { kind: "annotate" }
  | { kind: "unknown" };

function decode(segment: string | undefined): string {
  try {
    return decodeURIComponent(segment ?? "");
  } catch {
    return segment ?? "";
  }
}

export function classifyRuntimePath(pathname: string): RuntimeEndpoint {
  const s = pathname.split("/").filter(Boolean);
  const at = (i: number) => s[s.length + i];
  const last = at(-1);
  if (last === "info") return { kind: "info" };
  if (last === "transcribe") return { kind: "transcribe" };
  if (last === "inspector-metadata" || last === "inspector-learning" || last === "cpk-debug-events")
    return { kind: "debug" };
  if (s.length >= 3 && at(-3) === "agent" && (last === "run" || last === "suggest" || last === "connect")) {
    return { kind: last, agentId: decode(at(-2)) };
  }
  if (s.length >= 3 && at(-3) === "trajectory" && last === "connect") return { kind: "trajectory" };
  if (s.length >= 4 && at(-4) === "agent" && at(-2) === "stop") {
    return { kind: "stop", agentId: decode(at(-3)), threadId: decode(last) };
  }
  if (s.length >= 2 && at(-2) === "threads" && last === "subscribe") return { kind: "threads" };
  if (s.length >= 3 && at(-3) === "threads" && ["messages", "events", "state", "archive"].includes(last ?? "")) {
    return { kind: "threads", threadId: decode(at(-2)) };
  }
  if (s.length >= 2 && at(-2) === "threads" && last === "clear") return { kind: "threads" };
  if (s.length >= 2 && at(-2) === "threads") return { kind: "threads", threadId: decode(last) };
  if (last === "threads") return { kind: "threads" };
  if (s.length >= 2 && at(-2) === "memories") return { kind: "memories" };
  if (last === "memories") return { kind: "memories" };
  if (last === "annotate") return { kind: "annotate" };
  return { kind: "unknown" };
}
