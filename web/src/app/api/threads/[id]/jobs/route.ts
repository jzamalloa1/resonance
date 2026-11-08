import { currentUser } from "@/lib/server/identity";
import { jobsOf } from "@/lib/server/jobs";
import { ownerOf } from "@/lib/server/threads";

/** One of your conversations' background jobs and the lead's status (the jobs tray polls this). */
export async function GET(request: Request, ctx: RouteContext<"/api/threads/[id]/jobs">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  if (ownerOf(id) !== user.id) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(await jobsOf(id), { headers: { "cache-control": "no-store" } });
}
