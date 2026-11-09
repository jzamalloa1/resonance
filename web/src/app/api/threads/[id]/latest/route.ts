import { langchainToAgui, uiState } from "@/lib/server/history-events";
import { withLater } from "@/lib/server/history-runner";
import { currentUser } from "@/lib/server/identity";
import { getThreadState } from "@/lib/server/langgraph";
import { getSnapshot, ownerOf } from "@/lib/server/threads";

/**
 * One of your conversations as the agent server has it now: the lead's
 * messages and state, after a background job woke it with a run the browser
 * didn't start. The browser adds the messages it lacks; the saved copy gets
 * them too.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/threads/[id]/latest">) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const { id } = await ctx.params;
  if (ownerOf(id) !== user.id) return Response.json({ error: "Not found" }, { status: 404 });
  const live = await getThreadState(id);
  if (!live) return Response.json({ error: "Not on the agent server" }, { status: 404 });
  const stored = getSnapshot(id);
  if (stored) withLater(id, stored, live);
  return Response.json(
    { messages: langchainToAgui(live.values.messages ?? []), state: uiState(live.values) },
    { headers: { "cache-control": "no-store" } },
  );
}
