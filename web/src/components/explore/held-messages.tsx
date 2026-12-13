"use client";

import { Clock, X } from "lucide-react";
import { createContext, useContext } from "react";

/**
 * Messages sent while the agent waits on the user (an approval card, focus
 * areas to approve, a browser hand-off). The run that asked has ended, paused
 * on its interrupt, so CopilotChat sends a new message at once, and the AG-UI
 * client refuses a run that leaves an interrupt unanswered: the message stayed
 * on screen until the answer's resume replaced the list, then vanished unsent.
 * The dock holds such messages instead and sends them one at a time once
 * nothing is open and nothing is running. A prompt from ⌘K or a link that
 * arrives while a run is going waits the same way.
 */

export interface HeldMessage {
  id: string;
  text: string;
}

interface Hold {
  /** Whether a send now would leave an interrupt unanswered (read live, not from a render). */
  blocked: () => boolean;
  hold: (text: string) => void;
  items: HeldMessage[];
  drop: (id: string) => void;
}

export const HeldMessages = createContext<Hold | null>(null);

export function useHold(): Hold | null {
  return useContext(HeldMessages);
}

/**
 * The held messages, each with a way to take it back. Drawn inside the input
 * slot, so the chat pads the conversation for them instead of having them
 * cover a card. The input overlay ignores the pointer; like CopilotKit's own
 * attachment row, this opts back in.
 */
export function HeldPills({ items, onDrop }: { items: HeldMessage[]; onDrop: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <div className="pointer-events-auto mx-auto mb-2 flex w-full max-w-3xl flex-col items-start gap-1.5 px-4">
      {items.map((item) => (
        <HeldPill key={item.id} item={item} onDrop={onDrop} />
      ))}
    </div>
  );
}

function HeldPill({ item, onDrop }: { item: HeldMessage; onDrop: (id: string) => void }) {
  return (
    <span className="glass flex max-w-full items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-[12px] text-muted">
      <Clock className="size-3.5 shrink-0 text-accent-2" />
      <span className="truncate">
        Queued: <span className="text-ink">{item.text}</span>
      </span>
      <button
        type="button"
        aria-label="Don't send this message"
        onClick={() => onDrop(item.id)}
        className="grid size-5 shrink-0 place-items-center rounded-full transition-colors hover:bg-hover hover:text-ink"
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
