import { dashboardForThread, listDashboards } from "@/lib/server/dashboards";
import { currentUser } from "@/lib/server/identity";

/** The user's dashboards, newest first; with `?threadId=`, that conversation's one (or null). */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const threadId = new URL(request.url).searchParams.get("threadId");
  if (threadId) return Response.json({ dashboard: dashboardForThread(user.id, threadId) });
  return Response.json({ dashboards: listDashboards(user.id) });
}
