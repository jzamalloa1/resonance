import { currentUser } from "@/lib/server/identity";
import { ReportError, reportAtVersion, reportVersionsOf, restoreReport } from "@/lib/server/reports";

/** Every version, newest first; `?version=N` returns that version's report instead. */
export async function GET(request: Request, ctx: RouteContext<"/api/reports/[id]/versions">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const id = (await ctx.params).id;
  const asked = new URL(request.url).searchParams.get("version");
  if (asked !== null) {
    const version = Number(asked);
    if (!Number.isInteger(version)) return Response.json({ error: "version must be a number" }, { status: 400 });
    const report = reportAtVersion(id, user.id, version);
    return report ? Response.json({ report }) : Response.json({ error: "Not found" }, { status: 404 });
  }
  const versions = reportVersionsOf(id, user.id);
  return versions ? Response.json({ versions }) : Response.json({ error: "Not found" }, { status: 404 });
}

/** Restore `{version}` as the newest version. */
export async function POST(request: Request, ctx: RouteContext<"/api/reports/[id]/versions">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { version?: unknown } | null;
  if (typeof body?.version !== "number") return Response.json({ error: "version is required" }, { status: 400 });
  try {
    return Response.json({ report: restoreReport((await ctx.params).id, user.id, body.version) });
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
