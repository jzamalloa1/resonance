import { DashboardError, dashboardVersionsOf, restoreDashboard } from "@/lib/server/dashboards";
import { currentUser } from "@/lib/server/identity";

export async function GET(request: Request, ctx: RouteContext<"/api/dashboards/[id]/versions">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const versions = dashboardVersionsOf((await ctx.params).id, user.id);
  return versions ? Response.json({ versions }) : Response.json({ error: "Not found" }, { status: 404 });
}

/** Restore `{version}` as the newest version. */
export async function POST(request: Request, ctx: RouteContext<"/api/dashboards/[id]/versions">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { version?: unknown } | null;
  if (typeof body?.version !== "number") return Response.json({ error: "version is required" }, { status: 400 });
  try {
    return Response.json({ dashboard: restoreDashboard((await ctx.params).id, user.id, body.version) });
  } catch (error) {
    if (error instanceof DashboardError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
