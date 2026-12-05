/**
 * The one place the server imports CopilotKit's runtime from.
 *
 * Pinned to 1.91.0, the v2 API under the `/v2` subpath. CopilotKit 2.0 drops
 * the subpath (everything from the package root); its release candidates
 * install again but are untried here (docs/STACK-NOTES.md), so moving to 2.0
 * is this file, react.ts and the provider rename.
 */
export type { AgentRunnerConnectRequest, AgentRunnerRunRequest } from "@copilotkit/runtime/v2";
export {
  CopilotKitIntelligence,
  CopilotRuntime,
  createCopilotRuntimeHandler,
  InMemoryAgentRunner,
} from "@copilotkit/runtime/v2";
