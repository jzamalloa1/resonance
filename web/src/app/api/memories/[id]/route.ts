import { currentUser } from "@/lib/server/identity";
import { deleteMemory, MemoryError, updateMemory } from "@/lib/server/memories";

/** Edit one: any of `{kind, text, rule, enabled}`. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({ memory: updateMemory(user.id, (await params).id, body) });
  } catch (error) {
    if (error instanceof MemoryError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  if (!deleteMemory(user.id, (await params).id)) return Response.json({ error: "no such memory" }, { status: 404 });
  return new Response(null, { status: 204 });
}
