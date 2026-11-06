import { currentUser } from "@/lib/server/identity";
import { createMemory, listMemories, MemoryError } from "@/lib/server/memories";

/** The user's memories, oldest first. */
export async function GET(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ memories: listMemories(user.id) });
}

/**
 * Save one: `{kind, text, rule?, source?, threadId?, toolCallId?}`. Saving the
 * same `remember` call twice returns the first memory.
 */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({ memory: createMemory(user.id, body) }, { status: 201 });
  } catch (error) {
    if (error instanceof MemoryError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
