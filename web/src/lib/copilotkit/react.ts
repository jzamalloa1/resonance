/**
 * The one place the browser imports CopilotKit from (see runtime.ts for why).
 * 2.0: imports move to the package root, `CopilotKit` becomes
 * `CopilotKitProvider` (`agent` → `agentId`), and the stylesheet import goes.
 */
export {
  CopilotChat,
  CopilotChatAssistantMessage,
  CopilotChatInput,
  CopilotChatMessageView,
  CopilotChatReasoningMessage,
  CopilotChatUserMessage,
  CopilotKit,
  messageRow,
  UseAgentUpdate,
  useAgent,
  useAgentContext,
  useConfigureSuggestions,
  useCopilotKit,
  useFrontendTool,
  useInterrupt,
  useRenderTool,
} from "@copilotkit/react-core/v2";
