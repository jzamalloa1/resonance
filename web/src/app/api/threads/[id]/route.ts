import { clientIp, recordAudit } from "@/lib/server/audit";
import { currentUser } from "@/lib/server/identity";
import { deleteLangGraphThread, getThreadState } from "@/lib/server/langgraph";
import { deleteThread, renameThread } from "@/lib/server/threads";

/** Rename one of your conversations. Someone else's answers 404. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/threads/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as { title?: unknown };
  if (typeof body.title !== "string" || !body.title.trim()) {
    return Response.json({ error: "A title is required" }, { status: 400 });
  }
  if (!renameThread(id, user.id, body.title)) return Response.json({ error: "Not found" }, { status: 404 });
  recordAudit({ userId: user.id, action: "thread.rename", target: id, ip: clientIp(request.headers) });
  return Response.json({ ok: true });
}

/** Delete one of your conversations, here and on the agent server (its background jobs' threads too). */
export async function DELETE(request: Request, ctx: RouteContext<"/api/threads/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const jobs = Object.keys((await getThreadState(id))?.values.async_tasks ?? {});
  if (!deleteThread(id, user.id)) return Response.json({ error: "Not found" }, { status: 404 });
  await Promise.all([id, ...jobs].map(deleteLangGraphThread));
  recordAudit({ userId: user.id, action: "thread.delete", target: id, ip: clientIp(request.headers) });
  return Response.json({ ok: true });
}
