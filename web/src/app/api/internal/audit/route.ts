import { type AuditAction, recordAudit } from "@/lib/server/audit";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** What the agent may record (agent_core/app_api.py AUDIT_ACTIONS). */
const AGENT_ACTIONS: AuditAction[] = ["compliance.flag", "compliance.block", "material.draft", "focus.decision"];

/** The agent records a compliance event or a focus decision for the run's user: `{action, target, detail}`. */
export async function POST(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    target?: unknown;
    detail?: unknown;
  } | null;
  const action = body?.action as AuditAction;
  if (!AGENT_ACTIONS.includes(action)) return Response.json({ error: "not an agent action" }, { status: 400 });
  const detail = body?.detail && typeof body.detail === "object" ? (body.detail as Record<string, unknown>) : {};
  if (JSON.stringify(detail).length > 4000) return Response.json({ error: "detail is too large" }, { status: 413 });
  recordAudit({ userId, action, target: typeof body?.target === "string" ? body.target : null, detail });
  return new Response(null, { status: 204 });
}
