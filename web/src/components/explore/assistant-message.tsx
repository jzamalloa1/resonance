"use client";

import type { Message } from "@ag-ui/core";
import { type ComponentProps, createContext, type ReactNode, useContext, useMemo } from "react";
import { ComplianceFlagCard } from "@/components/compliance/compliance-flag";
import { RateButtons } from "@/components/feedback/rate";
import { AreaBriefLink } from "@/components/map/area-brief";
import { type ComplianceFlag, readFlags } from "@/lib/compliance/types";
import { CopilotChatAssistantMessage, UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID } from "@/lib/shell";

/**
 * Each reply in the chat: CopilotKit's assistant message plus our thumbs (a
 * rating with a reason and comment, sent to LangSmith on the run's trace), a
 * link to the map panel when the reply wrote an area brief there and, when
 * LabelGuard flagged the reply, the flag under it. What the replies need
 * from the dock comes through context, so the slot stays one stable component.
 */

interface Extras {
  threadId: string;
  onRegenerate?: (message: Message) => void;
  flags: Map<string, ComplianceFlag>;
}

const ChatExtras = createContext<Extras | null>(null);

/** Provides the extras; reads LabelGuard's flags from agent state without re-rendering the chat. */
export function ChatExtrasProvider({
  threadId,
  onRegenerate,
  children,
}: {
  threadId: string;
  onRegenerate?: (message: Message) => void;
  children: ReactNode;
}) {
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  // A snapshot brings a new array every time: key on the content, so replies
  // re-render only when a flag is added.
  const key = JSON.stringify((agent?.state as { compliance?: unknown } | undefined)?.compliance ?? []);
  const flags = useMemo(() => new Map(readFlags({ compliance: JSON.parse(key) }).map((f) => [f.message_id, f])), [key]);
  const value = useMemo(() => ({ threadId, onRegenerate, flags }), [threadId, onRegenerate, flags]);
  return <ChatExtras.Provider value={value}>{children}</ChatExtras.Provider>;
}

function text(message: ComponentProps<typeof CopilotChatAssistantMessage>["message"]): string {
  return typeof message.content === "string" ? message.content : "";
}

function AssistantMessageView(props: ComponentProps<typeof CopilotChatAssistantMessage>) {
  const extras = useContext(ChatExtras);
  const { message } = props;
  const flag = extras?.flags.get(message.id);
  const words = text(message).trim();
  const settled = !(props.isRunning && props.isLatest);
  return (
    <>
      <CopilotChatAssistantMessage
        {...props}
        onRegenerate={extras?.onRegenerate ?? props.onRegenerate}
        additionalToolbarItems={
          extras && words && settled ? (
            <RateButtons
              threadId={extras.threadId}
              kind="reply"
              id={message.id}
              messageId={message.id}
              label={words.slice(0, 120)}
              size="xs"
            />
          ) : (
            props.additionalToolbarItems
          )
        }
      />
      <AreaBriefLink content={text(message)} />
      {flag ? <ComplianceFlagCard flag={flag} /> : null}
    </>
  );
}

/** Typed as CopilotKit's slot, sub-parts included, to fit `messageView.assistantMessage`. */
export const AssistantMessage = Object.assign(AssistantMessageView, CopilotChatAssistantMessage);
