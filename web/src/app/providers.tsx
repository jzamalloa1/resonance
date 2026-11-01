"use client";

import type { ReactNode } from "react";
import { DEPTH_HEADER, type Depth } from "@/lib/agent/run-context";
import { CopilotKit } from "@/lib/copilotkit/react";

/**
 * CopilotKit, pointed at our runtime route. Headers are a function, evaluated
 * per request, so per-message choices (depth) reach the route; the route
 * validates them and stamps the user itself. The Inspector stays off unless
 * NEXT_PUBLIC_ENABLE_INSPECTOR is set: it mounts a launcher over the page.
 */
export function AgentProvider({ depth, children }: { depth: Depth; children: ReactNode }) {
  return (
    <CopilotKit
      runtimeUrl="/api/copilotkit"
      useSingleEndpoint={false}
      enableInspector={process.env.NEXT_PUBLIC_ENABLE_INSPECTOR === "true"}
      headers={() => ({ [DEPTH_HEADER]: depth })}
    >
      {children}
    </CopilotKit>
  );
}
