import { currentUser } from "@/lib/server/identity";
import { exportReport, FORMATS, type Format } from "@/lib/server/report-export";
import { ReportError } from "@/lib/server/reports";

/** Make the report's PDF and/or deck: `{formats: ["pdf", "pptx"], mask?}` → the new exports. */
export async function POST(request: Request, ctx: RouteContext<"/api/reports/[id]/export">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { formats?: unknown; mask?: unknown } | null;
  const formats = (Array.isArray(body?.formats) ? body.formats : FORMATS).filter((f): f is Format =>
    FORMATS.includes(f as Format),
  );
  try {
    const exports = await exportReport(user.id, (await ctx.params).id, formats, { mask: body?.mask === true });
    return Response.json({ exports }, { status: 201 });
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
