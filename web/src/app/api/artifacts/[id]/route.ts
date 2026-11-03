import { artifactJson } from "@/lib/server/artifacts";
import { currentUser } from "@/lib/server/identity";

/**
 * One artifact (a map layer's rows and description), if it is the user's.
 * Artifacts never change, so the browser may keep them.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/artifacts/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const json = await artifactJson((await ctx.params).id, user.id);
  if (!json) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(json, {
    headers: { "content-type": "application/json", "cache-control": "private, max-age=31536000, immutable" },
  });
}
