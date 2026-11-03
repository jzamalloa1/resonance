import { clientIp, recordAudit } from "@/lib/server/audit";
import { deleteDataset, getDataset } from "@/lib/server/datasets";
import { currentUser } from "@/lib/server/identity";

export async function GET(request: Request, ctx: RouteContext<"/api/datasets/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const dataset = getDataset((await ctx.params).id, user.id);
  return dataset ? Response.json({ dataset }) : Response.json({ error: "Not found" }, { status: 404 });
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/datasets/[id]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  if (!(await deleteDataset(id, user.id))) return Response.json({ error: "Not found" }, { status: 404 });
  recordAudit({ userId: user.id, action: "dataset.delete", target: id, ip: clientIp(request.headers) });
  return Response.json({ ok: true });
}
