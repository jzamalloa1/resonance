import { sessionInfo } from "@/lib/server/browser";
import { currentUser } from "@/lib/server/identity";

/** One of your browser sessions: its steps, hand-offs and whether it was recorded. */
export async function GET(request: Request, ctx: RouteContext<"/api/browser/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const info = await sessionInfo((await ctx.params).id, user.id);
  return info ? Response.json(info) : Response.json({ error: "Not found" }, { status: 404 });
}
