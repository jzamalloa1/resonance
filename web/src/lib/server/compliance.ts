import "server-only";

import { listMemories } from "./memories";
import { BridgeError } from "./workspace";

/**
 * LabelGuard for the browser: the bridge runs the agent's own checker
 * (agent/compliance/label.py) so the MLR card and the agent never disagree.
 * The rules are the user's enabled label constraints, read here, never sent by
 * the browser.
 */

const BRIDGE = process.env.WORKSPACE_BRIDGE_URL ?? "http://127.0.0.1:2025";

export interface LabelFinding {
  kind: "age" | "indication" | "claim";
  severity: "block" | "warn";
  term: string;
  reason: string;
  excerpt: string;
  start: number;
  end: number;
  field: string | null;
}

export interface LabelCheckResult {
  label: string | null;
  findings: LabelFinding[];
}

export async function labelCheck(userId: string, fields: Record<string, unknown>): Promise<LabelCheckResult> {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) throw new BridgeError(503, "The workspace bridge isn't configured (INTERNAL_API_TOKEN).");
  const rules = listMemories(userId)
    .filter((m) => m.enabled && m.kind === "constraint" && m.rule?.type === "label")
    .map((m) => m.rule);
  const texts = Object.fromEntries(
    Object.entries(fields)
      .filter(([, v]) => typeof v === "string" || Array.isArray(v))
      .slice(0, 20),
  );
  let res: Response;
  try {
    res = await fetch(`${BRIDGE}/label-check`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ fields: texts, rules, mode: "material" }),
      cache: "no-store",
    });
  } catch {
    throw new BridgeError(503, "The workspace bridge isn't running (make bridge).");
  }
  if (!res.ok) throw new BridgeError(res.status, `LabelGuard check failed (${res.status})`);
  return (await res.json()) as LabelCheckResult;
}
