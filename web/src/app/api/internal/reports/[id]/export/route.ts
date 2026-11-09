import { internalUser, unauthorized } from "@/lib/server/internal";
import { exportReport, FORMATS, type Format } from "@/lib/server/report-export";
import { ReportError } from "@/lib/server/reports";

/** The agent asks for the report's PDF and/or deck: `{formats, mask}` → the new exports. */
export async function POST(request: Request, ctx: RouteContext<"/api/internal/reports/[id]/export">) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const body = (await request.json().catch(() => null)) as { formats?: unknown; mask?: unknown } | null;
  const formats = (Array.isArray(body?.formats) ? body.formats : FORMATS).filter((f): f is Format =>
    FORMATS.includes(f as Format),
  );
  try {
    const exports = await exportReport(userId, (await ctx.params).id, formats, { mask: body?.mask === true });
    return Response.json({ exports }, { status: 201 });
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
