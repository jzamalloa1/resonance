import { clientIp, recordAudit } from "@/lib/server/audit";
import { currentUser } from "@/lib/server/identity";
import { ownerOf } from "@/lib/server/threads";

/** The user's decision at the MLR gate, for the audit log: `{threadId, decision, title, edited, findings}`. */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const decision = body?.decision;
  if (decision !== "approve" && decision !== "edit" && decision !== "reject")
    return Response.json({ error: "decision must be approve, edit or reject" }, { status: 400 });
  const threadId = typeof body?.threadId === "string" ? body.threadId : null;
  if (threadId && ownerOf(threadId) && ownerOf(threadId) !== user.id)
    return Response.json({ error: "Not found" }, { status: 404 });
  recordAudit({
    userId: user.id,
    action: "material.decision",
    target: threadId,
    detail: {
      decision,
      title: typeof body?.title === "string" ? body.title.slice(0, 120) : null,
      findings: typeof body?.findings === "number" ? body.findings : 0,
    },
    ip: clientIp(request.headers),
  });
  return new Response(null, { status: 204 });
}
