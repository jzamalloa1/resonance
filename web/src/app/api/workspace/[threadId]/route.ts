import { currentUser } from "@/lib/server/identity";
import { ownerOf } from "@/lib/server/threads";
import { BridgeError, bridge, type WorkspaceFile, workspaceIndex } from "@/lib/server/workspace";

/**
 * A conversation's workspace index. `?refresh=1` also lists the sandbox itself
 * (through the bridge, without waking a stopped one), so files made outside
 * the indexed tools still show up. Someone else's conversation answers 404.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/workspace/[threadId]">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { threadId } = await ctx.params;
  if (ownerOf(threadId) !== user.id) return Response.json({ error: "Not found" }, { status: 404 });

  const index = await workspaceIndex(threadId);
  let status: string | undefined;
  if (new URL(request.url).searchParams.get("refresh") && index.sandbox) {
    try {
      const listed = (await (await bridge(index.sandbox, "files")).json()) as {
        status: string;
        files: { path: string; size: number; mtime: number }[];
      };
      status = listed.status;
      if (listed.status === "ready") {
        const files: Record<string, WorkspaceFile> = {};
        for (const f of listed.files) files[f.path] = { ...index.files[f.path], size: f.size, mtime: f.mtime };
        index.files = files;
      }
    } catch (error) {
      status = error instanceof BridgeError ? "unavailable" : "error";
    }
  }
  return Response.json({ ...index, status });
}
