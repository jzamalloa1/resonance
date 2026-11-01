/**
 * What the web server decides for each run, and how it reaches the agent.
 *
 * The route stamps a few small headers from server-side facts (the session
 * user) and validated client choices (depth, provider), overwriting anything
 * the browser sent under the same names. ResonanceAgent turns them into the
 * run's LangGraph `context.resonance` block (agent/agent_core/context.py reads
 * it). Larger server-side data — the user's memories and constraints — is added
 * by the agent class itself, never carried in a header: the adapter attaches
 * the agent's headers to every request it makes to the LangGraph server.
 */

export const CONTEXT_KEY = "resonance";

/** Session user id, stamped by the route. Never read from the browser. */
export const USER_HEADER = "x-resonance-user";
/** "quick" | "deep" — the user's per-message choice, validated by the route. */
export const DEPTH_HEADER = "x-resonance-depth";
/** "anthropic" | "openai" — the conversation's provider, pinned server-side. */
export const PROVIDER_HEADER = "x-llm-provider";

export const PROVIDERS = ["anthropic", "openai"] as const;
export type Provider = (typeof PROVIDERS)[number];

/**
 * The providers conversations may use, from `ENABLED_PROVIDERS` (default
 * "anthropic"; server-side only). The agent enforces the same list
 * (agent_core/models.py), so a disabled provider is never called even if a
 * request names it.
 */
export function enabledProviders(raw = process.env.ENABLED_PROVIDERS): Provider[] {
  const list = (raw ?? "anthropic")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is Provider => (PROVIDERS as readonly string[]).includes(s));
  return list.length ? list : ["anthropic"];
}
export type Depth = "quick" | "deep";

export interface RunContextBlock {
  userId: string;
  depth: Depth;
  provider?: Provider;
}

export function headerValue(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const hit = Object.entries(headers).find(([k]) => k.toLowerCase() === name);
  return hit?.[1];
}

/** The block for one run, from the stamped headers; undefined without a user. */
export function runContextFromHeaders(headers: Record<string, string> | undefined): RunContextBlock | undefined {
  const userId = headerValue(headers, USER_HEADER);
  if (!userId) return undefined;
  const provider = headerValue(headers, PROVIDER_HEADER);
  return {
    userId,
    depth: headerValue(headers, DEPTH_HEADER) === "quick" ? "quick" : "deep",
    ...(PROVIDERS.includes(provider as Provider) ? { provider: provider as Provider } : {}),
  };
}
