import "server-only";

import { getThread, getThreadState } from "./langgraph";
import { getSnapshot } from "./threads";

/**
 * A conversation's sandbox files, for the Workspace tab.
 *
 * The agent keeps an index in the thread's `workspace` state (which agent and
 * call made each file, and the sandbox's name); the workspace bridge reads the
 * sandbox itself. Callers check that the thread is the user's first: the
 * sandbox name only ever comes from server-side state, never the browser.
 */

export interface WorkspaceFile {
  size: number;
  mtime: number;
  by?: { agent?: string; tool?: string; call?: string; exact?: boolean } | null;
}

export interface WorkspaceIndex {
  sandbox: string | null;
  files: Record<string, WorkspaceFile>;
}

const BRIDGE = process.env.WORKSPACE_BRIDGE_URL ?? "http://127.0.0.1:2025";

function readIndex(value: unknown): WorkspaceIndex | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as { sandbox?: unknown; files?: unknown };
  return {
    sandbox: typeof v.sandbox === "string" ? v.sandbox : null,
    files: v.files && typeof v.files === "object" ? (v.files as Record<string, WorkspaceFile>) : {},
  };
}

/**
 * The sandbox MDA bound the thread to when it booted (`ls_mda_sandbox_binding`
 * in the thread's metadata, keyed by sandbox name). The index learns the name
 * only when a subagent's task returns, so in a new conversation a subagent
 * paused on an approval works in a sandbox the state doesn't name yet. A thread
 * bound to several (per-user mounts) is ambiguous, so it gets none.
 */
export function boundSandbox(metadata: Record<string, unknown> | undefined): string | null {
  const binding = metadata?.ls_mda_sandbox_binding as { sandboxes?: Record<string, unknown> } | undefined;
  const names = Object.keys(binding?.sandboxes ?? {});
  return names.length === 1 ? names[0] : null;
}

/** The thread's index: the agent server's live state, else the saved snapshot; the sandbox, else its binding. */
export async function workspaceIndex(threadId: string): Promise<WorkspaceIndex> {
  const live = readIndex((await getThreadState(threadId))?.values.workspace);
  if (live?.sandbox) return live;
  const index = readIndex(getSnapshot(threadId)?.state.workspace) ?? live ?? { sandbox: null, files: {} };
  if (index.sandbox) return index;
  return { ...index, sandbox: boundSandbox((await getThread(threadId))?.metadata) };
}

export class BridgeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A request to the workspace bridge, with the internal token. */
export async function bridge(sandbox: string, path: string, params: Record<string, string> = {}): Promise<Response> {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) throw new BridgeError(503, "The workspace bridge isn't configured (INTERNAL_API_TOKEN).");
  const url = new URL(`${BRIDGE}/sandboxes/${encodeURIComponent(sandbox)}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  let res: Response;
  try {
    res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  } catch {
    throw new BridgeError(503, "The workspace bridge isn't running (make bridge).");
  }
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { detail?: string }).detail;
    throw new BridgeError(res.status, detail ?? `Workspace bridge error ${res.status}`);
  }
  return res;
}
