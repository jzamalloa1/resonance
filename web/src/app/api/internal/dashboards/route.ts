import { DashboardError, dashboardForThread, saveDashboard } from "@/lib/server/dashboards";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** The agent reads the conversation's dashboard (with the user's edits) before it changes it. */
export async function GET(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const threadId = new URL(request.url).searchParams.get("threadId");
  if (!threadId) return Response.json({ error: "threadId is required" }, { status: 400 });
  return Response.json({ dashboard: dashboardForThread(userId, threadId) });
}

/** The agent saves a new version: `{threadId, title, description, tiles, note}`. */
export async function PUT(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({
      dashboard: saveDashboard(userId, "agent", { ...body, id: undefined, baseVersion: undefined }),
    });
  } catch (error) {
    if (error instanceof DashboardError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
