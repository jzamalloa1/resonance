import { recordAudit } from "@/lib/server/audit";
import { getDataset, updateDataset } from "@/lib/server/datasets";
import { internalUser, unauthorized } from "@/lib/server/internal";

export async function GET(request: Request, ctx: RouteContext<"/api/internal/datasets/[id]">) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const dataset = getDataset((await ctx.params).id, userId);
  return dataset ? Response.json({ dataset }) : Response.json({ error: "Not found" }, { status: 404 });
}

/** The agent records a profile, or a mapping the user approved. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/internal/datasets/[id]">) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const { id } = await ctx.params;
  const body = (await request.json().catch(() => ({}))) as {
    profile?: Record<string, unknown>;
    mapping?: Record<string, unknown>;
    mappingStatus?: string;
  };
  const patch: Parameters<typeof updateDataset>[2] = {};
  if (body.profile && typeof body.profile === "object") patch.profile = body.profile;
  if (body.mapping && typeof body.mapping === "object") patch.mapping = body.mapping;
  if (body.mappingStatus && ["none", "proposed", "approved"].includes(body.mappingStatus)) {
    patch.mappingStatus = body.mappingStatus;
  }
  const dataset = updateDataset(id, userId, patch);
  if (!dataset) return Response.json({ error: "Not found" }, { status: 404 });
  if (patch.mapping)
    recordAudit({ userId, action: "dataset.mapping", target: id, detail: { status: dataset.mappingStatus } });
  return Response.json({ dataset });
}
