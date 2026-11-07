import { DashboardError, pinChart } from "@/lib/server/dashboards";
import { currentUser } from "@/lib/server/identity";

/** Pin a chart from the chat to its conversation's dashboard: `{threadId, chartId}`. */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { threadId?: unknown; chartId?: unknown } | null;
  if (typeof body?.threadId !== "string" || typeof body.chartId !== "string") {
    return Response.json({ error: "threadId and chartId are required" }, { status: 400 });
  }
  try {
    return Response.json({ dashboard: pinChart(user.id, body.threadId, body.chartId) });
  } catch (error) {
    if (error instanceof DashboardError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
