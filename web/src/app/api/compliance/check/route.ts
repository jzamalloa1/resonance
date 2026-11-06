import { labelCheck } from "@/lib/server/compliance";
import { currentUser } from "@/lib/server/identity";
import { BridgeError } from "@/lib/server/workspace";

/**
 * LabelGuard on text the user is looking at (the MLR card's draft, as edited):
 * `{fields: {name: text}}` against the user's own label rules.
 */
export async function POST(request: Request) {
  const user = await currentUser(request.headers);
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { fields?: unknown } | null;
  if (!body?.fields || typeof body.fields !== "object")
    return Response.json({ error: "expected {fields}" }, { status: 400 });
  try {
    return Response.json(await labelCheck(user.id, body.fields as Record<string, unknown>));
  } catch (error) {
    if (error instanceof BridgeError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
