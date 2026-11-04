import { ArtifactError, MAX_ARTIFACT_BYTES, publishArtifact } from "@/lib/server/artifacts";
import { internalUser, unauthorized } from "@/lib/server/internal";

/** The agent publishes a map layer (or later a chart): `{kind, title, threadId, meta, data}`. */
export async function POST(request: Request) {
  const userId = internalUser(request);
  if (!userId) return unauthorized();
  if (Number(request.headers.get("content-length") ?? 0) > MAX_ARTIFACT_BYTES + 1_000_000) {
    return Response.json({ error: "artifact is too large" }, { status: 413 });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "expected JSON" }, { status: 400 });
  try {
    return Response.json({ artifact: await publishArtifact(userId, body) }, { status: 201 });
  } catch (error) {
    if (error instanceof ArtifactError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
