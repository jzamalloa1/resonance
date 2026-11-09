import { act, type BrowserAction, BrowserError } from "@/lib/server/browser";
import { internalUser, unauthorized } from "@/lib/server/internal";
import { ownerOf } from "@/lib/server/threads";

const str = (v: unknown, max = 2000) => (typeof v === "string" && v.trim() ? v.slice(0, max) : null);

/** Reads the agent's request: `{threadId, action, …}` → one browser action, or null. */
function parse(body: Record<string, unknown>): BrowserAction | null {
  switch (body.action) {
    case "open":
      return str(body.url) ? { action: "open", url: str(body.url) as string } : null;
    case "click":
      return str(body.target, 200) ? { action: "click", target: str(body.target, 200) as string } : null;
    case "fill": {
      const field = str(body.field, 200);
      return field && typeof body.value === "string"
        ? { action: "fill", field, value: body.value.slice(0, 500), submit: body.submit === true }
        : null;
    }
    case "read":
      return { action: "read", find: str(body.find, 200) ?? undefined };
    case "handoff":
      return { action: "handoff", message: str(body.message, 500) ?? "" };
    case "take_back":
      return { action: "take_back", outcome: body.outcome === "skipped" ? "skipped" : "continued" };
    case "close":
      return { action: "close" };
    default:
      return null;
  }
}

/** The access inspector's browser (src/lib/server/browser.ts), in a conversation the run's user owns. */
export async function POST(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const threadId = str(body.threadId, 100);
  if (!threadId || ownerOf(threadId) !== userId) return Response.json({ error: "Not found" }, { status: 404 });
  const action = parse(body);
  if (!action) return Response.json({ error: "Not a browser action" }, { status: 400 });
  try {
    return Response.json(await act(threadId, userId, action));
  } catch (error) {
    if (error instanceof BrowserError) return Response.json({ error: error.message }, { status: error.status });
    console.error("[browser]", action.action, error);
    return Response.json({ error: `The browser failed: ${(error as Error).message.split("\n")[0]}` }, { status: 502 });
  }
}
