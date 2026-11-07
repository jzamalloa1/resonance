import { clientIp } from "@/lib/server/audit";
import { readExport } from "@/lib/server/exports";
import { currentUser } from "@/lib/server/identity";

/** Downloads one export (the target list), if it is the user's. Audited. */
export async function GET(request: Request, ctx: RouteContext<"/api/exports/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const file = await readExport((await ctx.params).id, user.id, clientIp(request.headers));
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  const { summary, bytes } = file;
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": summary.mime,
      "content-length": String(bytes.length),
      "content-disposition": `attachment; filename="${summary.filename}"`,
      "cache-control": "private, no-store",
    },
  });
}
