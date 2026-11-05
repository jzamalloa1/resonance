import type { Rule } from "./rules";

/** A memory as the browser and the API see it (lib/server/memories.ts). */
export interface Memory {
  id: string;
  kind: "fact" | "constraint";
  text: string;
  rule: Rule | null;
  enabled: boolean;
  source: "chat" | "page" | "feedback";
  threadId: string | null;
  toolCallId: string | null;
  createdAt: number;
  updatedAt: number;
}

/** What the agent's run context carries per memory (agent/middleware/memories.py). */
export interface ContextMemory {
  id: string;
  kind: Memory["kind"];
  text: string;
  rule?: Rule;
}

export const MAX_MEMORY_TEXT = 400;
export const MAX_MEMORIES = 50;
