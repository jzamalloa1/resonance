import { readDataset } from "@/lib/server/datasets";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** For the agent: a dataset's stored bytes, to put into the conversation's sandbox. */
export async function GET(request: Request, ctx: RouteContext<"/api/internal/datasets/[id]/file">) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const file = await readDataset((await ctx.params).id, userId);
  if (!file) return Response.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: { "content-type": "application/octet-stream", "x-dataset-name": encodeURIComponent(file.row.name) },
  });
}
