"use client";

import { useState } from "react";
import type { Depth } from "@/lib/agent/run-context";
import { CopilotChat } from "@/lib/copilotkit/react";
import { AgentProvider } from "./providers";

/** Phase 0 smoke UI: one streamed answer end to end. Phase 1 replaces it. */
export function ChatShell() {
  const [depth, setDepth] = useState<Depth>("quick");
  return (
    <AgentProvider depth={depth}>
      <main className="mx-auto flex h-dvh w-full max-w-3xl flex-col gap-3 p-4">
        <header className="flex items-center justify-between">
          <h1 className="text-lg font-semibold tracking-tight">Resonance · scaffold</h1>
          <button
            type="button"
            onClick={() => setDepth(depth === "quick" ? "deep" : "quick")}
            className="rounded-full border border-white/15 px-3 py-1 text-xs"
          >
            {depth === "quick" ? "Quick" : "Deep"}
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-white/10">
          <CopilotChat agentId="resonance" />
        </div>
      </main>
    </AgentProvider>
  );
}
