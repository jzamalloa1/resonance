import { clientIp, recordAudit } from "@/lib/server/audit";
import { currentUser } from "@/lib/server/identity";
import { ownerOf } from "@/lib/server/threads";
import { BridgeError, bridge, workspaceIndex } from "@/lib/server/workspace";

/**
 * One file from a conversation's sandbox: `?path=` plus `mode=preview` (JSON
 * for the Workspace tab), `raw` (bytes, inline) or `download` (an attachment,
 * audited). The sandbox comes from the thread's own state; the bridge confines
 * paths to /workspace and caps the size.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/workspace/[threadId]/file">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { threadId } = await ctx.params;
  if (ownerOf(threadId) !== user.id) return Response.json({ error: "Not found" }, { status: 404 });

  const params = new URL(request.url).searchParams;
  const path = params.get("path") ?? "";
  const mode = params.get("mode") ?? "preview";
  if (!path.startsWith("/workspace/")) return Response.json({ error: "Bad path" }, { status: 400 });

  const { sandbox } = await workspaceIndex(threadId);
  if (!sandbox) return Response.json({ error: "This conversation has no sandbox yet" }, { status: 404 });

  try {
    if (mode === "preview") return Response.json(await (await bridge(sandbox, "preview", { path })).json());
    const res = await bridge(sandbox, "file", { path });
    const name = path.split("/").pop() ?? "file";
    if (mode === "download") {
      recordAudit({
        userId: user.id,
        action: "workspace.download",
        target: threadId,
        detail: { path },
        ip: clientIp(request.headers),
      });
    }
    return new Response(res.body, {
      headers: {
        "content-type": res.headers.get("content-type") ?? "application/octet-stream",
        "content-disposition": `${mode === "download" ? "attachment" : "inline"}; filename="${name.replace(/"/g, "")}"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof BridgeError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
