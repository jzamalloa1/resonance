import { currentUser } from "@/lib/server/identity";
import { latestReport, listReports, reportsForThread } from "@/lib/server/reports";

/** The user's reports for the gallery; `?threadId=` gives that conversation's latest and the list. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const threadId = new URL(request.url).searchParams.get("threadId");
  if (threadId) {
    return Response.json({ report: latestReport(user.id, threadId), reports: reportsForThread(user.id, threadId) });
  }
  return Response.json({ reports: listReports(user.id) });
}
