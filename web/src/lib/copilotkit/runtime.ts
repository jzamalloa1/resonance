/**
 * The one place the server imports CopilotKit's runtime from.
 *
 * Pinned to 1.83.0, the v2 API under the `/v2` subpath. CopilotKit 2.0 drops
 * the subpath (everything from the package root) — its release candidates
 * can't be installed yet (they depend on an unpublished
 * `@copilotkit/markdown-renderer`, docs/STACK-NOTES.md), so moving to 2.0 is
 * this file, react.ts and the provider rename.
 */
export type { AgentRunnerConnectRequest, AgentRunnerRunRequest } from "@copilotkit/runtime/v2";
export {
  CopilotKitIntelligence,
  CopilotRuntime,
  createCopilotRuntimeHandler,
  InMemoryAgentRunner,
} from "@copilotkit/runtime/v2";
