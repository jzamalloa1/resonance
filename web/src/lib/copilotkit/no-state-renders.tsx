"use client";

import { useEffect } from "react";
import { useCopilotKit } from "./react";

const NONE: readonly unknown[] = Object.freeze([]);

/**
 * `<CopilotKit>` (the v1-compatible provider) always registers a custom
 * message renderer for v1 coagent state renders (`useCoAgentStateRender`),
 * which this app doesn't use. With any custom renderer registered, the chat
 * deep-copies the agent's state for every message on every render and its
 * memo compares two JSON serializations of it: with a long conversation and a
 * full canvas in state, every streamed token costs hundreds of copies (a
 * report streaming at 4 fps). Shadowing the list on this instance leaves the
 * chat with none. Still needed in 1.85.0; drop it when the chat stops reading
 * state per message.
 */
export function NoStateRenders() {
  const { copilotkit } = useCopilotKit();
  useEffect(() => {
    Object.defineProperty(copilotkit, "renderCustomMessages", { configurable: true, get: () => NONE });
    return () => {
      delete (copilotkit as { renderCustomMessages?: unknown }).renderCustomMessages;
    };
  }, [copilotkit]);
  return null;
}
