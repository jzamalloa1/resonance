import { DashboardError, deleteDashboard, getDashboard, saveDashboard } from "@/lib/server/dashboards";
import { currentUser } from "@/lib/server/identity";

export async function GET(request: Request, ctx: RouteContext<"/api/dashboards/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const dashboard = getDashboard((await ctx.params).id, user.id);
  return dashboard ? Response.json({ dashboard }) : Response.json({ error: "Not found" }, { status: 404 });
}

/** The user's edit, as a new version: `{title?, tiles, baseVersion, note?}`; 409 if it moved on. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/dashboards/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    const dashboard = saveDashboard(user.id, "user", { ...body, id: (await ctx.params).id, threadId: undefined });
    return Response.json({ dashboard });
  } catch (error) {
    if (error instanceof DashboardError) {
      return Response.json({ error: error.message, dashboard: error.current }, { status: error.status });
    }
    throw error;
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/dashboards/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!deleteDashboard((await ctx.params).id, user.id)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
}
