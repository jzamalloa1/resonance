import { internalUser, unauthorized } from "@/lib/server/internal";
import { recordJobProgress } from "@/lib/server/jobs";
import { ownerOf } from "@/lib/server/threads";

/**
 * A background job's progress (agent_core/events.py): `{parentThreadId, name,
 * payload}` for the job thread `id`. Kept in memory for the jobs tray; only
 * for a conversation the run's user owns.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/internal/jobs/[id]/events">) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => null)) as {
    parentThreadId?: unknown;
    name?: unknown;
    payload?: unknown;
  } | null;
  const parent = typeof body?.parentThreadId === "string" ? body.parentThreadId : "";
  if (!parent || ownerOf(parent) !== userId) return Response.json({ error: "Not found" }, { status: 404 });
  if (body?.name !== "resonance.progress" || !body.payload || typeof body.payload !== "object") {
    return Response.json({ error: "not a progress event" }, { status: 400 });
  }
  recordJobProgress(id, parent, userId, body.payload as Record<string, unknown>);
  return new Response(null, { status: 204 });
}
