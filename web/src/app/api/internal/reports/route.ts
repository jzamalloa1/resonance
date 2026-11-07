import { internalUser, unauthorized } from "@/lib/server/internal";
import { getReport, latestReport, ReportError, saveReport } from "@/lib/server/reports";

/** The agent reads a report as the user has it: `?threadId=` (its latest) or `&id=` (that one, in that thread). */
export async function GET(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const params = new URL(request.url).searchParams;
  const threadId = params.get("threadId");
  if (!threadId) return Response.json({ error: "threadId is required" }, { status: 400 });
  const id = params.get("id");
  const byId = id ? getReport(id, userId) : null;
  const report = byId?.threadId === threadId ? byId : latestReport(userId, threadId);
  return Response.json({ report });
}

/** The agent saves a version: `{threadId, id (null for a new report), title, doc, note, runId}`. */
export async function PUT(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  if (typeof body.id === "string" && body.id && getReport(body.id, userId)?.threadId !== body.threadId) {
    return Response.json({ error: "not this conversation's report" }, { status: 403 });
  }
  try {
    return Response.json({ report: saveReport(userId, "agent", { ...body, baseVersion: undefined }) });
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
