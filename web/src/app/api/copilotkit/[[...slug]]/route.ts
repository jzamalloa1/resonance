/**
 * CopilotKit runtime endpoint: a library inside the Next server (not a hosted
 * service) relaying AG-UI between the browser and the Managed Deep Agent that
 * `mda dev` serves on :2024. `LangGraphAgent` comes from `@ag-ui/langgraph`;
 * `@copilotkit/runtime/langgraph` is the deprecated v1 SDK.
 *
 * Before CopilotKit sees a request, the route decides who is asking (the
 * session, never the browser) and stamps the run headers ResonanceAgent turns
 * into the run's context. Phase 1 adds per-thread ownership checks.
 */

import { ResonanceAgent } from "@/lib/agent/resonance-agent";
import { DEPTH_HEADER, enabledProviders, PROVIDER_HEADER, type Provider, USER_HEADER } from "@/lib/agent/run-context";
import {
  CopilotKitIntelligence,
  CopilotRuntime,
  createCopilotRuntimeHandler,
  InMemoryAgentRunner,
} from "@/lib/copilotkit/runtime";
import { currentUser } from "@/lib/server/identity";

/** Must match `define_deep_agent(name=...)` in agent/agent.py. */
export const AGENT_ID = "resonance";

const deploymentUrl = process.env.LANGGRAPH_URL ?? "http://127.0.0.1:2024";
const intelligenceApiKey = process.env.INTELLIGENCE_API_KEY || undefined;

function buildAgent() {
  return new ResonanceAgent({
    deploymentUrl,
    graphId: AGENT_ID,
    // Only used once deployed (identity.py's auth.langsmith_api_key()).
    langsmithApiKey: process.env.LANGSMITH_API_KEY,
    // RUN_FINISHED carries every open interrupt with its id, so parallel
    // subagents' approvals arrive together.
    emitInterruptOutcome: true,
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
    runner: new InMemoryAgentRunner(),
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

/** The runtime's routes, classified by their *last* segments, as its router matches them. */
type Endpoint = { kind: "run" | "connect" | "stop" | "threads" | "other"; threadId?: string };

function classify(pathname: string): Endpoint {
  const parts = pathname.split("/").filter(Boolean);
  const last = parts.at(-1);
  if (parts.at(-2) === "stop" && parts.at(-4) === "agent") return { kind: "stop", threadId: decodeURIComponent(last ?? "") };
  if ((last === "run" || last === "connect") && parts.at(-3) === "agent") return { kind: last };
  if (parts.includes("threads")) return { kind: "threads" };
  return { kind: "other" };
}

async function handler(request: Request): Promise<Response> {
  const wantsLocal = request.headers.get("x-runner") === "local";
  const active = wantsLocal || !intelligenceHandler ? localHandler : intelligenceHandler;
  const endpoint = classify(new URL(request.url).pathname);

  // The local runner's REST thread endpoints list, read and clear every
  // in-process conversation with no user filter. Intelligence scopes them.
  if (active === localHandler && endpoint.kind === "threads") return json({ error: "Not found" }, 404);

  const user = await currentUser();
  if (endpoint.kind !== "other" && !user) return json({ error: "Not signed in" }, 401);

  const headers = new Headers(request.headers);
  for (const name of [USER_HEADER, DEPTH_HEADER, PROVIDER_HEADER]) headers.delete(name);
  if (user) headers.set(USER_HEADER, user.id);
  if (request.headers.get(DEPTH_HEADER) === "quick") headers.set(DEPTH_HEADER, "quick");
  const provider = request.headers.get(PROVIDER_HEADER) as Provider | null;
  if (provider && enabledProviders().includes(provider)) headers.set(PROVIDER_HEADER, provider);

  const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.text();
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
