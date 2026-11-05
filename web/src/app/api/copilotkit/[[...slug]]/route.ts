/**
 * CopilotKit runtime endpoint: a library inside the Next server (not a hosted
 * service) relaying AG-UI between the browser and the Managed Deep Agent that
 * `mda dev` serves on :2024. `LangGraphAgent` comes from `@ag-ui/langgraph`;
 * `@copilotkit/runtime/langgraph` is the deprecated v1 SDK.
 *
 * Before CopilotKit sees a request, the route decides who is asking (the
 * session, never the browser), checks that the conversation is theirs, and
 * stamps the run headers ResonanceAgent turns into the run's context.
 */

import { userText } from "@/lib/agent/attachments";
import { ResonanceAgent } from "@/lib/agent/resonance-agent";
import { DEPTH_HEADER, enabledProviders, PROVIDER_HEADER, type Provider, USER_HEADER } from "@/lib/agent/run-context";
import { CopilotKitIntelligence, CopilotRuntime, createCopilotRuntimeHandler } from "@/lib/copilotkit/runtime";
import { clientIp, recordAudit } from "@/lib/server/audit";
import { HistoryRunner } from "@/lib/server/history-runner";
import { currentUser, type SessionUser } from "@/lib/server/identity";
import { contextMemories } from "@/lib/server/memories";
import { observeRun } from "@/lib/server/runs";
import { classifyRuntimePath, type RuntimeEndpoint } from "@/lib/server/runtime-routes";
import { claimThread, ownerOf, providerOf, type Runner } from "@/lib/server/threads";

/** Must match `define_deep_agent(name=...)` in agent/agent.py. */
export const AGENT_ID = "resonance";

const deploymentUrl = process.env.LANGGRAPH_URL ?? "http://127.0.0.1:2024";
const intelligenceApiKey = process.env.INTELLIGENCE_API_KEY || undefined;
const debugEndpoints = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_ENABLE_INSPECTOR === "true";

function buildAgent() {
  return new ResonanceAgent({
    deploymentUrl,
    graphId: AGENT_ID,
    // Only used once deployed (identity.py's auth.langsmith_api_key()).
    langsmithApiKey: process.env.LANGSMITH_API_KEY,
    // RUN_FINISHED carries every open interrupt with its id, so parallel
    // subagents' approvals arrive together.
    emitInterruptOutcome: true,
    // Server-side facts for every run: the user's memories go into its
    // context, and the run log sees its events (trace id, tool calls, cost).
    hooks: { memories: contextMemories, observe: observeRun },
  });
}

/** Who CopilotKit's thread features belong to: the user this route stamped. */
function identifyUser(request: Request) {
  const id = request.headers.get(USER_HEADER) ?? "anonymous";
  return { id, name: id };
}

const localHandler = createCopilotRuntimeHandler({
  runtime: new CopilotRuntime({
    agents: { [AGENT_ID]: buildAgent() },
    runner: new HistoryRunner(),
    // Since 1.83 the local runner refuses its thread list/clear endpoints
    // (403) without a caller identity. We close them anyway (below); this
    // scopes anything else CopilotKit keys by user.
    identifyUser,
  }),
  basePath: "/api/copilotkit",
});

const intelligenceHandler = intelligenceApiKey
  ? createCopilotRuntimeHandler({
      runtime: new CopilotRuntime({
        agents: { [AGENT_ID]: buildAgent() },
        intelligence: new CopilotKitIntelligence({ apiKey: intelligenceApiKey }),
        // Intelligence stores threads per user: the user the route stamped.
        identifyUser,
      }),
      basePath: "/api/copilotkit",
    })
  : undefined;

function defaultProvider(): Provider {
  const enabled = enabledProviders();
  const wanted = process.env.LLM_PROVIDER as Provider | undefined;
  return wanted && enabled.includes(wanted) ? wanted : enabled[0];
}

/** The run body's thread id and first user message, if it parses. */
function runBody(body: string | undefined): { threadId?: string; firstUserText: string } {
  try {
    const parsed = JSON.parse(body ?? "") as { threadId?: unknown; messages?: { role?: string; content?: unknown }[] };
    const first = parsed.messages?.find((m) => m.role === "user");
    return {
      threadId: typeof parsed.threadId === "string" ? parsed.threadId : undefined,
      firstUserText: userText(first?.content),
    };
  } catch {
    return { firstUserText: "" };
  }
}

type Decision = { allow: true; provider?: Provider } | { allow: false; status: 401 | 404 };

/**
 * Who may do what. Runs claim the thread for the caller on first use; every
 * other thread-addressed call must come from its owner. A thread someone
 * else owns answers 404, so ids can't be probed.
 */
function authorize(
  endpoint: RuntimeEndpoint,
  user: SessionUser,
  runner: Runner,
  body: string | undefined,
  request: Request,
): Decision {
  const denied = (threadId: string): Decision => {
    recordAudit({
      userId: user.id,
      action: "thread.denied",
      target: threadId,
      detail: { endpoint: endpoint.kind },
      ip: clientIp(request.headers),
    });
    return { allow: false, status: 404 };
  };
  const ownedOrNew = (threadId: string | undefined): boolean => {
    if (!threadId) return true;
    const owner = ownerOf(threadId);
    return !owner || owner === user.id;
  };

  switch (endpoint.kind) {
    case "info":
    case "transcribe":
      return { allow: true };
    case "debug":
      return debugEndpoints ? { allow: true } : { allow: false, status: 404 };
    case "run": {
      const { threadId, firstUserText } = runBody(body);
      if (!threadId) return { allow: false, status: 404 };
      const requested = request.headers.get(PROVIDER_HEADER) as Provider | null;
      const provider = requested && enabledProviders().includes(requested) ? requested : defaultProvider();
      const claim = claimThread(threadId, user.id, { title: firstUserText, provider, runner });
      if (claim === "denied") return denied(threadId);
      const ip = clientIp(request.headers);
      if (claim === "claimed")
        recordAudit({ userId: user.id, action: "thread.create", target: threadId, detail: { provider, runner }, ip });
      recordAudit({ userId: user.id, action: "thread.run", target: threadId, ip });
      // A conversation keeps the provider it started on (if still enabled).
      const stored = providerOf(threadId) as Provider | undefined;
      return { allow: true, provider: stored && enabledProviders().includes(stored) ? stored : provider };
    }
    case "connect": {
      const { threadId } = runBody(body);
      return ownedOrNew(threadId) ? { allow: true } : denied(threadId as string);
    }
    case "stop":
      return ownerOf(endpoint.threadId) === user.id ? { allow: true } : denied(endpoint.threadId);
    case "threads":
      // The local runner's REST thread endpoints list, read and clear every
      // in-process conversation with no user filter; ours (/api/threads)
      // replace them. Intelligence scopes them to the stamped user.
      if (runner === "local") return { allow: false, status: 404 };
      return ownedOrNew(endpoint.threadId) ? { allow: true } : denied(endpoint.threadId as string);
    case "memories":
      return runner === "intelligence" ? { allow: true } : { allow: false, status: 404 };
    case "annotate": {
      if (runner === "local") return { allow: false, status: 404 };
      const { threadId } = runBody(body);
      return ownedOrNew(threadId) ? { allow: true } : denied(threadId as string);
    }
    // suggest runs the agent on a client-chosen thread outside the runner;
    // trajectory is Intelligence's learning stream. Neither is used yet.
    case "suggest":
    case "trajectory":
    case "unknown":
      return { allow: false, status: 404 };
  }
}

async function handler(request: Request): Promise<Response> {
  const wantsLocal = request.headers.get("x-runner") === "local";
  const active = wantsLocal || !intelligenceHandler ? localHandler : intelligenceHandler;
  const runner: Runner = active === localHandler ? "local" : "intelligence";
  const endpoint = classifyRuntimePath(new URL(request.url).pathname);

  const user = await currentUser(request.headers);
  if (!user) return json({ error: "Not signed in" }, 401);

  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.text();
  const decision = authorize(endpoint, user, runner, body, request);
  if (!decision.allow) return json({ error: decision.status === 404 ? "Not found" : "Not signed in" }, decision.status);

  const headers = new Headers(request.headers);
  for (const name of [USER_HEADER, DEPTH_HEADER, PROVIDER_HEADER]) headers.delete(name);
  headers.set(USER_HEADER, user.id);
  if (request.headers.get(DEPTH_HEADER) === "quick") headers.set(DEPTH_HEADER, "quick");
  if (decision.provider) headers.set(PROVIDER_HEADER, decision.provider);

  return active(new Request(request.url, { method: request.method, headers, body, signal: request.signal }));
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status });
}

export const GET = handler;
export const POST = handler;
export const PATCH = handler;
export const DELETE = handler;

// Runs stream for minutes.
export const maxDuration = 300;
