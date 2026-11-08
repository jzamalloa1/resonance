import { currentUser } from "@/lib/server/identity";
import { deleteReport, getReport, ReportError, reportExports, saveReport } from "@/lib/server/reports";

export async function GET(request: Request, ctx: RouteContext<"/api/reports/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const report = getReport((await ctx.params).id, user.id);
  if (!report) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ report, exports: reportExports(user.id, report.id) });
}

/** The user's edit, as a new version: `{title?, doc, baseVersion, note?}`; 409 (with the report) if it moved on. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/reports/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    const report = saveReport(user.id, "user", {
      ...body,
      id: (await ctx.params).id,
      threadId: undefined,
      runId: null,
    });
    return Response.json({ report });
  } catch (error) {
    if (error instanceof ReportError) {
      return Response.json({ error: error.message, report: error.current }, { status: error.status });
    }
    throw error;
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/reports/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!deleteReport((await ctx.params).id, user.id)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
}
