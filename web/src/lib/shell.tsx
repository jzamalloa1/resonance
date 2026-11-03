"use client";

import { createContext, useContext } from "react";
import type { Depth, Provider } from "@/lib/agent/run-context";

/**
 * App-wide UI state, provided by AppShell above <CopilotKit> (the open
 * conversation and the runner are CopilotKit props).
 */

export type RunnerMode = "local" | "intelligence";

export interface ShellUser {
  id: string;
  name: string;
  email: string;
}

export interface ThreadSummary {
  id: string;
  title: string;
  provider: string;
  runner: RunnerMode;
  createdAt: number;
  updatedAt: number;
}

export interface ShellValue {
  user: ShellUser;
  /** The open conversation. A fresh id is a new, not-yet-saved one. */
  threadId: string;
  openThread: (id: string) => void;
  newThread: () => void;
  threads: ThreadSummary[];
  refreshThreads: () => void;
  depth: Depth;
  setDepth: (depth: Depth) => void;
  runner: RunnerMode;
  setRunner: (runner: RunnerMode) => void;
  intelligenceAvailable: boolean;
  /** Enabled model providers; the toggle shows only when there's a choice. */
  providers: Provider[];
  provider: Provider;
  setProvider: (provider: Provider) => void;
  missionOpen: boolean;
  setMissionOpen: (open: boolean) => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** Demo mask: prescriber names shown as NPIs everywhere (and the agent told). */
  mask: boolean;
  setMask: (on: boolean) => void;
  /** Hands a prompt to the chat dock (⌘K "Ask", welcome chips). */
  ask: (text: string) => void;
  registerAsk: (fn: ((text: string) => void) | null) => void;
}

export const ShellContext = createContext<ShellValue | null>(null);

export function useShell(): ShellValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside AppShell");
  return ctx;
}

export const AGENT_ID = "resonance";
