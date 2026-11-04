import { clientIp, recordAudit } from "@/lib/server/audit";
import { readDataset } from "@/lib/server/datasets";
import { currentUser } from "@/lib/server/identity";

/** Download the stored (shield-checked, possibly redacted) copy. */
export async function GET(request: Request, ctx: RouteContext<"/api/datasets/[id]/file">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  const file = await readDataset(id, user.id);
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  recordAudit({ userId: user.id, action: "dataset.download", target: id, ip: clientIp(request.headers) });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${file.row.name.replace(/"/g, "")}"`,
      "cache-control": "private, no-store",
    },
  });
}
