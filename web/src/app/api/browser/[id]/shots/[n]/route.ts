import { sessionFile } from "@/lib/server/browser";
import { currentUser } from "@/lib/server/identity";

/** A step's screenshot from one of your browser sessions. */
export async function GET(request: Request, ctx: RouteContext<"/api/browser/[id]/shots/[n]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id, n } = await ctx.params;
  const file = /^\d{1,4}$/.test(n) ? await sessionFile(id, user.id, { step: Number(n) }) : null;
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "content-type": file.type, "cache-control": "private, max-age=86400, immutable" },
  });
}
