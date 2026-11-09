import { artifactJson } from "@/lib/server/artifacts";
import { currentUser } from "@/lib/server/identity";
import { printUser } from "@/lib/server/print-token";

/**
 * One artifact (a map layer's rows and description), if it is the user's.
 * Artifacts never change, so the browser may keep them. The report export's
 * browser has no session: it carries the print page's pass instead.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/artifacts/[id]">) {
  const userId = (await currentUser(request.headers))?.id ?? printUser(request);
  if (!userId) return Response.json({ error: "Not signed in" }, { status: 401 });
  const json = await artifactJson((await ctx.params).id, userId);
  if (!json) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(json, {
    headers: { "content-type": "application/json", "cache-control": "private, max-age=31536000, immutable" },
  });
}
