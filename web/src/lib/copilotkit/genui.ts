/**
 * CopilotKit's native generative UI (experimental in 1.83–1.93, under /v2; the
 * package root in 2.0). Imported only through here, like react.ts.
 */
export {
  createGenerativeUI,
  exportA2UICatalog,
  type GenerativeUI,
  type GenerativeUIConfig,
  GenerativeUISurface,
  type GenerativeUITheme,
  standardUI,
  useGenerativeUIFunction,
  useGenerativeUIRuntime,
} from "@copilotkit/react-core/v2/generative-ui";
// Re-renders a reader of the surface manager when its surfaces change.
export { useManagerVersion } from "@copilotkit/react-core/v2/generative-ui/native";
